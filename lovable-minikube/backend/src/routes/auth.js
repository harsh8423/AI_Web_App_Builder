import express from 'express';
import { findOrCreateUser, generateJWT, generateEmailVerificationCode } from '../services/authService.js';

export function createAuthRouter() {
  const router = express.Router();

  router.post('/api/auth/request-token', async (req, res) => {
    try {
      const { email } = req.body || {};
      if (!email || typeof email !== 'string' || !email.includes('@')) {
        return res.status(400).json({ error: 'Valid email required' });
      }
      const user = await findOrCreateUser(email);
      const code = generateEmailVerificationCode();
      console.log(`[AUTH] Verification code for ${email}: ${code}`);
      res.json({ 
        success: true, 
        message: 'Verification code sent (check console for dev)',
        code: process.env.NODE_ENV === 'development' ? code : undefined
      });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to process request' });
    }
  });

  router.post('/api/auth/verify', async (req, res) => {
    try {
      const { email, code } = req.body || {};
      if (!email || !code) {
        return res.status(400).json({ error: 'Email and code required' });
      }
      const user = await findOrCreateUser(email);
      const token = generateJWT(user._id.toString());
      res.json({ 
        success: true, 
        token,
        user: { id: user._id.toString(), email: user.email }
      });
    } catch (e) {
      console.error(e);
      res.status(500).json({ error: 'Failed to verify' });
    }
  });

  return router;
}

