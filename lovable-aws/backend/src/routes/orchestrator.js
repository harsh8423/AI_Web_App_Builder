import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { OrchestratorClient } from '../services/orchestratorClient.js';
import { getChatById } from '../services/chatService.js';

export function createOrchestratorRouter() {
  const router = express.Router();

  /**
   * POST /api/orchestrator/session/start
   * Start a session in orchestrator for the current user/chat
   */
  router.post('/api/orchestrator/session/start/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      
      // Verify chat ownership
      const chat = await getChatById(chatId);
      if (!chat) {
        return res.status(404).json({ error: 'Chat not found' });
      }
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      // Get token for WebSocket authentication
      const token = req.headers.authorization?.replace('Bearer ', '') || req.cookies?.token;

      // Start session in orchestrator
      const sessionInfo = await OrchestratorClient.startSession(
        req.userId.toString(),
        chatId,
        chat.projectRelativePath || null,
        token
      );

      res.json(sessionInfo);
    } catch (err) {
      console.error('Session start error:', err);
      res.status(500).json({ error: err.message || 'Failed to start session' });
    }
  });

  /**
   * POST /api/orchestrator/session/stop
   * Stop a session in orchestrator for the current user
   */
  router.post('/api/orchestrator/session/stop', authMiddleware, async (req, res) => {
    try {
      await OrchestratorClient.stopSession(req.userId.toString());
      res.json({ success: true });
    } catch (err) {
      console.error('Session stop error:', err);
      res.status(500).json({ error: err.message || 'Failed to stop session' });
    }
  });

  return router;
}

