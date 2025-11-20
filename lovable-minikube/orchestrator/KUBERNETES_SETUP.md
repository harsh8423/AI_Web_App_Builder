# Kubernetes Setup Guide

This guide explains how to set up the Kubernetes integration for the orchestrator service.

## Prerequisites

1. **Minikube** installed and running
2. **kubectl** configured to connect to your minikube cluster
3. **Docker image** `nextjs-app:latest` built and available in minikube

## Setup Steps

### 1. Install NGINX Ingress Controller

```bash
# Enable ingress addon in minikube
minikube addons enable ingress

# Verify ingress controller is running
kubectl get pods -n ingress-nginx
```

### 2. Build and Load Docker Image

```bash
# Build the base image
cd backend/client_init
docker build -f Dockerfile.dev -t nextjs-app:latest .

# Load image into minikube
minikube image load nextjs-app:latest

# Verify image is available
minikube image ls | grep nextjs-app
```

### 3. Configure AWS Credentials (for S3 access in init container)

Create a Kubernetes secret with AWS credentials for the init container to download from S3:

```bash
kubectl create secret generic aws-credentials \
  --from-literal=aws-access-key-id=YOUR_ACCESS_KEY \
  --from-literal=aws-secret-access-key=YOUR_SECRET_KEY \
  --namespace=default
```

**Note:** This secret is optional. If not provided, the init container will use IAM roles or environment variables.

### 4. Configure Environment Variables

Set the following environment variables for the orchestrator:

```bash
export K8S_NAMESPACE=default
export K8S_BASE_DOMAIN=localhost
export K8S_IMAGE_PULL_POLICY=IfNotPresent
export K8S_BASE_IMAGE=nextjs-app:latest
export AWS_S3_BUCKET=lovable-apps
export AWS_REGION=us-east-1
```

### 5. Get Ingress IP (for minikube)

```bash

# this is automatically configured don't need to execute explicitly
# Get minikube IP
minikube ip

# Or use port forwarding
minikube tunnel
```

Update your `/etc/hosts` or use the minikube IP directly in `K8S_BASE_DOMAIN`.

## Architecture

### Resource Structure per ChatId

Each chatId gets its own set of Kubernetes resources:

- **Deployment**: `app-{chatId}` - Manages pods running the application
- **Service**: `app-{chatId}` - ClusterIP service exposing port 80
- **Ingress**: `app-{chatId}` - Routes traffic to `/chat/{chatId}/*`
- **HPA**: `app-{chatId}` - Horizontal Pod Autoscaler (1-5 replicas)

### Init Container

The init container downloads the project from S3 before the main container starts:
- Uses `amazon/aws-cli:latest` image
- Downloads from `s3://{bucket}/projects/{chatId}/`
- Copies files to shared EmptyDir volume at `/app`

### File Updates

When files are updated via `/api/files/edit`:
1. Files are written locally on orchestrator
2. Files are synced to all pod replicas using `kubectl exec`
3. Files are base64 encoded to avoid shell escaping issues

### Auto-Scaling

HPA is configured to scale based on:
- **CPU utilization**: Target 70%
- **Memory utilization**: Target 80%
- **Min replicas**: 1
- **Max replicas**: 5

## Testing

1. Start a session: `POST /api/session/start`
2. Build a project: `POST /api/files/write`
3. Run the app: `POST /api/docker/run/{chatId}`
4. Check status: `GET /api/docker/status/{chatId}`
5. Access app: `http://localhost/chat/{chatId}` (or use minikube IP)

## Troubleshooting

### Pods not starting

```bash
# Check pod logs
kubectl logs -l app=app-{chatId} -n default

# Check init container logs
kubectl logs -l app=app-{chatId} -n default -c s3-downloader
```

### Files not syncing

- Verify `kubectl` is accessible from orchestrator
- Check orchestrator has permissions to exec into pods
- Verify base64 encoding is working: `echo 'test' | base64`

### Ingress not routing

```bash
# Check ingress status
kubectl get ingress -n default

# Check ingress controller logs
kubectl logs -n ingress-nginx -l app.kubernetes.io/component=controller
```

## Production (EKS) Considerations

1. **Image Registry**: Push `nextjs-app:latest` to ECR or Docker Hub
2. **Service Account**: Create service account with proper RBAC permissions
3. **Ingress Class**: Use ALB or NLB ingress controller for AWS
4. **Secrets**: Use AWS Secrets Manager or Parameter Store for credentials
5. **Network Policies**: Configure network policies for pod isolation
6. **Resource Limits**: Adjust CPU/memory limits based on workload



