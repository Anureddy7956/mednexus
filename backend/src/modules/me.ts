import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { me } from '../middleware/auth';

export const meRouter = Router();

const profileSelect = {
  id: true, phone: true, name: true, role: true, doctorVerified: true, lang: true, dateOfBirth: true,
  bloodGroup: true, allergies: true, conditions: true, trustedHospitalName: true, trustedHospitalPhone: true,
  familyDoctor: { select: { id: true, name: true, phone: true } },
  emergencyContacts: { orderBy: { priority: 'asc' as const } },
};

meRouter.get('/me', async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: me(req).id }, select: profileSelect });
  res.json(user);
});

meRouter.patch('/me', async (req, res) => {
  const body = z
    .object({
      name: z.string().trim().min(1).max(80),
      lang: z.enum(['en', 'kn', 'hi', 'te', 'ta']),
      dateOfBirth: z.coerce.date(),
      bloodGroup: z.string().max(4),
      allergies: z.array(z.string().max(60)).max(20),
      conditions: z.array(z.string().max(60)).max(20),
      trustedHospitalName: z.string().max(100),
      trustedHospitalPhone: z.string().max(20),
      familyDoctorId: z.string().nullable(),
    })
    .partial()
    .parse(req.body);

  if (body.familyDoctorId) {
    const doc = await prisma.user.findFirst({ where: { id: body.familyDoctorId, role: 'DOCTOR', doctorVerified: true } });
    if (!doc) throw notFound('Doctor not found');
  }
  const user = await prisma.user.update({ where: { id: me(req).id }, data: body, select: profileSelect });
  res.json(user);
});

meRouter.put('/me/emergency-contacts', async (req, res) => {
  const contacts = z
    .array(z.object({ name: z.string().trim().min(1).max(60), phone: z.string().trim().min(3).max(20) }))
    .max(5)
    .parse(req.body);
  const userId = me(req).id;
  await prisma.$transaction([
    prisma.emergencyContact.deleteMany({ where: { userId } }),
    prisma.emergencyContact.createMany({ data: contacts.map((c, i) => ({ ...c, userId, priority: i + 1 })) }),
  ]);
  res.json(await prisma.emergencyContact.findMany({ where: { userId }, orderBy: { priority: 'asc' } }));
});

/** Verified doctors a family can choose from. */
meRouter.get('/doctors', async (_req, res) => {
  res.json(await prisma.user.findMany({ where: { role: 'DOCTOR', doctorVerified: true }, select: { id: true, name: true, phone: true } }));
});

meRouter.get('/notifications', async (req, res) => {
  res.json(await prisma.notification.findMany({ where: { userId: me(req).id }, orderBy: { createdAt: 'desc' }, take: 50 }));
});

meRouter.post('/notifications/:id/read', async (req, res) => {
  await prisma.notification.updateMany({ where: { id: String(req.params.id), userId: me(req).id }, data: { readAt: new Date() } });
  res.status(204).end();
});
