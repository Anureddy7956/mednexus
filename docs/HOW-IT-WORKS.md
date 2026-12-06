# How MedNexus works

This explains every feature: what the user sees, how the code makes it happen, and why it was built that way.
File paths are relative to the repository root.

---

## 1. The big picture

```
│  Phone (mobile/)                    Your server
│  ┌──────────────┐   HTTPS + token   ┌──────────────────┐  shared secret  ┌───────────────┐
│  │ Expo app     │ ────────────────▶ │ backend/ (Node)  │ ──────────────▶ │ ai-service/   │ ──▶ Groq
│  │ screens, mic,│                   │ rules, consent,  │                 │ (Python)      │
│  │ camera, SOS  │ ◀──────────────── │ database, jobs   │ ◀────────────── │ Whisper, OCR  │
│  └──────────────┘                   └──────┬───────────┘                 └───────────────┘
                                           │
                                 PostgreSQL (data) · Redis (jobs) · S3 (images)
```

There are three programs, and each has one job:

| Part | Job | Why it is separate |
|---|---|---|
| **mobile/** | Shows screens, records voice, takes photos, dials phones | Phones are untrusted: anything in the app can be read by anyone who downloads it, so it holds **no secrets and no rules**. |
| **backend/** | Owns the data and every rule: who may see what, booking, alerts, reminders | One place to enforce consent and keep an audit trail. |
| **ai-service/** | Talks to Groq, transcribes speech, reads report photos | Holds the AI key. Python has the best ML libraries (Whisper, RapidOCR). It stores nothing, so it can be scaled or swapped freely. |

**Why the phone never calls Groq directly:** the API key would have to be inside the app, where anyone could extract it and use it on your bill. It also lets the backend strip names and phone numbers before anything reaches Groq.

---

## 2. Data model (what is stored)

`backend/prisma/schema.prisma` holds all the tables. The key design choice is that **every piece of health data belongs to one patient (a `User`)**. That reduces every permission question to one question: *"may this viewer see this patient?"*

| Table | Holds |
|---|---|
| `User` | Everyone (patient, son/daughter, doctor, admin). Phone, name, language, blood group, allergies, conditions, trusted hospital, chosen family doctor |
| `FamilyLink` | "Arjun helps manage Amma". Status is `PENDING` → `ACCEPTED` → `REVOKED` |
| `Medicine`, `DoseLog` | The schedule ("09:00, 21:00"), plus one row per dose that was **taken** or **missed** |
| `Appointment` | Doctor, time, token number |
| `ChatMessage` | Chat history, including the AI's severity and buttons |
| `Report`, `ReportValue` | Captured image, extracted lab values, abnormal flag |
| `HealthMetric` | Numbers over time (fasting sugar, HbA1c) used for trend charts |
| `AiSuggestion` | An AI draft waiting for the doctor (`PENDING` / `APPROVED` / `REJECTED`) |
| `SosEvent`, `Notification`, `ShareToken`, `AuditLog` | Emergencies, the alert feed, health-locker links, and "who looked at whose data" |

**Why PostgreSQL + Prisma:** medical data is relational (patient → medicines → dose logs) and needs transactions and constraints. For example, `@@unique([medicineId, scheduledFor])` makes it impossible to record the same dose twice. Prisma generates TypeScript types from the schema, so a typo in a field name is a compile error, not a bug in production.

---

## 3. Sign-in and roles

**What the user sees:** enter a mobile number on the login screen and you're in. The Doctor tab appears only for verified doctors.

**How:**
1. `mobile/src/app/login.tsx` → `AppContext.signIn()` → `POST /v1/auth/dev-login` (`backend/src/modules/auth.ts`).
2. The backend finds or creates the user by phone and returns a signed **JWT** (valid 30 days).
3. The app stores the token in **SecureStore** (`mobile/src/services/session.ts`), which is the phone's keychain/keystore.
4. Every request sends `Authorization: Bearer <token>`. `backend/src/middleware/auth.ts` verifies it and loads `req.user`.
5. `mobile/src/app/_layout.tsx` uses `Stack.Protected`: signed-out users can only reach `/login`, and signed-in users can't go back to it.

**Roles:** `USER` (patient and/or caregiver), `DOCTOR` (only with `doctorVerified = true`, set by an `ADMIN` through `POST /v1/admin/doctors/:id/verify`), and `ADMIN`.

**Why:**
- *Phone number, not email:* elderly users in India have phones, not email.
- *SecureStore, not normal storage:* other apps and device backups can't read the keychain.
- *Dev login is temporary.* There is no OTP, so anyone could sign in as any number. The backend refuses to start in production with `AUTH_DEV_LOGIN=true`. Production uses **Firebase phone OTP**: the app gets a Firebase ID token and exchanges it at `POST /v1/auth/firebase`, which is already built. Only the app side needs the Firebase SDK, which requires a development build.
- *Doctors must be verified* so nobody can claim to be a doctor and see patients.

---

## 4. Consent: the one access rule

**File:** `backend/src/services/access.ts`

```
viewer may see patient's data  ⇔  viewer IS the patient
                               OR  viewer has a FamilyLink the patient ACCEPTED
                               OR  viewer is the patient's chosen, verified family doctor
```

Every route that touches health data calls `assertAccess(viewer, patientId, action)`. If the answer is no, it returns **403**. If yes and the viewer isn't the patient, it writes an `AuditLog` row.

**Why one function:** if each screen made its own permission check, one would eventually be forgotten. With a single choke point, the rule is tested once (`backend/tests/api.test.ts` → *"caregiver sees nothing until the parent accepts, and loses access on revoke"*).

**Why the audit log:** families and doctors are trusted, but patients (and Indian health-data law, the DPDP Act) need to know who opened their records.

---

## 5. Simple Mode (Home tab), for elderly users

**What the user sees:** a greeting, today's tablet with an "I took it" button, a huge mic, and big **Show** and **SOS** tiles.

**How:**

*Today's tablet:* `GET /v1/medicines/today` → `todaysDoses()` in `backend/src/modules/medicines.ts` combines each medicine's times with today's `DoseLog` rows into states: `TAKEN`, `MISSED`, `DUE` (time passed, no log yet) or `UPCOMING`. The card shows the first dose that's due or missed. "I took it" → `POST /v1/medicines/:id/doses`.

*Voice, step by step:*
1. Tap the mic → `useVoiceInput().start()` (`mobile/src/services/speech.ts`) asks for microphone permission and records with **expo-audio**.
2. Tap again → recording stops and the file is uploaded to `POST /v1/stt`.
3. Backend → AI service `/v1/stt` → local **Whisper** if installed, otherwise **Groq Whisper** transcribes the speech (Kannada, Hindi, Telugu, Tamil or English).
4. The transcript is sent as a chat message (section 6).
5. The reply is shown **and read aloud** with **expo-speech**, which runs on the phone in the chosen language.
6. If the reply is an emergency, the SOS screen opens automatically.

*The 🔊 button* reads the tablet card aloud.

**Why:**
- *Tap-to-start, tap-to-stop* rather than hold-to-talk: elderly hands struggle to hold a button while speaking.
- *Speech-to-text on the server, text-to-speech on the phone:* good recognition in Indian languages needs big models (Groq Whisper), while reading aloud is built into every phone, is instant, and works offline.
- *Big targets* (150 pt mic, 130 pt tiles, at least 48 pt buttons) follow accessibility guidelines for low vision and tremor.

---

## 6. Conversational Brain & Specialist Services

**What the user sees:** a natural conversation in their own language with coloured labels (*Not serious / See your doctor / Emergency*) and automatic actions (opening the camera, booking Dr. Rao, or opening SOS).

**How** (`backend/src/modules/voice.ts`, `backend/src/modules/chat.ts`, `ai-service/app/brain.py`):
1. The user's message is saved.
2. **Red-flag check first** (`backend/src/services/triage.ts`). Patterns for chest pain, breathing trouble, fainting, stroke signs, heavy bleeding, seizures and self-harm, written in all five languages. On a match it answers *EMERGENCY + SOS button* **without calling the AI**, and creates a **CRITICAL** item on the doctor's dashboard.
3. Otherwise the backend builds a **de-identified context** (`patientContext()`): age, family doctor, conditions, allergies, medicines with today's dose status, and recent abnormal lab values. **No name, phone or address.**
4. For voice turns (`POST /v1/voice/turn`), `ai-service/app/agents/orchestrator.py` routes `STRIP` / `REPORT` camera results to deterministic code handlers (`medicine.py`, `report.py`), and sends everything else to **one conversational brain** (`ai-service/app/brain.py`) with up to 16 turns of history and `case_notes`.
5. Groq returns **structured JSON** (`reply, actions, severity, confidence, case_notes`). Code then enforces hard safety rules:
   - **No new medicine names** (`DRUGS` filter retries once without drug names, then strips offending sentences).
   - **Plain speech** (`has_numbers_or_jargon` triggers `simplify` in Simple Mode).
   - **Uncertain moves up** (`SEE_DOCTOR` with confidence < 0.6 → `EMERGENCY`).
   - **Booking only with a family doctor**, **doctor-queue flagging** (`AiSuggestion`), and **evals** (`ai-service/evals/`).
6. If Groq is unavailable, the reply says so honestly (`aiDown`) and never invents an answer.

**Buttons / Actions:** **Book** → `POST /v1/appointments`. **Remind** → `POST /v1/chat/remind` (delayed Redis job). **SOS** → SOS screen.

**Why:**
- *Red flags before AI:* an emergency must never wait on or depend on a language model.
- *Offline red flags too:* `mobile/src/services/chat.ts` runs the same patterns on the phone.
- *One brain + code guardrails:* the LLM understands natural follow-ups and mixed topics from the whole conversation, while deterministic Python/Node code enforces safety, consent, camera matching, and booking.

---

## 7. Smart Dashboard

**What the user sees:** next appointment, today's medicines (tap to tick), a fasting-sugar trend over 3 months, a health timeline, and Health Locker and SOS setup buttons.

**How:** four API calls, each loaded by the `useApi` hook (`mobile/src/hooks/useApi.ts`), which **refetches whenever the screen comes into focus**:
- `GET /v1/appointments`
- `GET /v1/medicines/today`
- `GET /v1/metrics?type=FASTING_SUGAR`: points plus % change. Metrics are created automatically when a sugar report is scanned (section 9).
- `GET /v1/timeline`: merges reports, past visits, doctor-approved advice and SOS events, newest first.

The chart is a small SVG drawn by `mobile/src/components/TrendChart.tsx`.

**Why:** *refetch on focus* means a dose ticked on Home already shows as ticked when you switch to Dashboard, without a complex shared cache. *Trends come from scanned reports* so nobody has to type numbers in.

---

## 8. Appointments

**How** (`backend/src/modules/appointments.ts`): the patient always books **their own family doctor**. `nextFreeSlot()` walks forward day by day (Mon–Sat, 10:00–13:00 IST, 15-minute slots), skips taken slots, and returns the first free one. The **token number** is the slot's position in the morning (10:00 = #1, 10:15 = #2 …). The doctor gets a notification.

**Why:** elderly users shouldn't have to pick from a calendar, so "Book" just works. Tokens match how Indian clinics already run queues.

---

## 9. Smart Camera

**What the user sees:** one camera button with four modes (*Report, Strip, X-ray, Symptom*), a result card, and a list of recent captures with "with doctor" / "reviewed" badges.

**How** (`backend/src/modules/reports.ts`):
1. The photo is uploaded (`multipart/form-data`, at most 10 MB, images only) and stored by `backend/src/services/storage.ts`: a **private S3 bucket with encryption** in production, `backend/uploads/` in development.
2. What happens next depends on the mode:
   - **Report** → the AI service reads the text (`/v1/ocr`: Groq vision if configured, otherwise **RapidOCR**, told to *transcribe only, never interpret*) → `parseReportText()` (`backend/src/services/reportParser.ts`) finds known tests (cholesterol, LDL, HDL, triglycerides, glucose, HbA1c, haemoglobin, creatinine, TSH) and compares each to a **reference range** → values are saved, abnormal ones are flagged, sugar/HbA1c/LDL also become trend points, and abnormal results create a **doctor draft**.
   - **Strip** → the text is read, then **matched against the patient's own medicine list**: "Yes, this is your Amlodipine…" or "This does not match your medicines, ask your doctor."
   - **X-ray / Symptom** → stored and sent to the doctor **without any AI interpretation**.
3. The result is read aloud.

**Why:**
- *AI reads, code judges:* whether 162 mg/dL LDL is "high" is a fact from a reference table, not an AI opinion. Deterministic code is testable and never hallucinates a value.
- *No AI on X-rays:* image diagnosis needs certified medical devices. The spec says *never independently diagnose from images*.
- *Strip check uses your own list:* the dangerous mistake is taking the wrong tablet, so the app checks against what the doctor prescribed.
- *Private bucket + short-lived links:* images are never public. The app gets a URL that expires in 10 minutes, or in development an authenticated route that runs the consent check.

---

## 10. Doctor review ("the family doctor always decides")

**What the doctor sees:** patients sorted **Critical → Moderate → Low**. Each item shows an AI summary (bullet points), "AI suggests: …", and **Approve / Edit / Reject** buttons.

**How** (`backend/src/modules/doctor.ts`):
- Drafts (`AiSuggestion`) come from three places: chat (Groq's `doctor_summary`), reports (abnormal values or images), and SOS (always CRITICAL).
- `GET /v1/doctor/patients` returns only patients who **chose this doctor**, with their pending drafts.
- **Approve** (optionally with the doctor's own wording through Edit) → the patient **and** their consenting family get a "Dr. Rao's advice" notification with **the doctor's text**, and the linked report is marked reviewed. **Reject** → nothing is sent.

**Why:** AI is useful for summarising and sorting, but medical advice must come from a licensed person. The family only ever sees what the doctor approved, never a raw AI suggestion.

---

## 11. Family Hub

**What the son/daughter sees:** the parents they care for, missed-tablet alerts with **Call** / **Remind again**, recent symptom checks and their review status, a "Set up once" checklist, and Medicines / Scan report buttons that act **for the parent**.

**How** (`backend/src/modules/family.ts`):
1. **Invite:** `POST /v1/family/invite` with the parent's phone number. If the parent has no account yet, one is created by phone, and they sign in later with the same number. The link starts as `PENDING`, and the parent gets a notification.
2. **Consent:** the parent sees *"Arjun wants to help manage your health. Allow / Decline"* on their own Family tab. Only the patient can accept or revoke.
3. **Overview:** `GET /v1/family/:id/overview` returns today's doses, missed doses, recent drafts and setup status, after `assertAccess`.
4. **Acting for a parent:** screens accept `?patientId=` (medicines, camera), and the backend checks consent on each request.
5. **Remind again** → `POST /v1/family/:id/remind` → a notification on the parent's phone.

**Missed-medicine alerts** (`backend/src/jobs/doses.ts`), a background job that runs every 5 minutes:
- A dose whose time passed in the last 5 minutes → "Medicine time" reminder to the patient.
- A dose still not taken **N minutes** after its time (each caregiver can choose; 30 by default) → saved as `MISSED` and the family is alerted ("Missed 9:00 AM Metformin").
- The unique `(medicine, time)` key means a dose is never alerted twice, even if the job runs again or two servers run it.

**Why:**
- *Parent-side consent:* adult children helping is common, but it's still the parent's data. Consent can be withdrawn at any time.
- *Redis + BullMQ for jobs:* reminders must fire even when nobody has the app open, must survive server restarts, and must not double-fire when running several servers.
- *IST in one place* (`backend/src/services/schedule.ts`): "09:00" means 9 AM in India. All conversion happens there, and tests pin it down.

---

## 12. Emergency SOS

**What the user sees:** a red screen counting down 5 seconds (with **Call now** / **Cancel**), then the phone dials the trusted hospital. It also shows: *family & doctor alerted*, an optional **Share my location**, the emergency medical card, one-tap calls to emergency contacts, and **108 / 112** buttons.

**How** (`mobile/src/app/sos.tsx`, `backend/src/modules/sos.ts`):
1. When the countdown ends, two things happen **in parallel**:
   - The phone opens the **dialer** directly (`tel:` link), with no server involved.
   - `POST /v1/sos` → creates an `SosEvent`, notifies consenting family and the family doctor, and creates a CRITICAL doctor item.
2. **Location only with consent:** the user taps *Share my location* → OS permission prompt → coordinates are sent → family get a Google Maps link.
3. If the server can't be reached, the screen says so and shows **call buttons for each emergency contact** instead.
4. **I am safe** → resolves the event and tells the family.

**Why:**
- *The phone dials, not the server:* calls work with no internet. Network trouble must never block an emergency call.
- *5-second countdown:* elderly users tap things by accident, and a false ambulance call is costly. "Call now" skips the wait.
- *Location is opt-in:* tracking someone's location is sensitive, so it's shared only during an emergency and only when they agree.
- *108/112 always visible:* the trusted hospital might not answer.

---

## 13. Health Locker (QR sharing)

**What the user sees:** a QR code valid for 15 minutes, plus **New QR** and **Stop sharing** buttons.

**How** (`backend/src/modules/locker.ts`): the server creates a random 24-byte token and stores **only its SHA-256 hash**. The QR holds `https://…/share/<token>`. When a doctor scans it, they get a **read-only web page** (name, blood group, allergies, conditions, medicines, recent report values). It is marked `no-store` / `noindex`, expires automatically, and each view is audit-logged.

**Why:**
- *The QR holds a key, not the data:* a photo of the QR is useless after 15 minutes.
- *Hash only:* even someone who copies the database can't rebuild working links.
- *Web page, not an app:* the doctor at a new hospital doesn't need MedNexus installed.

---

## 14. Notifications

Every alert goes through `notify()` (`backend/src/services/notify.ts`):
1. It's **saved** as an in-app notification. The bell icon shows a red dot, and the Alerts screen lists them.
2. **If Firebase is configured**, it's also **pushed** to the user's phones through Firebase Cloud Messaging.

**Why both:** the in-app feed always works. Push wakes the phone, but needs Firebase setup and a development build. Expo Go can't receive FCM pushes.

---

## 15. Languages

`mobile/src/i18n/index.ts` holds Kannada, Hindi, Telugu, Tamil and English labels for the Simple Mode words elderly users see. The chosen language is:
- saved on the phone (so it applies instantly at next launch), and
- saved on the server (`User.lang`), so **the AI replies** and **speech recognition** use the same language.

For a natural voice on Android, install or update **"Speech Services by Google"**, then go to Settings → Text-to-speech → Speech Services by Google → Install voice data → choose the language (Kannada / Hindi / Telugu / Tamil / English (India)) → pick a **high-quality** voice. This is free and works offline.

---

## 16. Security summary

| Risk | What we do | Where |
|---|---|---|
| Stolen AI key | Key only in `ai-service/.env`; the phone never sees it; backend → AI uses a shared secret compared in constant time | `ai-service/app/main.py` |
| Someone reads another family's data | One consent rule, audit log, tested | `backend/src/services/access.ts` |
| Fake doctors | Admin verification required | `requireDoctor` |
| AI gives harmful advice | Red flags bypass AI; prompt forbids diagnosis or dose changes; doctor approval before anything reaches family | triage, prompts, doctor module |
| Leaked personal data to the AI provider | De-identified context, no name or phone | `patientContext()` |
| Token theft on the phone | Keychain/keystore storage | `mobile/src/services/session.ts` |
| Brute force / abuse | Rate limits (auth 30/15 min, API 600/15 min), body size limits, file-type checks | `backend/src/app.ts`, reports module |
| Logs leaking data | Logger redacts auth headers, logs no bodies, masks share tokens | `backend/src/app.ts` |
| Bad input | Every request body is validated with zod; invalid input returns 400 with the field name | each module |
| Public images | Private S3, SSE encryption, 10-minute signed URLs | `backend/src/services/storage.ts` |
| Dev login left on in production | Server refuses to boot | `backend/src/config/env.ts` |

---

## 17. What is not finished yet

| Gap | What's needed |
|---|---|
| OTP sign-in | Firebase project + `@react-native-firebase/auth` in a development build; backend endpoint already exists |
| Push notifications | Firebase + development build; backend already sends when configured |
| SMS to emergency contacts without the app | An SMS provider (e.g. MSG91/Twilio) in `sos.ts` |
| Pharmacy, ASHA worker, admin web dashboard | Shown at the bottom of the design; not built |
| Time zones outside India | Medicine times assume IST |
