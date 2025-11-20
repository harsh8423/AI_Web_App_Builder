import { config } from '../config.js';

/**
 * Orchestrator Client
 * HTTP client for communicating with orchestrator service
 */
export class OrchestratorClient {
  static get baseUrl() {
    return config.orchestratorUrl;
  }

  /**
   * Start a session for a user/chat
   * @param {string} userId - User ID
   * @param {string} chatId - Chat ID
   * @param {string} projectPath - Project relative path (optional)
   * @param {string} token - JWT token for authentication
   * @returns {Promise<Object>} Session info
   */
  static async startSession(userId, chatId, projectPath = null, token = null) {
    const response = await fetch(`${this.baseUrl}/api/session/start`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token && { 'Authorization': `Bearer ${token}` }),
      },
      body: JSON.stringify({ userId, chatId, projectPath, token }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Failed to start session' }));
      throw new Error(error.error || 'Failed to start session');
    }

    return response.json();
  }

  /**
   * Stop a session for a user
   * @param {string} userId - User ID
   * @returns {Promise<Object>}
   */
  static async stopSession(userId) {
    const response = await fetch(`${this.baseUrl}/api/session/stop`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ userId }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Failed to stop session' }));
      throw new Error(error.error || 'Failed to stop session');
    }

    return response.json();
  }

  /**
   * Write files to a project
   * @param {string} chatId - Chat ID
   * @param {Array} files - Array of { path, content } objects
   * @param {boolean} createProject - Whether to create new project
   * @returns {Promise<Object>} Write result
   */
  static async writeFiles(chatId, files, createProject = false) {
    const response = await fetch(`${this.baseUrl}/api/files/write`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ chatId, files, createProject }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Failed to write files' }));
      throw new Error(error.error || 'Failed to write files');
    }

    return response.json();
  }

  /**
   * Edit/update files in existing project
   * @param {string} chatId - Chat ID
   * @param {Array} files - Array of { path, content } objects
   * @returns {Promise<Object>} Edit result
   */
  static async editFiles(chatId, files) {
    const response = await fetch(`${this.baseUrl}/api/files/edit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ chatId, files }),
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: 'Failed to edit files' }));
      throw new Error(error.error || 'Failed to edit files');
    }

    return response.json();
  }
}

