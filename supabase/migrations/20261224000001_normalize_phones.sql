-- Store every phone number as +<country><number> (the API now normalizes on sign-in and invite).
-- 1. Remove empty duplicate accounts created by a number typed without +91 (e.g. "9000000010"
--    next to "+919000000010"): only when the duplicate has no health data and nobody links to it.
-- 2. Rewrite the remaining numbers without a country code to +91.
-- down: not reversible (the original spellings are not kept); nothing depends on them.
create temporary table _phone_fix as
select id, phone,
  case
    when phone ~ '^\+' then '+' || regexp_replace(phone, '\D', '', 'g')
    when length(regexp_replace(phone, '\D', '', 'g')) = 10 then '+91' || regexp_replace(phone, '\D', '', 'g')
    when length(regexp_replace(phone, '\D', '', 'g')) = 11 and regexp_replace(phone, '\D', '', 'g') like '0%'
      then '+91' || substr(regexp_replace(phone, '\D', '', 'g'), 2)
    when length(regexp_replace(phone, '\D', '', 'g')) = 12 and regexp_replace(phone, '\D', '', 'g') like '91%'
      then '+' || regexp_replace(phone, '\D', '', 'g')
  end as normalized
from "User";

delete from "User" u
using _phone_fix f
where u.id = f.id
  and f.normalized is not null and f.normalized <> u.phone
  and exists (select 1 from "User" o where o.phone = f.normalized and o.id <> u.id)
  and not exists (select 1 from "Medicine" where "patientId" = u.id)
  and not exists (select 1 from "FamilyLink" where "caregiverId" = u.id or "patientId" = u.id)
  and not exists (select 1 from "Appointment" where "patientId" = u.id or "doctorId" = u.id)
  and not exists (select 1 from "Report" where "patientId" = u.id)
  and not exists (select 1 from "ChatMessage" where "userId" = u.id)
  and not exists (select 1 from "SosEvent" where "patientId" = u.id)
  and not exists (select 1 from "HealthMetric" where "patientId" = u.id)
  and not exists (select 1 from "User" where "familyDoctorId" = u.id);

-- Rewrite only where it doesn't clash with another account (a clash with data stays for a person to merge).
update "User" u
set phone = f.normalized
from _phone_fix f
where u.id = f.id
  and f.normalized is not null and f.normalized <> u.phone
  and not exists (select 1 from "User" o where o.phone = f.normalized and o.id <> u.id);

drop table _phone_fix;
