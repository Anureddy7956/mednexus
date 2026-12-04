import type { User } from '../../generated/prisma/client';
import { forbidden } from '../lib/errors';
import { prisma } from '../lib/prisma';

export type AccessReason = 'self' | 'family' | 'doctor';

/**
 * The single authorization rule for medical data. A viewer may see a patient if they:
 *   - ARE the patient,
 *   - are a caregiver whose FamilyLink the patient has ACCEPTED, or
 *   - are the patient's chosen, verified family doctor.
 */
export async function accessReason(viewer: User, patientId: string): Promise<AccessReason | null> {
  if (viewer.id === patientId) return 'self';
  const link = await prisma.familyLink.findUnique({
    where: { caregiverId_patientId: { caregiverId: viewer.id, patientId } },
  });
  if (link?.status === 'ACCEPTED') return 'family';
  if (viewer.role === 'DOCTOR' && viewer.doctorVerified) {
    const p = await prisma.user.findUnique({ where: { id: patientId }, select: { familyDoctorId: true } });
    if (p?.familyDoctorId === viewer.id) return 'doctor';
  }
  return null;
}

/** Throws 403 unless allowed, and records the access in the audit log. */
export async function assertAccess(viewer: User, patientId: string, action: string): Promise<AccessReason> {
  const reason = await accessReason(viewer, patientId);
  if (!reason) throw forbidden('You do not have consent to view this person’s health records');
  if (reason !== 'self') {
    await prisma.auditLog.create({ data: { actorId: viewer.id, patientId, action } });
  }
  return reason;
}

/** `?patientId=` lets caregivers/doctors act for someone else; defaults to the signed-in user. */
export const targetPatient = (viewer: User, q: unknown) =>
  typeof q === 'string' && q.length > 0 ? q : viewer.id;
