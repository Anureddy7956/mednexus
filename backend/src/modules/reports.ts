import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { badRequest, notFound } from '../lib/errors';
import { prisma } from '../lib/prisma';
import { me } from '../middleware/auth';
import { assertAccess, targetPatient } from '../services/access';
import { aiOcr, aiTranscribe, AiUnavailable } from '../services/aiClient';
import { METRIC_FOR, parseReportText } from '../services/reportParser';
import { objectUrl, putObject, readObject } from '../services/storage';
import { detectCapture } from '../services/captureKind';
import { guessStripName, matchStrip } from '../services/stripMatch';

export const reportsRouter = Router();

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/heic', 'image/webp'];
const AUDIO_TYPES = ['audio/m4a', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/wav', 'audio/webm', 'audio/3gpp', 'audio/ogg'];

const upload = (types: string[], maxMb: number) =>
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: maxMb * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => (types.includes(file.mimetype) ? cb(null, true) : cb(badRequest(`Unsupported file type ${file.mimetype}`))),
  });

/**
 * Smart Camera. One upload endpoint for all four kinds:
 *  REPORT  → OCR → deterministic value extraction → abnormal flags → doctor draft
 *  STRIP   → OCR → match against the patient's own medicine list
 *  XRAY    → stored and sent to the doctor. AI never interprets it.
 *  SYMPTOM → stored and attached to a symptom check for the doctor.
 */
reportsRouter.post('/reports', upload(IMAGE_TYPES, 10).single('file'), async (req, res) => {
  const user = me(req);
  if (!req.file) throw badRequest('Attach an image');
  const { kind, patientId: pid, text: phoneText } = z
    .object({
      kind: z.enum(['REPORT', 'STRIP', 'XRAY', 'SYMPTOM']),
      patientId: z.string().optional(),
      // Text the phone already read on-device (ML Kit); when present the server skips its own OCR.
      text: z.string().max(20000).optional(),
    })
    .parse(req.body);
  const patientId = pid ?? user.id;
  await assertAccess(user, patientId, 'reports.create');

  const imageKey = await putObject(patientId, req.file.buffer, req.file.mimetype);
  let title = '';
  let note = '';
  let ocrText: string | null = null;
  let values: ReturnType<typeof parseReportText> = [];

  if (kind === 'XRAY' || kind === 'SYMPTOM') {
    title = kind === 'XRAY' ? 'X-ray' : 'Symptom photo';
    note = 'Sent to your family doctor. AI does not judge medical images.';
  } else {
    try {
      const ocr = phoneText?.trim()
        ? { text: phoneText, title: phoneText.trim().split(/\n/)[0].slice(0, 80), strip_name: kind === 'STRIP' ? guessStripName(phoneText) : null }
        : await aiOcr(req.file.buffer, req.file.mimetype, kind);
      ocrText = ocr.text;
      if (kind === 'STRIP') {
        const meds = await prisma.medicine.findMany({ where: { patientId, active: true }, select: { id: true, name: true, dose: true, times: true } });
        const matched = matchStrip(ocr, meds);
        const match = matched.status === 'match' ? meds.find((m) => m.id === matched.medicineId) : undefined;
        title = `Medicine strip: ${ocr.strip_name ?? 'unknown'}`;
        note = match
          ? `Yes, this is your ${match.name}. Take ${match.dose} at ${match.times.join(', ')}.`
          : 'This does not match any medicine on your list. Please ask your doctor before taking it.';
      } else {
        values = parseReportText(ocr.text);
        title = ocr.title || 'Medical report';
        const high = values.filter((v) => v.abnormal).length;
        note = values.length === 0
          ? 'Report saved. No standard values were recognised; your doctor will read it.'
          : high ? `${high} value${high > 1 ? 's' : ''} possibly out of range. Sent to your doctor.` : 'All recognised values are within the usual range.';
      }
    } catch (e) {
      if (e instanceof AiUnavailable) req.log?.warn({ reason: e.message }, 'ocr unavailable');
      else req.log?.error({ err: e }, 'ocr failed');
      title = kind === 'STRIP' ? 'Medicine strip' : 'Medical report';
      note = 'Saved. Automatic reading is unavailable right now; your doctor will read it.';
    }
  }

  const report = await prisma.report.create({
    data: { patientId, kind, imageKey, title, note, ocrText, values: { create: values } },
    include: { values: true },
  });

  // Lab values feed the health-trend charts.
  const metrics = values.filter((v) => METRIC_FOR[v.name]).map((v) => ({ patientId, type: METRIC_FOR[v.name], value: v.value, unit: v.unit }));
  if (metrics.length) await prisma.healthMetric.createMany({ data: metrics });

  const abnormal = values.filter((v) => v.abnormal);
  if (kind !== 'STRIP' && (abnormal.length || kind === 'XRAY' || kind === 'SYMPTOM' || values.length === 0)) {
    await prisma.aiSuggestion.create({
      data: {
        patientId, sourceType: 'REPORT', sourceId: report.id,
        summary: abnormal.length ? abnormal.map((v) => `${v.name}: ${v.value} ${v.unit} (ref ${v.refLow}–${v.refHigh})`) : [`${title} uploaded for review`],
        suggestion: abnormal.length ? 'Review out-of-range values' : 'Review image',
        risk: abnormal.length ? 'MODERATE' : 'LOW',
      },
    });
  }
  res.status(201).json({ ...report, imageUrl: await objectUrl(report.imageKey) });
});

/** Live strip scan: reads frame without storing it or creating a Report row. */
reportsRouter.post('/scan/strip', upload(IMAGE_TYPES, 10).single('file'), async (req, res) => {
  const user = me(req);
  if (!req.file) throw badRequest('Attach an image');
  const pid = typeof req.body?.patientId === 'string' ? req.body.patientId : typeof req.query.patientId === 'string' ? req.query.patientId : undefined;
  const patientId = pid ?? user.id;
  await assertAccess(user, patientId, 'reports.scan');

  const meds = await prisma.medicine.findMany({ where: { patientId, active: true }, select: { id: true, name: true } });
  try {
    const ocr = await aiOcr(req.file.buffer, req.file.mimetype, 'STRIP');
    return res.json(matchStrip(ocr, meds));
  } catch (e) {
    if (e instanceof AiUnavailable) return res.json({ status: 'unreadable' });
    throw e;
  }
});

/**
 * The Simple-mode camera: read one frame and say what it is (strip, report, X-ray or nothing yet).
 * For a strip it also matches the patient's medicines. Saving a report/X-ray/photo is a separate
 * POST /v1/reports with the detected kind, so nothing is stored until the camera is sure.
 */
/** Strip check from text the phone read itself (no image, no AI): fast and works when the AI host is down. */
reportsRouter.post('/scan/strip-text', async (req, res) => {
  const user = me(req);
  const { text, patientId: pid } = z.object({ text: z.string().max(5000), patientId: z.string().optional() }).parse(req.body);
  const patientId = pid ?? user.id;
  await assertAccess(user, patientId, 'reports.scan');
  const meds = await prisma.medicine.findMany({ where: { patientId, active: true }, select: { id: true, name: true } });
  res.json(matchStrip({ text, strip_name: guessStripName(text) }, meds));
});

reportsRouter.post('/scan/auto', upload(IMAGE_TYPES, 10).single('file'), async (req, res) => {
  const user = me(req);
  if (!req.file) throw badRequest('Attach an image');
  const hint = z.enum(['STRIP', 'REPORT', 'XRAY', 'SYMPTOM']).optional().catch(undefined).parse(req.body?.hint);
  const pid = typeof req.body?.patientId === 'string' ? req.body.patientId : undefined;
  const patientId = pid ?? user.id;
  await assertAccess(user, patientId, 'reports.scan');

  let ocr;
  try {
    ocr = await aiOcr(req.file.buffer, req.file.mimetype, hint && hint !== 'STRIP' ? hint : 'STRIP');
  } catch (e) {
    if (e instanceof AiUnavailable) return res.json({ kind: 'NONE', unavailable: true });
    throw e;
  }
  const kind = detectCapture(ocr, hint);
  if (kind !== 'STRIP') return res.json({ kind });
  const meds = await prisma.medicine.findMany({ where: { patientId, active: true }, select: { id: true, name: true } });
  return res.json({ kind, ...matchStrip(ocr, meds) });
});

reportsRouter.get('/reports', async (req, res) => {
  const patientId = targetPatient(me(req), req.query.patientId);
  await assertAccess(me(req), patientId, 'reports.list');
  const reports = await prisma.report.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' }, take: 50, include: { values: true } });
  res.json(await Promise.all(reports.map(async (r) => ({ ...r, ocrText: undefined, imageUrl: await objectUrl(r.imageKey) }))));
});

/** Serves images kept in db or local storage, with the same consent check as everything else. */
reportsRouter.get('/files/patients/:patientId/:file', async (req, res) => {
  const patientId = String(req.params.patientId);
  await assertAccess(me(req), patientId, 'reports.image');
  const key = `patients/${patientId}/${String(req.params.file)}`;
  const { buf, mime } = await readObject(key).catch(() => {
    throw notFound();
  });
  res.setHeader('Cache-Control', 'private, max-age=600');
  res.type(mime).send(buf);
});

/** Speech-to-text for Simple Mode (Whisper in the AI service). */
reportsRouter.post('/stt', upload(AUDIO_TYPES, 15).single('file'), async (req, res) => {
  if (!req.file) throw badRequest('Attach audio');
  try {
    const out = await aiTranscribe(req.file.buffer, req.file.mimetype, me(req).lang);
    res.json({ text: out.text });
  } catch (e) {
    if (e instanceof AiUnavailable) req.log?.warn({ reason: e.message }, 'stt unavailable');
    if (e instanceof AiUnavailable) return res.status(503).json({ error: 'stt_unavailable', message: 'Voice input is not available right now. Please type instead.' });
    throw e;
  }
});
