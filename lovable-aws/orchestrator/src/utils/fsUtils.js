import fs from 'fs';
import path from 'path';

export function ensureDirSync(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

export function copyDirectorySync(srcDir, destDir) {
  ensureDirSync(destDir);
  const entries = fs.readdirSync(srcDir, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirectorySync(srcPath, destPath);
    } else if (entry.isFile()) {
      ensureDirSync(path.dirname(destPath));
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function writeFileOverwritingSync(baseDir, relativeFilePath, content) {
  // Normalize and prevent path traversal
  const safeRel = path.normalize(relativeFilePath).replace(/^([/\\])+/, '');
  const absPath = path.join(baseDir, safeRel);
  const resolved = path.resolve(absPath);
  const resolvedBase = path.resolve(baseDir) + path.sep;
  if (!resolved.startsWith(resolvedBase)) {
    throw new Error(`Unsafe path outside base: ${relativeFilePath}`);
  }
  ensureDirSync(path.dirname(resolved));
  fs.writeFileSync(resolved, content, 'utf8');
  return resolved;
}

export function generateProjectDirName(prefix = 'app') {
  const now = new Date();
  const stamp = now
    .toISOString()
    .replace(/[:.]/g, '-')
    .replace('T', '-')
    .replace('Z', '');
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${stamp}-${rand}`;
}

/**
 * Delete a directory and all its contents recursively
 * @param {string} dirPath - Directory path to delete
 */
export function deleteDirectorySync(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return; // Directory doesn't exist, nothing to delete
  }

  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      
      if (entry.isDirectory()) {
        deleteDirectorySync(fullPath); // Recursively delete subdirectories
      } else {
        fs.unlinkSync(fullPath); // Delete file
      }
    }
    
    fs.rmdirSync(dirPath); // Remove the directory itself
  } catch (error) {
    console.error(`Error deleting directory ${dirPath}:`, error);
    throw error;
  }
}

