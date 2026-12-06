import { createHash, randomBytes } from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env';
import { prisma } from '../lib/prisma';
import { me } from '../middleware/auth';
import { assertAccess } from '../services/access';

export const lockerRouter = Router();
export const publicShareRouter = Router();

const TTL_MIN = 15;
const hash = (t: string) => createHash('sha256').update(t).digest('hex');

/** Health locker: a random, single-purpose, 15-minute link. Only its hash is stored. */
lockerRouter.post('/locker/share', async (req, res) => {
  const { patientId: pid } = z.object({ patientId: z.string().optional() }).parse(req.body ?? {});
  const patientId = pid ?? me(req).id;
  await assertAccess(me(req), patientId, 'locker.share');
  const token = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + TTL_MIN * 60000);
  const row = await prisma.shareToken.create({ data: { patientId, tokenHash: hash(token), expiresAt } });
  // PUBLIC_BASE_URL in production; in development, the address the phone used to reach us.
  const base = env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`;
  res.status(201).json({ id: row.id, url: `${base}/share/${token}`, expiresAt });
});

lockerRouter.post('/locker/share/:id/revoke', async (req, res) => {
  await prisma.shareToken.updateMany({ where: { id: String(req.params.id), patientId: me(req).id }, data: { revokedAt: new Date() } });
  res.status(204).end();
});

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** What a doctor sees after scanning the QR: read-only, no images, expires automatically. */
publicShareRouter.get('/share/:token', async (req, res) => {
  const row = await prisma.shareToken.findUnique({ where: { tokenHash: hash(String(req.params.token)) } });
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex');
  if (!row || row.revokedAt || row.expiresAt < new Date()) return res.status(410).send('<h2>This link has expired.</h2>');

  const p = await prisma.user.findUniqueOrThrow({
    where: { id: row.patientId },
    include: {
      medicines: { where: { active: true } },
      reports: { orderBy: { createdAt: 'desc' }, take: 10, include: { values: true } },
      familyDoctor: { select: { name: true } },
    },
  });
  await prisma.auditLog.create({ data: { patientId: p.id, action: `locker.view:${row.id}` } });

  const reports = p.reports
    .map((r) => `<li><b>${esc(r.title)}</b> · ${r.createdAt.toISOString().slice(0, 10)}${r.values.length ? '<ul>' + r.values.map((v) => `<li${v.abnormal ? ' style="color:#DC2626"' : ''}>${esc(v.name)}: ${v.value} ${esc(v.unit)}</li>`).join('') + '</ul>' : ''}</li>`)
    .join('');
  res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>MedNexus · shared record</title>
<body style="font-family:system-ui;max-width:640px;margin:auto;padding:16px;color:#0F1A17">
<h2>${esc(p.name)}</h2>
<p><b>Blood group:</b> ${esc(p.bloodGroup ?? '—')} · <b>Allergies:</b> ${esc(p.allergies.join(', ') || 'None recorded')}</p>
<p><b>Conditions:</b> ${esc(p.conditions.join(', ') || '—')} · <b>Family doctor:</b> ${esc(p.familyDoctor?.name ?? '—')}</p>
<h3>Medicines</h3><ul>${p.medicines.map((m) => `<li>${esc(m.name)} — ${esc(m.dose)} at ${esc(m.times.join(', '))}</li>`).join('') || '<li>None</li>'}</ul>
<h3>Recent reports</h3><ul>${reports || '<li>None</li>'}</ul>
<p style="color:#5B6B66;font-size:13px">Read-only · link expires ${row.expiresAt.toISOString()} · access is logged.</p></body>`);
});
