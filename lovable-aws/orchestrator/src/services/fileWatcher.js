import chokidar from 'chokidar';
import path from 'path';
import { config } from '../config.js';
import { CodeDisplayService } from './codeDisplayService.js';

/**
 * File Watcher Service
 * Watches project directories for file changes and emits events
 */
export class FileWatcher {
  constructor(projectPath, onStructureChange) {
    this.projectPath = projectPath;
    this.onStructureChange = onStructureChange; // Callback: (structure) => {}
    this.watcher = null;
  }

  /**
   * Start watching the project directory
   */
  start() {
    const workspaceRoot = config.workspaceRoot || process.cwd();
    const absProjectPath = path.isAbsolute(this.projectPath)
      ? this.projectPath
      : path.join(workspaceRoot, this.projectPath);

    if (!absProjectPath) {
      throw new Error('Project path is required');
    }

    console.log(`Starting file watcher for: ${absProjectPath}`);

    // Watch for file changes
    this.watcher = chokidar.watch(absProjectPath, {
      ignored: [
        /(^|[\/\\])\../, // Ignore dotfiles
        /node_modules/,
        /\.next/,
        /\.git/,
        /dist/,
        /build/,
      ],
      persistent: true,
      ignoreInitial: true, // Don't emit events for existing files
    });

    // Handle file changes - only notify structure changes
    this.watcher.on('change', () => {
      this.notifyStructureChangeDebounced();
    });

    this.watcher.on('add', () => {
      this.notifyStructureChangeDebounced();
    });

    this.watcher.on('unlink', () => {
      this.notifyStructureChangeDebounced();
    });

    // Handle errors
    this.watcher.on('error', (error) => {
      console.error('File watcher error:', error);
    });
  }


  /**
   * Notify about structure change (immediate)
   */
  notifyStructureChange() {
    try {
      const structure = CodeDisplayService.getDirectoryStructure(this.projectPath);
      if (this.onStructureChange) {
        this.onStructureChange(structure);
      }
    } catch (err) {
      console.error('Error getting directory structure:', err);
    }
  }

  /**
   * Debounced structure change notification
   */
  notifyStructureChangeDebounced() {
    if (this.structureDebounceTimer) {
      clearTimeout(this.structureDebounceTimer);
    }

    this.structureDebounceTimer = setTimeout(() => {
      this.notifyStructureChange();
    }, 500); // Longer debounce for structure changes
  }

  /**
   * Get relative path from absolute path
   * @param {string} absPath - Absolute file path
   * @returns {string} Relative path
   */
  getRelativePath(absPath) {
    const workspaceRoot = config.workspaceRoot || process.cwd();
    const absProjectPath = path.isAbsolute(this.projectPath)
      ? this.projectPath
      : path.join(workspaceRoot, this.projectPath);
    
    return path.relative(absProjectPath, absPath).replace(/\\/g, '/');
  }

  /**
   * Stop watching
   */
  close() {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }

    if (this.structureDebounceTimer) {
      clearTimeout(this.structureDebounceTimer);
      this.structureDebounceTimer = null;
    }

    console.log(`File watcher stopped for: ${this.projectPath}`);
  }
}

