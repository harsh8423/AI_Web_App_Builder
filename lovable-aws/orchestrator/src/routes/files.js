import express from 'express';
import { updateProjectFiles, buildProjectFromCode } from '../services/projectBuilder.js';
import { sessionManager } from '../services/sessionManager.js';
import { CodeDisplayService } from '../services/codeDisplayService.js';
import { kubernetesService } from '../services/kubernetesService.js';

export function createFilesRouter() {
  const router = express.Router();

  /**
   * POST /api/files/write
   * Write files to a project (initial creation or updates)
   * Called by backend after AI generates code
   */
  router.post('/api/files/write', async (req, res) => {
    try {
      const { chatId, files, createProject } = req.body;

      if (!chatId || !Array.isArray(files)) {
        return res.status(400).json({ error: 'Missing chatId or files array' });
      }

      // Get session to find project path
      const session = sessionManager.getSessionByChatId(chatId);

      let projectPath;
      let writeResult;

      if (createProject || !session || !session.projectPath) {
        // Create new project
        const buildInfo = buildProjectFromCode(files, chatId);
        projectPath = buildInfo.relativePath;

        // Update session if exists
        if (session) {
          session.projectPath = projectPath;
        }

        writeResult = {
          written: buildInfo.written,
          projectPath: buildInfo.relativePath,
          projectDirName: buildInfo.projectDirName,
        };
      } else {
        // Update existing project
        const updateInfo = updateProjectFiles(session.projectPath, files, chatId);
        writeResult = {
          written: updateInfo.written,
          projectPath: updateInfo.relativePath,
        };
      }

      // Sync files to Kubernetes pods if deployment exists
      if (session && session.k8sResources && session.k8sResources.deploymentName) {
        try {
          await kubernetesService.updateFilesInPod(chatId, files);
          console.log(`Synced ${files.length} files to Kubernetes pods for chatId ${chatId}`);
        } catch (err) {
          console.error(`Error syncing files to Kubernetes pods for chatId ${chatId}:`, err);
          // Don't fail the request if sync fails - files are already updated locally
        }
      }

      // Notify WebSocket clients about file changes
      if (session) {
        // Send individual file changes
        for (const file of files) {
          sessionManager.sendToChat(chatId, {
            type: 'file-change',
            filePath: file.path,
            content: file.content,
          });
        }

        // Send structure update
        try {
          const structure = CodeDisplayService.getDirectoryStructure(writeResult.projectPath);
          sessionManager.sendToChat(chatId, {
            type: 'structure-change',
            structure,
          });
        } catch (err) {
          console.error('Error getting structure after file write:', err);
        }
      }

      res.json({
        success: true,
        ...writeResult,
      });
    } catch (err) {
      console.error('File write error:', err);
      res.status(500).json({ error: err.message || 'Failed to write files' });
    }
  });

  /**
   * POST /api/files/edit
   * Update files in existing project
   * Called by backend after AI edits code
   */
  router.post('/api/files/edit', async (req, res) => {
    try {
      const { chatId, files } = req.body;

      if (!chatId || !Array.isArray(files)) {
        return res.status(400).json({ error: 'Missing chatId or files array' });
      }

      // Get session to find project path
      const session = sessionManager.getSessionByChatId(chatId);
      
      if (!session || !session.projectPath) {
        return res.status(400).json({ error: 'Session not found or project not created yet' });
      }

      // Update files locally
      const updateInfo = updateProjectFiles(session.projectPath, files, chatId);

      // Sync files to Kubernetes pods if deployment exists
      if (session.k8sResources && session.k8sResources.deploymentName) {
        try {
          await kubernetesService.updateFilesInPod(chatId, files);
          console.log(`Synced ${files.length} files to Kubernetes pods for chatId ${chatId}`);
        } catch (err) {
          console.error(`Error syncing files to Kubernetes pods for chatId ${chatId}:`, err);
          // Don't fail the request if sync fails - files are already updated locally
        }
      }

      // Notify WebSocket clients about file changes
      for (const file of files) {
        sessionManager.sendToChat(chatId, {
          type: 'file-change',
          filePath: file.path,
          content: file.content,
        });
      }

      // Send structure update
      try {
        const structure = CodeDisplayService.getDirectoryStructure(session.projectPath);
        sessionManager.sendToChat(chatId, {
          type: 'structure-change',
          structure,
        });
      } catch (err) {
        console.error('Error getting structure after file edit:', err);
      }

      res.json({
        success: true,
        written: updateInfo.written,
        projectPath: updateInfo.relativePath,
      });
    } catch (err) {
      console.error('File edit error:', err);
      res.status(500).json({ error: err.message || 'Failed to edit files' });
    }
  });

  return router;
}

