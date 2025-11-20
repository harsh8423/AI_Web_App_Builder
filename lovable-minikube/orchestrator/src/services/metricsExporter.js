import { sessionManager } from './sessionManager.js';

/**
 * Metrics Exporter Service
 * Exports custom metrics for Kubernetes HPA
 * 
 * Note: Current implementation uses CPU/memory metrics for auto-scaling.
 * This service can be extended for future custom metrics if needed.
 */
class MetricsExporter {
  constructor() {
    this.metrics = {
      activeSessions: 0,
      activeChats: 0,
    };
  }

  /**
   * Get current active session count
   * @returns {number} Number of active sessions
   */
  getActiveSessions() {
    const sessions = sessionManager.getAllSessions();
    return sessions.filter(s => s.connected).length;
  }

  /**
   * Get current active chat count
   * @returns {number} Number of active chats
   */
  getActiveChats() {
    const sessions = sessionManager.getAllSessions();
    return sessions.length;
  }

  /**
   * Update metrics (can be called periodically)
   */
  updateMetrics() {
    this.metrics.activeSessions = this.getActiveSessions();
    this.metrics.activeChats = this.getActiveChats();
  }

  /**
   * Get all metrics
   * @returns {Object} Metrics object
   */
  getMetrics() {
    this.updateMetrics();
    return {
      ...this.metrics,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Get metrics for a specific chatId
   * @param {string} chatId - Chat ID
   * @returns {Object} Metrics for chatId
   */
  getChatMetrics(chatId) {
    const session = sessionManager.getSessionByChatId(chatId);
    return {
      active: session && session.ws && session.ws.readyState === 1, // WebSocket.OPEN
      hasK8sResources: session && session.k8sResources && session.k8sResources.deploymentName !== null,
    };
  }
}

// Singleton instance
export const metricsExporter = new MetricsExporter();



