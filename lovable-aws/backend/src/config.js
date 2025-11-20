export const config = {
  port: process.env.PORT || 3001,
  allowedOrigin: process.env.ALLOWED_ORIGIN || 'http://localhost:3000',
  openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  orchestratorUrl: process.env.ORCHESTRATOR_URL || 'http://localhost:3002',
};

