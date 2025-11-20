import { WebSocketServer, WebSocket } from 'ws';
import jwt from 'jsonwebtoken';
import path from 'path';
import fs from 'fs';
import { config } from '../config.js';
import { sessionManager } from '../services/sessionManager.js';
import { FileWatcher } from '../services/fileWatcher.js';
import { CodeDisplayService } from '../services/codeDisplayService.js';
import { s3Service } from '../services/s3Service.js';

/**
 * WebSocket Handler
 * Handles WebSocket connections, authentication, and message streaming
 */
export function setupWebSocket(server) {
  const wss = new WebSocketServer({ 
    server,
    path: '/ws',
  });

  wss.on('connection', (ws, req) => {
    // Extract query parameters
    const url = new URL(req.url, `http://${req.headers.host}`);
    const userId = url.searchParams.get('userId');
    const chatId = url.searchParams.get('chatId');
    const token = url.searchParams.get('token');

    // Authenticate connection
    if (!token || !userId || !chatId) {
      console.error(`WebSocket auth missing params: token=${!!token}, userId=${!!userId}, chatId=${!!chatId}`);
      ws.close(1008, 'Missing authentication parameters');
      return;
    }

    try {
      // Decode token from URL (it's URL encoded)
      const decodedToken = decodeURIComponent(token);
      
      // Verify JWT token
      const decoded = jwt.verify(decodedToken, config.jwtSecret);
      
      // Verify userId matches token
      if (decoded.userId !== userId) {
        console.error(`User ID mismatch: token userId=${decoded.userId}, param userId=${userId}`);
        ws.close(1008, 'User ID mismatch');
        return;
      }

      // Get or create session
      let session = sessionManager.getSession(userId);
      
      if (!session) {
        // Session doesn't exist, reject connection
        // Session should be started via HTTP API first
        ws.close(1008, 'Session not started. Call /api/session/start first');
        return;
      }

      // Verify chatId matches session
      if (session.chatId !== chatId) {
        ws.close(1008, 'Chat ID mismatch');
        return;
      }

      // Set WebSocket connection (this clears any disconnect timers)
      sessionManager.setWebSocket(userId, ws);

      // Verify WebSocket is still the active one after setting it
      // (race condition protection)
      const currentSession = sessionManager.getSession(userId);
      if (!currentSession || currentSession.ws !== ws) {
        console.log(`WebSocket connection replaced for user ${userId}, aborting setup`);
        return;
      }

      // Handle project restoration from S3 if needed
      if (session.projectPath) {
        // Run restoration asynchronously but don't block
        handleProjectRestoration(userId, chatId, session.projectPath, ws).catch(err => {
          console.error(`Error in project restoration for user ${userId}:`, err);
          // Still send connection confirmation even if restoration fails
          const finalSession = sessionManager.getSession(userId);
          if (finalSession && finalSession.ws === ws) {
            ws.send(JSON.stringify({
              type: 'connected',
              userId,
              chatId,
              projectPath: session.projectPath,
            }));
          }
        });
      } else {
        // Send initial connection confirmation
        ws.send(JSON.stringify({
          type: 'connected',
          userId,
          chatId,
          projectPath: session.projectPath,
        }));
      }

      // Handle incoming messages
      ws.on('message', async (data) => {
        try {
          const message = JSON.parse(data.toString());
          await handleWebSocketMessage(userId, chatId, message);
        } catch (err) {
          console.error('Error parsing WebSocket message:', err);
          ws.send(JSON.stringify({
            type: 'error',
            message: 'Invalid message format',
          }));
        }
      });

      console.log(`WebSocket connected: user=${userId}, chat=${chatId}`);
    } catch (err) {
      console.error('WebSocket authentication error:', err);
      ws.close(1008, 'Authentication failed');
    }
  });

  console.log('WebSocket server ready on /ws');
}

/**
 * Handle project restoration from S3 on WebSocket connection
 * @param {string} userId - User ID
 * @param {string} chatId - Chat ID
 * @param {string} projectPath - Project relative path
 * @param {WebSocket} ws - WebSocket connection
 */
async function handleProjectRestoration(userId, chatId, projectPath, ws) {
  try {
    // Verify WebSocket is still active before starting restoration
    const session = sessionManager.getSession(userId);
    if (!session || session.ws !== ws) {
      console.log(`WebSocket no longer active for user ${userId}, skipping restoration`);
      return;
    }

    // Get absolute project path
    const absProjectPath = sessionManager.getAbsoluteProjectPath(projectPath);
    
    // Check if local directory exists
    if (!fs.existsSync(absProjectPath) && config.s3Enabled) {
      // Directory doesn't exist, download from S3
      console.log(`Project directory not found locally for ${chatId}, attempting to download from S3...`);
      
      // Verify WebSocket is still connected before sending
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({
          type: 'project-restoring',
          message: 'Restoring project from S3...',
        }));
      }

      try {
        // Download entire project from S3
        await s3Service.downloadProject(chatId, absProjectPath);
        console.log(`Project ${chatId} restored from S3 to ${absProjectPath}`);
      } catch (error) {
        console.error(`Error downloading project ${chatId} from S3:`, error);
        // Verify WebSocket is still connected before sending error
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({
            type: 'project-restore-error',
            message: 'Failed to restore project from S3. Continuing with local files.',
          }));
        }
      }
    }

    // Final check: verify session is still active before setting up watcher
    const finalSession = sessionManager.getSession(userId);
    if (!finalSession || finalSession.ws !== ws) {
      console.log(`Session changed during restoration for user ${userId}, skipping file watcher setup`);
      return;
    }

    // Set up file watcher (directory should exist now, either from S3 or locally)
    if (fs.existsSync(absProjectPath)) {
      setupFileWatcher(userId, projectPath);
    }

    // Send initial connection confirmation (only if still connected)
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'connected',
        userId,
        chatId,
        projectPath: finalSession.projectPath || projectPath,
      }));
    }
  } catch (err) {
    console.error(`Error handling project restoration for user ${userId}:`, err);
    // Still send connection confirmation even if restoration fails (only if still connected)
    const session = sessionManager.getSession(userId);
    if (session && session.ws === ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({
        type: 'connected',
        userId,
        chatId,
        projectPath: session.projectPath || projectPath,
      }));
    }
  }
}

/**
 * Set up file watcher for a session
 * @param {string} userId - User ID
 * @param {string} projectPath - Project relative path
 */
function setupFileWatcher(userId, projectPath) {
  try {
    const fileWatcher = new FileWatcher(
      projectPath,
      // onStructureChange callback - only stream structure changes
      (structure) => {
        sessionManager.sendToUser(userId, {
          type: 'structure-change',
          structure,
        });
      }
    );

    fileWatcher.start();
    sessionManager.setFileWatcher(userId, fileWatcher);
  } catch (err) {
    console.error(`Error setting up file watcher for user ${userId}:`, err);
  }
}

/**
 * Handle incoming WebSocket messages
 * @param {string} userId - User ID
 * @param {string} chatId - Chat ID
 * @param {Object} message - Parsed message
 */
async function handleWebSocketMessage(userId, chatId, message) {
  switch (message.type) {
    case 'ping':
      // Respond to ping with pong
      sessionManager.sendToUser(userId, {
        type: 'pong',
      });
      break;

    case 'get-file':
      // User requests a specific file
      try {
        const session = sessionManager.getSession(userId);
        if (!session || !session.projectPath) {
          sessionManager.sendToUser(userId, {
            type: 'file-error',
            filePath: message.filePath,
            error: 'Project not found',
          });
          return;
        }

        const fileData = CodeDisplayService.getFileContent(session.projectPath, message.filePath);
        sessionManager.sendToUser(userId, {
          type: 'file-content',
          filePath: message.filePath,
          content: fileData.content,
          extension: fileData.extension,
        });
      } catch (err) {
        console.error(`Error getting file for user ${userId}:`, err);
        sessionManager.sendToUser(userId, {
          type: 'file-error',
          filePath: message.filePath,
          error: err.message || 'Failed to read file',
        });
      }
      break;

    default:
      console.log(`Unknown message type from user ${userId}:`, message.type);
  }
}

/**
 * Send container status update to user
 * @param {string} chatId - Chat ID
 * @param {Object} status - Container status
 */
export function sendContainerStatus(chatId, status) {
  sessionManager.sendToChat(chatId, {
    type: 'container-status',
    status,
  });
}

