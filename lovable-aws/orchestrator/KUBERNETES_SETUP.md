# Kubernetes Setup Guide (AWS EKS)

This guide explains how to set up the Kubernetes integration for the orchestrator service using AWS EKS.

## Prerequisites

1. **AWS Account** with appropriate permissions
2. **AWS CLI** installed and configured
3. **kubectl** installed
4. **eksctl** or AWS Console access for cluster creation
5. **Docker image** `nextjs-app:latest` built and pushed to ECR

## AWS Infrastructure Setup

### 1. Create EKS Cluster

Create an EKS cluster using one of the following methods:

#### Option A: Using eksctl

```bash
eksctl create cluster \
  --name lovable-cluster \
  --region us-east-1 \
  --node-type t3.medium \
  --nodes 3 \
  --nodes-min 2 \
  --nodes-max 5
```

#### Option B: Using AWS Console

1. Navigate to EKS service in AWS Console
2. Click "Create cluster"
3. Configure:
   - Cluster name: `lovable-cluster`
   - Kubernetes version: 1.28 or higher
   - Select VPC and subnets
   - Configure node groups (EC2 instances or Fargate)

### 2. Configure kubectl

```bash
aws eks update-kubeconfig --name lovable-cluster --region us-east-1
```

Verify connection:
```bash
kubectl get nodes
```

### 3. Create ECR Repository

```bash
aws ecr create-repository \
  --repository-name nextjs-app \
  --region us-east-1
```

Get the repository URI:
```bash
aws ecr describe-repositories --repository-names nextjs-app --region us-east-1
```

Build and push the image:
```bash
# Get ECR login token
aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin <account-id>.dkr.ecr.us-east-1.amazonaws.com

# Build image
cd backend/client_init
docker build -f Dockerfile.dev -t nextjs-app:latest .

# Tag for ECR
docker tag nextjs-app:latest <account-id>.dkr.ecr.us-east-1.amazonaws.com/nextjs-app:latest

# Push to ECR
docker push <account-id>.dkr.ecr.us-east-1.amazonaws.com/nextjs-app:latest
```

### 4. Install AWS Load Balancer Controller

The AWS Load Balancer Controller manages ALB/NLB resources for Ingress.

#### Install using Helm (recommended)

```bash
# Add EKS chart repo
helm repo add eks https://aws.github.io/eks-charts
helm repo update

# Install AWS Load Balancer Controller
helm install aws-load-balancer-controller eks/aws-load-balancer-controller \
  -n kube-system \
  --set clusterName=lovable-cluster \
  --set serviceAccount.create=false \
  --set serviceAccount.name=aws-load-balancer-controller
```

#### Create IAM Policy for Load Balancer Controller

Create an IAM policy for the controller to manage ALBs:

```bash
# Download IAM policy
curl -O https://raw.githubusercontent.com/kubernetes-sigs/aws-load-balancer-controller/v2.7.0/docs/install/iam_policy.json

# Create IAM policy
aws iam create-policy \
  --policy-name AWSLoadBalancerControllerIAMPolicy \
  --policy-document file://iam_policy.json

# Attach policy to controller service account
# (Get policy ARN from previous command output)

eksctl utils associate-iam-oidc-provider --region=us-east-1 --cluster=lovable-cluster --approve


eksctl create iamserviceaccount \
  --cluster=lovable-cluster \
  --namespace=kube-system \
  --name=aws-load-balancer-controller \
  --attach-policy-arn=arn:aws:iam::<account-id>:policy/AWSLoadBalancerControllerIAMPolicy \
  --override-existing-serviceaccounts \
  --approve
```

### 5. Configure IAM Roles for Service Accounts (IRSA) for S3 Access

Create a service account with IRSA for pods to access S3:

```bash
# Create IAM policy for S3 access
cat > s3-policy.json <<EOF
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "s3:GetObject",
        "s3:PutObject",
        "s3:DeleteObject",
        "s3:ListBucket"
      ],
      "Resource": [
        "arn:aws:s3:::lovable-apps/*",
        "arn:aws:s3:::lovable-apps"
      ]
    }
  ]
}
EOF

aws iam create-policy \
  --policy-name EKSS3AccessPolicy \
  --policy-document file://s3-policy.json

# Create service account with IRSA
eksctl create iamserviceaccount \
  --cluster=lovable-cluster \
  --namespace=default \
  --name=app-service-account \
  --attach-policy-arn=arn:aws:iam::<account-id>:policy/EKSS3AccessPolicy \
  --approve
```

### 6. Request ACM Wildcard SSL Certificate

```bash
# Request certificate
aws acm request-certificate \
  --domain-name "*.xyz.com" \
  --subject-alternative-names "xyz.com" \
  --validation-method DNS \
  --region us-east-1

# Get certificate ARN (save this for environment variable)
aws acm list-certificates --region us-east-1
```

Validate the certificate by creating DNS records in Route53 (or your DNS provider).

### 7. Configure Wildcard DNS

Create a wildcard DNS record pointing to your ALB (will be created after first ingress):

```bash
# Using Route53 (replace with your hosted zone ID)
aws route53 change-resource-record-sets \
  --hosted-zone-id Z123456789 \
  --change-batch '{
    "Changes": [{
      "Action": "UPSERT",
      "ResourceRecordSet": {
        "Name": "*.xyz.com",
        "Type": "CNAME",
        "TTL": 300,
        "ResourceRecords": [{"Value": "<alb-dns-name>"}]
      }
    }]
  }'
```

**Note:** The ALB DNS name will be created after the first ingress is created. You may need to update this DNS record after creating your first ingress, or use external-dns controller for automatic updates.

## Environment Configuration

### Option 1: Using .env file (Recommended for Local Development)

Create a `.env` file in the `orchestrator` directory with the following variables:

```bash
# AWS Credentials (Required for EKS and S3 access)
AWS_ACCESS_KEY_ID=your-access-key-id
AWS_SECRET_ACCESS_KEY=your-secret-access-key

# AWS Region (used by all AWS services)
AWS_REGION=us-east-1

# EKS Configuration
AWS_EKS_CLUSTER_NAME=lovable-cluster
AWS_EKS_REGION=us-east-1

# ECR Configuration
AWS_ECR_REPOSITORY=471112964310.dkr.ecr.us-east-1.amazonaws.com/nextjs-app
AWS_ECR_REGION=us-east-1

# S3 Configuration
AWS_S3_BUCKET=lovable-apps

# Kubernetes Configuration
K8S_NAMESPACE=default
K8S_BASE_DOMAIN=ourproject.tech
K8S_IMAGE_PULL_POLICY=IfNotPresent
K8S_BASE_IMAGE=nextjs-app:latest

# Ingress Configuration
K8S_INGRESS_CLASS=alb
K8S_INGRESS_SCHEME=internet-facing
K8S_SERVICE_ACCOUNT=app-service-account
K8S_ALB_GROUP_NAME=app-alb
K8S_ACM_CERTIFICATE_ARN=arn:aws:acm:us-east-1:471112964310:certificate/3078b0e2-4b32-4289-b3f6-6948650cd60d

# Optional: Custom kubeconfig path (defaults to ~/.kube/config)
# KUBECONFIG=C:\Users\YourUser\.kube\config

# Orchestrator Configuration
PORT=3002
BACKEND_URL=http://localhost:3001
ALLOWED_ORIGIN=http://localhost:3000
```

**Important Security Notes**:
- Never commit the `.env` file to version control (it should be in `.gitignore`)
- Use IAM roles with minimal required permissions
- For production, use IAM roles instead of access keys when possible

### Option 2: Using Environment Variables (Production)

Set the following environment variables in your production environment:

```bash
export AWS_ACCESS_KEY_ID=your-access-key-id
export AWS_SECRET_ACCESS_KEY=your-secret-access-key
export AWS_EKS_CLUSTER_NAME=lovable-cluster
export AWS_EKS_REGION=us-east-1
export AWS_ECR_REPOSITORY=<account-id>.dkr.ecr.us-east-1.amazonaws.com/nextjs-app
export AWS_ECR_REGION=us-east-1
export K8S_NAMESPACE=default
export K8S_BASE_DOMAIN=xyz.com
export K8S_IMAGE_PULL_POLICY=Always
export K8S_INGRESS_CLASS=alb
export K8S_INGRESS_SCHEME=internet-facing
export K8S_SERVICE_ACCOUNT=app-service-account
export K8S_ALB_GROUP_NAME=app-alb
export K8S_ACM_CERTIFICATE_ARN=arn:aws:acm:us-east-1:<account-id>:certificate/<cert-id>
export AWS_S3_BUCKET=lovable-apps
export AWS_REGION=us-east-1
```

### How AWS Credentials are Used

The orchestrator uses AWS credentials for:

1. **EKS Access**: When you run `aws eks update-kubeconfig`, the AWS CLI uses your credentials to generate kubeconfig entries. The orchestrator then uses this kubeconfig to authenticate with the EKS cluster.

2. **S3 Access**: The S3 service uses AWS SDK which automatically loads credentials from:
   - Environment variables (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`)
   - IAM role (if running on EC2/Lambda/EKS)
   - Shared credentials file (`~/.aws/credentials`)

3. **ECR Access**: Kubernetes nodes pull images from ECR using IRSA (IAM Roles for Service Accounts), not direct credentials.

**To get your AWS Access Key ID and Secret Access Key**:

1. Log in to AWS Console
2. Go to IAM → Users → Select your user
3. Click "Security credentials" tab
4. Click "Create access key"
5. Choose "Command Line Interface (CLI)"
6. Download or copy the Access Key ID and Secret Access Key
7. Add them to your `.env` file

**Note**: Before running the orchestrator, ensure you've run:
```bash
aws eks update-kubeconfig --name lovable-cluster --region us-east-1
```

This command uses your AWS credentials to configure kubectl to access your EKS cluster.

## Architecture

### Resource Structure per ChatId

Each chatId gets its own set of Kubernetes resources:

- **Deployment**: `app-{chatId}` - Manages pods running the application
- **Service**: `app-{chatId}` - ClusterIP service exposing port 80
- **Ingress**: `app-{chatId}` - Routes traffic from `{chatId}.xyz.com` to the service
- **Subdomain**: `{chatId}.xyz.com` - Each app gets its own subdomain

### Init Container

The init container downloads the project from S3 before the main container starts:
- Uses `amazon/aws-cli:latest` image
- Downloads from `s3://{bucket}/projects/{chatId}/`
- Uses IRSA (IAM Role for Service Accounts) for S3 access (no secrets needed)
- Copies files to shared EmptyDir volume at `/app`

### File Updates

When files are updated via `/api/files/edit`:
1. Files are written locally on orchestrator
2. Files are synced to all pod replicas using `kubectl exec`
3. Files are base64 encoded to avoid shell escaping issues

### Subdomain Routing

- Each user app gets a unique subdomain: `{chatId}.xyz.com`
- All subdomains route through a shared ALB (via `group.name` annotation)
- Wildcard DNS (`*.xyz.com`) points to the ALB
- SSL/TLS termination at ALB using ACM wildcard certificate
- No path rewriting needed (subdomain handles routing)

### Shared ALB Configuration

Multiple ingresses share a single ALB using the `alb.ingress.kubernetes.io/group.name` annotation. This:
- Reduces costs (one ALB instead of many)
- Simplifies DNS configuration (single wildcard record)
- Improves resource utilization

## Testing

1. Start a session: `POST /api/session/start`
2. Build a project: `POST /api/files/write`
3. Run the app: `POST /api/docker/run/{chatId}`
4. Check status: `GET /api/docker/status/{chatId}`
5. Access app: `https://{chatId}.xyz.com` (or HTTP if no SSL configured)

## Troubleshooting

### 401 Unauthorized Error

If you're getting 401 errors when trying to create deployments:

**Root Cause**: Your AWS IAM user/role is not authorized to access the EKS cluster.

**Solution**: Add your IAM user/role to the EKS cluster's aws-auth ConfigMap:

```bash
# Option 1: Using eksctl (recommended)
eksctl create iamidentitymapping \
  --cluster lovable-cluster \
  --region us-east-1 \
  --arn arn:aws:iam::471112964310:user/YOUR_USER_NAME \
  --group system:masters \
  --username admin

# Option 2: Manually edit the aws-auth ConfigMap
kubectl edit configmap aws-auth -n kube-system
```

For manual edit, add your user to the `mapUsers` section:
```yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: aws-auth
  namespace: kube-system
data:
  mapUsers: |
    - userarn: arn:aws:iam::471112964310:user/YOUR_USER_NAME
      username: admin
      groups:
        - system:masters
```

**Verify access**:
```bash
# Check current AWS identity
aws sts get-caller-identity

# Check cluster access
kubectl get nodes

# View aws-auth ConfigMap
kubectl get configmap aws-auth -n kube-system -o yaml
```

### AWS Load Balancer Controller Webhook Error (500 Internal Server Error)

If you're getting a 500 error with message `failed calling webhook "mservice.elbv2.k8s.aws": no endpoints available for service "aws-load-balancer-webhook-service"`:

**Root Cause**: The AWS Load Balancer Controller is not installed or its pods are not running. Kubernetes is trying to call the controller's webhook to validate Service resources, but the webhook service has no endpoints (no pods backing it).

**Solution Steps**:

1. **Check if AWS Load Balancer Controller is installed**:
```bash
# Check for controller pods
kubectl get pods -n kube-system | grep aws-load-balancer-controller

# Check pod status
kubectl get pods -n kube-system -l app.kubernetes.io/name=aws-load-balancer-controller
```

2. **If pods don't exist or are not running, install the controller**:

First, ensure Helm is installed:
```bash
# Install Helm (if not already installed)
# Windows (using Chocolatey)
choco install kubernetes-helm

# Or download from https://helm.sh/docs/intro/install/
```

Then install the AWS Load Balancer Controller:
```bash
# Add EKS chart repository
helm repo add eks https://aws.github.io/eks-charts
helm repo update

# Create IAM policy for Load Balancer Controller (if not already created)
curl -O https://raw.githubusercontent.com/kubernetes-sigs/aws-load-balancer-controller/v2.7.0/docs/install/iam_policy.json

aws iam create-policy \
  --policy-name AWSLoadBalancerControllerIAMPolicy \
  --policy-document file://iam_policy.json

# Note the Policy ARN from the output above, then create service account with IRSA
# Replace <account-id> and <policy-arn> with your values
eksctl create iamserviceaccount \
  --cluster=lovable-cluster \
  --namespace=kube-system \
  --name=aws-load-balancer-controller \
  --attach-policy-arn=arn:aws:iam::<account-id>:policy/AWSLoadBalancerControllerIAMPolicy \
  --override-existing-serviceaccounts \
  --approve

# Install the controller
helm install aws-load-balancer-controller eks/aws-load-balancer-controller \
  -n kube-system \
  --set clusterName=lovable-cluster \
  --set serviceAccount.create=false \
  --set serviceAccount.name=aws-load-balancer-controller \
  --set region=us-east-1
```

3. **Verify installation**:
```bash
# Check pods are running
kubectl get pods -n kube-system -l app.kubernetes.io/name=aws-load-balancer-controller

# Check webhook service has endpoints
kubectl get endpoints -n kube-system aws-load-balancer-webhook-service

# Check controller logs
kubectl logs -n kube-system -l app.kubernetes.io/name=aws-load-balancer-controller
```

4. **If pods exist but are not running, check logs**:
```bash
# View pod logs
kubectl logs -n kube-system -l app.kubernetes.io/name=aws-load-balancer-controller

# Check pod events
kubectl describe pod -n kube-system -l app.kubernetes.io/name=aws-load-balancer-controller
```

5. **Common issues**:
   - **IAM permissions**: Ensure the service account has the correct IAM policy attached
   - **Cluster name mismatch**: Verify `clusterName` in Helm install matches your actual cluster name
   - **Region mismatch**: Ensure the region matches your EKS cluster region

**Note**: The AWS Load Balancer Controller is required for ALB ingress to work. Without it, Kubernetes cannot create Services that will be used with ALB ingress, even if you're creating ClusterIP services.

### Pods not starting

```bash
# Check pod logs
kubectl logs -l app=app-{chatId} -n default

# Check init container logs
kubectl logs -l app=app-{chatId} -n default -c s3-downloader

# Check pod events
kubectl describe pod -l app=app-{chatId} -n default
```

### S3 access issues

- Verify IRSA is configured: `kubectl describe serviceaccount app-service-account`
- Check IAM role annotations: `kubectl get serviceaccount app-service-account -o yaml`
- Verify IAM policy permissions
- Check init container logs for AWS errors

### Ingress not routing

```bash
# Check ingress status
kubectl get ingress -n default

# Check ingress details
kubectl describe ingress app-{chatId} -n default

# Check ALB controller logs
kubectl logs -n kube-system -l app.kubernetes.io/name=aws-load-balancer-controller

# Verify ALB was created
aws elbv2 describe-load-balancers --region us-east-1
```

### DNS not resolving

- Verify wildcard DNS record exists: `dig *.xyz.com`
- Check DNS propagation: `nslookup {chatId}.xyz.com`
- Verify ALB DNS name matches DNS record
- Check Route53 hosted zone configuration

### Certificate issues

- Verify certificate is validated: `aws acm describe-certificate --certificate-arn <arn> --region us-east-1`
- Check certificate is in the correct region (us-east-1 for ALB)
- Verify certificate ARN in ingress annotations

### Files not syncing

- Verify `kubectl` is accessible from orchestrator
- Check orchestrator has permissions to exec into pods
- Verify base64 encoding is working: `echo 'test' | base64`
- Check pod is running: `kubectl get pods -l app=app-{chatId}`

## Security Considerations

1. **IRSA**: Uses IAM Roles for Service Accounts instead of AWS credentials in secrets
2. **Network Policies**: Consider implementing network policies for pod isolation
3. **Security Groups**: Ensure ALB and pod security groups are properly configured
4. **SSL/TLS**: Always use HTTPS in production with ACM certificates
5. **RBAC**: Configure proper RBAC for service accounts

## Cost Optimization

- **Shared ALB**: Use `group.name` annotation to share one ALB across all ingresses
- **Auto-Scaling**: Configure HPA to scale pods based on resource usage
- **Spot Instances**: Consider using Spot instances for node groups (optional)
- **Resource Limits**: Set appropriate CPU/memory limits to avoid over-provisioning

## Migration from Minikube

If migrating from minikube:

1. Update environment variables (see above)
2. Ensure EKS cluster is accessible
3. Push images to ECR
4. Update service account configuration
5. Test with a single deployment before scaling

## Additional Resources

- [AWS EKS User Guide](https://docs.aws.amazon.com/eks/latest/userguide/)
- [AWS Load Balancer Controller](https://kubernetes-sigs.github.io/aws-load-balancer-controller/)
- [IAM Roles for Service Accounts](https://docs.aws.amazon.com/eks/latest/userguide/iam-roles-for-service-accounts.html)
- [ECR User Guide](https://docs.aws.amazon.com/ecr/latest/userguide/)

## Complete Cleanup - Delete All AWS Resources

**⚠️ WARNING: This section will permanently delete all AWS resources created for this setup. This action cannot be undone and will result in complete data loss.**

Use this cleanup guide when you want to:
- Stop all services and avoid AWS charges
- Remove the entire setup for testing or migration
- Clean up resources after development/testing

**Before proceeding, ensure you have:**
- Backed up any important data from S3 buckets
- Saved any important configuration or certificates
- Confirmed that no other services depend on these resources

### Step 1: Delete Kubernetes Resources

Deleting Kubernetes resources will automatically clean up associated ALBs created by ingress resources.

```bash
# Set your namespace (default is 'default')
NAMESPACE=default
CLUSTER_NAME=lovable-cluster
REGION=us-east-1

# Delete all deployments, services, and ingresses in the namespace
# This will automatically delete ALBs created by ingress resources
kubectl delete deployments --all -n $NAMESPACE
kubectl delete services --all -n $NAMESPACE
kubectl delete ingress --all -n $NAMESPACE

# Verify all resources are deleted
kubectl get all -n $NAMESPACE
kubectl get ingress -n $NAMESPACE
```

**Note:** Wait a few minutes for ALBs to be deleted automatically by the AWS Load Balancer Controller after deleting ingresses.

### Step 2: Delete AWS Load Balancer Controller

```bash
# Uninstall AWS Load Balancer Controller using Helm
helm uninstall aws-load-balancer-controller -n kube-system

# Verify it's removed
kubectl get pods -n kube-system | grep aws-load-balancer-controller
```

### Step 3: Delete EKS Cluster

#### Option A: Using eksctl (Recommended)

```bash
# Delete the entire cluster (this will delete node groups, networking, etc.)
eksctl delete cluster \
  --name $CLUSTER_NAME \
  --region $REGION

# Verify cluster is deleted
aws eks list-clusters --region $REGION
```

#### Option B: Using AWS Console

1. Navigate to EKS service in AWS Console
2. Select the cluster `lovable-cluster`
3. Click "Delete"
4. Type the cluster name to confirm
5. Wait for deletion to complete (10-15 minutes)

#### Option C: Manual Cleanup (if eksctl delete fails)

If the cluster deletion fails or gets stuck, manually delete components:

```bash
# List and delete node groups first
aws eks list-nodegroups --cluster-name $CLUSTER_NAME --region $REGION

# For each node group (replace NODEGROUP_NAME):
aws eks delete-nodegroup \
  --cluster-name $CLUSTER_NAME \
  --nodegroup-name NODEGROUP_NAME \
  --region $REGION

# Wait for node groups to be deleted, then delete cluster
aws eks delete-cluster \
  --name $CLUSTER_NAME \
  --region $REGION
```

### Step 4: Delete Remaining ALBs and Target Groups

If any ALBs remain after deleting ingresses, delete them manually:

```bash
# List all ALBs
aws elbv2 describe-load-balancers --region $REGION --query 'LoadBalancers[*].[LoadBalancerName,LoadBalancerArn]' --output table

# Delete each ALB (replace LOAD_BALANCER_ARN with actual ARN)
aws elbv2 delete-load-balancer \
  --load-balancer-arn LOAD_BALANCER_ARN \
  --region $REGION

# List and delete target groups
aws elbv2 describe-target-groups --region $REGION --query 'TargetGroups[*].[TargetGroupName,TargetGroupArn]' --output table

# Delete target groups (replace TARGET_GROUP_ARN)
aws elbv2 delete-target-group \
  --target-group-arn TARGET_GROUP_ARN \
  --region $REGION
```

### Step 5: Delete ECR Repository

```bash
# Get your account ID (if not already known)
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

# List images in the repository
aws ecr list-images \
  --repository-name nextjs-app \
  --region $REGION

# Delete all images in the repository
aws ecr batch-delete-image \
  --repository-name nextjs-app \
  --region $REGION \
  --image-ids imageTag=latest

# Delete the repository
aws ecr delete-repository \
  --repository-name nextjs-app \
  --region $REGION \
  --force

# Verify repository is deleted
aws ecr describe-repositories --region $REGION | grep nextjs-app
```

### Step 6: Delete S3 Bucket

**⚠️ Warning: This will permanently delete all data in the S3 bucket.**

```bash
# Set bucket name
BUCKET_NAME=lovable-apps

# List all objects in the bucket
aws s3 ls s3://$BUCKET_NAME --recursive

# Delete all objects in the bucket
aws s3 rm s3://$BUCKET_NAME --recursive

# Delete the bucket
aws s3 rb s3://$BUCKET_NAME --force

# Verify bucket is deleted
aws s3 ls | grep $BUCKET_NAME
```

### Step 7: Delete ACM Certificates (Optional)

Certificates are free, but you can delete them if not used elsewhere:

```bash
# List certificates
aws acm list-certificates --region $REGION

# Delete certificate (replace CERTIFICATE_ARN with actual ARN)
aws acm delete-certificate \
  --certificate-arn CERTIFICATE_ARN \
  --region $REGION

# Note: Certificate ARN format: arn:aws:acm:us-east-1:ACCOUNT_ID:certificate/CERT_ID
```

### Step 8: Delete IAM Roles and Policies

#### Delete IAM Service Accounts

```bash
# Delete IAM service account for Load Balancer Controller
eksctl delete iamserviceaccount \
  --cluster $CLUSTER_NAME \
  --region $REGION \
  --name aws-load-balancer-controller \
  --namespace kube-system

# Delete IAM service account for app pods
eksctl delete iamserviceaccount \
  --cluster $CLUSTER_NAME \
  --region $REGION \
  --name app-service-account \
  --namespace default

# Note: If cluster is already deleted, you'll need to delete roles manually (see below)
```

#### Delete IAM Policies

```bash
# Get your account ID
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

# List all policies (find the ones you created)
aws iam list-policies --scope Local --query 'Policies[?PolicyName==`AWSLoadBalancerControllerIAMPolicy` || PolicyName==`EKSS3AccessPolicy`].[PolicyName,Arn]' --output table

# Delete AWS Load Balancer Controller policy
aws iam delete-policy \
  --policy-arn arn:aws:iam::$ACCOUNT_ID:policy/AWSLoadBalancerControllerIAMPolicy

# Delete S3 access policy
aws iam delete-policy \
  --policy-arn arn:aws:iam::$ACCOUNT_ID:policy/EKSS3AccessPolicy

# Verify policies are deleted
aws iam list-policies --scope Local --query 'Policies[?PolicyName==`AWSLoadBalancerControllerIAMPolicy` || PolicyName==`EKSS3AccessPolicy`]' --output table
```

#### Delete IAM Roles (if cluster deletion didn't clean them up)

```bash
# List roles created by eksctl
aws iam list-roles --query 'Roles[?contains(RoleName, `lovable-cluster`) || contains(RoleName, `aws-load-balancer-controller`) || contains(RoleName, `app-service-account`)].[RoleName]' --output table

# For each role, delete inline policies and detach managed policies first
ROLE_NAME="eksctl-lovable-cluster-addon-iamserviceaccount-kube-system-aws-load-balancer-controller-Role"

# List attached policies
aws iam list-attached-role-policies --role-name $ROLE_NAME

# List inline policies
aws iam list-role-policies --role-name $ROLE_NAME

# Detach managed policies (replace POLICY_ARN)
aws iam detach-role-policy \
  --role-name $ROLE_NAME \
  --policy-arn POLICY_ARN

# Delete inline policies (replace POLICY_NAME)
aws iam delete-role-policy \
  --role-name $ROLE_NAME \
  --policy-name POLICY_NAME

# Delete the role
aws iam delete-role --role-name $ROLE_NAME

# Repeat for other roles
```

#### Delete OIDC Provider (Optional)

If you're not using the cluster anymore and want to clean up completely:

```bash
# Get OIDC provider ID
OIDC_PROVIDER=$(aws eks describe-cluster --name $CLUSTER_NAME --region $REGION --query 'cluster.identity.oidc.issuer' --output text | sed -e "s/.*\///g")

# Delete OIDC provider (if cluster is already deleted, you can find it manually)
aws iam delete-open-id-connect-provider \
  --open-id-connect-provider-arn arn:aws:iam::$ACCOUNT_ID:oidc-provider/oidc.eks.$REGION.amazonaws.com/id/$OIDC_PROVIDER
```

### Step 9: Delete Route53 Records (Optional)

If you created DNS records in Route53:

```bash
# Set your hosted zone ID and domain
HOSTED_ZONE_ID=Z123456789
DOMAIN=yourproject.tech

# List records
aws route53 list-resource-record-sets \
  --hosted-zone-id $HOSTED_ZONE_ID \
  --query "ResourceRecordSets[?contains(Name, '*.$DOMAIN') || contains(Name, '$DOMAIN')]"

# Delete wildcard record (replace with your actual record details)
aws route53 change-resource-record-sets \
  --hosted-zone-id $HOSTED_ZONE_ID \
  --change-batch '{
    "Changes": [{
      "Action": "DELETE",
      "ResourceRecordSet": {
        "Name": "*.'$DOMAIN'",
        "Type": "CNAME",
        "TTL": 300,
        "ResourceRecords": [{"Value": "<alb-dns-name>"}]
      }
    }]
  }'
```

**Note:** Only delete DNS records if you're not using the domain for other purposes.

### Step 10: Verification and Cost Check

#### Verify All Resources Are Deleted

```bash
# Check EKS clusters
aws eks list-clusters --region $REGION

# Check ALBs
aws elbv2 describe-load-balancers --region $REGION --query 'LoadBalancers[*].LoadBalancerName' --output table

# Check ECR repositories
aws ecr describe-repositories --region $REGION --query 'repositories[*].repositoryName' --output table

# Check S3 buckets
aws s3 ls | grep lovable-apps

# Check IAM policies
aws iam list-policies --scope Local --query 'Policies[?contains(PolicyName, `AWSLoadBalancerController`) || contains(PolicyName, `EKSS3`)]' --output table

# Check IAM roles
aws iam list-roles --query 'Roles[?contains(RoleName, `lovable-cluster`) || contains(RoleName, `aws-load-balancer-controller`) || contains(RoleName, `app-service-account`)]' --output table
```

#### Check AWS Costs

```bash
# Get cost for current month (requires AWS Cost Explorer API)
# Note: This requires appropriate IAM permissions

# Install AWS Cost Explorer CLI tools (if not available)
# Or check costs in AWS Console: Billing Dashboard

# Alternative: Check resource counts that incur charges
echo "Checking resources that incur charges..."
echo "EKS Clusters: $(aws eks list-clusters --region $REGION --query 'clusters | length(@)' --output text)"
echo "ALBs: $(aws elbv2 describe-load-balancers --region $REGION --query 'LoadBalancers | length(@)' --output text)"
echo "EC2 Instances (if any): $(aws ec2 describe-instances --region $REGION --filters 'Name=instance-state-name,Values=running' --query 'Reservations | length(@)' --output text)"
```

### Quick Cleanup Script

For convenience, here's a script that automates most cleanup steps:

```bash
#!/bin/bash
# cleanup-aws-resources.sh
# ⚠️ WARNING: This script will delete ALL resources. Use with caution!

set -e

# Configuration
CLUSTER_NAME=lovable-cluster
REGION=us-east-1
NAMESPACE=default
BUCKET_NAME=lovable-apps
ECR_REPO=nextjs-app
ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)

echo "⚠️  WARNING: This will delete all AWS resources!"
echo "Cluster: $CLUSTER_NAME"
echo "Region: $REGION"
read -p "Are you sure? Type 'yes' to continue: " confirmation

if [ "$confirmation" != "yes" ]; then
    echo "Aborted."
    exit 1
fi

echo "Step 1: Deleting Kubernetes resources..."
kubectl delete deployments --all -n $NAMESPACE || true
kubectl delete services --all -n $NAMESPACE || true
kubectl delete ingress --all -n $NAMESPACE || true

echo "Step 2: Uninstalling AWS Load Balancer Controller..."
helm uninstall aws-load-balancer-controller -n kube-system || true

echo "Step 3: Deleting EKS cluster..."
eksctl delete cluster --name $CLUSTER_NAME --region $REGION || true

echo "Step 4: Waiting for cluster deletion..."
sleep 30

echo "Step 5: Deleting ECR repository..."
aws ecr delete-repository --repository-name $ECR_REPO --region $REGION --force || true

echo "Step 6: Deleting S3 bucket..."
aws s3 rm s3://$BUCKET_NAME --recursive || true
aws s3 rb s3://$BUCKET_NAME --force || true

echo "Step 7: Deleting IAM policies..."
aws iam delete-policy --policy-arn arn:aws:iam::$ACCOUNT_ID:policy/AWSLoadBalancerControllerIAMPolicy || true
aws iam delete-policy --policy-arn arn:aws:iam::$ACCOUNT_ID:policy/EKSS3AccessPolicy || true

echo "Cleanup complete! Please verify resources are deleted."
```

**To use the script:**
```bash
chmod +x cleanup-aws-resources.sh
./cleanup-aws-resources.sh
```

### Important Notes

1. **EKS Cluster Deletion**: Takes 10-15 minutes. Node groups are deleted first, then the cluster.

2. **ALB Deletion**: ALBs created by ingress resources are automatically deleted when ingresses are deleted. Wait 5-10 minutes after deleting ingresses before checking.

3. **IAM Roles**: Some IAM roles may persist after cluster deletion if they were created manually. Clean them up manually if needed.

4. **Data Loss**: All data in S3 buckets and ECR images will be permanently deleted. Ensure you have backups.

5. **Costs After Cleanup**: 
   - EKS clusters: No charges after deletion
   - EC2 instances: Terminated automatically with cluster deletion
   - ALBs: Deleted automatically with ingress deletion
   - S3: Only charges for storage (deleted)
   - ECR: Only charges for storage (deleted)
   - IAM: Free service

6. **Verification**: Always verify resources are deleted using the verification commands above.