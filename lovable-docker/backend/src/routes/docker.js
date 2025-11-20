import express from 'express';
import path from 'path';
import { authMiddleware } from '../middleware/auth.js';
import { DockerService } from '../services/dockerService.js';
import { getChatById, updateChatContainerInfo } from '../services/chatService.js';

export function createDockerRouter() {
  const router = express.Router();

  router.post('/api/docker/run/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      
      // Verify chat ownership
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.projectRelativePath) {
        return res.status(400).json({ error: 'Project not built yet' });
      }

      // Check if container exists and its status
      if (chat.containerId) {
        const containerStatus = await DockerService.getContainerStatus(chat.containerId);
        
        // If already running, return existing info
        if (containerStatus.running) {
          return res.json({
            success: true,
            containerId: chat.containerId,
            port: chat.containerPort,
            status: 'running',
            url: `http://localhost:${chat.containerPort}`,
          });
        }
        
        // If container exists but is stopped, start it
        if (containerStatus.status === 'exited' && chat.containerPort) {
          await updateChatContainerInfo(chatId, {
            containerStatus: 'running',
          });
          
          const result = await DockerService.startExistingContainer(chat.containerId, chat.containerPort);
          
          return res.json({
            success: true,
            containerId: result.containerId,
            port: result.port,
            status: 'running',
            url: `http://localhost:${result.port}`,
          });
        }
      }

      const workspaceRoot = process.cwd();
      const projectPath = chat.projectRelativePath;

      // Update status to building (while installing dependencies)
      await updateChatContainerInfo(chatId, {
        containerStatus: 'building',
      });

      // Create and run container (dev mode)
      const result = await DockerService.createAndRun(projectPath, chatId);

      // Update chat with container info
      await updateChatContainerInfo(chatId, {
        containerId: result.containerId,
        containerPort: result.port,
        containerStatus: 'running',
        imageTag: result.imageTag,
      });

      res.json({
        success: true,
        containerId: result.containerId,
        port: result.port,
        status: 'running',
        url: `http://localhost:${result.port}`,
      });
    } catch (err) {
      console.error('Docker run error:', err);
      await updateChatContainerInfo(req.params.chatId, {
        containerStatus: 'stopped',
      }).catch(() => {});
      res.status(500).json({ error: err.message || 'Failed to run container' });
    }
  });

  router.post('/api/docker/stop/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.containerId) {
        return res.status(400).json({ error: 'Container not found' });
      }

      await DockerService.stopContainer(chat.containerId);
      
      await updateChatContainerInfo(chatId, {
        containerStatus: 'stopped',
      });

      res.json({ success: true, status: 'stopped' });
    } catch (err) {
      console.error('Docker stop error:', err);
      res.status(500).json({ error: err.message || 'Failed to stop container' });
    }
  });

  router.post('/api/docker/remove/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.containerId) {
        return res.json({ success: true, status: 'removed' });
      }

      await DockerService.removeContainer(chat.containerId);
      
      await updateChatContainerInfo(chatId, {
        containerId: null,
        containerPort: null,
        containerStatus: 'removed',
      });

      res.json({ success: true, status: 'removed' });
    } catch (err) {
      console.error('Docker remove error:', err);
      res.status(500).json({ error: err.message || 'Failed to remove container' });
    }
  });

  router.get('/api/docker/status/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.containerId) {
        return res.json({
          status: 'removed',
          containerId: null,
          port: null,
          url: null,
        });
      }

      const containerStatus = await DockerService.getContainerStatus(chat.containerId);
      
      const status = containerStatus.running ? 'running' : 
                     containerStatus.status === 'exited' ? 'stopped' : 
                     chat.containerStatus;

      // Update chat if status changed
      if (status !== chat.containerStatus) {
        await updateChatContainerInfo(chatId, {
          containerStatus: status,
        });
      }

      res.json({
        status,
        containerId: chat.containerId,
        port: chat.containerPort,
        url: chat.containerPort ? `http://localhost:${chat.containerPort}` : null,
      });
    } catch (err) {
      console.error('Docker status error:', err);
      res.status(500).json({ error: err.message || 'Failed to get status' });
    }
  });

  router.post('/api/docker/start/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.containerId) {
        return res.status(400).json({ error: 'Container not found. Use Run App to create one.' });
      }

      const containerStatus = await DockerService.getContainerStatus(chat.containerId);
      
      if (containerStatus.running) {
        return res.json({
          success: true,
          containerId: chat.containerId,
          port: chat.containerPort,
          status: 'running',
          url: `http://localhost:${chat.containerPort}`,
        });
      }

      if (containerStatus.status !== 'exited') {
        return res.status(400).json({ error: 'Container is not in a stopped state' });
      }

      const result = await DockerService.startExistingContainer(chat.containerId, chat.containerPort);
      
      await updateChatContainerInfo(chatId, {
        containerStatus: 'running',
      });

      res.json({
        success: true,
        containerId: result.containerId,
        port: result.port,
        status: 'running',
        url: `http://localhost:${result.port}`,
      });
    } catch (err) {
      console.error('Docker start error:', err);
      res.status(500).json({ error: err.message || 'Failed to start container' });
    }
  });

  router.post('/api/docker/restart/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.containerId) {
        return res.status(400).json({ error: 'Container not found' });
      }

      // Restart container (dev mode will auto-reload changes)
      await DockerService.restartContainer(chat.containerId);
      
      await updateChatContainerInfo(chatId, {
        containerStatus: 'running',
      });

      res.json({
        success: true,
        containerId: chat.containerId,
        port: chat.containerPort,
        status: 'running',
        url: `http://localhost:${chat.containerPort}`,
        message: 'Container rebuilt and restarted',
      });
    } catch (err) {
      console.error('Docker restart error:', err);
      await updateChatContainerInfo(req.params.chatId, {
        containerStatus: 'stopped',
      }).catch(() => {});
      res.status(500).json({ error: err.message || 'Failed to restart container' });
    }
  });

  return router;
}

