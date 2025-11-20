import { spawn } from 'child_process';
import { allocatePort } from '../services/portAllocation.js';

/**
 * Port Forward Manager
 * Manages kubectl port-forward processes for Kubernetes pods
 * Provides centralized port-forwarding lifecycle management
 */
class PortForwardManager {
  constructor() {
    // Track active port-forward processes: chatId -> { process, localPort, podName }
    this.portForwardProcesses = new Map();
  }

  /**
   * Start port-forwarding for a pod
   * @param {string} chatId - Chat ID
   * @param {string} namespace - Kubernetes namespace
   * @param {string} podName - Pod name to forward to
   * @param {number} podPort - Port on the pod (default: 3000)
   * @returns {Promise<number>} Local port number
   */
  async startPortForward(chatId, namespace, podName, podPort = 3000) {
    // If port-forward already exists, return existing port
    if (this.portForwardProcesses.has(chatId)) {
      const pf = this.portForwardProcesses.get(chatId);
      // Verify process is still running
      if (pf.process && !pf.process.killed && pf.process.exitCode === null) {
        console.log(`Port-forward already running for ${chatId} on localhost:${pf.localPort}`);
        return pf.localPort;
      } else {
        // Process died, remove it
        console.warn(`Port-forward process for ${chatId} died, removing from cache`);
        this.portForwardProcesses.delete(chatId);
      }
    }

    const localPort = await allocatePort();
    
    console.log(`Starting port-forward for ${chatId} on localhost:${localPort} -> pod/${podName}:${podPort}`);
    
    // Start kubectl port-forward process directly to pod
    const portForward = spawn('kubectl', [
      'port-forward',
      '-n', namespace,
      `pod/${podName}`,
      `${localPort}:${podPort}`
    ], {
      stdio: ['ignore', 'pipe', 'pipe'], // Capture stdout/stderr for debugging
      detached: false,
      shell: false,
    });

    let output = '';
    let errorOutput = '';

    portForward.stdout.on('data', (data) => {
      const msg = data.toString();
      output += msg;
      console.log(`Port-forward stdout for ${chatId}:`, msg.trim());
    });

    portForward.stderr.on('data', (data) => {
      const msg = data.toString();
      errorOutput += msg;
      // Some kubectl messages go to stderr but aren't errors (e.g., "Handling connection for")
      if (!msg.includes('Handling connection for')) {
        console.log(`Port-forward stderr for ${chatId}:`, msg.trim());
      }
    });

    portForward.on('error', (error) => {
      console.error(`Port-forward spawn error for ${chatId}:`, error);
      this.portForwardProcesses.delete(chatId);
      throw error;
    });

    portForward.on('exit', (code) => {
      console.log(`Port-forward exited for ${chatId} with code ${code}`);
      if (code !== 0 && code !== null) {
        console.error(`Port-forward failed. Output: ${output}, Error: ${errorOutput}`);
        // If port-forward dies, remove it so it can be retried
        this.portForwardProcesses.delete(chatId);
      }
    });

    // Wait for port-forward to establish connection
    await new Promise(resolve => setTimeout(resolve, 2000));

    // Verify process is still running
    if (portForward.killed || portForward.exitCode !== null) {
      const errorMsg = errorOutput || output || 'Unknown error';
      this.portForwardProcesses.delete(chatId);
      throw new Error(`Port-forward process exited immediately. Exit code: ${portForward.exitCode}. Error: ${errorMsg}`);
    }

    // Additional verification delay
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    // Store port-forward process info
    this.portForwardProcesses.set(chatId, {
      process: portForward,
      localPort: localPort,
      podName: podName,
      namespace: namespace,
    });

    console.log(`Started port-forward for ${chatId}: localhost:${localPort} -> pod/${podName}:${podPort}`);
    return localPort;
  }

  /**
   * Stop port-forwarding for a chatId
   * @param {string} chatId - Chat ID
   */
  stopPortForward(chatId) {
    const pf = this.portForwardProcesses.get(chatId);
    if (pf && pf.process) {
      console.log(`Stopping port-forward for ${chatId} (localhost:${pf.localPort})`);
      try {
        pf.process.kill();
      } catch (error) {
        console.warn(`Error killing port-forward process for ${chatId}:`, error.message);
      }
      this.portForwardProcesses.delete(chatId);
    }
  }

  /**
   * Check if port-forward is active for a chatId
   * @param {string} chatId - Chat ID
   * @returns {boolean} True if port-forward is active
   */
  isPortForwardActive(chatId) {
    const pf = this.portForwardProcesses.get(chatId);
    if (!pf) return false;
    
    // Check if process is still running
    if (pf.process.killed || pf.process.exitCode !== null) {
      // Process died, remove from cache
      this.portForwardProcesses.delete(chatId);
      return false;
    }
    
    return true;
  }

  /**
   * Get local port for a chatId's port-forward
   * @param {string} chatId - Chat ID
   * @returns {number|null} Local port number or null if not active
   */
  getLocalPort(chatId) {
    const pf = this.portForwardProcesses.get(chatId);
    if (!pf || !this.isPortForwardActive(chatId)) {
      return null;
    }
    return pf.localPort;
  }

  /**
   * Restart port-forward for a chatId
   * @param {string} chatId - Chat ID
   * @param {string} namespace - Kubernetes namespace
   * @param {string} podName - Pod name to forward to
   * @param {number} podPort - Port on the pod (default: 3000)
   * @returns {Promise<number>} Local port number
   */
  async restartPortForward(chatId, namespace, podName, podPort = 3000) {
    this.stopPortForward(chatId);
    await new Promise(resolve => setTimeout(resolve, 500)); // Brief delay before restart
    return await this.startPortForward(chatId, namespace, podName, podPort);
  }

  /**
   * Clean up all port-forward processes
   */
  cleanupAll() {
    console.log(`Cleaning up ${this.portForwardProcesses.size} port-forward process(es)`);
    for (const chatId of this.portForwardProcesses.keys()) {
      this.stopPortForward(chatId);
    }
  }

  /**
   * Get all active port-forwards
   * @returns {Array<{chatId: string, localPort: number, podName: string}>} Active port-forwards
   */
  getActivePortForwards() {
    const active = [];
    for (const [chatId, pf] of this.portForwardProcesses.entries()) {
      if (this.isPortForwardActive(chatId)) {
        active.push({
          chatId,
          localPort: pf.localPort,
          podName: pf.podName,
        });
      }
    }
    return active;
  }
}

// Singleton instance
export const portForwardManager = new PortForwardManager();

