import { KubeConfig, CoreV1Api, AppsV1Api, NetworkingV1Api } from '@kubernetes/client-node';
import { exec } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
import { config } from '../config.js';
import { s3Service } from './s3Service.js';
import { portForwardManager } from '../utils/portForwardManager.js';

const execAsync = promisify(exec);

/**
 * Kubernetes Service
 * 
 * Manages Kubernetes resources (Deployments, Services, Ingress) for user sessions.
 * Provides lifecycle management for containerized Next.js applications running in Kubernetes.
 * 
 * Features:
 * - Deployment creation and management
 * - Service and Ingress configuration
 * - File synchronization to running pods
 * - Port-forwarding for local development (minikube)
 * - Health checks and readiness monitoring
 * 
 * @class KubernetesService
 */
class KubernetesService {
  constructor() {
    this.kc = new KubeConfig();
    
    // Load kubeconfig from file or in-cluster config
    try {
      if (process.env.KUBERNETES_SERVICE_HOST) {
        // Running inside Kubernetes cluster
        this.kc.loadFromCluster();
      } else {
        // Running outside cluster, use kubeconfig file
        this.kc.loadFromFile(config.kubeconfigPath);
      }
    } catch (error) {
      console.warn('Failed to load Kubernetes config, will try default:', error.message);
      this.kc.loadFromDefault();
    }

    // Initialize Kubernetes API clients
    this.coreApi = this.kc.makeApiClient(CoreV1Api);
    this.appsApi = this.kc.makeApiClient(AppsV1Api);
    this.networkingApi = this.kc.makeApiClient(NetworkingV1Api);
    this.namespace = config.namespace;
  }

  // ============================================================================
  // UTILITY METHODS
  // ============================================================================

  /**
   * Generate Kubernetes resource names for a chatId
   * Sanitizes the chatId to ensure valid Kubernetes resource names
   * 
   * @param {string} chatId - Chat ID
   * @returns {Object} Object containing deployment, service, and ingress names
   */
  getResourceNames(chatId) {
    const sanitized = chatId.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
    return {
      deployment: `app-${sanitized}`,
      service: `app-${sanitized}`,
      ingress: `app-${sanitized}`,
    };
  }

  /**
   * Check if a string is an IP address (IPv4 or IPv6) or localhost
   * Used to determine if we need port-forwarding (local development scenarios)
   * 
   * @param {string} str - String to check
   * @returns {boolean} True if the string is an IP address or localhost
   */
  isIPAddress(str) {
    if (!str) return false;
    
    // Check for localhost (case-insensitive)
    const normalizedStr = str.toLowerCase().trim();
    if (normalizedStr === 'localhost' || normalizedStr === '127.0.0.1') {
      return true;
    }
    
    // IPv4 regex: four groups of 1-3 digits separated by dots
    const ipv4Regex = /^(\d{1,3}\.){3}\d{1,3}$/;
    // IPv6 regex (simplified): eight groups of 1-4 hex digits separated by colons
    const ipv6Regex = /^([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$/;
    
    return ipv4Regex.test(str) || ipv6Regex.test(str);
  }

  // ============================================================================
  // INIT CONTAINER CONFIGURATION
  // ============================================================================

  /**
   * Generate init container script for S3 download
   * The init container downloads project files from S3 before the main container starts
   * 
   * @param {string} chatId - Chat ID
   * @returns {string} Shell script content for the init container
   */
  getInitContainerScript(chatId) {
    if (!config.s3Enabled) {
      return `#!/bin/sh
echo "S3 not configured, skipping download"
mkdir -p /app
chmod -R 755 /app
echo "Init container complete"
`;
    }
    
    return `#!/bin/sh
set -e

# Install AWS CLI if not present
if ! command -v aws &> /dev/null; then
  apk add --no-cache aws-cli
fi

# Download project from S3
echo "Downloading project ${chatId} from S3..."
aws s3 sync s3://${config.s3Bucket}/projects/${chatId}/ /app/ --delete || true

# Ensure directory structure
mkdir -p /app
chmod -R 755 /app

echo "Project download complete"
`;
  }

  // ============================================================================
  // DEPLOYMENT MANAGEMENT
  // ============================================================================

  /**
   * Create a Kubernetes Deployment for a Next.js application
   * 
   * Creates a deployment with:
   * - Init container that downloads project files from S3 (if enabled)
   * - Main container running Next.js dev server
   * - Proper environment variables for file watching (polling)
   * - Volume mounts for shared storage
   * 
   * @param {string} chatId - Chat ID
   * @param {string} projectPath - Project relative path (for reference/logging)
   * @returns {Promise<Object>} Deployment info: { deploymentName, namespace }
   */
  async createDeployment(chatId, projectPath) {
    const names = this.getResourceNames(chatId);
    
    // Check if deployment already exists
    try {
      const existing = await this.appsApi.readNamespacedDeployment(names.deployment, this.namespace);
      if (existing) {
        console.log(`Deployment ${names.deployment} already exists for chatId ${chatId}`);
        return {
          deploymentName: names.deployment,
          namespace: this.namespace,
        };
      }
    } catch (error) {
      // Deployment doesn't exist, proceed with creation
      if (error.statusCode !== 404) {
        throw error;
      }
    }

    const initScript = this.getInitContainerScript(chatId);

    const deployment = {
      apiVersion: 'apps/v1',
      kind: 'Deployment',
      metadata: {
        name: names.deployment,
        namespace: this.namespace,
        labels: {
          app: names.deployment,
          chatId: chatId,
        },
      },
      spec: {
        replicas: 1,
        selector: {
          matchLabels: {
            app: names.deployment,
          },
        },
        template: {
          metadata: {
            labels: {
              app: names.deployment,
              chatId: chatId,
            },
          },
          spec: {
            initContainers: [
              {
                name: 's3-downloader',
                image: 'amazon/aws-cli:latest',
                command: ['/bin/sh', '-c'],
                args: [initScript],
                env: [
                  {
                    name: 'AWS_ACCESS_KEY_ID',
                    valueFrom: {
                      secretKeyRef: {
                        name: 'aws-credentials',
                        key: 'aws-access-key-id',
                        optional: true,
                      },
                    },
                  },
                  {
                    name: 'AWS_SECRET_ACCESS_KEY',
                    valueFrom: {
                      secretKeyRef: {
                        name: 'aws-credentials',
                        key: 'aws-secret-access-key',
                        optional: true,
                      },
                    },
                  },
                  {
                    name: 'AWS_REGION',
                    value: config.s3Region,
                  },
                ],
                volumeMounts: [
                  {
                    name: 'app-volume',
                    mountPath: '/app',
                  },
                ],
              },
            ],
            containers: [
              {
                name: 'app',
                image: config.baseImage,
                imagePullPolicy: config.imagePullPolicy,
                ports: [
                  {
                    containerPort: 3000,
                    name: 'http',
                  },
                ],
                env: [
                  {
                    name: 'PORT',
                    value: '3000',
                  },
                  {
                    name: 'NODE_ENV',
                    value: 'development',
                  },
                  {
                    name: 'WATCHPACK_POLLING',
                    value: 'true',
                  },
                  {
                    name: 'CHOKIDAR_USEPOLLING',
                    value: 'true',
                  },
                  {
                    name: 'CHOKIDAR_INTERVAL',
                    value: '1000',
                  },
                  {
                    name: 'NEXT_TELEMETRY_DISABLED',
                    value: '1',
                  },
                ],
                workingDir: '/app',
                command: ['sh', '-c'],
                args: [
                  'if [ ! -d "node_modules" ] || [ "package.json" -nt "node_modules" ]; then npm install; fi && exec npm run dev',
                ],
                volumeMounts: [
                  {
                    name: 'app-volume',
                    mountPath: '/app',
                  },
                ],
                resources: {
                  requests: {
                    cpu: '250m',
                    memory: '256Mi',
                  },
                  limits: {
                    cpu: '1000m',
                    memory: '1Gi',
                  },
                },
              },
            ],
            volumes: [
              {
                name: 'app-volume',
                emptyDir: {},
              },
            ],
          },
        },
      },
    };

    try {
      const result = await this.appsApi.createNamespacedDeployment(this.namespace, deployment);
      console.log(`Created Deployment ${names.deployment} for chatId ${chatId}`);
      return {
        deploymentName: names.deployment,
        namespace: this.namespace,
      };
    } catch (error) {
      console.error(`Error creating Deployment for chatId ${chatId}:`, error);
      throw error;
    }
  }

  // ============================================================================
  // SERVICE MANAGEMENT
  // ============================================================================

  /**
   * Create a Kubernetes Service for the deployment
   * 
   * Service type selection:
   * - NodePort: Used for local development (when baseDomain is an IP address or localhost)
   * - ClusterIP: Used for production (with Ingress)
   * 
   * @param {string} chatId - Chat ID
   * @returns {Promise<Object>} Service info: { serviceName, namespace, nodePort? }
   */
  async createService(chatId) {
    const names = this.getResourceNames(chatId);

    // Check if service already exists
    try {
      const existing = await this.coreApi.readNamespacedService(names.service, this.namespace);
      if (existing) {
        console.log(`Service ${names.service} already exists for chatId ${chatId}`);
        return {
          serviceName: names.service,
          namespace: this.namespace,
        };
      }
    } catch (error) {
      if (error.statusCode !== 404) {
        throw error;
      }
    }

    // For local development (when baseDomain is an IP or localhost), use NodePort for direct access
    // Otherwise use ClusterIP with Ingress
    const isLocalDev = this.isIPAddress(config.baseDomain);
    const serviceType = isLocalDev ? 'NodePort' : 'ClusterIP';

    const service = {
      apiVersion: 'v1',
      kind: 'Service',
      metadata: {
        name: names.service,
        namespace: this.namespace,
        labels: {
          app: names.deployment,
          chatId: chatId,
        },
      },
      spec: {
        type: serviceType,
        selector: {
          app: names.deployment,
        },
        ports: [
          {
            port: 80,
            targetPort: 3000,
            protocol: 'TCP',
            name: 'http',
          },
        ],
      },
    };

    try {
      const result = await this.coreApi.createNamespacedService(this.namespace, service);
      console.log(`Created Service ${names.service} (${serviceType}) for chatId ${chatId}`);
      
      // For NodePort, get the assigned port
      let nodePort = null;
      if (serviceType === 'NodePort' && result.body.spec.ports?.[0]?.nodePort) {
        nodePort = result.body.spec.ports[0].nodePort;
      }
      
      return {
        serviceName: names.service,
        namespace: this.namespace,
        nodePort: nodePort,
      };
    } catch (error) {
      console.error(`Error creating Service for chatId ${chatId}:`, error);
      throw error;
    }
  }

  // ============================================================================
  // INGRESS MANAGEMENT
  // ============================================================================

  /**
   * Create a Kubernetes Ingress for the service
   * 
   * Ingress configuration:
   * - Routes traffic from /chat/{chatId}/* to the service
   * - Uses nginx ingress controller
   * - Skipped for local development (uses port-forwarding instead)
   * 
   * @param {string} chatId - Chat ID
   * @param {number} [nodePort] - NodePort number (if using NodePort service)
   * @param {number} [localPort] - Local port from port-forward (if using port-forward)
   * @returns {Promise<Object>} Ingress info: { ingressName, namespace, url }
   */
  async createIngress(chatId, nodePort = null, localPort = null) {
    const names = this.getResourceNames(chatId);

    // Skip Ingress creation for local development (when using IP/localhost/port-forward)
    if (this.isIPAddress(config.baseDomain)) {
      console.log(`Skipping Ingress creation for local development (using port-forward instead)`);
      return {
        ingressName: null,
        namespace: this.namespace,
        url: await this.getIngressUrl(chatId, localPort),
      };
    }

    // Check if ingress already exists
    try {
      const existing = await this.networkingApi.readNamespacedIngress(names.ingress, this.namespace);
      if (existing) {
        console.log(`Ingress ${names.ingress} already exists for chatId ${chatId}`);
        return {
          ingressName: names.ingress,
          namespace: this.namespace,
          url: await this.getIngressUrl(chatId),
        };
      }
    } catch (error) {
      if (error.statusCode !== 404) {
        throw error;
      }
    }

    // Kubernetes Ingress requires a DNS name, not an IP address
    // If baseDomain is an IP, omit the host field (wildcard ingress)
    const ingressRule = {
      http: {
        paths: [
          {
            path: `/chat/${chatId}(/|$)(.*)`,
            pathType: 'ImplementationSpecific',
            backend: {
              service: {
                name: names.service,
                port: {
                  number: 80,
                },
              },
            },
          },
        ],
      },
    };

    // Only set host if it's a DNS name (not an IP address)
    if (config.baseDomain && !this.isIPAddress(config.baseDomain)) {
      ingressRule.host = config.baseDomain;
    }

    const ingress = {
      apiVersion: 'networking.k8s.io/v1',
      kind: 'Ingress',
      metadata: {
        name: names.ingress,
        namespace: this.namespace,
        labels: {
          app: names.deployment,
          chatId: chatId,
        },
        annotations: {
          'nginx.ingress.kubernetes.io/rewrite-target': '/$1',
        },
      },
      spec: {
        ingressClassName: 'nginx',
        rules: [ingressRule],
      },
    };

    try {
      const result = await this.networkingApi.createNamespacedIngress(this.namespace, ingress);
      console.log(`Created Ingress ${names.ingress} for chatId ${chatId}`);
      return {
        ingressName: names.ingress,
        namespace: this.namespace,
        url: await this.getIngressUrl(chatId),
      };
    } catch (error) {
      console.error(`Error creating Ingress for chatId ${chatId}:`, error);
      throw error;
    }
  }

  // ============================================================================
  // URL GENERATION
  // ============================================================================

  /**
   * Get the accessible URL for a chatId's application
   * 
   * URL selection priority (for local development):
   * 1. Port-forward localhost URL (if active)
   * 2. NodePort URL (if service is NodePort)
   * 3. Fallback to localhost:3000
   * 
   * For production (with DNS):
   * - Returns Ingress URL: http://{baseDomain}/chat/{chatId}
   * 
   * @param {string} chatId - Chat ID
   * @param {number} [localPort] - Optional local port from port-forward
   * @returns {Promise<string>} Accessible URL
   */
  async getIngressUrl(chatId, localPort = null) {
    // For local development (when baseDomain is an IP or localhost), use port-forwarding to localhost
    // For production, use Ingress with baseDomain
    if (this.isIPAddress(config.baseDomain)) {
      // Use port-forward local port if available
      if (localPort) {
        return `http://localhost:${localPort}`;
      }
      // Check if port-forward is already running
      const pfLocalPort = portForwardManager.getLocalPort(chatId);
      if (pfLocalPort) {
        return `http://localhost:${pfLocalPort}`;
      }
      // Fallback: Try to get NodePort from service
      try {
        const names = this.getResourceNames(chatId);
        const service = await this.coreApi.readNamespacedService(names.service, this.namespace);
        const nodePort = service.body.spec.ports?.[0]?.nodePort;
        if (nodePort) {
          console.warn(`Port-forward not available for ${chatId}, falling back to NodePort ${nodePort}`);
          return `http://${config.baseDomain}:${nodePort}`;
        }
      } catch (error) {
        console.warn(`Could not get service info: ${error.message}`);
      }
      // Last fallback
      return `http://localhost:3000`;
    }
    return `http://${config.baseDomain}/chat/${chatId}`;
  }


  // ============================================================================
  // RESOURCE LIFECYCLE MANAGEMENT
  // ============================================================================

  /**
   * Create and start all Kubernetes resources for a chatId
   * 
   * Process:
   * 1. Create Deployment (with init container for S3 download)
   * 2. Create Service (NodePort for minikube, ClusterIP for production)
   * 3. Create Ingress (skipped for minikube)
   * 4. Wait for deployment to be ready
   * 5. Wait for application to be listening on port 3000
   * 6. Start port-forwarding (for minikube only)
   * 
   * @param {string} chatId - Chat ID
   * @param {string} projectPath - Project relative path
   * @returns {Promise<Object>} Resource info: { deploymentName, serviceName, ingressName, url, status }
   */
  async createAndRun(chatId, projectPath) {
    try {
      // Create resources in order
      await this.createDeployment(chatId, projectPath);
      const serviceInfo = await this.createService(chatId);
      const ingressInfo = await this.createIngress(chatId, serviceInfo.nodePort);

      // Wait for deployment to be ready FIRST
      await this.waitForDeploymentReady(chatId);
      
      // Wait for app to be listening on port 3000
      await this.waitForAppReady(chatId);
      
      // Give app a moment to stabilize after readiness check
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // NOW start port-forwarding (app is ready to accept connections)
      let localPort = null;
      if (this.isIPAddress(config.baseDomain)) {
        try {
          const pods = await this.getPodNames(chatId);
          if (pods.length > 0) {
            localPort = await portForwardManager.startPortForward(
              chatId, 
              this.namespace, 
              pods[0], 
              3000
            );
          }
        } catch (error) {
          console.warn(`Failed to start port-forward for ${chatId}: ${error.message}. Will use NodePort fallback.`);
          // Continue without port-forward - will use NodePort fallback
        }
      }

      const names = this.getResourceNames(chatId);
      
      // Get final URL (use port-forward if available, otherwise use NodePort/Ingress)
      const finalUrl = localPort 
        ? await this.getIngressUrl(chatId, localPort)
        : ingressInfo.url;
      
      return {
        deploymentName: names.deployment,
        serviceName: names.service,
        ingressName: ingressInfo.ingressName,
        url: finalUrl,
        status: 'running',
      };
    } catch (error) {
      console.error(`Error creating Kubernetes resources for chatId ${chatId}:`, error);
      // Clean up port-forward on error
      portForwardManager.stopPortForward(chatId);
      throw error;
    }
  }

  // ============================================================================
  // HEALTH CHECKS AND READINESS
  // ============================================================================

  /**
   * Wait for deployment to be ready
   * 
   * Checks that:
   * - At least 1 replica is ready
   * - All desired replicas are ready
   * 
   * @param {string} chatId - Chat ID
   * @param {number} [timeout=500000] - Timeout in milliseconds (default: ~8 minutes)
   * @returns {Promise<void>}
   * @throws {Error} If deployment doesn't become ready within timeout
   */
  async waitForDeploymentReady(chatId, timeout = 500000) {
    const names = this.getResourceNames(chatId);
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      try {
        const deployment = await this.appsApi.readNamespacedDeploymentStatus(names.deployment, this.namespace);
        
        if (
          deployment.body.status.readyReplicas &&
          deployment.body.status.readyReplicas >= 1 &&
          deployment.body.status.replicas === deployment.body.status.readyReplicas
        ) {
          console.log(`Deployment ${names.deployment} is ready`);
          return;
        }

        await new Promise(resolve => setTimeout(resolve, 2000)); // Wait 2 seconds
      } catch (error) {
        console.error(`Error checking deployment status:`, error);
        await new Promise(resolve => setTimeout(resolve, 2000));
      }
    }

    throw new Error(`Deployment ${names.deployment} did not become ready within ${timeout}ms`);
  }

  /**
   * Wait for application to be ready (listening on port 3000)
   * 
   * Uses kubectl exec to check if the application inside the pod is responding
   * on port 3000. This is more reliable than just checking pod readiness.
   * 
   * @param {string} chatId - Chat ID
   * @param {number} [timeout=120000] - Timeout in milliseconds (default: 2 minutes)
   * @returns {Promise<void>}
   */
  async waitForAppReady(chatId, timeout = 120000) {
    const names = this.getResourceNames(chatId);
    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      try {
        const pods = await this.getPodNames(chatId);
        if (pods.length === 0) {
          await new Promise(resolve => setTimeout(resolve, 2000));
          continue;
        }

        const podName = pods[0];
        
        // Try to check if the app is responding on port 3000
        try {
          // Use kubectl exec to check if port 3000 is listening
          // Try curl first (more reliable), then wget as fallback
          const checkCommand = `kubectl exec -n ${this.namespace} ${podName} -- sh -c "curl -s http://localhost:3000 > /dev/null 2>&1 && echo OK || wget -q -O - http://localhost:3000 > /dev/null 2>&1 && echo OK"`;
          const result = await execAsync(checkCommand, { timeout: 5000 });
          
          if (result.stdout && result.stdout.includes('OK')) {
            console.log(`App in pod ${podName} is ready and listening on port 3000`);
            return;
          }
        } catch (error) {
          // Port not ready yet, continue waiting
        }

        await new Promise(resolve => setTimeout(resolve, 3000)); // Wait 3 seconds
      } catch (error) {
        console.warn(`Error checking app readiness:`, error.message);
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
    }

    console.warn(`App readiness check timed out for ${chatId}, but continuing anyway`);
    // Don't throw - allow to continue even if we can't verify
  }

  // ============================================================================
  // POD MANAGEMENT
  // ============================================================================

  /**
   * Get pod names for a deployment
   * 
   * @param {string} chatId - Chat ID
   * @returns {Promise<string[]>} Array of pod names
   */
  async getPodNames(chatId) {
    const names = this.getResourceNames(chatId);
    
    try {
      const pods = await this.coreApi.listNamespacedPod(
        this.namespace,
        undefined,
        undefined,
        undefined,
        undefined,
        `app=${names.deployment}`
      );

      return pods.body.items.map(pod => pod.metadata.name);
    } catch (error) {
      console.error(`Error getting pod names for chatId ${chatId}:`, error);
      return [];
    }
  }

  // ============================================================================
  // FILE SYNCHRONIZATION
  // ============================================================================

  /**
   * Update files in running pods using kubectl exec
   * 
   * This method:
   * 1. Updates files in all pod replicas
   * 2. Normalizes file paths (Windows -> Unix)
   * 3. Uses atomic writes (temp file -> move)
   * 4. Updates file timestamps to trigger webpack watchers
   * 5. Fixes next.config.js if it has deprecated configuration
   * 6. Triggers webpack rebuild by touching watched directories
   * 
   * @param {string} chatId - Chat ID
   * @param {Array<{path: string, content: string}>} files - Files to update
   * @returns {Promise<void>}
   */
  async updateFilesInPod(chatId, files) {
    const podNames = await this.getPodNames(chatId);
    
    if (podNames.length === 0) {
      console.warn(`No pods found for chatId ${chatId}, skipping file update`);
      return;
    }

    // Update files in all pods
    const updatePromises = podNames.map(async (podName) => {
      for (const file of files) {
        try {
          // Normalize path: convert Windows backslashes to forward slashes
          // Remove leading slashes and normalize
          let normalizedPath = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
          
          // Create directory structure if needed
          const dirPath = path.posix.dirname(normalizedPath);
          if (dirPath !== '.' && dirPath !== '/') {
            // Escape single quotes for shell
            const sanitizedDir = dirPath.replace(/'/g, "'\\''");
            await execAsync(
              `kubectl exec -n ${this.namespace} ${podName} -- sh -c "mkdir -p '/app/${sanitizedDir}'"`
            );
          }

          // Use base64 encoding to safely transfer file content
          // This avoids shell escaping issues with special characters
          const contentBase64 = Buffer.from(file.content, 'utf8').toString('base64');
          // Escape single quotes for shell
          const sanitizedPath = normalizedPath.replace(/'/g, "'\\''");
          
          // Write file using a more robust method:
          // 1. Write to a temporary file first
          // 2. Move it to the final location (atomic operation)
          // 3. Update timestamp to trigger file watchers
          const tempFile = `/tmp/${path.posix.basename(normalizedPath)}.${Date.now()}`;
          const writeCommand = `kubectl exec -n ${this.namespace} ${podName} -- sh -c "echo '${contentBase64}' | base64 -d > '${tempFile}' && mv '${tempFile}' '/app/${sanitizedPath}' && touch '/app/${sanitizedPath}'"`;
          
          await execAsync(writeCommand);
          
          console.log(`Updated file ${file.path} -> /app/${normalizedPath} in pod ${podName}`);
        } catch (error) {
          console.error(`Error updating file ${file.path} in pod ${podName}:`, error);
          // Try fallback method without temp file
          try {
            let normalizedPath = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
            const contentBase64 = Buffer.from(file.content, 'utf8').toString('base64');
            const sanitizedPath = normalizedPath.replace(/'/g, "'\\''");
            const fallbackCommand = `kubectl exec -n ${this.namespace} ${podName} -- sh -c "echo '${contentBase64}' | base64 -d > '/app/${sanitizedPath}' && touch '/app/${sanitizedPath}'"`;
            await execAsync(fallbackCommand);
            console.log(`Updated file ${file.path} -> /app/${normalizedPath} in pod ${podName} using fallback method`);
          } catch (fallbackError) {
            console.error(`Fallback method also failed for ${file.path} in pod ${podName}:`, fallbackError);
            // Continue with other files
          }
        }
      }
    });

    await Promise.all(updatePromises);
    console.log(`Updated ${files.length} files in ${podNames.length} pod(s) for chatId ${chatId}`);
    
    // Trigger Next.js to rebuild by touching files that webpack watches
    // Also update next.config.js polling interval if it's still set to 10 seconds
    const triggerPromises = podNames.map(async (podName) => {
      try {
        // First, check if next.config.js exists and fix it if it has deprecated webpackDevMiddleware
        try {
          const workspaceRoot = config.workspaceRoot || process.cwd();
          const templateConfigPath = path.join(workspaceRoot, 'backend', 'client_init', 'next.config.js');
          
          if (fs.existsSync(templateConfigPath)) {
            // Read the corrected next.config.js template
            const configContent = fs.readFileSync(templateConfigPath, 'utf8');
            
            // Encode config content to base64 for safe transfer
            const configBase64 = Buffer.from(configContent, 'utf8').toString('base64');
            
            // Check if pod has old config and fix it
            const checkAndFix = `kubectl exec -n ${this.namespace} ${podName} -- sh -c "if [ -f /app/next.config.js ] && grep -q 'webpackDevMiddleware' /app/next.config.js; then echo 'Fixing deprecated webpackDevMiddleware...'; echo '${configBase64}' | base64 -d > /app/next.config.js && echo 'Fixed next.config.js'; fi"`;
            await execAsync(checkAndFix).catch(() => {}); // Ignore errors
          }
        } catch (err) {
          console.warn(`Failed to fix next.config.js in pod ${podName}:`, err.message);
        }
        
        // Also update polling interval if it's still set to 10 seconds
        const updatePolling = `kubectl exec -n ${this.namespace} ${podName} -- sh -c "if [ -f /app/next.config.js ] && grep -q 'poll: 10000' /app/next.config.js; then sed -i 's/poll: 10000/poll: 1000/g' /app/next.config.js && echo 'Updated polling interval'; fi"`;
        await execAsync(updatePolling).catch(() => {}); // Ignore errors
        
        // Touch key directories and files that webpack watches
        // Touch the actual changed files again to ensure timestamps are updated
        for (const file of files) {
          try {
            let normalizedPath = file.path.replace(/\\/g, '/').replace(/^\/+/, '');
            const sanitizedPath = normalizedPath.replace(/'/g, "'\\''");
            await execAsync(
              `kubectl exec -n ${this.namespace} ${podName} -- sh -c "touch '/app/${sanitizedPath}' 2>/dev/null || true"`
            );
          } catch (err) {
            // Ignore individual file touch errors
          }
        }
        
        // Touch directories that webpack watches to trigger rebuild
        // Only touch directories/files that exist to avoid errors
        const touchDirs = `kubectl exec -n ${this.namespace} ${podName} -- sh -c "([ -d /app/pages ] && touch /app/pages) || true; ([ -d /app/app ] && touch /app/app) || true; ([ -d /app/components ] && touch /app/components) || true; ([ -d /app/src ] && touch /app/src) || true; ([ -f /app/next.config.js ] && touch /app/next.config.js) || true"`;
        await execAsync(touchDirs);
        
        console.log(`Triggered webpack rebuild in pod ${podName}`);
      } catch (error) {
        console.warn(`Failed to trigger rebuild in pod ${podName}:`, error.message);
      }
    });
    
    await Promise.all(triggerPromises);
    
    // Small delay to allow file system events to propagate and webpack to rebuild
    // Increased delay to account for webpack polling and rebuild time
    await new Promise(resolve => setTimeout(resolve, 2500));
  }

  // ============================================================================
  // STATUS AND MONITORING
  // ============================================================================

  /**
   * Get deployment status and ensure port-forwarding is active
   * 
   * Status values:
   * - 'running': Deployment is ready and all replicas are available
   * - 'stopped': Deployment is scaled to 0 replicas
   * - 'pending': Deployment exists but not all replicas are ready
   * - 'not-found': Deployment doesn't exist
   * 
   * For minikube, also ensures port-forwarding is active when status is 'running'
   * 
   * @param {string} chatId - Chat ID
   * @returns {Promise<Object>} Status info: { deploymentName, status, replicas, readyReplicas, availableReplicas, desiredReplicas, pods, url }
   */
  async getDeploymentStatus(chatId) {
    const names = this.getResourceNames(chatId);

    try {
      const deployment = await this.appsApi.readNamespacedDeployment(names.deployment, this.namespace);
      const pods = await this.getPodNames(chatId);

      const replicas = deployment.body.status.replicas || 0;
      const readyReplicas = deployment.body.status.readyReplicas || 0;
      const availableReplicas = deployment.body.status.availableReplicas || 0;
      const desiredReplicas = deployment.body.spec.replicas || 0;

      // Determine status:
      // - 'running' if desired replicas > 0 and all desired replicas are ready and available
      // - 'stopped' if desired replicas is 0
      // - 'pending' if desired replicas > 0 but not all are ready
      let status;
      if (desiredReplicas === 0) {
        status = 'stopped';
      } else if (readyReplicas > 0 && readyReplicas === desiredReplicas && availableReplicas >= desiredReplicas) {
        status = 'running';
      } else {
        status = 'pending';
      }

      // For minikube, ensure port-forward is running when deployment is ready
      if (status === 'running' && this.isIPAddress(config.baseDomain)) {
        // Try to start port-forward if not already running
        if (!portForwardManager.isPortForwardActive(chatId)) {
          try {
            // Wait for app to be ready before starting port-forward
            await this.waitForAppReady(chatId);
            await new Promise(resolve => setTimeout(resolve, 1000)); // Brief stabilization
            
            const pods = await this.getPodNames(chatId);
            if (pods.length > 0) {
              await portForwardManager.startPortForward(chatId, this.namespace, pods[0], 3000);
            }
          } catch (error) {
            console.warn(`Failed to start port-forward for ${chatId}:`, error.message);
            // Will fallback to NodePort in getIngressUrl
          }
        } else {
          // Verify existing port-forward is still alive
          if (!portForwardManager.isPortForwardActive(chatId)) {
            console.warn(`Port-forward process for ${chatId} died, attempting to restart...`);
            try {
              await this.waitForAppReady(chatId);
              await new Promise(resolve => setTimeout(resolve, 1000));
              
              const pods = await this.getPodNames(chatId);
              if (pods.length > 0) {
                await portForwardManager.restartPortForward(chatId, this.namespace, pods[0], 3000);
              }
            } catch (error) {
              console.warn(`Failed to restart port-forward for ${chatId}:`, error.message);
            }
          }
        }
      } else if (status === 'stopped' && this.isIPAddress(config.baseDomain)) {
        // Stop port-forward when deployment is stopped
        portForwardManager.stopPortForward(chatId);
      }

      return {
        deploymentName: names.deployment,
        status: status,
        replicas: replicas,
        readyReplicas: readyReplicas,
        availableReplicas: availableReplicas,
        desiredReplicas: desiredReplicas,
        pods: pods,
        url: await this.getIngressUrl(chatId),
      };
    } catch (error) {
      if (error.statusCode === 404) {
        return {
          status: 'not-found',
          replicas: 0,
          readyReplicas: 0,
          availableReplicas: 0,
          desiredReplicas: 0,
          pods: [],
          url: null,
        };
      }
      throw error;
    }
  }

  // ============================================================================
  // SCALING OPERATIONS
  // ============================================================================

  /**
   * Scale deployment to 0 replicas (stop)
   * 
   * Stops the application by scaling the deployment to 0 replicas.
   * Also stops port-forwarding if active.
   * 
   * @param {string} chatId - Chat ID
   * @returns {Promise<void>}
   */
  async scaleDeploymentToZero(chatId) {
    const names = this.getResourceNames(chatId);
    
    // Stop port-forwarding immediately when scaling to 0
    portForwardManager.stopPortForward(chatId);
    
    try {
      // Get current deployment
      const deployment = await this.appsApi.readNamespacedDeployment(names.deployment, this.namespace);
      
      // Update replica count to 0
      deployment.body.spec.replicas = 0;
      
      await this.appsApi.replaceNamespacedDeployment(
        names.deployment,
        this.namespace,
        deployment.body
      );
      
      console.log(`Scaled deployment ${names.deployment} to 0 replicas`);
    } catch (error) {
      console.error(`Error scaling deployment to 0 for chatId ${chatId}:`, error);
      throw error;
    }
  }

  /**
   * Scale deployment to 1 replica (start)
   * @param {string} chatId - Chat ID
   * @returns {Promise<void>}
   */
  async scaleDeploymentToOne(chatId) {
    const names = this.getResourceNames(chatId);
    
    try {
      // Get current deployment
      const deployment = await this.appsApi.readNamespacedDeployment(names.deployment, this.namespace);
      
      // Update replica count to 1
      deployment.body.spec.replicas = 1;
      
      await this.appsApi.replaceNamespacedDeployment(
        names.deployment,
        this.namespace,
        deployment.body
      );
      
      console.log(`Scaled deployment ${names.deployment} to 1 replica`);
      
      // Wait for deployment to be ready
      await this.waitForDeploymentReady(chatId);
      
      // Wait for app to be listening on port 3000
      await this.waitForAppReady(chatId);
      
      // Give app a moment to stabilize
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Start port-forward for minikube (app is ready now)
      if (this.isIPAddress(config.baseDomain)) {
        try {
          const pods = await this.getPodNames(chatId);
          if (pods.length > 0) {
            await portForwardManager.startPortForward(chatId, this.namespace, pods[0], 3000);
          }
        } catch (error) {
          console.warn(`Failed to start port-forward for ${chatId}:`, error.message);
        }
      }
    } catch (error) {
      console.error(`Error scaling deployment to 1 for chatId ${chatId}:`, error);
      throw error;
    }
  }

  /**
   * Restart deployment by triggering a rolling update
   * 
   * Forces Kubernetes to restart all pods by updating a restart annotation.
   * Ensures port-forwarding is restarted after the new pods are ready.
   * 
   * @param {string} chatId - Chat ID
   * @returns {Promise<void>}
   */
  async restartDeployment(chatId) {
    const names = this.getResourceNames(chatId);
    
    // Stop port-forwarding before restart
    portForwardManager.stopPortForward(chatId);
    
    try {
      // Get current deployment
      const deployment = await this.appsApi.readNamespacedDeployment(names.deployment, this.namespace);
      
      // Trigger rolling restart by updating an annotation
      // This forces Kubernetes to restart all pods
      if (!deployment.body.spec.template.metadata.annotations) {
        deployment.body.spec.template.metadata.annotations = {};
      }
      
      deployment.body.spec.template.metadata.annotations['kubectl.kubernetes.io/restartedAt'] = 
        new Date().toISOString();
      
      await this.appsApi.replaceNamespacedDeployment(
        names.deployment,
        this.namespace,
        deployment.body
      );
      
      console.log(`Restarted deployment ${names.deployment}`);
      
      // Wait for deployment to be ready
      await this.waitForDeploymentReady(chatId);
      
      // Wait for app to be listening on port 3000
      await this.waitForAppReady(chatId);
      
      // Give app a moment to stabilize
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Restart port-forward for minikube
      if (this.isIPAddress(config.baseDomain)) {
        try {
          const pods = await this.getPodNames(chatId);
          if (pods.length > 0) {
            await portForwardManager.startPortForward(chatId, this.namespace, pods[0], 3000);
          }
        } catch (error) {
          console.warn(`Failed to restart port-forward for ${chatId}:`, error.message);
        }
      }
    } catch (error) {
      console.error(`Error restarting deployment for chatId ${chatId}:`, error);
      throw error;
    }
  }

  // ============================================================================
  // CLEANUP OPERATIONS
  // ============================================================================

  /**
   * Delete all Kubernetes resources for a chatId
   * 
   * Deletes (in order):
   * 1. Ingress
   * 2. Service
   * 3. Deployment (cascades to pods)
   * 
   * Also stops port-forwarding if active.
   * 
   * @param {string} chatId - Chat ID
   * @returns {Promise<void>}
   */
  async deleteDeployment(chatId) {
    const names = this.getResourceNames(chatId);

    // Stop port-forwarding
    portForwardManager.stopPortForward(chatId);

    try {
      // Delete Ingress
      try {
        await this.networkingApi.deleteNamespacedIngress(names.ingress, this.namespace);
        console.log(`Deleted Ingress ${names.ingress} for chatId ${chatId}`);
      } catch (error) {
        if (error.statusCode !== 404) {
          console.error(`Error deleting Ingress:`, error);
        }
      }

      // Delete Service
      try {
        await this.coreApi.deleteNamespacedService(names.service, this.namespace);
        console.log(`Deleted Service ${names.service} for chatId ${chatId}`);
      } catch (error) {
        if (error.statusCode !== 404) {
          console.error(`Error deleting Service:`, error);
        }
      }

      // Delete Deployment (this will cascade delete pods)
      try {
        await this.appsApi.deleteNamespacedDeployment(names.deployment, this.namespace);
        console.log(`Deleted Deployment ${names.deployment} for chatId ${chatId}`);
      } catch (error) {
        if (error.statusCode !== 404) {
          console.error(`Error deleting Deployment:`, error);
        }
      }
    } catch (error) {
      console.error(`Error deleting Kubernetes resources for chatId ${chatId}:`, error);
      throw error;
    }
  }
}

// Singleton instance
export const kubernetesService = new KubernetesService();

