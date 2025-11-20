import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { User } from '../models/User.js';
import { config } from '../config.js';

const JWT_SECRET = process.env.JWT_SECRET || 'your-secret-key-change-in-production';
const TOKEN_EXPIRY = process.env.TOKEN_EXPIRY || '7d';

export function generateEmailToken() {
  return crypto.randomBytes(32).toString('hex');
}

export async function findOrCreateUser(email) {
  let user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    user = new User({ email: email.toLowerCase() });
    await user.save();
  }
  return user;
}

export function generateJWT(userId) {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: TOKEN_EXPIRY });
}

export function verifyJWT(token) {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

export function generateEmailVerificationCode() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

