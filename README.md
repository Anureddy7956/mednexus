# MedNexus

AI orchestration of multiple healthcare apps in a single application: one app for elderly parents, their children, and the family doctor.

```
mobile/       Expo (React Native + TypeScript) app
backend/      Node.js + Express + Prisma + PostgreSQL API, BullMQ jobs
ai-service/   Python FastAPI: Groq (chat, speech), RapidOCR / faster-whisper (optional)
docs/         How every feature works and why → docs/HOW-IT-WORKS.md
```

## Run it (development)

Requires Docker, Node.js ≥ 22.13 (`nvm use 22`) and Python 3.11+.

```bash
# 1. Database + Redis
docker compose up -d

# 2. Backend API (port 4000)
cd backend
npm install
npx prisma migrate dev          # creates tables
npm run db:seed                 # admin + one verified doctor (Dr. Rao, +919000000001)
# SEED_DEMO=true npm run db:seed   ← optional synthetic test family
npm run dev

# 3. AI service (port 8000) — new terminal
cd ai-service
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
# put your free key in ai-service/.env → GROQ_API_KEY=... (from https://console.groq.com/keys)
.venv/bin/uvicorn app.main:app --port 8000

# 4. Mobile app — new terminal
cd mobile
npm install
# mobile/.env → EXPO_PUBLIC_API_URL=http://<your-computer-wifi-ip>:4000
npx expo start                  # scan the QR with Expo Go
```

Phone and computer must be on the same Wi-Fi. Sign in with any phone number (development login).
To try the doctor dashboard, sign in as `+919000000001`.

## Tests

```bash
cd backend && npm test               # 17 API + unit tests (uses a separate mednexus_test database)
cd ai-service && .venv/bin/pytest    # 5 tests
cd mobile && npm test && npm run typecheck && npm run lint
```

## Share it with the team (hosted)

The server runs on Render (free plan) and teammates install an Android APK built with EAS.
Step by step: **[docs/DEPLOY.md](docs/DEPLOY.md)**.

## Before production

| Item | Why | Where |
|---|---|---|
| Set `AUTH_DEV_LOGIN=false` and configure Firebase phone OTP | Dev login has no OTP (the hosted test build limits it to `DEMO_LOGIN_PHONES`) | `backend/.env`, mobile sign-in |
| Set `S3_BUCKET` | Images are on local disk in dev, in Postgres on the free host | `backend/.env` |
| Run `npm run worker` as its own process | Jobs run inside the API in dev | deployment |
| SMS provider for emergency contacts who don't have the app | SOS currently alerts app users only | `backend/src/modules/sos.ts` |
| Development build (`eas build`) for push notifications | Expo Go cannot receive FCM pushes | mobile |
| HTTPS in front of the API | Medical data in transit | deployment |
