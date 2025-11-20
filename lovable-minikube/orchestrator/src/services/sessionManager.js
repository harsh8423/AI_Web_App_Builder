import { WebSocket } from 'ws';
import path from 'path';
import fs from 'fs';
import { config } from '../config.js';
import { deleteDirectorySync } from '../utils/fsUtils.js';

/**
 * Session Manager
 * Tracks active user sessions and their WebSocket connections
 * - One WebSocket connection per user
 * - 30-second reconnection window if disconnected
 * - Automatically closes old connection when new one arrives
 */
class SessionManager {
  constructor() {
    // Map<userId, { chatId, ws, projectPath, disconnectTimer, fileWatcher }>
    this.sessions = new Map();
    // Map<chatId, userId> - for quick lookup
    this.chatToUser = new Map();
    // Reconnection window: 30 seconds
    this.RECONNECTION_WINDOW = 30000;
  }

  /**
   * Start a new session for a user
   * @param {string} userId - User ID
   * @param {string} chatId - Chat ID
   * @param {string} projectPath - Project relative path (optional)
   * @returns {Object} Session info
   */
  startSession(userId, chatId, projectPath = null) {
    // If user already has a session, close old WebSocket
    const existingSession = this.sessions.get(userId);
    if (existingSession && existingSession.ws) {
      try {
        existingSession.ws.close(1000, 'Replaced by new connection');
      } catch (err) {
        console.error('Error closing old WebSocket:', err);
      }
    }

    // Clear any existing disconnect timer
    if (existingSession && existingSession.disconnectTimer) {
      clearTimeout(existingSession.disconnectTimer);
    }

    // Create new session
    const session = {
      userId,
      chatId,
      projectPath,
      ws: null, // WebSocket will be set when connection is established
      disconnectTimer: null,
      fileWatcher: null,
      connectedAt: new Date(),
      // Kubernetes resources
      k8sResources: {
        deploymentName: null,
        serviceName: null,
        ingressName: null,
      },
    };

    this.sessions.set(userId, session);
    this.chatToUser.set(chatId, userId);

    console.log(`Session started for user ${userId}, chat ${chatId}`);
    return session;
  }

  /**
   * Set WebSocket connection for a session
   * @param {string} userId - User ID
   * @param {WebSocket} ws - WebSocket connection
   */
  setWebSocket(userId, ws) {
    const session = this.sessions.get(userId);
    if (!session) {
      throw new Error(`Session not found for user ${userId}`);
    }

    // Clear disconnect timer FIRST before doing anything else
    // This prevents race conditions where old WebSocket close triggers timer
    if (session.disconnectTimer) {
      clearTimeout(session.disconnectTimer);
      session.disconnectTimer = null;
    }

    // If there's already a WebSocket, remove its event handlers first
    // to prevent triggering disconnect handler when we close it
    if (session.ws) {
      try {
        // Remove all event listeners to prevent disconnect handler from firing
        session.ws.removeAllListeners('close');
        session.ws.removeAllListeners('error');
        
        // Now safe to close
        if (session.ws.readyState === WebSocket.OPEN || session.ws.readyState === WebSocket.CONNECTING) {
          session.ws.close(1000, 'Replaced by new connection');
        }
      } catch (err) {
        console.error('Error closing old WebSocket:', err);
      }
    }

    // Set new WebSocket
    session.ws = ws;
    
    // Handle WebSocket close event
    ws.on('close', () => {
      // Only handle disconnect if this is still the active WebSocket
      const currentSession = this.sessions.get(userId);
      if (currentSession && currentSession.ws === ws) {
        this.handleDisconnect(userId);
      }
    });

    // Handle WebSocket error
    ws.on('error', (error) => {
      console.error(`WebSocket error for user ${userId}:`, error);
      // Only handle disconnect if this is still the active WebSocket
      const currentSession = this.sessions.get(userId);
      if (currentSession && currentSession.ws === ws) {
        this.handleDisconnect(userId);
      }
    });

    console.log(`WebSocket connected for user ${userId}`);
  }

  /**
   * Handle WebSocket disconnection
   * Start 30-second timer before terminating session
   * @param {string} userId - User ID
   */
  handleDisconnect(userId) {
    const session = this.sessions.get(userId);
    if (!session) return;

    // Double-check: if WebSocket is still set or connected, don't start timer
    // This prevents race conditions where connection is re-established quickly
    if (session.ws && session.ws.readyState === WebSocket.OPEN) {
      console.log(`WebSocket still connected for user ${userId}, ignoring disconnect event`);
      return;
    }

    console.log(`WebSocket disconnected for user ${userId}`);

    // Set WebSocket to null only if it's actually disconnected
    if (!session.ws || session.ws.readyState === WebSocket.CLOSED || session.ws.readyState === WebSocket.CLOSING) {
      session.ws = null;
    }

    // Clear any existing timer
    if (session.disconnectTimer) {
      clearTimeout(session.disconnectTimer);
    }

    // Start 30-second reconnection window
    session.disconnectTimer = setTimeout(async () => {
      // Double-check before deleting: make sure WebSocket is still disconnected
      const checkSession = this.sessions.get(userId);
      if (checkSession && (!checkSession.ws || checkSession.ws.readyState !== WebSocket.OPEN)) {
        console.log(`Reconnection window expired for user ${userId}, terminating session`);
        await this.stopSession(userId);
      } else {
        console.log(`Reconnection window expired for user ${userId}, but connection restored - not terminating`);
      }
    }, this.RECONNECTION_WINDOW);
  }

  /**
   * Stop a session
   * @param {string} userId - User ID
   */
  async stopSession(userId) {
    const session = this.sessions.get(userId);
    if (!session) return;

    // Final safety check: if WebSocket is connected, don't stop session
    // This prevents accidental deletion when connection is restored
    if (session.ws && session.ws.readyState === WebSocket.OPEN) {
      console.log(`Session stop cancelled for user ${userId} - WebSocket is connected`);
      // Clear the timer since we're keeping the session
      if (session.disconnectTimer) {
        clearTimeout(session.disconnectTimer);
        session.disconnectTimer = null;
      }
      return;
    }

    // Close WebSocket if open
    if (session.ws && session.ws.readyState !== WebSocket.CLOSED) {
      try {
        // Remove listeners to prevent recursive calls
        session.ws.removeAllListeners('close');
        session.ws.removeAllListeners('error');
        session.ws.close(1000, 'Session stopped');
      } catch (err) {
        console.error('Error closing WebSocket:', err);
      }
    }

    // Clear disconnect timer
    if (session.disconnectTimer) {
      clearTimeout(session.disconnectTimer);
      session.disconnectTimer = null;
    }

    // Stop file watcher if active
    if (session.fileWatcher) {
      try {
        session.fileWatcher.close();
      } catch (err) {
        console.error('Error stopping file watcher:', err);
      }
    }

    // Delete Kubernetes resources if they exist
    if (session.k8sResources && session.k8sResources.deploymentName) {
      try {
        // Import kubernetesService dynamically to avoid circular dependencies
        const { kubernetesService } = await import('./kubernetesService.js');
        await kubernetesService.deleteDeployment(session.chatId);
        console.log(`Deleted Kubernetes resources for chatId ${session.chatId}`);
      } catch (err) {
        console.error(`Error deleting Kubernetes resources for user ${userId}:`, err);
        // Don't throw - continue with session cleanup
      }
    }

    // Delete local project directory after 30-second buffer period
    // Only delete if WebSocket is truly disconnected (not just closing)
    if (session.projectPath && (!session.ws || session.ws.readyState === WebSocket.CLOSED)) {
      try {
        const absProjectPath = this.getAbsoluteProjectPath(session.projectPath);
        if (fs.existsSync(absProjectPath)) {
          deleteDirectorySync(absProjectPath);
          console.log(`Deleted local project directory: ${absProjectPath}`);
        }
      } catch (err) {
        console.error(`Error deleting local project directory for user ${userId}:`, err);
        // Don't throw - continue with session cleanup
      }
    }

    // Remove from maps
    this.sessions.delete(userId);
    this.chatToUser.delete(session.chatId);

    console.log(`Session stopped for user ${userId}`);
  }

  /**
   * Get absolute path for a project relative path
   * @param {string} projectPath - Relative project path
   * @returns {string} Absolute project path
   */
  getAbsoluteProjectPath(projectPath) {
    const workspaceRoot = config.workspaceRoot || process.cwd();
    return path.isAbsolute(projectPath)
      ? projectPath
      : path.join(workspaceRoot, projectPath);
  }

  /**
   * Get session for a user
   * @param {string} userId - User ID
   * @returns {Object|null} Session object or null
   */
  getSession(userId) {
    return this.sessions.get(userId) || null;
  }

  /**
   * Get session by chatId
   * @param {string} chatId - Chat ID
   * @returns {Object|null} Session object or null
   */
  getSessionByChatId(chatId) {
    const userId = this.chatToUser.get(chatId);
    if (!userId) return null;
    return this.sessions.get(userId) || null;
  }

  /**
   * Set file watcher for a session
   * @param {string} userId - User ID
   * @param {Object} fileWatcher - File watcher instance
   */
  setFileWatcher(userId, fileWatcher) {
    const session = this.sessions.get(userId);
    if (!session) {
      throw new Error(`Session not found for user ${userId}`);
    }

    // Stop existing watcher if any
    if (session.fileWatcher) {
      try {
        session.fileWatcher.close();
      } catch (err) {
        console.error('Error stopping existing file watcher:', err);
      }
    }

    session.fileWatcher = fileWatcher;
  }

  /**
   * Send message to user's WebSocket if connected
   * @param {string} userId - User ID
   * @param {Object} message - Message object
   * @returns {boolean} True if sent, false if not connected
   */
  sendToUser(userId, message) {
    const session = this.sessions.get(userId);
    if (!session || !session.ws || session.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    try {
      session.ws.send(JSON.stringify(message));
      return true;
    } catch (err) {
      console.error(`Error sending message to user ${userId}:`, err);
      return false;
    }
  }

  /**
   * Send message to chat's WebSocket if connected
   * @param {string} chatId - Chat ID
   * @param {Object} message - Message object
   * @returns {boolean} True if sent, false if not connected
   */
  sendToChat(chatId, message) {
    const session = this.getSessionByChatId(chatId);
    if (!session) return false;
    return this.sendToUser(session.userId, message);
  }

  /**
   * Check if user has an active WebSocket connection
   * @param {string} userId - User ID
   * @returns {boolean}
   */
  isConnected(userId) {
    const session = this.sessions.get(userId);
    return session && session.ws && session.ws.readyState === WebSocket.OPEN;
  }

  /**
   * Set Kubernetes resources for a session
   * @param {string} userId - User ID
   * @param {Object} k8sResources - Kubernetes resource names
   */
  setK8sResources(userId, k8sResources) {
    const session = this.sessions.get(userId);
    if (!session) {
      throw new Error(`Session not found for user ${userId}`);
    }
    session.k8sResources = k8sResources;
  }

  /**
   * Get all active sessions (for debugging)
   * @returns {Array} Array of session info
   */
  getAllSessions() {
    return Array.from(this.sessions.entries()).map(([userId, session]) => ({
      userId,
      chatId: session.chatId,
      connected: this.isConnected(userId),
      projectPath: session.projectPath,
      k8sResources: session.k8sResources,
    }));
  }
}

// Singleton instance
export const sessionManager = new SessionManager();

