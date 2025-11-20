import path from 'path';
import fs from 'fs';
import { copyDirectorySync, writeFileOverwritingSync, ensureDirSync, generateProjectDirName } from '../utils/fsUtils.js';
import { config } from '../config.js';
import { s3Service } from './s3Service.js';

export function buildProjectFromCode(filesArray, chatId = null) {
  if (!Array.isArray(filesArray)) throw new Error('filesArray must be an array');

  const workspaceRoot = config.workspaceRoot || process.cwd();
  const sourceBoilerplate = path.join(workspaceRoot, 'backend', 'client_init');
  const outputRoot = path.join(workspaceRoot, 'generated');
  ensureDirSync(outputRoot);

  const projectDirName = chatId ? `client-${chatId}` : generateProjectDirName('client');
  const projectDir = path.join(outputRoot, projectDirName);
  ensureDirSync(projectDir);

  // Clone boilerplate
  copyDirectorySync(sourceBoilerplate, projectDir);

  // Ensure Dockerfile and .dockerignore are copied (explicit check)
  const dockerfilePath = path.join(sourceBoilerplate, 'Dockerfile');
  const dockerignorePath = path.join(sourceBoilerplate, '.dockerignore');
  if (fs.existsSync(dockerfilePath)) {
    fs.copyFileSync(dockerfilePath, path.join(projectDir, 'Dockerfile'));
  }
  if (fs.existsSync(dockerignorePath)) {
    fs.copyFileSync(dockerignorePath, path.join(projectDir, '.dockerignore'));
  }

  // Apply/overwrite files from codegen
  const written = [];
  for (const item of filesArray) {
    if (!item || typeof item.path !== 'string') continue;
    const content = typeof item.content === 'string' ? item.content : String(item.content ?? '');
    const abs = writeFileOverwritingSync(projectDir, item.path, content);
    written.push({ path: item.path, abs });
  }

  // Upload all files to S3 in background (non-blocking)
  if (chatId && config.s3Enabled) {
    s3Service.uploadProject(chatId, projectDir).catch(error => {
      console.error(`Error uploading project ${chatId} to S3 (non-blocking):`, error);
      // Don't throw - allow local operations to continue
    });
  }

  // Return project info immediately (don't wait for S3)
  return {
    projectDirName,
    projectDir,
    relativePath: path.relative(workspaceRoot, projectDir).replace(/\\/g, '/'),
    written,
  };
}

/**
 * Update existing project files (selective updates)
 * @param {string} projectRelativePath - Relative path to the existing project
 * @param {Array} filesArray - Array of { path, content } objects to update
 * @param {string} chatId - Optional chat ID for S3 uploads (if not provided, extracted from path)
 * @returns {Object} Info about updated files
 */
export function updateProjectFiles(projectRelativePath, filesArray, chatId = null) {
  if (!Array.isArray(filesArray)) throw new Error('filesArray must be an array');

  const workspaceRoot = config.workspaceRoot || process.cwd();
  const absProjectPath = path.isAbsolute(projectRelativePath)
    ? projectRelativePath
    : path.join(workspaceRoot, projectRelativePath);

  if (!fs.existsSync(absProjectPath)) {
    throw new Error(`Project directory not found: ${absProjectPath}`);
  }

  // Update/overwrite files from codegen
  const written = [];
  for (const item of filesArray) {
    if (!item || typeof item.path !== 'string') continue;
    const content = typeof item.content === 'string' ? item.content : String(item.content ?? '');
    const abs = writeFileOverwritingSync(absProjectPath, item.path, content);
    written.push({ path: item.path, abs });
    
    // Upload changed file to S3 in background (non-blocking)
    // Use provided chatId or extract from project path (format: generated/client-{chatId})
    let finalChatId = chatId;
    if (!finalChatId) {
      const chatIdMatch = projectRelativePath.match(/client-([^/\\]+)/);
      if (chatIdMatch) {
        finalChatId = chatIdMatch[1];
      }
    }
    
    if (finalChatId && config.s3Enabled) {
      s3Service.uploadFile(finalChatId, item.path, content).catch(error => {
        console.error(`Error uploading file ${item.path} to S3 (non-blocking):`, error);
        // Don't throw - allow local operations to continue
      });
    }
  }

  return {
    projectDir: absProjectPath,
    relativePath: projectRelativePath,
    written,
  };
}

