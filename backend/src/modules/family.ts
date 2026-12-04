import { Router } from 'express';
import { z } from 'zod';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { me } from '../middleware/auth';
import { assertAccess } from '../services/access';
import { notify } from '../services/notify';
import { todaysDoses } from './medicines';

export const familyRouter = Router();

/** People I care for, people who care for me, and pending consent requests. */
familyRouter.get('/family', async (req, res) => {
  const userId = me(req).id;
  const [caring, caredBy] = await Promise.all([
    prisma.familyLink.findMany({
      where: { caregiverId: userId, status: { not: 'REVOKED' } },
      include: { patient: { select: { id: true, name: true, dateOfBirth: true, conditions: true } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.familyLink.findMany({
      where: { patientId: userId, status: { not: 'REVOKED' } },
      include: { caregiver: { select: { id: true, name: true, phone: true } } },
    }),
  ]);
  res.json({ caring, caredBy });
});

/** A son/daughter asks to help manage a parent. The parent must accept. */
familyRouter.post('/family/invite', async (req, res) => {
  const body = z
    .object({
      phone: z.string().transform((s) => s.replace(/[\s-]/g, '')).pipe(z.string().regex(/^\+?\d{10,14}$/)),
      relation: z.string().trim().min(1).max(30),
      name: z.string().trim().min(1).max(80).optional(),
    })
    .parse(req.body);
  const caregiver = me(req);
  if (body.phone === caregiver.phone) throw badRequest('You cannot invite yourself');

  // The parent may not have the app yet: create their account by phone; they sign in later with the same number.
  const patient = await prisma.user.upsert({ where: { phone: body.phone }, update: {}, create: { phone: body.phone, name: body.name ?? body.relation } });
  const link = await prisma.familyLink.upsert({
    where: { caregiverId_patientId: { caregiverId: caregiver.id, patientId: patient.id } },
    update: { status: 'PENDING', relation: body.relation },
    create: { caregiverId: caregiver.id, patientId: patient.id, relation: body.relation },
  });
  await notify([patient.id], 'family_invite', 'Family request', `${caregiver.name} wants to help manage your health. Allow?`, { linkId: link.id });
  res.status(201).json(link);
});

/** Only the patient can grant or withdraw consent. */
familyRouter.post('/family/links/:id/:decision', async (req, res) => {
  const decision = z.enum(['accept', 'revoke']).parse(req.params.decision);
  const link = await prisma.familyLink.findUnique({ where: { id: String(req.params.id) } });
  if (!link) throw notFound();
  if (link.patientId !== me(req).id) throw forbidden('Only the patient can change consent');
  const updated = await prisma.familyLink.update({ where: { id: link.id }, data: { status: decision === 'accept' ? 'ACCEPTED' : 'REVOKED' } });
  await notify([link.caregiverId], 'family_consent', decision === 'accept' ? 'Access allowed' : 'Access withdrawn', `${me(req).name} ${decision === 'accept' ? 'accepted' : 'withdrew'} your request.`);
  res.json(updated);
});

familyRouter.patch('/family/links/:id', async (req, res) => {
  const { missedDoseAlertMins } = z.object({ missedDoseAlertMins: z.number().int().min(10).max(240) }).parse(req.body);
  const link = await prisma.familyLink.findUnique({ where: { id: String(req.params.id) } });
  if (!link || link.caregiverId !== me(req).id) throw notFound();
  res.json(await prisma.familyLink.update({ where: { id: link.id }, data: { missedDoseAlertMins } }));
});

/** Everything the Family Hub shows for one parent. */
familyRouter.get('/family/:patientId/overview', async (req, res) => {
  const patientId = String(req.params.patientId);
  await assertAccess(me(req), patientId, 'family.overview');
  const since = new Date(Date.now() - 3 * 86400000);
  const [patient, doses, missed, checks, medsCount] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: patientId },
      select: {
        id: true, name: true, phone: true, conditions: true, trustedHospitalName: true, trustedHospitalPhone: true,
        familyDoctor: { select: { name: true } }, emergencyContacts: { orderBy: { priority: 'asc' } },
      },
    }),
    todaysDoses(patientId),
    prisma.doseLog.findMany({ where: { patientId, status: 'MISSED', scheduledFor: { gte: since } }, include: { medicine: { select: { name: true } } }, orderBy: { scheduledFor: 'desc' }, take: 5 }),
    prisma.aiSuggestion.findMany({ where: { patientId, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 5 }),
    prisma.medicine.count({ where: { patientId, active: true } }),
  ]);
  res.json({
    patient,
    doses,
    missed: missed.map((m) => ({ id: m.id, medicine: m.medicine.name, scheduledFor: m.scheduledFor })),
    checks: checks.map((c) => ({ id: c.id, summary: c.summary, suggestion: c.suggestion, risk: c.risk, status: c.status, doctorNote: c.doctorNote, createdAt: c.createdAt })),
    setup: {
      familyDoctor: patient.familyDoctor?.name ?? null,
      trustedHospital: patient.trustedHospitalName,
      emergencyContacts: patient.emergencyContacts.map((c) => c.name),
      medicines: medsCount,
    },
  });
});

/** "Remind again" → push + in-app reminder on the parent's phone. */
familyRouter.post('/family/:patientId/remind', async (req, res) => {
  const patientId = String(req.params.patientId);
  await assertAccess(me(req), patientId, 'family.remind');
  const { medicine } = z.object({ medicine: z.string().max(100) }).parse(req.body);
  await notify([patientId], 'dose_reminder', 'Medicine time', `${me(req).name} reminds you: please take your ${medicine}.`);
  res.status(202).json({ ok: true });
});
