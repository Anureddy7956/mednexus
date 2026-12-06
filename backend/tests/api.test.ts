import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { scanDoses } from '../src/jobs/doses';
import { prisma } from '../src/lib/prisma';

const app = createApp();
const login = async (phone: string) => (await request(app).post('/v1/auth/dev-login').send({ phone })).body.token as string;
const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

let doctorId = '';

beforeAll(async () => {
  // Test database only (see vitest.config.ts). Clear rows from earlier runs.
  await prisma.auditLog.deleteMany();
  await prisma.appointment.deleteMany();
  await prisma.aiSuggestion.deleteMany();
  await prisma.user.updateMany({ data: { familyDoctorId: null } });
  await prisma.user.deleteMany();
  const doc = await prisma.user.create({ data: { phone: '+919100000001', name: 'Dr. Test', role: 'DOCTOR', doctorVerified: true } });
  doctorId = doc.id;
});

afterAll(() => prisma.$disconnect());

describe('auth', () => {
  it('rejects requests without a token', async () => {
    expect((await request(app).get('/v1/me')).status).toBe(401);
  });
  it('dev login creates the user and returns a token', async () => {
    const res = await request(app).post('/v1/auth/dev-login').send({ phone: '+91 91000 00010', name: 'Parent' });
    expect(res.status).toBe(200);
    expect(res.body.user.phone).toBe('+919100000010');
  });
});

describe('family consent', () => {
  it('caregiver sees nothing until the parent accepts, and loses access on revoke', async () => {
    const child = await login('+919100000020');
    const parent = await login('+919100000021');

    const invite = await request(app).post('/v1/family/invite').set(auth(child)).send({ phone: '+919100000021', relation: 'Mother' });
    expect(invite.status).toBe(201);
    const parentId = invite.body.patientId;

    expect((await request(app).get(`/v1/medicines/today?patientId=${parentId}`).set(auth(child))).status).toBe(403);

    expect((await request(app).post(`/v1/family/links/${invite.body.id}/accept`).set(auth(child))).status).toBe(403);
    expect((await request(app).post(`/v1/family/links/${invite.body.id}/accept`).set(auth(parent))).status).toBe(200);
    expect((await request(app).get(`/v1/medicines/today?patientId=${parentId}`).set(auth(child))).status).toBe(200);

    await request(app).post(`/v1/family/links/${invite.body.id}/revoke`).set(auth(parent));
    expect((await request(app).get(`/v1/medicines/today?patientId=${parentId}`).set(auth(child))).status).toBe(403);
  });
});

describe('medicines', () => {
  it('creates a medicine, lists today, and marks a dose taken', async () => {
    const t = await login('+919100000030');
    const med = await request(app).post('/v1/medicines').set(auth(t)).send({ name: 'Amlodipine', dose: '5 mg', times: ['09:00', '21:00'] });
    expect(med.status).toBe(201);
    const today = await request(app).get('/v1/medicines/today').set(auth(t));
    expect(today.body).toHaveLength(2);
    const taken = await request(app).post(`/v1/medicines/${med.body.id}/doses`).set(auth(t)).send({ scheduledFor: today.body[0].scheduledFor, taken: true });
    expect(taken.body[0].state).toBe('TAKEN');
  });

  it('missed-dose job alerts the caregiver once', async () => {
    const child = await login('+919100000040');
    const parent = await login('+919100000041');
    const inv = await request(app).post('/v1/family/invite').set(auth(child)).send({ phone: '+919100000041', relation: 'Father' });
    await request(app).post(`/v1/family/links/${inv.body.id}/accept`).set(auth(parent));
    await request(app).post('/v1/medicines').set(auth(parent)).send({ name: 'Metformin', dose: '500 mg', times: ['09:00'] });

    const noonIst = new Date('2026-11-30T06:30:00Z');
    await scanDoses(noonIst);
    await scanDoses(noonIst); // idempotent
    const childUser = await prisma.user.findUniqueOrThrow({ where: { phone: '+919100000040' } });
    const alerts = await prisma.notification.findMany({ where: { userId: childUser.id, kind: 'dose_missed' } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].title).toContain('9:00 AM Metformin');
  });
});

describe('chat + doctor review', () => {
  it('red flag → emergency reply → critical item for the doctor → approval notifies the patient', async () => {
    const t = await login('+919100000050');
    await request(app).patch('/v1/me').set(auth(t)).send({ familyDoctorId: doctorId, name: 'Patient 50' });

    const chat = await request(app).post('/v1/chat').set(auth(t)).send({ text: 'I have chest pain since morning' });
    expect(chat.body.severity).toBe('EMERGENCY');

    const doc = await login('+919100000001');
    const patients = await request(app).get('/v1/doctor/patients').set(auth(doc));
    const row = patients.body.find((p: { name: string }) => p.name === 'Patient 50');
    expect(row.risk).toBe('CRITICAL');

    const review = await request(app).post(`/v1/doctor/suggestions/${row.pending[0].id}/review`).set(auth(doc)).send({ decision: 'APPROVED', note: 'Go to City Care now' });
    expect(review.body.status).toBe('APPROVED');

    const notes = await request(app).get('/v1/notifications').set(auth(t));
    expect(notes.body.some((n: { body: string }) => n.body === 'Go to City Care now')).toBe(true);
  });

  it('without the AI service the reply says so honestly', async () => {
    const t = await login('+919100000051');
    const res = await request(app).post('/v1/chat').set(auth(t)).send({ text: 'mild cough' });
    expect(res.body.text).toMatch(/not connected/);
  });

  it('non-doctors cannot open the doctor dashboard', async () => {
    const t = await login('+919100000052');
    expect((await request(app).get('/v1/doctor/patients').set(auth(t))).status).toBe(403);
  });
});

describe('appointments', () => {
  it('books the next free slot with increasing tokens', async () => {
    const a = await login('+919100000060');
    const b = await login('+919100000061');
    for (const t of [a, b]) await request(app).patch('/v1/me').set(auth(t)).send({ familyDoctorId: doctorId });
    const r1 = await request(app).post('/v1/appointments').set(auth(a)).send({ after: '2026-12-01T00:00:00Z' });
    const r2 = await request(app).post('/v1/appointments').set(auth(b)).send({ after: '2026-12-01T00:00:00Z' });
    expect(r1.body.token).toBe(1);
    expect(r2.body.token).toBe(2);
    expect(new Date(r2.body.startsAt).getTime() - new Date(r1.body.startsAt).getTime()).toBe(15 * 60000);
  });
});

describe('health locker', () => {
  it('share link works, then expires', async () => {
    const t = await login('+919100000070');
    const share = await request(app).post('/v1/locker/share').set(auth(t)).send({});
    const path = new URL(share.body.url).pathname;
    expect((await request(app).get(path)).status).toBe(200);
    await prisma.shareToken.update({ where: { id: share.body.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await request(app).get(path)).status).toBe(410);
  });
});

describe('sos', () => {
  it('alerts accepted family members', async () => {
    const child = await login('+919100000080');
    const parent = await login('+919100000081');
    const inv = await request(app).post('/v1/family/invite').set(auth(child)).send({ phone: '+919100000081', relation: 'Mother' });
    await request(app).post(`/v1/family/links/${inv.body.id}/accept`).set(auth(parent));
    const sos = await request(app).post('/v1/sos').set(auth(parent)).send({ lat: 12.97, lng: 77.59 });
    expect(sos.status).toBe(201);
    expect(sos.body.alerted).toBe(1);
    const notes = await request(app).get('/v1/notifications').set(auth(child));
    expect(notes.body[0].kind).toBe('sos');
    expect(notes.body[0].body).toContain('maps.google.com');
  });
});

describe('voice turn', () => {
  it('red-flag text in Kannada returns Kannada emergency without calling AI', async () => {
    const t = await login('+919100000090');
    await request(app).patch('/v1/me').set(auth(t)).send({ lang: 'kn' });
    const r = await request(app).post('/v1/voice/turn').set(auth(t)).send({ text: 'ಎದೆ ನೋವು' });
    expect(r.status).toBe(200);
    expect(r.body.openSos).toBe(true);
    expect(r.body.severity).toBe('EMERGENCY');
    expect(r.body.reply).toContain('ಆಸ್ಪತ್ರೆಗೆ');
  });

  it('pending book + Kannada yes creates an appointment and names the doctor', async () => {
    const t = await login('+919100000091');
    await request(app).patch('/v1/me').set(auth(t)).send({ familyDoctorId: doctorId, lang: 'kn' });
    const meRes = await request(app).get('/v1/me').set(auth(t));
    await prisma.voiceSession.upsert({
      where: { userId: meRes.body.id },
      create: { userId: meRes.body.id, pending: { action: 'book', reason: 'knee pain' } },
      update: { pending: { action: 'book', reason: 'knee pain' } },
    });
    const r = await request(app).post('/v1/voice/turn').set(auth(t)).send({ text: 'ಹೌದು' });
    expect(r.status).toBe(200);
    expect(r.body.reply).toContain('Dr. Test');
    const appts = await request(app).get('/v1/appointments').set(auth(t));
    expect(appts.body.length).toBe(1);
  });

  it('pending book + Kannada no does not create an appointment', async () => {
    const t = await login('+919100000092');
    await request(app).patch('/v1/me').set(auth(t)).send({ familyDoctorId: doctorId, lang: 'kn' });
    const meRes = await request(app).get('/v1/me').set(auth(t));
    await prisma.voiceSession.upsert({
      where: { userId: meRes.body.id },
      create: { userId: meRes.body.id, pending: { action: 'book', reason: 'knee pain' } },
      update: { pending: { action: 'book', reason: 'knee pain' } },
    });
    const r = await request(app).post('/v1/voice/turn').set(auth(t)).send({ text: 'ಬೇಡ' });
    expect(r.status).toBe(200);
    const appts = await request(app).get('/v1/appointments').set(auth(t));
    expect(appts.body.length).toBe(0);
  });

  it('resets a session older than 15 minutes and returns aiDown when AI is unset', async () => {
    const t = await login('+919100000093');
    const meRes = await request(app).get('/v1/me').set(auth(t));
    await prisma.$executeRaw`
      INSERT INTO "VoiceSession" ("userId", "agent", "state", "pending", "updatedAt")
      VALUES (${meRes.body.id}, 'symptom', '{"asked":2}'::jsonb, '{"action":"book"}'::jsonb, NOW() - INTERVAL '20 minutes')
      ON CONFLICT ("userId") DO UPDATE SET "agent" = 'symptom', "updatedAt" = NOW() - INTERVAL '20 minutes'
    `;
    const r = await request(app).post('/v1/voice/turn').set(auth(t)).send({ text: 'hello' });
    expect(r.status).toBe(200);
    expect(r.body.reply).toContain('cannot answer right now');
    const sess = await prisma.voiceSession.findUniqueOrThrow({ where: { userId: meRes.body.id } });
    expect(sess.agent).toBeNull();
    expect(sess.pending).toBeNull();
  });

  it('rejects punctuation-only text with 400', async () => {
    const t = await login('+919100000094');
    const r = await request(app).post('/v1/voice/turn').set(auth(t)).send({ text: '.' });
    expect(r.status).toBe(400);
  });
});

describe('live strip scan', () => {
  it('returns unreadable when AI is unavailable and creates no Report row', async () => {
    const t = await login('+919100000095');
    const before = await prisma.report.count();
    const r = await request(app)
      .post('/v1/scan/strip')
      .set(auth(t))
      .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { filename: 'frame.jpg', contentType: 'image/jpeg' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ status: 'unreadable' });
    expect(await prisma.report.count()).toBe(before);
  });

  it('returns 403 when scanning for a patient without consent', async () => {
    const patient = await login('+919100000096');
    const stranger = await login('+919100000097');
    const me = await request(app).get('/v1/me').set(auth(patient));
    const r = await request(app)
      .post(`/v1/scan/strip?patientId=${me.body.id}`)
      .set(auth(stranger))
      .attach('file', Buffer.from([0xff, 0xd8, 0xff, 0xd9]), { filename: 'frame.jpg', contentType: 'image/jpeg' });
    expect(r.status).toBe(403);
  });
});
