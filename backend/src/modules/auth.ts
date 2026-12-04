import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { env } from '../config/env';
import { badRequest, HttpError } from '../lib/errors';
import { verifyFirebaseToken } from '../lib/firebase';
import { prisma } from '../lib/prisma';
import { authenticate, me, signAppToken } from '../middleware/auth';

export const authRouter = Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });

const phone = z
  .string()
  .transform((s) => s.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^\+?\d{10,14}$/, 'Enter a valid phone number'));

/** DEVELOPMENT ONLY: sign in with a phone number, no OTP. Disabled unless AUTH_DEV_LOGIN=true. */
authRouter.post('/dev-login', limiter, async (req, res) => {
  if (!env.AUTH_DEV_LOGIN) throw new HttpError(404, 'Not found');
  const body = z.object({ phone, name: z.string().trim().min(1).max(80).optional() }).parse(req.body);
  const user = await prisma.user.upsert({
    where: { phone: body.phone },
    update: {},
    create: { phone: body.phone, name: body.name ?? 'New user' },
  });
  res.json({ token: signAppToken(user.id), user });
});

/** Production: the app signs in with Firebase phone OTP and exchanges the ID token here. */
authRouter.post('/firebase', limiter, async (req, res) => {
  const body = z.object({ idToken: z.string().min(10), name: z.string().trim().max(80).optional() }).parse(req.body);
  const decoded = await verifyFirebaseToken(body.idToken).catch(() => null);
  if (decoded === null) throw new HttpError(env.FIREBASE_SERVICE_ACCOUNT_PATH ? 401 : 501, 'Firebase sign-in is not available');
  const phoneNumber = decoded.phone_number;
  if (!phoneNumber) throw badRequest('Phone sign-in required');
  const user = await prisma.user.upsert({
    where: { phone: phoneNumber },
    update: { firebaseUid: decoded.uid },
    create: { phone: phoneNumber, firebaseUid: decoded.uid, name: body.name ?? 'New user' },
  });
  res.json({ token: signAppToken(user.id), user });
});

authRouter.post('/device-token', authenticate, async (req, res) => {
  const { token } = z.object({ token: z.string().min(10) }).parse(req.body);
  const user = me(req);
  await prisma.deviceToken.upsert({ where: { token }, update: { userId: user.id }, create: { token, userId: user.id } });
  res.status(204).end();
});
