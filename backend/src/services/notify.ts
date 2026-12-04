import { sendPush } from '../lib/firebase';
import { prisma } from '../lib/prisma';

/**
 * Every alert is stored as an in-app notification (always works) and, when
 * Firebase is configured, also pushed to the user's phones via FCM.
 */
export async function notify(userIds: string[], kind: string, title: string, body: string, data: Record<string, string> = {}) {
  if (userIds.length === 0) return;
  await prisma.notification.createMany({ data: userIds.map((userId) => ({ userId, kind, title, body, data })) });
  const devices = await prisma.deviceToken.findMany({ where: { userId: { in: userIds } } });
  await sendPush(devices.map((d) => d.token), title, body, { kind, ...data }).catch(() => {});
}

/** Caregivers who have consent to be alerted about this patient. */
export async function caregiversOf(patientId: string) {
  const links = await prisma.familyLink.findMany({ where: { patientId, status: 'ACCEPTED' } });
  return links;
}
