import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../auth/middleware.js';
import { signToken } from '../auth/jwt.js';
import { verifyPassword } from '../auth/password.js';
import { HttpError } from '../lib/errors.js';
import { User, toPublicUser } from '../models/User.js';

const loginBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

const INVALID = new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.'); // PRD §11.1

export const authRouter = Router();

// POST /api/auth/login (PRD §17.1)
authRouter.post('/login', async (req, res) => {
  const { email, password } = loginBody.parse(req.body);
  const user = await User.findOne({ email }).select('+passwordHash').lean();
  if (!user || !(await verifyPassword(password, user.passwordHash))) throw INVALID;
  const pub = toPublicUser(user);
  const token = signToken({
    id: pub.id,
    role: pub.role,
    ...(pub.doctorId ? { doctorId: pub.doctorId } : {}),
  });
  res.json({ token, user: pub });
});

// GET /api/auth/me (PRD §17.1)
authRouter.get('/me', authenticate, async (req, res) => {
  const user = await User.findById(req.user!.id).lean();
  if (!user) throw new HttpError(401, 'UNAUTHORIZED', 'Login required');
  res.json({ user: toPublicUser(user) });
});
