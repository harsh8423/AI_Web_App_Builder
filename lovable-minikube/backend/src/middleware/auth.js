import { verifyJWT } from '../services/authService.js';

export function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '') || req.cookies?.token;
  if (!token) {
    return res.status(401).json({ error: 'Unauthorized: No token provided' });
  }
  const decoded = verifyJWT(token);
  if (!decoded) {
    return res.status(401).json({ error: 'Unauthorized: Invalid token' });
  }
  req.userId = decoded.userId;
  next();
}

