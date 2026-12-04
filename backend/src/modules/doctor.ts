import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { me, requireAdmin, requireDoctor } from '../middleware/auth';
import { caregiversOf, notify } from '../services/notify';

export const doctorRouter = Router();

const RISK_ORDER = { CRITICAL: 0, MODERATE: 1, LOW: 2 } as const;

/** Patients who chose me as family doctor, most urgent first. */
doctorRouter.get('/doctor/patients', requireDoctor, async (req, res) => {
  const patients = await prisma.user.findMany({
    where: { familyDoctorId: me(req).id },
    select: {
      id: true, name: true, dateOfBirth: true, conditions: true,
      suggestions: { where: { status: 'PENDING' }, orderBy: { createdAt: 'desc' } },
    },
  });
  const rows = patients.map((p) => {
    const top = [...p.suggestions].sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk])[0];
    return {
      id: p.id,
      name: p.name,
      age: p.dateOfBirth ? Math.floor((Date.now() - p.dateOfBirth.getTime()) / 31557600000) : null,
      conditions: p.conditions,
      risk: top?.risk ?? null,
      headline: top?.summary[0] ?? 'No pending items',
      pending: p.suggestions,
    };
  });
  rows.sort((a, b) => (a.risk ? RISK_ORDER[a.risk] : 3) - (b.risk ? RISK_ORDER[b.risk] : 3));
  await prisma.auditLog.create({ data: { actorId: me(req).id, action: 'doctor.patients' } });
  res.json(rows);
});

/** The doctor's decision is what reaches the family — never the raw AI draft. */
doctorRouter.post('/doctor/suggestions/:id/review', requireDoctor, async (req, res) => {
  const body = z.object({ decision: z.enum(['APPROVED', 'REJECTED']), note: z.string().trim().max(1000).optional() }).parse(req.body);
  const s = await prisma.aiSuggestion.findUnique({ where: { id: String(req.params.id) }, include: { patient: { select: { familyDoctorId: true, name: true } } } });
  if (!s || s.patient.familyDoctorId !== me(req).id) throw notFound();

  const updated = await prisma.aiSuggestion.update({
    where: { id: s.id },
    data: { status: body.decision, doctorNote: body.note, reviewerId: me(req).id, reviewedAt: new Date() },
  });
  if (s.sourceType === 'REPORT' && s.sourceId) await prisma.report.updateMany({ where: { id: s.sourceId }, data: { reviewed: true } });

  if (body.decision === 'APPROVED') {
    const message = body.note || s.suggestion;
    const family = await caregiversOf(s.patientId);
    await notify([s.patientId, ...family.map((f) => f.caregiverId)], 'doctor_advice', `${me(req).name}'s advice`, message, { suggestionId: s.id });
  }
  res.json(updated);
});

/** Admin verifies a doctor's registration before they can see any patient. */
doctorRouter.post('/admin/doctors/:id/verify', requireAdmin, async (req, res) => {
  const user = await prisma.user.update({ where: { id: String(req.params.id) }, data: { role: 'DOCTOR', doctorVerified: true } });
  await prisma.auditLog.create({ data: { actorId: me(req).id, action: `admin.verifyDoctor:${user.id}` } });
  res.json({ id: user.id, role: user.role, doctorVerified: user.doctorVerified });
});
