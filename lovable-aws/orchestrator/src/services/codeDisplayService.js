import fs from 'fs';
import path from 'path';
import { config } from '../config.js';

export class CodeDisplayService {
  static getDirectoryStructure(projectPath, basePath = '') {
    const workspaceRoot = config.workspaceRoot || process.cwd();
    const absProjectPath = path.isAbsolute(projectPath) 
      ? projectPath 
      : path.join(workspaceRoot, projectPath);

    if (!fs.existsSync(absProjectPath)) {
      throw new Error('Project path not found');
    }

    const structure = [];
    
    function walkDir(dir, relativePath = '') {
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        
        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name);
          const relPath = path.join(relativePath, entry.name);
          const normalizedPath = relPath.replace(/\\/g, '/');

          // Skip build artifacts and dependencies
          if (entry.name === 'node_modules' || 
              entry.name === '.next' || 
              entry.name === '.git' ||
              entry.name === 'dist' ||
              entry.name.startsWith('.')) {
            continue;
          }

          if (entry.isDirectory()) {
            const children = walkDir(fullPath, relPath);
            structure.push({
              type: 'directory',
              name: entry.name,
              path: normalizedPath,
              children: children,
            });
          } else if (entry.isFile()) {
            structure.push({
              type: 'file',
              name: entry.name,
              path: normalizedPath,
            });
          }
        }
      } catch (err) {
        console.error('Error reading directory:', err);
      }
      
      return structure;
    }

    const allFiles = walkDir(absProjectPath);
    
    // Convert flat list to tree structure
    return this.buildTree(allFiles);
  }

  static buildTree(items) {
    const tree = [];

    for (const item of items) {
      const parts = item.path.split('/').filter(p => p);
      let current = tree;

      for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const currentPath = parts.slice(0, i + 1).join('/');

        let node = current.find(n => n.name === part && n.type === (i === parts.length - 1 ? item.type : 'directory'));
        
        if (!node) {
          if (i === parts.length - 1) {
            // This is the item itself
            node = { ...item };
            current.push(node);
          } else {
            // This is a parent directory
            node = {
              type: 'directory',
              name: part,
              path: currentPath,
              children: [],
            };
            current.push(node);
          }
        }

        if (node.type === 'directory' && node.children) {
          current = node.children;
        } else {
          break;
        }
      }
    }

    // Sort each level: directories first, then files
    function sortTree(nodes) {
      nodes.sort((a, b) => {
        if (a.type !== b.type) {
          return a.type === 'directory' ? -1 : 1;
        }
        return a.name.localeCompare(b.name);
      });
      nodes.forEach(node => {
        if (node.type === 'directory' && node.children) {
          sortTree(node.children);
        }
      });
    }

    sortTree(tree);
    return tree;
  }

  static getFileContent(projectPath, filePath) {
    const workspaceRoot = config.workspaceRoot || process.cwd();
    const absProjectPath = path.isAbsolute(projectPath) 
      ? projectPath 
      : path.join(workspaceRoot, projectPath);
    
    const absFilePath = path.join(absProjectPath, filePath);
    const resolved = path.resolve(absFilePath);
    const resolvedBase = path.resolve(absProjectPath) + path.sep;

    // Security: prevent path traversal
    if (!resolved.startsWith(resolvedBase)) {
      throw new Error('Invalid file path');
    }

    if (!fs.existsSync(resolved)) {
      throw new Error('File not found');
    }

    const stats = fs.statSync(resolved);
    if (!stats.isFile()) {
      throw new Error('Path is not a file');
    }

    const content = fs.readFileSync(resolved, 'utf8');
    const extension = path.extname(filePath).slice(1);

    return {
      content,
      path: filePath,
      extension,
      size: stats.size,
    };
  }

  static getDefaultFile(projectPath) {
    // Try to find pages/index.jsx or pages/index.js
    const defaultFiles = [
      'pages/index.jsx',
      'pages/index.js',
      'src/pages/index.jsx',
      'src/pages/index.js',
      'app/page.jsx',
      'app/page.js',
    ];

    for (const filePath of defaultFiles) {
      try {
        return this.getFileContent(projectPath, filePath);
      } catch {
        continue;
      }
    }

    // If no default found, try to get any .jsx or .js file
    const structure = this.getDirectoryStructure(projectPath);
    const firstFile = this.findFirstFile(structure, ['.jsx', '.js', '.jsx']);
    
    if (firstFile) {
      return this.getFileContent(projectPath, firstFile);
    }

    throw new Error('No code files found');
  }

  static findFirstFile(tree, extensions = []) {
    for (const item of tree) {
      if (item.type === 'file') {
        const ext = path.extname(item.path);
        if (extensions.length === 0 || extensions.includes(ext)) {
          return item.path;
        }
      } else if (item.type === 'directory' && item.children) {
        const found = this.findFirstFile(item.children, extensions);
        if (found) return found;
      }
    }
    return null;
  }
}

