import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { me } from '../middleware/auth';
import { assertAccess, targetPatient } from '../services/access';

export const dashboardRouter = Router();

/** Health trend (e.g. fasting sugar over 3 months). */
dashboardRouter.get('/metrics', async (req, res) => {
  const patientId = targetPatient(me(req), req.query.patientId);
  await assertAccess(me(req), patientId, 'metrics.list');
  const type = z.string().default('FASTING_SUGAR').parse(req.query.type);
  const rows = await prisma.healthMetric.findMany({
    where: { patientId, type, recordedAt: { gte: new Date(Date.now() - 90 * 86400000) } },
    orderBy: { recordedAt: 'asc' },
  });
  const first = rows[0]?.value;
  const last = rows[rows.length - 1]?.value;
  res.json({
    type,
    points: rows.map((r) => ({ value: r.value, at: r.recordedAt })),
    unit: rows[0]?.unit ?? null,
    changePct: first && last ? Math.round(((last - first) / first) * 100) : null,
  });
});

dashboardRouter.post('/metrics', async (req, res) => {
  const body = z.object({ type: z.string().max(30), value: z.number(), unit: z.string().max(20), recordedAt: z.coerce.date().optional() }).parse(req.body);
  res.status(201).json(await prisma.healthMetric.create({ data: { ...body, patientId: me(req).id } }));
});

/** Health timeline: reports, visits, doctor advice and SOS events, newest first. */
dashboardRouter.get('/timeline', async (req, res) => {
  const patientId = targetPatient(me(req), req.query.patientId);
  await assertAccess(me(req), patientId, 'timeline');
  const [reports, visits, advice, sos] = await Promise.all([
    prisma.report.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' }, take: 10, include: { values: { where: { abnormal: true } } } }),
    prisma.appointment.findMany({ where: { patientId, startsAt: { lt: new Date() }, status: { not: 'CANCELLED' } }, orderBy: { startsAt: 'desc' }, take: 10, include: { doctor: { select: { name: true } } } }),
    prisma.aiSuggestion.findMany({ where: { patientId, status: 'APPROVED' }, orderBy: { reviewedAt: 'desc' }, take: 10 }),
    prisma.sosEvent.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' }, take: 5 }),
  ]);
  const events = [
    ...reports.map((r) => ({ id: r.id, at: r.createdAt, title: r.title, tag: r.values.length ? { text: `${r.values.length} high`, tone: 'danger' } : { text: r.kind.toLowerCase(), tone: 'info' } })),
    ...visits.map((v) => ({ id: v.id, at: v.startsAt, title: `Visit ${v.doctor.name}`, tag: { text: 'visit', tone: 'info' } })),
    ...advice.map((a) => ({ id: a.id, at: a.reviewedAt ?? a.createdAt, title: a.doctorNote || a.suggestion, tag: { text: 'doctor advice', tone: 'success' } })),
    ...sos.map((s) => ({ id: s.id, at: s.createdAt, title: 'SOS', tag: { text: s.status.toLowerCase(), tone: 'danger' } })),
  ].sort((a, b) => +b.at - +a.at);
  res.json(events.slice(0, 20));
});
