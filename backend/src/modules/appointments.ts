import { Router } from 'express';
import { z } from 'zod';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { me, requireDoctor } from '../middleware/auth';
import { assertAccess, targetPatient } from '../services/access';
import { notify } from '../services/notify';
import { IST_OFFSET_MIN, istDayStart } from '../services/schedule';

export const appointmentsRouter = Router();

const SLOT_MIN = 15;
const CLINIC_START = 10 * 60; // 10:00 IST
const CLINIC_END = 13 * 60; // 13:00 IST

/** Next free 15-minute slot with this doctor, on or after `from` (clinic hours, Mon–Sat). */
export async function nextFreeSlot(doctorId: string, from: Date): Promise<{ startsAt: Date; token: number }> {
  for (let d = 0; d < 14; d++) {
    const day = new Date(istDayStart(from).getTime() + d * 86400000);
    const weekday = new Date(day.getTime() + IST_OFFSET_MIN * 60000).getUTCDay();
    if (weekday === 0) continue; // Sunday closed
    const booked = await prisma.appointment.findMany({
      where: { doctorId, status: 'BOOKED', startsAt: { gte: day, lt: new Date(day.getTime() + 86400000) } },
      select: { startsAt: true },
    });
    const taken = new Set(booked.map((b) => b.startsAt.getTime()));
    for (let m = CLINIC_START, token = 1; m < CLINIC_END; m += SLOT_MIN, token++) {
      const t = new Date(day.getTime() + m * 60000);
      if (t > from && !taken.has(t.getTime())) return { startsAt: t, token };
    }
  }
  throw badRequest('No free slots in the next two weeks');
}

const withDoctor = { doctor: { select: { id: true, name: true } } };

appointmentsRouter.get('/appointments', async (req, res) => {
  const patientId = targetPatient(me(req), req.query.patientId);
  await assertAccess(me(req), patientId, 'appointments.list');
  res.json(
    await prisma.appointment.findMany({
      where: { patientId, status: 'BOOKED', startsAt: { gte: new Date(Date.now() - 3600000) } },
      orderBy: { startsAt: 'asc' },
      include: withDoctor,
    }),
  );
});

/** Book with the patient's own family doctor at the next free slot (or a requested day). */
export async function bookWithFamilyDoctor(patientId: string, reason?: string, after?: Date) {
  const patient = await prisma.user.findUniqueOrThrow({ where: { id: patientId } });
  if (!patient.familyDoctorId) throw badRequest('Choose a family doctor first');

  const { startsAt, token } = await nextFreeSlot(patient.familyDoctorId, after ?? new Date());
  const appt = await prisma.appointment.create({
    data: { patientId, doctorId: patient.familyDoctorId, startsAt, token, reason },
    include: withDoctor,
  });
  await notify([patient.familyDoctorId], 'appointment', 'New appointment', `${patient.name} · token #${token}`, { appointmentId: appt.id });
  return appt;
}

appointmentsRouter.post('/appointments', async (req, res) => {
  const body = z.object({ patientId: z.string().optional(), after: z.coerce.date().optional(), reason: z.string().max(300).optional() }).parse(req.body);
  const patientId = body.patientId ?? me(req).id;
  await assertAccess(me(req), patientId, 'appointments.create');
  const appt = await bookWithFamilyDoctor(patientId, body.reason, body.after);
  res.status(201).json(appt);
});

appointmentsRouter.patch('/appointments/:id', async (req, res) => {
  const { status } = z.object({ status: z.enum(['CANCELLED', 'DONE']) }).parse(req.body);
  const appt = await prisma.appointment.findUnique({ where: { id: String(req.params.id) } });
  if (!appt) throw notFound();
  const user = me(req);
  if (status === 'DONE' && user.id !== appt.doctorId) throw forbidden('Only the doctor can complete a visit');
  if (user.id !== appt.doctorId) await assertAccess(user, appt.patientId, 'appointments.update');
  res.json(await prisma.appointment.update({ where: { id: appt.id }, data: { status }, include: withDoctor }));
});

appointmentsRouter.get('/doctor/appointments', requireDoctor, async (req, res) => {
  res.json(
    await prisma.appointment.findMany({
      where: { doctorId: me(req).id, status: 'BOOKED', startsAt: { gte: istDayStart() } },
      orderBy: { startsAt: 'asc' },
      include: { patient: { select: { id: true, name: true } } },
    }),
  );
});
