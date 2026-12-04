import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { User } from '../../generated/prisma/client';
import { env } from '../config/env';
import { forbidden, unauthorized } from '../lib/errors';
import { verifyFirebaseToken } from '../lib/firebase';
import { prisma } from '../lib/prisma';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export const signAppToken = (userId: string) => jwt.sign({ sub: userId }, env.JWT_SECRET, { expiresIn: '30d', issuer: 'mednexus' });

/**
 * Accepts either:
 *  1. a Firebase ID token (production: phone OTP sign-in on the device), or
 *  2. a MedNexus JWT issued by /auth/dev-login or /auth/firebase.
 */
export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw unauthorized();

    let userId: string | null = null;
    try {
      const payload = jwt.verify(token, env.JWT_SECRET, { issuer: 'mednexus' }) as { sub: string };
      userId = payload.sub;
    } catch {
      const decoded = await verifyFirebaseToken(token).catch(() => null);
      if (decoded) {
        const u = await prisma.user.findUnique({ where: { firebaseUid: decoded.uid } });
        userId = u?.id ?? null;
      }
    }
    if (!userId) throw unauthorized('Session expired. Please sign in again.');

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw unauthorized();
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

export const requireDoctor = (req: Request, _res: Response, next: NextFunction) => {
  if (req.user?.role !== 'DOCTOR' || !req.user.doctorVerified) return next(forbidden('Doctor access only'));
  next();
};

export const requireAdmin = (req: Request, _res: Response, next: NextFunction) => {
  if (req.user?.role !== 'ADMIN') return next(forbidden('Admin access only'));
  next();
};

export const me = (req: Request): User => {
  if (!req.user) throw unauthorized();
  return req.user;
};
