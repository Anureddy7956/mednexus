import { prisma } from '../lib/prisma';
import { caregiversOf, notify } from '../services/notify';
import { doseInstant, formatIstTime, istDayStart } from '../services/schedule';

const WINDOW_MS = 5 * 60 * 1000;

/**
 * Runs every 5 minutes.
 *  1. Doses whose time fell in the last 5 minutes → "Medicine time" reminder to the patient.
 *  2. Doses still not taken N minutes later (caregiver's setting, default 30) → logged as
 *     MISSED and the family is alerted. The unique (medicine, time) key makes this idempotent.
 */
export async function scanDoses(now = new Date()) {
  const dayStart = istDayStart(now);
  const meds = await prisma.medicine.findMany({ where: { active: true }, include: { patient: { select: { id: true, name: true } } } });
  let reminded = 0;
  let missed = 0;

  for (const med of meds) {
    const links = await caregiversOf(med.patientId);
    const alertAfterMs = (links.length ? Math.min(...links.map((l) => l.missedDoseAlertMins)) : 30) * 60000;

    for (const t of med.times) {
      const at = doseInstant(dayStart, t);
      const age = now.getTime() - at.getTime();
      if (age < 0) continue;

      if (age < WINDOW_MS) {
        await notify([med.patientId], 'dose_due', 'Medicine time', `${med.name} · ${med.dose}`, { medicineId: med.id, scheduledFor: at.toISOString() });
        reminded++;
        continue;
      }
      if (age < alertAfterMs) continue;

      const existing = await prisma.doseLog.findUnique({ where: { medicineId_scheduledFor: { medicineId: med.id, scheduledFor: at } } });
      if (existing) continue;
      await prisma.doseLog.create({ data: { medicineId: med.id, patientId: med.patientId, scheduledFor: at, status: 'MISSED' } });
      missed++;
      if (links.length) {
        await notify(
          links.map((l) => l.caregiverId),
          'dose_missed',
          `Missed ${formatIstTime(at)} ${med.name}`,
          `${med.patient.name} has not marked it as taken.`,
          { patientId: med.patientId, medicineId: med.id },
        );
      }
    }
  }
  return { reminded, missed };
}
