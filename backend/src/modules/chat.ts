import { Router } from 'express';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client';
import { prisma } from '../lib/prisma';
import { me } from '../middleware/auth';
import { aiChat, AiUnavailable, type ChatAiResult } from '../services/aiClient';
import { scheduleFollowUp } from '../jobs/queue';
import { detectRedFlag } from '../services/triage';
import { say } from '../services/voiceText';

export const chatRouter = Router();

/**
 * Minimal, de-identified context for the model: no name, phone or address.
 * Only what helps answer safely (conditions, allergies, medicines, recent abnormal values).
 */
export async function patientContext(userId: string): Promise<string> {
  const [u, meds, values, appt] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { dateOfBirth: true, conditions: true, allergies: true, familyDoctor: { select: { name: true } } },
    }),
    prisma.medicine.findMany({ where: { patientId: userId, active: true }, select: { name: true, dose: true, times: true } }),
    prisma.reportValue.findMany({
      where: { abnormal: true, report: { patientId: userId } },
      orderBy: { report: { createdAt: 'desc' } },
      take: 6,
      select: { name: true, value: true, unit: true, report: { select: { createdAt: true } } },
    }),
    prisma.appointment.findFirst({ where: { patientId: userId, status: 'BOOKED', startsAt: { gte: new Date() } }, orderBy: { startsAt: 'asc' } }),
  ]);
  const age = u.dateOfBirth ? Math.floor((Date.now() - u.dateOfBirth.getTime()) / 31557600000) : null;
  return [
    age ? `Age: ${age}` : null,
    u.familyDoctor ? `Family doctor: ${u.familyDoctor.name}` : null,
    u.conditions.length ? `Known conditions: ${u.conditions.join(', ')}` : null,
    u.allergies.length ? `Allergies: ${u.allergies.join(', ')}` : null,
    meds.length ? `Medicines: ${meds.map((m) => `${m.name} ${m.dose} at ${m.times.join('/')}`).join('; ')}` : null,
    values.length ? `Recent out-of-range lab values: ${values.map((v) => `${v.name} ${v.value} ${v.unit} (${v.report.createdAt.toISOString().slice(0, 10)})`).join('; ')}` : null,
    appt ? `Next appointment with family doctor: ${appt.startsAt.toISOString()}` : null,
  ]
    .filter(Boolean)
    .join('\n');
}

chatRouter.get('/chat', async (req, res) => {
  const msgs = await prisma.chatMessage.findMany({ where: { userId: me(req).id }, orderBy: { createdAt: 'desc' }, take: 100 });
  res.json(msgs.reverse());
});

chatRouter.post('/chat', async (req, res) => {
  const user = me(req);
  const { text, imageKey } = z.object({ text: z.string().trim().min(1).max(2000), imageKey: z.string().max(200).optional() }).parse(req.body);

  await prisma.chatMessage.create({ data: { userId: user.id, role: 'USER', text, imageKey } });

  let result: ChatAiResult;
  const flag = detectRedFlag(text);
  if (flag) {
    // Red flags bypass the AI entirely.
    result = {
      reply: say('emergency', user.lang),
      severity: 'EMERGENCY',
      actions: [{ label: 'SOS now', action: 'sos' }],
      doctor_summary: [`Patient reported: "${text.slice(0, 200)}"`, `Red flag detected: ${flag}`],
      suggestion: 'Urgent review — red-flag symptom reported',
      risk: 'CRITICAL',
    };
  } else {
    try {
      const history = await prisma.chatMessage.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 13 });
      result = await aiChat({
        lang: user.lang,
        messages: history
          .reverse()
          .slice(0, -1)
          .map((m) => ({ role: m.role === 'USER' ? 'user' : 'assistant', text: m.text })),
        input: text,
        patient_context: await patientContext(user.id),
      });
    } catch (e) {
      if (e instanceof AiUnavailable) req.log?.warn({ reason: e.message }, 'ai chat unavailable');
      else req.log?.error({ err: e }, 'ai chat failed');
      result = {
        reply: 'The AI assistant is not connected right now. Your message is saved. For anything urgent press SOS, or book your family doctor.',
        severity: null,
        actions: [{ label: 'Book doctor', action: 'book' }],
        doctor_summary: [],
        suggestion: null,
        risk: null,
      };
    }
  }

  const msg = await prisma.chatMessage.create({
    data: {
      userId: user.id,
      role: 'ASSISTANT',
      text: result.reply,
      severity: result.severity,
      actions: result.actions as unknown as Prisma.InputJsonValue,
    },
  });

  // Anything the AI thinks a doctor should see becomes a draft for the family doctor to approve.
  if (result.suggestion && result.risk && result.doctor_summary.length) {
    await prisma.aiSuggestion.create({
      data: { patientId: user.id, sourceType: 'CHAT', sourceId: msg.id, summary: result.doctor_summary, suggestion: result.suggestion, risk: result.risk },
    });
  }
  res.json(msg);
});

/** "Remind me in 2 days" → a delayed background job. */
chatRouter.post('/chat/remind', async (req, res) => {
  const { days, text } = z.object({ days: z.number().int().min(1).max(30), text: z.string().max(200) }).parse(req.body);
  await scheduleFollowUp(me(req).id, text, days * 86400000);
  res.status(202).json({ ok: true });
});
