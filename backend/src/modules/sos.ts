import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { me } from '../middleware/auth';
import { caregiversOf, notify } from '../services/notify';

export const sosRouter = Router();

const mapsLink = (lat: number, lng: number) => `https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}`;

/**
 * The phone dials the hospital itself (works without internet). This endpoint does
 * everything else in parallel: alerts family + family doctor, creates a critical
 * item on the doctor's dashboard, and returns the emergency card.
 */
sosRouter.post('/sos', async (req, res) => {
  const user = me(req);
  const { lat, lng } = z.object({ lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() }).parse(req.body ?? {});
  const event = await prisma.sosEvent.create({ data: { patientId: user.id, lat, lng } });

  const family = await caregiversOf(user.id);
  const recipients = [...family.map((f) => f.caregiverId), ...(user.familyDoctorId ? [user.familyDoctorId] : [])];
  const where = lat != null && lng != null ? ` Location: ${mapsLink(lat, lng)}` : '';
  await notify(recipients, 'sos', `🚨 SOS from ${user.name}`, `Calling ${user.trustedHospitalName ?? 'ambulance'} now.${where}`, { sosId: event.id });

  await prisma.aiSuggestion.create({
    data: { patientId: user.id, sourceType: 'SOS', sourceId: event.id, summary: ['SOS pressed', where ? `Location shared` : 'Location not shared'], suggestion: 'Emergency in progress — contact patient/hospital', risk: 'CRITICAL' },
  });

  const contacts = await prisma.emergencyContact.findMany({ where: { userId: user.id }, orderBy: { priority: 'asc' } });
  res.status(201).json({
    event,
    alerted: family.length + (user.familyDoctorId ? 1 : 0),
    hospital: { name: user.trustedHospitalName, phone: user.trustedHospitalPhone },
    contacts,
    card: { bloodGroup: user.bloodGroup, allergies: user.allergies, conditions: user.conditions },
  });
});

sosRouter.post('/sos/:id/location', async (req, res) => {
  const { lat, lng } = z.object({ lat: z.number(), lng: z.number() }).parse(req.body);
  const event = await prisma.sosEvent.findUnique({ where: { id: String(req.params.id) } });
  if (!event || event.patientId !== me(req).id) throw notFound();
  await prisma.sosEvent.update({ where: { id: event.id }, data: { lat, lng } });
  const family = await caregiversOf(event.patientId);
  await notify(family.map((f) => f.caregiverId), 'sos_location', `📍 ${me(req).name}'s location`, mapsLink(lat, lng), { sosId: event.id });
  res.status(204).end();
});

/** "I am safe" — closes the event and tells the family. */
sosRouter.post('/sos/:id/resolve', async (req, res) => {
  const event = await prisma.sosEvent.findUnique({ where: { id: String(req.params.id) } });
  if (!event || event.patientId !== me(req).id) throw notFound();
  await prisma.sosEvent.update({ where: { id: event.id }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
  const family = await caregiversOf(event.patientId);
  await notify(family.map((f) => f.caregiverId), 'sos_resolved', `${me(req).name} is safe`, 'The emergency was marked resolved.');
  res.status(204).end();
});
