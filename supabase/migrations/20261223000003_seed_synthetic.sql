-- P1: synthetic demo data (same people as backend/prisma/seed.ts with SEED_DEMO=true).
-- Never real patients. Idempotent: re-running changes nothing.
-- down: delete from "User" where id like 'seed_%';
insert into "User" ("id","phone","name","role","doctorVerified","lang","updatedAt")
values
  ('seed_admin',  '+910000000000', 'MedNexus Admin', 'ADMIN',  false, 'en', now()),
  ('seed_doctor', '+919000000001', 'Dr. Rao',        'DOCTOR', true,  'en', now())
on conflict ("phone") do nothing;

insert into "User" ("id","phone","name","lang","dateOfBirth","bloodGroup","allergies","conditions",
  "trustedHospitalName","trustedHospitalPhone","familyDoctorId","updatedAt")
values
  ('seed_amma',  '+919000000010', 'Lakshmamma (test)', 'kn', '1958-03-01', 'O+', array['Penicillin'], array['BP','Sugar'],
   'City Care Hospital', '108', 'seed_doctor', now()),
  ('seed_arjun', '+919000000011', 'Arjun (test)', 'en', '2001-06-10', null, array[]::text[], array[]::text[],
   null, null, 'seed_doctor', now())
on conflict ("phone") do nothing;

insert into "EmergencyContact" ("id","userId","name","phone","priority")
values ('seed_amma_contact1', 'seed_amma', 'Arjun (son)', '+919000000011', 1)
on conflict ("id") do nothing;

insert into "Medicine" ("id","patientId","name","dose","times")
values
  ('seed_amma_amlodipine', 'seed_amma', 'Amlodipine', '5 mg · 1 tablet', array['09:00']),
  ('seed_amma_metformin',  'seed_amma', 'Metformin',  '500 mg',          array['09:00','21:00'])
on conflict ("id") do nothing;

insert into "FamilyLink" ("id","caregiverId","patientId","relation","status")
values ('seed_link_arjun_amma', 'seed_arjun', 'seed_amma', 'Mother', 'ACCEPTED')
on conflict ("caregiverId","patientId") do nothing;
