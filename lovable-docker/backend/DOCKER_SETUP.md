# Docker Image Setup Instructions

## Build the Base Docker Image

The Docker image is built once from `client_init/Dockerfile.dev` and used for all apps. This image provides the Node.js environment, and each app's code is mounted as a volume.

### 1. Navigate to client_init directory:
```bash
cd backend/client_init
```

### 2. Build the Docker image:
```bash
docker build -f Dockerfile.dev -t nextjs-app:latest .
```

### 3. Verify the image was created:
```bash
docker images | grep nextjs-app
```

You should see:
```
nextjs-app   latest   <image-id>   <time>   <size>
```

## How It Works

- **Base Image**: Contains Node.js 18 and build tools
- **Volume Mounts**: Each app's project directory is mounted into the container at `/app`
- **Runtime**: Container installs dependencies, builds, and runs the app from the mounted volume
- **One Image, Multiple Containers**: All apps use the same base image but run different code

## Notes

- This image will be reused for all generated apps
- Each app runs as a separate container with its own mounted project directory
- Code changes in the project directory are reflected when you restart the container
- The container automatically runs `npm install && npm run build && npm start` on first run

## Updating the Image

If you need to update Node.js version or build tools:
```bash
cd backend/client_init
docker build -f Dockerfile.dev -t nextjs-app:latest .
```

## Troubleshooting

- If the image doesn't exist, container creation will fail with a helpful error message
- Make sure the image tag is exactly `nextjs-app:latest`
- Check Docker is running: `docker ps`
- If containers fail to start, check logs: `docker logs app-<chatId>`

