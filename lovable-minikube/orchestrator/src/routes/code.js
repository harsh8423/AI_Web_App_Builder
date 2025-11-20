import express from 'express';
import fs from 'fs/promises';
import path from 'path';
import { CodeDisplayService } from '../services/codeDisplayService.js';
import { sessionManager } from '../services/sessionManager.js';
import { authMiddleware } from '../middleware/auth.js';
import { config } from '../config.js';

export function createCodeRouter() {
  const router = express.Router();
  
  // All code routes require authentication
  router.use(authMiddleware);

  router.get('/api/code/structure/:chatId', async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const session = sessionManager.getSessionByChatId(chatId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      if (!session.projectPath) {
        return res.status(400).json({ error: 'Project not built yet' });
      }

      const structure = CodeDisplayService.getDirectoryStructure(session.projectPath);
      res.json({ structure });
    } catch (err) {
      console.error('Structure error:', err);
      res.status(500).json({ error: err.message || 'Failed to get structure' });
    }
  });

  router.get('/api/code/file/:chatId', async (req, res) => {
    try {
      const { chatId } = req.params;
      const { filePath } = req.query;
      
      if (!filePath) {
        return res.status(400).json({ error: 'filePath query parameter required' });
      }

      const session = sessionManager.getSessionByChatId(chatId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      if (!session.projectPath) {
        return res.status(400).json({ error: 'Project not built yet' });
      }

      // Use async file reading for better performance
      const fileData = await readFileAsync(session.projectPath, filePath);
      res.json(fileData);
    } catch (err) {
      console.error('[HTTP] File read error:', err);
      res.status(500).json({ error: err.message || 'Failed to read file' });
    }
  });

  /**
   * Async file reading helper for HTTP endpoint
   * @param {string} projectPath - Project relative path
   * @param {string} filePath - File relative path
   * @returns {Promise<Object>} File data
   */
  async function readFileAsync(projectPath, filePath) {
    // Determine workspace root
    const workspaceRoot = config.workspaceRoot || process.cwd();
    
    // Resolve project path - projectPath is relative to workspaceRoot
    let absProjectPath;
    if (path.isAbsolute(projectPath)) {
      absProjectPath = path.normalize(projectPath);
    } else {
      // Project path is relative to workspace root
      absProjectPath = path.resolve(workspaceRoot, projectPath);
      absProjectPath = path.normalize(absProjectPath);
    }
    
    // Build absolute file path
    const absFilePath = path.join(absProjectPath, filePath);
    const resolved = path.resolve(absFilePath);
    const resolvedBase = path.resolve(absProjectPath) + path.sep;

    // Security: prevent path traversal
    if (!resolved.startsWith(resolvedBase)) {
      console.error(`[HTTP] Path traversal detected: resolved=${resolved}, base=${resolvedBase}`);
      throw new Error('Invalid file path: path traversal detected');
    }

    // Use async file operations
    try {
      // Check file stats first (async, non-blocking)
      const stats = await fs.stat(resolved);
      
      if (!stats.isFile()) {
        throw new Error('Path is not a file');
      }

      // Read file content (async, non-blocking)
      const content = await fs.readFile(resolved, 'utf8');
      const extension = path.extname(filePath).slice(1);

      return {
        content,
        path: filePath,
        extension,
        size: stats.size,
      };
    } catch (err) {
      if (err.code === 'ENOENT') {
        console.error(`[HTTP] File not found: ${resolved}`);
        throw new Error(`File not found: ${filePath}`);
      }
      console.error(`[HTTP] Error reading file ${resolved}:`, err);
      throw err;
    }
  }

  router.get('/api/code/default/:chatId', async (req, res) => {
    try {
      const { chatId } = req.params;
      
      const session = sessionManager.getSessionByChatId(chatId);
      if (!session) {
        return res.status(404).json({ error: 'Session not found' });
      }

      if (!session.projectPath) {
        return res.status(400).json({ error: 'Project not built yet' });
      }

      const fileData = CodeDisplayService.getDefaultFile(session.projectPath);
      res.json(fileData);
    } catch (err) {
      console.error('Default file error:', err);
      res.status(500).json({ error: err.message || 'Failed to get default file' });
    }
  });

  return router;
}

