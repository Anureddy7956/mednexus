# MedNexus: how releases work

No Expo account and no cloud build service. The **server side** (Supabase) deploys itself from GitHub. The **app** is built on the laptop and installed on the phone over USB.

## 1. Server side: automatic

```
git push to main (or dev)
  └─ Deploy workflow
      1. CI: secret scan · audits · mobile typecheck/lint/tests · backend tests · ai-service tests (+ evals) · edge-function tests
      2. Supabase: migrations (supabase db push --remote) → edge functions     (when supabase/ or deploy.yml changed)
```
- **The API** is the edge function `api`. It runs the existing Express + Prisma backend from `backend/src` unchanged, at `https://<ref>.supabase.co/functions/v1/api`. After every deploy a read-only smoke test (`scripts/smoke-api.sh`) checks the live API with the synthetic seed users.
- **Manual run:** Actions → Deploy → **Run workflow** deploys everything, even when nothing changed.
- **Keep Supabase awake:** a weekly workflow, so the free project never pauses.

## 2. The app: build and install over USB

One-time setup on the phone: Settings → About phone → tap "OS version" or "Build number" 7 times → Developer options → **USB debugging** on. Plug in the phone and accept "Allow USB debugging".

Then from the repo root:
```bash
scripts/phone-release.sh
```
This:
1. checks the phone is connected
2. generates `mobile/android/` from `app.json` if it's missing (`CLEAN=1` regenerates it, for example after adding a native library)
3. builds a release APK (arm64)
4. installs it over the old one (data is kept) and opens the app

The backend address comes from `EXPO_PUBLIC_API_URL` in `mobile/.env`; for Supabase that's `https://<ref>.supabase.co/functions/v1/api`. Override it for one build:
```bash
API_URL=https://your-api.example.com scripts/phone-release.sh
```
To use a backend running on this laptop (the phone reaches it through the cable with `adb reverse`):
```bash
API_URL=local scripts/phone-release.sh
```

The APK is signed with the debug key, which is fine for installing over USB. A permanent release key is only needed for the Play Store.

**Teammates' phones:** plug each one in and run the same command. To share without a cable, send them `mobile/android/app/build/outputs/apk/release/app-release.apk`.

## 3. One-time secrets (already done)

GitHub → Settings → Secrets and variables → Actions:

| Secret | Value |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | account access token (`sbp_…`), limited to the mednexus project |
| `SUPABASE_PROJECT_REF` | the 20 letters in the project URL |
| `SUPABASE_DB_PASSWORD` | database password |
| `SUPABASE_URL` | `https://<ref>.supabase.co` |
| `SUPABASE_ANON_KEY` | publishable key (`sb_publishable_…`) |
| `SUPABASE_SERVICE_ROLE_KEY` | secret key (`sb_secret_…`), never in the app |
| `AI_SERVICE_SECRET` | optional: the Render AI service's `INTERNAL_SECRET`, so voice and chat work (copied into Supabase by Deploy) |
| `DEMO_LOGIN_PHONES` | optional: extra phone numbers allowed to sign in, comma-separated (the synthetic seed users always can) |
| `GROQ_API_KEY` | optional: turns on the eval suite in CI |

Paste with **Ctrl+Shift+V** in a terminal (plain Ctrl+V pastes nothing, and `gh` will happily save an empty secret).

## 4. Rollback

- **Edge function:** revert the commit and push (the deploy runs again), or check out the old commit and run `supabase functions deploy <name> --use-api` after `supabase link`.
- **Database:** migrations only move forward. Each file has a `-- down:` comment; write a new migration that undoes it.
- **App:** check out the older commit and run `scripts/phone-release.sh` again.

## 5. Free-tier limits

- **Supabase free:** 500 MB database, 1 GB storage, 500K edge-function calls a month. It pauses after 7 days of no activity, which the weekly keepalive prevents.
- **GitHub Actions:** free for public repos.
- **npm audit** only warns for now.

## 6. Files

| File | What |
|---|---|
| `.github/workflows/ci.yml` | all tests and checks (pull requests, feature branches, called by Deploy) |
| `.github/workflows/deploy.yml` | CI → Supabase migrations → edge functions |
| `.github/workflows/keepalive.yml` | weekly Supabase ping |
| `scripts/phone-release.sh` | build the APK and install it over USB |
| `scripts/bundle-api.sh` | bundles `backend/src` into `supabase/functions/api/backend.bundle.js` (Supabase's uploader can't follow extensionless imports); Deploy runs it |
| `scripts/edge-runtime-serve.sh` | runs the functions locally in Supabase's real edge runtime (Docker), as CI does |
| `scripts/smoke-api.sh` | checks the API with the synthetic seed users (CI, and the live API after each deploy) |
| `supabase/functions/api/` | the API: wraps `backend/src`, with stubs for services Supabase doesn't have |
| `scripts/ci-security-scan.mjs` | fails CI on tracked `.env` files and secret-looking strings |
