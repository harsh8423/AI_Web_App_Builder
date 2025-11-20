# Next.js Boilerplate Docker Setup

## Building and Running with Docker

### Build the image:
```bash
docker build -t nextjs-boilerplate .
```

### Run the container:
```bash
docker run -p 3000:3000 nextjs-boilerplate
```

The app will be available at http://localhost:3000

### Run with environment variables:
```bash
docker run -p 3000:3000 -e NEXT_PUBLIC_API_URL=http://api.example.com nextjs-boilerplate
```

### Build with custom tag:
```bash
docker build -t myapp:latest .
docker run -p 3000:3000 myapp:latest
```

## Local Development

### Install dependencies:
```bash
npm install
```

### Run development server:
```bash
npm run dev
```

### Build for production:
```bash
npm run build
npm start
```

## Notes

- Uses Next.js standalone output mode for optimized Docker images
- Runs on port 3000 by default
- Production build is optimized and minimized
