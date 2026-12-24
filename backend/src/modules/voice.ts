import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client';
import { scheduleFollowUp } from '../jobs/queue';
import { prisma } from '../lib/prisma';
import { me } from '../middleware/auth';
import { aiTurn, AiUnavailable } from '../services/aiClient';
import { detectRedFlag } from '../services/triage';
import { formatDay, isNo, isYes, say } from '../services/voiceText';
import { bookWithFamilyDoctor } from './appointments';
import { patientContext } from './chat';
import { todaysDoses } from './medicines';

export const voiceRouter = Router();

const SESSION_TTL_MS = 15 * 60 * 1000;

const bodySchema = z
  .object({
    text: z.string().trim().max(2000).default(''),
    mode: z.enum(['simple', 'smart']).default('simple'),
    cameraResult: z
      .object({
        kind: z.enum(['STRIP', 'REPORT', 'XRAY', 'SYMPTOM']),
        status: z.enum(['match', 'other', 'unsure', 'saved']),
        medicineId: z.string().optional(),
        readName: z.string().max(120).optional(),
        reportId: z.string().optional(),
      })
      .optional(),
  })
  .refine((b) => b.text.length > 0 || b.cameraResult !== undefined, { message: 'text or cameraResult is required' });

type Pending = { action: 'book' | 'remind'; reason?: string } | null;

voiceRouter.post('/voice/turn', async (req, res) => {
  const user = me(req);
  const { text, mode, cameraResult } = bodySchema.parse(req.body);
  if (!cameraResult && !/\p{L}/u.test(text)) {
    return res.status(400).json({ error: 'empty', message: 'No speech detected' });
  }

  // An X-ray can't be read (no free image model): say so plainly, it is already saved for the family and doctor.
  if (cameraResult?.kind === 'XRAY') {
    const reply = say('xraySaved', user.lang);
    await prisma.chatMessage.create({ data: { userId: user.id, role: 'ASSISTANT', text: reply } });
    return res.json({ reply, severity: null, openSos: false, camera: null, endConversation: false, awaitingYesNo: false });
  }

  // 1. Load or create VoiceSession; reset if older than 15 minutes.
  let session = await prisma.voiceSession.upsert({
    where: { userId: user.id },
    create: { userId: user.id, agent: null, state: {} },
    update: {},
  });
  if (Date.now() - session.updatedAt.getTime() > SESSION_TTL_MS) {
    session = await prisma.voiceSession.update({
      where: { userId: user.id },
      data: { agent: null, state: {}, pending: Prisma.DbNull },
    });
  }

  // 2. Danger signs first — bypass AI completely.
  const flag = text ? detectRedFlag(text) : null;
  if (flag) {
    const reply = say('emergency', user.lang);
    await prisma.chatMessage.createMany({
      data: [
        { userId: user.id, role: 'USER', text },
        { userId: user.id, role: 'ASSISTANT', text: reply, severity: 'EMERGENCY', actions: [{ label: 'SOS now', action: 'sos' }] },
      ],
    });
    await prisma.aiSuggestion.create({
      data: {
        patientId: user.id,
        sourceType: 'CHAT',
        summary: [`Patient reported: "${text.slice(0, 200)}"`, `Red flag detected: ${flag}`],
        suggestion: 'Urgent review — red-flag symptom reported',
        risk: 'CRITICAL',
      },
    });
    await prisma.voiceSession.update({
      where: { userId: user.id },
      data: { agent: null, state: {}, pending: Prisma.DbNull },
    });
    return res.json({ reply, severity: 'EMERGENCY', openSos: true, camera: null, endConversation: true, awaitingYesNo: false });
  }

  // 3. Pending yes/no confirmation.
  const pending = (session.pending as Pending) ?? null;
  if (pending && text) {
    if (isYes(text)) {
      await prisma.voiceSession.update({ where: { userId: user.id }, data: { pending: Prisma.DbNull } });
      let reply: string;
      if (pending.action === 'book') {
        try {
          const appt = await bookWithFamilyDoctor(user.id, pending.reason);
          reply = say('booked', user.lang, { doctor: appt.doctor.name, day: formatDay(appt.startsAt, user.lang) });
        } catch (e) {
          if (e instanceof Error && e.message.includes('family doctor')) reply = say('noDoctor', user.lang);
          else throw e;
        }
      } else {
        await scheduleFollowUp(user.id, pending.reason ?? 'Health check-in', 2 * 86400000);
        reply = say('reminded', user.lang);
      }
      await prisma.chatMessage.createMany({
        data: [
          { userId: user.id, role: 'USER', text },
          { userId: user.id, role: 'ASSISTANT', text: reply },
        ],
      });
      return res.json({ reply, severity: null, openSos: false, camera: null, endConversation: false, awaitingYesNo: false });
    }
    if (isNo(text)) {
      await prisma.voiceSession.update({ where: { userId: user.id }, data: { pending: Prisma.DbNull } });
      const reply = say('notBooked', user.lang);
      await prisma.chatMessage.createMany({
        data: [
          { userId: user.id, role: 'USER', text },
          { userId: user.id, role: 'ASSISTANT', text: reply },
        ],
      });
      return res.json({ reply, severity: null, openSos: false, camera: null, endConversation: false, awaitingYesNo: false });
    }
    await prisma.voiceSession.update({ where: { userId: user.id }, data: { pending: Prisma.DbNull } });
  }

  // 4. Build context for AI turn.
  const [ctxBase, meds, doses, history] = await Promise.all([
    patientContext(user.id),
    prisma.medicine.findMany({ where: { patientId: user.id, active: true }, orderBy: { createdAt: 'asc' } }),
    todaysDoses(user.id),
    prisma.chatMessage.findMany({ where: { userId: user.id }, orderBy: { createdAt: 'desc' }, take: 16 }),
  ]);

  let ctx = ctxBase;
  if (cameraResult?.kind === 'REPORT' && cameraResult.reportId) {
    const rpt = await prisma.report.findUnique({ where: { id: cameraResult.reportId }, include: { values: true } });
    if (rpt) {
      const abn = rpt.values.filter((v) => v.abnormal).map((v) => `${v.name} ${v.value} ${v.unit}`);
      ctx = [ctx, `Latest report: ${abn.length ? abn.join(', ') : 'all normal'}`].filter(Boolean).join('\n');
    }
  }

  // 5. Call ai-service /v1/turn.
  let result;
  try {
    result = await aiTurn({
      lang: user.lang,
      mode,
      input: text,
      history: history.reverse().map((m) => ({ role: m.role === 'USER' ? 'user' : 'assistant', text: m.text })),
      patient_context: ctx,
      medicines: meds.map((m) => ({ id: m.id, name: m.name, purpose: m.purpose, dose: m.dose, times: m.times })),
      today: doses.map((d) => ({ medicine_id: d.medicineId, name: d.name, purpose: d.purpose, part: d.part, state: d.state })),
      agent: session.agent,
      state: (session.state as Record<string, unknown>) ?? {},
      camera_result: cameraResult
        ? {
            kind: cameraResult.kind,
            status: cameraResult.status,
            medicine_id: cameraResult.medicineId,
            read_name: cameraResult.readName,
          }
        : undefined,
    });
  } catch (e) {
    if (e instanceof AiUnavailable) req.log?.warn({ reason: e.message }, 'ai turn unavailable');
    else throw e;
    const reply = say('aiDown', user.lang);
    return res.json({ reply, severity: null, openSos: false, camera: null, endConversation: false, awaitingYesNo: false });
  }

  // 6. Save chat messages.
  const toCreate: Prisma.ChatMessageCreateManyInput[] = [];
  if (text) toCreate.push({ userId: user.id, role: 'USER', text });
  toCreate.push({ userId: user.id, role: 'ASSISTANT', text: result.reply, severity: result.severity });
  await prisma.chatMessage.createMany({ data: toCreate });

  // 7. Save session state.
  await prisma.voiceSession.update({
    where: { userId: user.id },
    data: {
      agent: result.agent,
      state: (result.state ?? {}) as Prisma.InputJsonValue,
      pending: result.confirm ? (result.confirm as Prisma.InputJsonValue) : Prisma.DbNull,
    },
  });

  // 8. Doctor draft if flagged.
  if (result.risk && result.doctor_summary.length) {
    await prisma.aiSuggestion.create({
      data: {
        patientId: user.id,
        sourceType: 'CHAT',
        summary: result.doctor_summary,
        suggestion: result.suggestion ?? 'Review voice check summary',
        risk: result.risk,
      },
    });
  }

  // 9. Respond.
  res.json({
    reply: result.reply,
    severity: result.severity,
    openSos: result.severity === 'EMERGENCY',
    camera: result.camera,
    endConversation: result.end_conversation,
    awaitingYesNo: !!result.confirm,
  });
});
