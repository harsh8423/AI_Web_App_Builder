import 'dotenv/config';
import express from 'express';
import http from 'http';
import cors from 'cors';
import { config } from './src/config.js';
import { setupWebSocket } from './src/websocket/handler.js';
import { createSessionRouter } from './src/routes/session.js';
import { createFilesRouter } from './src/routes/files.js';
import { createDockerRouter } from './src/routes/docker.js';
import { createCodeRouter } from './src/routes/code.js';

const app = express();
const server = http.createServer(app);

// CORS configuration
app.use(cors({ 
  origin: config.allowedOrigin,
  credentials: true,
}));

// Body parser
app.use(express.json({ limit: '10mb' }));

// Health check
app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'orchestrator' });
});

// Routes
app.use(createSessionRouter());
app.use(createFilesRouter());
app.use(createDockerRouter());
app.use(createCodeRouter());

// Setup WebSocket
setupWebSocket(server);

// Start server
server.listen(config.port, () => {
  console.log(`Orchestrator service running on http://localhost:${config.port}`);
  console.log(`WebSocket available on ws://localhost:${config.port}/ws`);
  console.log(`CORS allowed origin: ${config.allowedOrigin}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => {
    console.log('Orchestrator server closed');
    process.exit(0);
  });
});

