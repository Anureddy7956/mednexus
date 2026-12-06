import cors from 'cors';
import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { errorHandler, notFound } from './lib/errors';
import { prisma } from './lib/prisma';
import { authenticate } from './middleware/auth';
import { aiStatus } from './services/aiClient';
import { appointmentsRouter } from './modules/appointments';
import { authRouter } from './modules/auth';
import { chatRouter } from './modules/chat';
import { dashboardRouter } from './modules/dashboard';
import { doctorRouter } from './modules/doctor';
import { familyRouter } from './modules/family';
import { lockerRouter, publicShareRouter } from './modules/locker';
import { medicinesRouter } from './modules/medicines';
import { meRouter } from './modules/me';
import { reportsRouter } from './modules/reports';
import { sosRouter } from './modules/sos';
import { voiceRouter } from './modules/voice';

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet());
  app.use(cors()); // mobile apps send no Origin; tighten to the web dashboard's origin when it exists
  app.use(express.json({ limit: '100kb' }));
  app.use(
    pinoHttp({
      // Never log bodies or auth headers: they contain medical data and tokens.
      redact: ['req.headers.authorization', 'req.headers.cookie'],
      serializers: { res: (r) => ({ statusCode: r.statusCode }), req: (r) => ({ method: r.method, url: r.url.replace(/\/share\/[^/?]+/, '/share/[token]') }) },
      autoLogging: process.env.NODE_ENV !== 'test',
    }),
  );
  app.use(rateLimit({ windowMs: 15 * 60 * 1000, limit: 600, standardHeaders: true, legacyHeaders: false }));

  app.get('/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  });

  // Separate from /health so the host's frequent health checks don't keep the AI service awake.
  app.get('/health/ai', async (_req, res) => {
    const ai = await aiStatus();
    res.status(ai.ok ? 200 : 503).json({ ai: ai.ok ? 'ok' : 'error', detail: ai.detail, groq: ai.groq });
  });

  app.use(publicShareRouter);
  app.use('/v1/auth', authRouter);

  const api = Router();
  api.use(authenticate);
  for (const r of [meRouter, medicinesRouter, appointmentsRouter, chatRouter, voiceRouter, reportsRouter, familyRouter, doctorRouter, sosRouter, lockerRouter, dashboardRouter]) {
    api.use(r);
  }
  app.use('/v1', api);

  app.use((_req, _res, next) => next(notFound()));
  app.use(errorHandler);
  return app;
}
