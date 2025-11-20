import express from 'express';
import path from 'path';
import { config } from '../config.js';
import { listClientInitFiles } from '../utils/boilerplate.js';
import { generatePlan } from '../services/planService.js';
import { generateCodeFromPlan } from '../services/codeService.js';
import { authMiddleware } from '../middleware/auth.js';
import { createChat, addMessageToChat, getUserChats, getChatById, updateChatProject } from '../services/chatService.js';
import { OrchestratorClient } from '../services/orchestratorClient.js';

export function createRouter() {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  router.get('/api/chats', authMiddleware, async (req, res) => {
    try {
      const chats = await getUserChats(req.userId);
      res.json({ chats });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to fetch chats' });
    }
  });

  router.get('/api/chat/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      res.json({ chat });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to fetch chat' });
    }
  });

  router.post('/api/chat/:chatId/message', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      const { role, content } = req.body || {};
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }
      if (!role || !content) return res.status(400).json({ error: 'Missing role or content' });
      await addMessageToChat(chatId, role, content);
      res.json({ success: true });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to add message' });
    }
  });

  // Explicit planner endpoint
  router.post('/api/plan', authMiddleware, async (req, res) => {
    try {
      const { prompt, chatId } = req.body || {};
      if (!prompt || typeof prompt !== 'string') {
        return res.status(400).json({ error: 'Missing prompt' });
      }
      const clientInitDir = path.join(process.cwd(), 'client_init');
      const clientInitFiles = listClientInitFiles(clientInitDir);
      const { ok, plan, raw, error } = await generatePlan(prompt, clientInitFiles);
      if (!ok) return res.json({ result: raw, error });

      // Store assistant message in chat
      if (chatId) {
        await addMessageToChat(chatId, 'assistant', JSON.stringify(plan));
      }

      return res.json({ result: JSON.stringify(plan), chatId });
    } catch (e) {
      console.error(e);
      return res.status(500).json({ error: 'Failed to generate plan' });
    }
  });

  // Code generation endpoint: accepts { plan } where plan is the planner JSON array
  router.post('/api/codegen', authMiddleware, async (req, res) => {
    try {
      const { plan, chatId } = req.body || {};
      if (!plan) return res.status(400).json({ error: 'Missing plan' });

      let planArray = plan;
      if (typeof plan === 'string') {
        try { planArray = JSON.parse(plan); } catch {}
      }
      if (!Array.isArray(planArray)) return res.status(400).json({ error: 'Plan must be an array' });

      const clientInitDir = path.join(process.cwd(), 'client_init');
      const clientInitFiles = listClientInitFiles(clientInitDir);
      const { ok, files, raw, error } = await generateCodeFromPlan(planArray, clientInitFiles);
      if (!ok) return res.json({ result: raw, error });

      // Write files to orchestrator (creates new project if needed)
      let buildInfo = null;
      try {
        const chat = chatId ? await getChatById(chatId) : null;
        const createProject = !chat || !chat.projectRelativePath;
        
        buildInfo = await OrchestratorClient.writeFiles(chatId, files, createProject);
      } catch (buildErr) {
        console.error(buildErr);
        // Still return files but flag build error
        return res.json({ result: JSON.stringify(files), build_error: String(buildErr?.message || buildErr) });
      }

      // Update chat with project info and add codegen message
      if (chatId) {
        const planStr = JSON.stringify(planArray).substring(0, 200);
        const webAppName = planStr.match(/webAppName|app name|title|name["']?\s*:\s*["']([^"']+)/i)?.[1] || 'Untitled App';
        await updateChatProject(chatId, buildInfo.projectDirName || `client-${chatId}`, buildInfo.projectPath, webAppName);
        await addMessageToChat(chatId, 'assistant', `Code generated successfully! Files created in ${buildInfo.projectDirName || 'project'}`);
      }

      return res.json({
        result: JSON.stringify(files),
        build: {
          projectDirName: buildInfo.projectDirName || `client-${chatId}`,
          relativePath: buildInfo.projectPath,
          writtenCount: buildInfo.written?.length || files.length,
        },
        chatId,
      });
    } catch (e) {
      console.error(e);
      return res.status(500).json({ error: 'Failed to generate code' });
    }
  });

  router.post('/api/chat/create', authMiddleware, async (req, res) => {
    try {
      const { prompt } = req.body || {};
      if (!prompt || typeof prompt !== 'string') {
        return res.status(400).json({ error: 'Missing prompt' });
      }
      const chat = await createChat(req.userId, prompt);
      res.json({ chatId: chat.chatId, chat });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to create chat' });
    }
  });

  return router;
}

