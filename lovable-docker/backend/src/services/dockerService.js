import Docker from 'dockerode';
import path from 'path';
import { allocatePort } from './portAllocation.js';

const docker = new Docker();

// Base image name - must be built manually from client_init/Dockerfile
const BASE_IMAGE = 'nextjs-app:latest';

export class DockerService {
  static async imageExists() {
    try {
      const image = docker.getImage(BASE_IMAGE);
      await image.inspect();
      return true;
    } catch {
      return false;
    }
  }

  static async createContainer(projectPath, port, chatId) {
    const containerName = `app-${chatId}`;
    const workspaceRoot = process.cwd();
    const absProjectPath = path.isAbsolute(projectPath) ? projectPath : path.join(workspaceRoot, projectPath);
    
    // Verify base image exists
    const imageExists = await this.imageExists();
    if (!imageExists) {
      throw new Error(`Base image '${BASE_IMAGE}' not found. Please build it manually: cd backend/client_init && docker build -f Dockerfile.dev -t ${BASE_IMAGE} .`);
    }

    try {
      // Check if container already exists
      const existingContainers = await docker.listContainers({ all: true });
      const existing = existingContainers.find(c => c.Names.some(n => n.includes(containerName)));
      
      if (existing) {
        const container = docker.getContainer(existing.Id);
        await container.remove({ force: true });
      }
    } catch {}

    // Mount project directory as volume so code changes are reflected
    const container = await docker.createContainer({
      Image: BASE_IMAGE,
      name: containerName,
      ExposedPorts: {
        '3000/tcp': {},
      },
      HostConfig: {
        PortBindings: {
          '3000/tcp': [{ HostPort: String(port) }],
        },
        Binds: [
          `${absProjectPath}:/app:rw`, // Mount project as read-write (needed for npm install and build)
        ],
        RestartPolicy: { Name: 'no' },
      },
      Env: [
        'PORT=3000',
        'NODE_ENV=development',
        'WATCHPACK_POLLING=true', // Enable polling for webpack file watching in Docker
      ],
      WorkingDir: '/app',
      // Run app in development mode for hot reloading
      // Only install if node_modules doesn't exist, then start dev server
      // Use exec form to ensure proper signal handling
      Cmd: ['sh', '-c', 'if [ ! -d "node_modules" ] || [ "package.json" -nt "node_modules" ]; then npm install; fi && exec npm run dev'],
    });

    return container.id;
  }

  static async startContainer(containerId) {
    try {
      const container = docker.getContainer(containerId);
      await container.start();
      return container;
    } catch (err) {
      if (err.statusCode === 304) {
        // Already running, return container
        return docker.getContainer(containerId);
      }
      throw err;
    }
  }

  static async restartContainer(containerId) {
    try {
      const container = docker.getContainer(containerId);
      await container.restart();
      return container;
    } catch (err) {
      throw err;
    }
  }

  static async getContainerByName(containerName) {
    try {
      const containers = await docker.listContainers({ all: true });
      const found = containers.find(c => c.Names.some(n => n.includes(containerName)));
      if (found) {
        return docker.getContainer(found.Id);
      }
      return null;
    } catch {
      return null;
    }
  }

  static async stopContainer(containerId) {
    try {
      const container = docker.getContainer(containerId);
      await container.stop();
      return true;
    } catch (err) {
      if (err.statusCode === 304) return true; // Already stopped
      throw err;
    }
  }

  static async removeContainer(containerId) {
    try {
      const container = docker.getContainer(containerId);
      await container.remove({ force: true });
      return true;
    } catch (err) {
      if (err.statusCode === 404) return true; // Already removed
      throw err;
    }
  }

  static async getContainerStatus(containerId) {
    try {
      const container = docker.getContainer(containerId);
      const info = await container.inspect();
      return {
        status: info.State.Status, // running, exited, etc.
        running: info.State.Running,
        ports: info.NetworkSettings?.Ports || {},
      };
    } catch {
      return { status: 'not-found', running: false, ports: {} };
    }
  }

  static async createAndRun(projectPath, chatId) {
    // Allocate port
    const port = await allocatePort();

    try {
      // Create container with volume mount
      const containerId = await this.createContainer(projectPath, port, chatId);
      
      // Start container (dev mode will auto-reload changes)
      await this.startContainer(containerId);

      return {
        containerId,
        port,
        imageTag: BASE_IMAGE,
        status: 'running',
      };
    } catch (err) {
      throw err;
    }
  }

  static async startExistingContainer(containerId, port) {
    try {
      const container = docker.getContainer(containerId);
      await container.start();
      return {
        containerId,
        port,
        status: 'running',
      };
    } catch (err) {
      if (err.statusCode === 304) {
        // Already running
        return {
          containerId,
          port,
          status: 'running',
        };
      }
      throw err;
    }
  }
}

