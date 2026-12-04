/**
 * Seeds the minimum needed to use the app for real:
 *   - an admin (verifies doctors)
 *   - one verified family doctor so patients have someone to choose
 * With SEED_DEMO=true it also adds a SYNTHETIC test family. Never seed real patient data.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import 'dotenv/config';
import { PrismaClient } from '../generated/prisma/client';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

async function main() {
  await prisma.user.upsert({
    where: { phone: '+910000000000' },
    update: {},
    create: { phone: '+910000000000', name: 'MedNexus Admin', role: 'ADMIN' },
  });
  const doctor = await prisma.user.upsert({
    where: { phone: '+919000000001' },
    update: { role: 'DOCTOR', doctorVerified: true },
    create: { phone: '+919000000001', name: 'Dr. Rao', role: 'DOCTOR', doctorVerified: true },
  });
  console.log('Seeded admin +910000000000 and doctor +919000000001 (Dr. Rao)');

  if (process.env.SEED_DEMO !== 'true') return;

  const amma = await prisma.user.upsert({
    where: { phone: '+919000000010' },
    update: {},
    create: {
      phone: '+919000000010', name: 'Lakshmamma (test)', lang: 'kn', dateOfBirth: new Date('1958-03-01'),
      bloodGroup: 'O+', allergies: ['Penicillin'], conditions: ['BP', 'Sugar'],
      trustedHospitalName: 'City Care Hospital', trustedHospitalPhone: '108', familyDoctorId: doctor.id,
      emergencyContacts: { create: [{ name: 'Arjun (son)', phone: '+919000000011', priority: 1 }] },
      medicines: {
        create: [
          { name: 'Amlodipine', dose: '5 mg · 1 tablet', times: ['09:00'] },
          { name: 'Metformin', dose: '500 mg', times: ['09:00', '21:00'] },
        ],
      },
    },
  });
  const arjun = await prisma.user.upsert({
    where: { phone: '+919000000011' },
    update: {},
    create: { phone: '+919000000011', name: 'Arjun (test)', dateOfBirth: new Date('2001-06-10'), familyDoctorId: doctor.id },
  });
  await prisma.familyLink.upsert({
    where: { caregiverId_patientId: { caregiverId: arjun.id, patientId: amma.id } },
    update: { status: 'ACCEPTED' },
    create: { caregiverId: arjun.id, patientId: amma.id, relation: 'Mother', status: 'ACCEPTED' },
  });
  console.log('Seeded synthetic test family: Lakshmamma +919000000010, Arjun +919000000011');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
