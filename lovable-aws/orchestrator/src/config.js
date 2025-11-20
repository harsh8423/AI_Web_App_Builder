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
  // AWS EKS Configuration
  eksClusterName: process.env.AWS_EKS_CLUSTER_NAME || 'lovable-cluster',
  eksRegion: process.env.AWS_EKS_REGION || process.env.AWS_REGION || 'us-east-1',
  // ECR Configuration
  ecrRepository: process.env.AWS_ECR_REPOSITORY || '471112964310.dkr.ecr.us-east-1.amazonaws.com/nextjs-app',
  ecrRegion: process.env.AWS_ECR_REGION || process.env.AWS_REGION || 'us-east-1',
  // Kubernetes Configuration
  namespace: process.env.K8S_NAMESPACE || 'default',
  baseDomain: process.env.K8S_BASE_DOMAIN || 'ourproject.tech',
  imagePullPolicy: process.env.K8S_IMAGE_PULL_POLICY || 'IfNotPresent',
  baseImage: process.env.K8S_BASE_IMAGE || 'nextjs-app:latest',
  // Ingress Configuration
  ingressClass: process.env.K8S_INGRESS_CLASS || 'alb',
  ingressScheme: process.env.K8S_INGRESS_SCHEME || 'internet-facing',
  serviceAccount: process.env.K8S_SERVICE_ACCOUNT || 'my-app-sa',
  albGroupName: process.env.K8S_ALB_GROUP_NAME || 'app-alb',
  acmCertificateArn: process.env.K8S_ACM_CERTIFICATE_ARN || 'arn:aws:acm:us-east-1:471112964310:certificate/3078b0e2-4b32-4289-b3f6-6948650cd60d',
  // Legacy kubeconfig path (for fallback or local development)
  kubeconfigPath: process.env.KUBECONFIG || path.join(os.homedir(), '.kube', 'config'),
};

