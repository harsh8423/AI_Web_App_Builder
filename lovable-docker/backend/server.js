import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { config } from './src/config.js';
import { connectDB } from './src/lib/mongoose.js';
import { createRouter } from './src/routes/index.js';
import { createAuthRouter } from './src/routes/auth.js';
import { createDockerRouter } from './src/routes/docker.js';
import { createCodeRouter } from './src/routes/code.js';

const app = express();
app.use(cors({ 
  origin: config.allowedOrigin,
  credentials: true,
}));
app.use(express.json({ limit: '1mb' }));

// Connect MongoDB
connectDB().catch(err => {
  console.error('Failed to connect to MongoDB:', err);
  process.exit(1);
});

// Routes
app.use(createAuthRouter());
app.use(createRouter());
app.use(createDockerRouter());
app.use(createCodeRouter());

app.listen(config.port, () => {
  console.log(`Backend running on http://localhost:${config.port}`);
  console.log(`CORS allowed origin: ${config.allowedOrigin}`);
});

