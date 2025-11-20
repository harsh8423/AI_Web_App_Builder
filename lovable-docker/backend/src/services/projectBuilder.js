import path from 'path';
import fs from 'fs';
import { copyDirectorySync, writeFileOverwritingSync, ensureDirSync, generateProjectDirName } from '../utils/fsUtils.js';

export function buildProjectFromCode(filesArray, chatId = null) {
  if (!Array.isArray(filesArray)) throw new Error('filesArray must be an array');

  const workspaceRoot = process.cwd();
  const sourceBoilerplate = path.join(workspaceRoot, 'client_init');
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

  // Return project info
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
 * @returns {Object} Info about updated files
 */
export function updateProjectFiles(projectRelativePath, filesArray) {
  if (!Array.isArray(filesArray)) throw new Error('filesArray must be an array');

  const workspaceRoot = process.cwd();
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
  }

  return {
    projectDir: absProjectPath,
    relativePath: projectRelativePath,
    written,
  };
}

