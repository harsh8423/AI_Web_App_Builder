import express from 'express';
import { kubernetesService } from '../services/kubernetesService.js';
import { sessionManager } from '../services/sessionManager.js';
import { sendContainerStatus } from '../websocket/handler.js';
import { authMiddleware } from '../middleware/auth.js';

export function createDockerRouter() {
  const router = express.Router();
  
  // All routes require authentication
  // Note: Routes are kept as /api/docker/* for backward compatibility
  router.use(authMiddleware);

  router.post('/api/docker/run/:chatId', async (req, res) => {
    try {
      const { chatId } = req.params;
      
      // Get session to find project path
      const session = sessionManager.getSessionByChatId(chatId);
      if (!session || !session.projectPath) {
        return res.status(400).json({ error: 'Session not found or project not built yet' });
      }

      // Check if Kubernetes deployment already exists
      const deploymentStatus = await kubernetesService.getDeploymentStatus(chatId);
      
      if (deploymentStatus.status === 'running') {
        sendContainerStatus(chatId, {
          containerId: deploymentStatus.deploymentName,
          port: null, // Kubernetes uses ingress, no direct port
          status: 'running',
        });

        return res.json({
          success: true,
          containerId: deploymentStatus.deploymentName,
          port: null,
          status: 'running',
          url: deploymentStatus.url,
        });
      }

      // Update status to building
      sendContainerStatus(chatId, { status: 'building' });

      // Create Kubernetes resources
      const result = await kubernetesService.createAndRun(chatId, session.projectPath);

      // Store Kubernetes resources in session
      sessionManager.setK8sResources(session.userId, {
        deploymentName: result.deploymentName,
        serviceName: result.serviceName,
        ingressName: result.ingressName,
      });

      sendContainerStatus(chatId, {
        containerId: result.deploymentName,
        port: null,
        status: 'running',
      });

      res.json({
        success: true,
        containerId: result.deploymentName,
        port: null,
        status: 'running',
        url: result.url,
      });
    } catch (err) {
      console.error('Kubernetes run error:', err);
      sendContainerStatus(req.params.chatId, { status: 'stopped' });
      res.status(500).json({ error: err.message || 'Failed to create deployment' });
    }
  });

  router.post('/api/docker/stop/:chatId', async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const session = sessionManager.getSessionByChatId(chatId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      const deploymentStatus = await kubernetesService.getDeploymentStatus(chatId);
      
      if (deploymentStatus.status === 'not-found') {
        return res.status(400).json({ error: 'Deployment not found' });
      }

      // Scale deployment to 0 replicas (stop)
      await kubernetesService.scaleDeploymentToZero(chatId);
      sendContainerStatus(chatId, { status: 'stopped' });

      res.json({ success: true, status: 'stopped' });
    } catch (err) {
      console.error('Kubernetes stop error:', err);
      sendContainerStatus(req.params.chatId, { status: 'stopped' });
      res.status(500).json({ error: err.message || 'Failed to stop deployment' });
    }
  });

  router.post('/api/docker/remove/:chatId', async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const session = sessionManager.getSessionByChatId(chatId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      const deploymentStatus = await kubernetesService.getDeploymentStatus(chatId);

      if (deploymentStatus.status === 'not-found') {
        return res.json({ success: true, status: 'removed' });
      }

      await kubernetesService.deleteDeployment(chatId);
      
      sendContainerStatus(chatId, { status: 'removed' });

      res.json({ success: true, status: 'removed' });
    } catch (err) {
      console.error('Kubernetes remove error:', err);
      res.status(500).json({ error: err.message || 'Failed to remove deployment' });
    }
  });

  router.get('/api/docker/status/:chatId', async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const session = sessionManager.getSessionByChatId(chatId);
      if (!session) {
        return res.json({
          status: 'removed',
          containerId: null,
          port: null,
          url: null,
        });
      }

      const deploymentStatus = await kubernetesService.getDeploymentStatus(chatId);

      if (deploymentStatus.status === 'not-found') {
        return res.json({
          status: 'removed',
          containerId: null,
          port: null,
          url: null,
        });
      }

      res.json({
        status: deploymentStatus.status,
        containerId: deploymentStatus.deploymentName,
        port: null, // Kubernetes uses ingress, no direct port
        url: deploymentStatus.url,
      });
    } catch (err) {
      console.error('Kubernetes status error:', err);
      res.status(500).json({ error: err.message || 'Failed to get status' });
    }
  });

  router.post('/api/docker/start/:chatId', async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const session = sessionManager.getSessionByChatId(chatId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      const deploymentStatus = await kubernetesService.getDeploymentStatus(chatId);

      if (deploymentStatus.status === 'not-found') {
        return res.status(400).json({ error: 'Deployment not found. Use Run App to create one.' });
      }

      if (deploymentStatus.status === 'running') {
        return res.json({
          success: true,
          containerId: deploymentStatus.deploymentName,
          port: null,
          status: 'running',
          url: deploymentStatus.url,
        });
      }

      // Scale deployment to 1 replica (start)
      await kubernetesService.scaleDeploymentToOne(chatId);
      
      const updatedStatus = await kubernetesService.getDeploymentStatus(chatId);
      sendContainerStatus(chatId, { status: 'running' });

      res.json({
        success: true,
        containerId: updatedStatus.deploymentName,
        port: null,
        status: updatedStatus.status,
        url: updatedStatus.url,
      });
    } catch (err) {
      console.error('Kubernetes start error:', err);
      res.status(500).json({ error: err.message || 'Failed to start deployment' });
    }
  });

  return router;
}

