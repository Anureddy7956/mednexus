import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { me } from '../middleware/auth';
import { assertAccess, targetPatient } from '../services/access';
import { doseInstant, formatIstTime, istDayStart, partOfDay } from '../services/schedule';

export const medicinesRouter = Router();

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm');

export type DoseState = 'TAKEN' | 'MISSED' | 'DUE' | 'UPCOMING';

/** Today's doses for a patient, built from medicine schedules + dose logs. */
export async function todaysDoses(patientId: string, now = new Date()) {
  const dayStart = istDayStart(now);
  const dayEnd = new Date(dayStart.getTime() + 86400000);
  const [meds, logs] = await Promise.all([
    prisma.medicine.findMany({ where: { patientId, active: true }, orderBy: { createdAt: 'asc' } }),
    prisma.doseLog.findMany({ where: { patientId, scheduledFor: { gte: dayStart, lt: dayEnd } } }),
  ]);
  return meds
    .flatMap((m) =>
      m.times.map((t) => {
        const scheduledFor = doseInstant(dayStart, t);
        const log = logs.find((l) => l.medicineId === m.id && l.scheduledFor.getTime() === scheduledFor.getTime());
        const state: DoseState = log ? log.status : scheduledFor <= now ? 'DUE' : 'UPCOMING';
        return {
          medicineId: m.id, name: m.name, purpose: m.purpose, dose: m.dose, time: t, clock: formatIstTime(scheduledFor),
          part: partOfDay(t), scheduledFor: scheduledFor.toISOString(), state, takenAt: log?.takenAt ?? null,
        };
      }),
    )
    .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
}

medicinesRouter.get('/medicines/today', async (req, res) => {
  const patientId = targetPatient(me(req), req.query.patientId);
  await assertAccess(me(req), patientId, 'medicines.today');
  res.json(await todaysDoses(patientId));
});

medicinesRouter.get('/medicines', async (req, res) => {
  const patientId = targetPatient(me(req), req.query.patientId);
  await assertAccess(me(req), patientId, 'medicines.list');
  res.json(await prisma.medicine.findMany({ where: { patientId, active: true }, orderBy: { createdAt: 'asc' } }));
});

medicinesRouter.post('/medicines', async (req, res) => {
  const body = z
    .object({
      patientId: z.string().optional(),
      name: z.string().trim().min(1).max(100),
      purpose: z.string().trim().max(30).optional(),
      dose: z.string().trim().min(1).max(60),
      times: z.array(hhmm).min(1).max(6),
    })
    .parse(req.body);
  const patientId = body.patientId ?? me(req).id;
  await assertAccess(me(req), patientId, 'medicines.create');
  const med = await prisma.medicine.create({
    data: { patientId, name: body.name, purpose: body.purpose || null, dose: body.dose, times: body.times },
  });
  res.status(201).json(med);
});

async function loadMed(req: Parameters<typeof me>[0], id: string, action: string) {
  const med = await prisma.medicine.findUnique({ where: { id } });
  if (!med) throw notFound('Medicine not found');
  await assertAccess(me(req), med.patientId, action);
  return med;
}

medicinesRouter.patch('/medicines/:id', async (req, res) => {
  const med = await loadMed(req, String(req.params.id), 'medicines.update');
  const body = z
    .object({
      name: z.string().trim().min(1).max(100),
      purpose: z.string().trim().max(30).nullable(),
      dose: z.string().max(60),
      times: z.array(hhmm).min(1).max(6),
    })
    .partial()
    .parse(req.body);
  res.json(await prisma.medicine.update({ where: { id: med.id }, data: body }));
});

medicinesRouter.delete('/medicines/:id', async (req, res) => {
  const med = await loadMed(req, String(req.params.id), 'medicines.delete');
  await prisma.medicine.update({ where: { id: med.id }, data: { active: false } });
  res.status(204).end();
});

/** Mark a scheduled dose as taken (or undo). */
medicinesRouter.post('/medicines/:id/doses', async (req, res) => {
  const med = await loadMed(req, String(req.params.id), 'medicines.dose');
  const body = z.object({ scheduledFor: z.coerce.date(), taken: z.boolean() }).parse(req.body);
  const where = { medicineId_scheduledFor: { medicineId: med.id, scheduledFor: body.scheduledFor } };
  if (body.taken) {
    await prisma.doseLog.upsert({
      where,
      update: { status: 'TAKEN', takenAt: new Date() },
      create: { medicineId: med.id, patientId: med.patientId, scheduledFor: body.scheduledFor, status: 'TAKEN', takenAt: new Date() },
    });
  } else {
    await prisma.doseLog.deleteMany({ where: { medicineId: med.id, scheduledFor: body.scheduledFor } });
  }
  res.json(await todaysDoses(med.patientId));
});
