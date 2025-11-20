import path from 'path';
import os from 'os';

export const config = {
  port: process.env.PORT || 3002,
  backendUrl: process.env.BACKEND_URL || 'http://localhost:3001',
  workspaceRoot: process.env.WORKSPACE_ROOT || path.join(process.cwd(), '..'),
  jwtSecret: process.env.JWT_SECRET || 'your-secret-key-change-in-production',
  allowedOrigin: process.env.ALLOWED_ORIGIN || 'http://localhost:3000',
  // S3 Configuration
  // Set AWS_S3_BUCKET to empty string to disable S3 functionality
  s3Bucket: process.env.AWS_S3_BUCKET || 'lovable-apps',
  s3Region: process.env.AWS_REGION || 'us-east-1',
  // S3 is enabled if bucket is configured
  s3Enabled: !!(process.env.AWS_S3_BUCKET && process.env.AWS_S3_BUCKET.trim() !== ''),
  // Kubernetes Configuration
  kubeconfigPath: process.env.KUBECONFIG || path.join(os.homedir(), '.kube', 'config'),
  namespace: process.env.K8S_NAMESPACE || 'default',
  baseDomain: process.env.K8S_BASE_DOMAIN || 'localhost',
  imagePullPolicy: process.env.K8S_IMAGE_PULL_POLICY || 'IfNotPresent',
  baseImage: process.env.K8S_BASE_IMAGE || 'nextjs-app:latest',
};

