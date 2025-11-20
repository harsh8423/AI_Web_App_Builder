import express from 'express';
import { sessionManager } from '../services/sessionManager.js';

export function createSessionRouter() {
  const router = express.Router();

  /**
   * POST /api/session/start
   * Start a session for a user/chat
   * Called by backend when user enters chat page
   */
  router.post('/api/session/start', async (req, res) => {
    try {
      const { userId, chatId, projectPath } = req.body;

      if (!userId || !chatId) {
        return res.status(400).json({ error: 'Missing userId or chatId' });
      }

      // Start session
      const session = sessionManager.startSession(userId, chatId, projectPath || null);
      
      res.json({
        success: true,
        userId,
        chatId,
        projectPath: session.projectPath,
        wsUrl: `/ws?userId=${encodeURIComponent(userId)}&chatId=${encodeURIComponent(chatId)}`,
      });
    } catch (err) {
      console.error('Session start error:', err);
      res.status(500).json({ error: err.message || 'Failed to start session' });
    }
  });

  /**
   * POST /api/session/stop
   * Stop a session for a user
   * Called by backend when user leaves chat page
   */
  router.post('/api/session/stop', async (req, res) => {
    try {
      const { userId } = req.body;

      if (!userId) {
        return res.status(400).json({ error: 'Missing userId' });
      }

      sessionManager.stopSession(userId);

      res.json({ success: true });
    } catch (err) {
      console.error('Session stop error:', err);
      res.status(500).json({ error: err.message || 'Failed to stop session' });
    }
  });

  return router;
}

