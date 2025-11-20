import express from 'express';
import { authMiddleware } from '../middleware/auth.js';
import { CodeDisplayService } from '../services/codeDisplayService.js';
import { getChatById, addMessageToChat } from '../services/chatService.js';
import { editCodeFromInstruction } from '../services/codeEditService.js';
import { updateProjectFiles } from '../services/projectBuilder.js';

export function createCodeRouter() {
  const router = express.Router();

  router.get('/api/code/structure/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.projectRelativePath) {
        return res.status(400).json({ error: 'Project not built yet' });
      }

      const structure = CodeDisplayService.getDirectoryStructure(chat.projectRelativePath);
      res.json({ structure });
    } catch (err) {
      console.error('Structure error:', err);
      res.status(500).json({ error: err.message || 'Failed to get structure' });
    }
  });

  router.get('/api/code/file/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      const { filePath } = req.query;
      
      if (!filePath) {
        return res.status(400).json({ error: 'filePath query parameter required' });
      }

      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.projectRelativePath) {
        return res.status(400).json({ error: 'Project not built yet' });
      }

      const fileData = CodeDisplayService.getFileContent(chat.projectRelativePath, filePath);
      res.json(fileData);
    } catch (err) {
      console.error('File read error:', err);
      res.status(500).json({ error: err.message || 'Failed to read file' });
    }
  });

  router.get('/api/code/default/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.projectRelativePath) {
        return res.status(400).json({ error: 'Project not built yet' });
      }

      const fileData = CodeDisplayService.getDefaultFile(chat.projectRelativePath);
      res.json(fileData);
    } catch (err) {
      console.error('Default file error:', err);
      res.status(500).json({ error: err.message || 'Failed to get default file' });
    }
  });

  router.post('/api/code/edit/:chatId', authMiddleware, async (req, res) => {
    try {
      const { chatId } = req.params;
      const { instruction } = req.body || {};

      if (!instruction || typeof instruction !== 'string') {
        return res.status(400).json({ error: 'Missing or invalid instruction' });
      }

      // Verify chat ownership
      const chat = await getChatById(chatId);
      if (!chat) return res.status(404).json({ error: 'Chat not found' });
      if (chat.userId._id.toString() !== req.userId.toString()) {
        return res.status(403).json({ error: 'Forbidden' });
      }

      if (!chat.projectRelativePath) {
        return res.status(400).json({ error: 'Project not built yet. Cannot edit without an existing project.' });
      }

      // Add user message to chat
      await addMessageToChat(chatId, 'user', instruction);

      // Generate plan and code for edits
      const editResult = await editCodeFromInstruction(chatId, instruction);

      if (!editResult.ok) {
        return res.status(500).json({
          error: editResult.error || 'Failed to edit code',
          raw: editResult.raw,
        });
      }

      // Update files in the existing project
      let updateInfo = null;
      try {
        updateInfo = updateProjectFiles(chat.projectRelativePath, editResult.files);
      } catch (updateErr) {
        console.error('Error updating files:', updateErr);
        return res.status(500).json({
          error: `Failed to update files: ${updateErr.message}`,
          plan: editResult.plan,
          files: editResult.files,
        });
      }

      // Add assistant message to chat
      const fileCount = editResult.files.length;
      const fileList = editResult.files.map(f => f.path).join(', ');
      await addMessageToChat(
        chatId,
        'assistant',
        `Code edited successfully! Updated ${fileCount} file(s): ${fileList}`
      );

      return res.json({
        success: true,
        plan: editResult.plan,
        files: editResult.files,
        updated: {
          fileCount: updateInfo.written.length,
          files: updateInfo.written.map(f => f.path),
        },
        chatId,
      });
    } catch (err) {
      console.error('Code edit error:', err);
      res.status(500).json({ error: err.message || 'Failed to edit code' });
    }
  });

  return router;
}

