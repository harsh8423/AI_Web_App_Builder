import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { config } from '../config.js';
import fs from 'fs';
import path from 'path';

/**
 * S3 Service
 * Handles uploading and downloading project files to/from AWS S3
 */
class S3Service {
  constructor() {
    this.bucket = config.s3Bucket;
    this.enabled = config.s3Enabled;
    
    if (!this.enabled) {
      console.log('S3 Service: Disabled (AWS_S3_BUCKET not set)');
      this.s3Client = null;
      return;
    }

    // Only initialize S3 client if S3 is enabled
    try {
      this.s3Client = new S3Client({
        region: config.s3Region,
        // AWS credentials are automatically loaded from:
        // - Environment variables (AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY)
        // - IAM role (if running on EC2/Lambda)
        // - Shared credentials file (~/.aws/credentials)
      });
      console.log(`S3 Service: Enabled (bucket: ${this.bucket}, region: ${config.s3Region})`);
    } catch (error) {
      console.error('S3 Service: Failed to initialize S3 client:', error);
      this.s3Client = null;
      this.enabled = false;
    }
  }

  /**
   * Check if S3 is enabled and client is available
   * @returns {boolean}
   */
  isAvailable() {
    return this.enabled && this.s3Client !== null;
  }

  /**
   * Get S3 key for a project file
   * @param {string} chatId - Chat ID
   * @param {string} filePath - Relative file path within project
   * @returns {string} S3 key
   */
  getS3Key(chatId, filePath) {
    // Normalize path separators and remove leading slashes
    const normalizedPath = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
    return `projects/${chatId}/${normalizedPath}`;
  }

  /**
   * Check if a file should be excluded from S3 upload
   * @param {string} filePath - File path
   * @returns {boolean} True if should be excluded
   */
  shouldExcludeFile(filePath) {
    const normalizedPath = filePath.replace(/\\/g, '/');
    const excludePatterns = [
      'node_modules/',
      '.next/',
      '.git/',
      '.gitignore',
      'dist/',
      'build/',
      '.cache/',
      '.DS_Store',
      'package-lock.json',
      'yarn.lock',
      '.env.local',
      '.env.production',
    ];
    
    return excludePatterns.some(pattern => 
      normalizedPath.includes(pattern) || normalizedPath.endsWith(pattern)
    );
  }

  /**
   * Upload a single file to S3
   * @param {string} chatId - Chat ID
   * @param {string} filePath - Relative file path within project
   * @param {string|Buffer} content - File content
   * @returns {Promise<void>}
   */
  async uploadFile(chatId, filePath, content) {
    if (!this.isAvailable()) {
      return; // S3 not available, skip silently
    }

    if (this.shouldExcludeFile(filePath)) {
      return; // Skip excluded files
    }

    try {
      const key = this.getS3Key(chatId, filePath);
      const body = typeof content === 'string' ? content : Buffer.from(content);

      const command = new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: this.getContentType(filePath),
      });

      await this.s3Client.send(command);
    } catch (error) {
      console.error(`Error uploading file ${filePath} to S3:`, error);
      throw error;
    }
  }

  /**
   * Get content type for a file based on extension
   * @param {string} filePath - File path
   * @returns {string} Content type
   */
  getContentType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    const contentTypes = {
      '.js': 'application/javascript',
      '.jsx': 'application/javascript',
      '.ts': 'application/typescript',
      '.tsx': 'application/typescript',
      '.json': 'application/json',
      '.css': 'text/css',
      '.html': 'text/html',
      '.md': 'text/markdown',
      '.txt': 'text/plain',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon',
    };
    return contentTypes[ext] || 'application/octet-stream';
  }

  /**
   * Upload entire project directory to S3
   * @param {string} chatId - Chat ID
   * @param {string} projectDir - Absolute path to project directory
   * @returns {Promise<void>}
   */
  async uploadProject(chatId, projectDir) {
    if (!this.isAvailable()) {
      console.log(`S3 upload skipped: S3 not configured for project ${chatId}`);
      return;
    }

    if (!fs.existsSync(projectDir)) {
      throw new Error(`Project directory not found: ${projectDir}`);
    }

    const files = this.getAllFiles(projectDir);
    const uploadPromises = [];

    for (const file of files) {
      const relativePath = path.relative(projectDir, file);
      
      if (this.shouldExcludeFile(relativePath)) {
        continue; // Skip excluded files
      }

      try {
        const content = fs.readFileSync(file);
        uploadPromises.push(
          this.uploadFile(chatId, relativePath, content).catch(error => {
            console.error(`Failed to upload ${relativePath}:`, error);
            // Continue with other files even if one fails
          })
        );
      } catch (error) {
        console.error(`Error reading file ${file}:`, error);
        // Continue with other files
      }
    }

    // Upload all files in parallel
    await Promise.all(uploadPromises);
    console.log(`Uploaded ${uploadPromises.length} files to S3 for project ${chatId}`);
  }

  /**
   * Get all files in a directory recursively
   * @param {string} dir - Directory path
   * @returns {Array<string>} Array of absolute file paths
   */
  getAllFiles(dir) {
    const files = [];
    
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      
      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        
        if (entry.isDirectory()) {
          // Skip excluded directories
          if (!this.shouldExcludeFile(entry.name)) {
            files.push(...this.getAllFiles(fullPath));
          }
        } else if (entry.isFile()) {
          files.push(fullPath);
        }
      }
    } catch (error) {
      console.error(`Error reading directory ${dir}:`, error);
    }
    
    return files;
  }

  /**
   * Download entire project from S3 to local directory
   * @param {string} chatId - Chat ID
   * @param {string} projectDir - Absolute path to project directory (will be created if doesn't exist)
   * @returns {Promise<void>}
   */
  async downloadProject(chatId, projectDir) {
    if (!this.isAvailable()) {
      console.log(`S3 download skipped: S3 not configured for project ${chatId}`);
      return;
    }

    try {
      // Ensure project directory exists
      if (!fs.existsSync(projectDir)) {
        fs.mkdirSync(projectDir, { recursive: true });
      }

      // List all objects in the project prefix
      const prefix = `projects/${chatId}/`;
      let continuationToken = undefined;
      let fileCount = 0;

      do {
        const listCommand = new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        });

        const response = await this.s3Client.send(listCommand);
        
        if (!response.Contents || response.Contents.length === 0) {
          console.log(`No files found in S3 for project ${chatId}`);
          return;
        }

        // Download all files in parallel
        const downloadPromises = response.Contents.map(async (object) => {
          const s3Key = object.Key;
          // Extract relative file path from S3 key
          // projects/{chatId}/file/path -> file/path
          const relativePath = s3Key.replace(prefix, '');
          
          if (!relativePath) {
            return; // Skip if it's just the prefix
          }

          try {
            const getCommand = new GetObjectCommand({
              Bucket: this.bucket,
              Key: s3Key,
            });

            const response = await this.s3Client.send(getCommand);
            
            // Convert stream to buffer
            const chunks = [];
            for await (const chunk of response.Body) {
              chunks.push(chunk);
            }
            const buffer = Buffer.concat(chunks);

            // Write file to local filesystem
            const localPath = path.join(projectDir, relativePath);
            const dir = path.dirname(localPath);
            if (!fs.existsSync(dir)) {
              fs.mkdirSync(dir, { recursive: true });
            }
            
            fs.writeFileSync(localPath, buffer);
            fileCount++;
          } catch (error) {
            console.error(`Error downloading ${relativePath} from S3:`, error);
            // Continue with other files
          }
        });

        await Promise.all(downloadPromises);
        continuationToken = response.NextContinuationToken;
      } while (continuationToken);

      console.log(`Downloaded ${fileCount} files from S3 for project ${chatId}`);
    } catch (error) {
      console.error(`Error downloading project ${chatId} from S3:`, error);
      throw error;
    }
  }

  /**
   * Delete project from S3 (optional cleanup)
   * @param {string} chatId - Chat ID
   * @returns {Promise<void>}
   */
  async deleteProject(chatId) {
    if (!this.isAvailable()) {
      console.log(`S3 delete skipped: S3 not configured for project ${chatId}`);
      return;
    }

    try {
      const prefix = `projects/${chatId}/`;
      let continuationToken = undefined;

      do {
        const listCommand = new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        });

        const response = await this.s3Client.send(listCommand);
        
        if (!response.Contents || response.Contents.length === 0) {
          return; // No files to delete
        }

        // Delete all files in parallel
        const deletePromises = response.Contents.map(async (object) => {
          try {
            const deleteCommand = new DeleteObjectCommand({
              Bucket: this.bucket,
              Key: object.Key,
            });
            await this.s3Client.send(deleteCommand);
          } catch (error) {
            console.error(`Error deleting ${object.Key} from S3:`, error);
            // Continue with other files
          }
        });

        await Promise.all(deletePromises);
        continuationToken = response.NextContinuationToken;
      } while (continuationToken);

      console.log(`Deleted project ${chatId} from S3`);
    } catch (error) {
      console.error(`Error deleting project ${chatId} from S3:`, error);
      throw error;
    }
  }
}

// Singleton instance
export const s3Service = new S3Service();

