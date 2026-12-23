# MedNexus: how releases work

Modelled on FLOVA. GitHub does the releasing; your laptop isn't needed. (MASTER-BUILD-PLAN §4, phase P0.)

## 1. How a change reaches the phone

```
git push (main or dev)
  └─ Deploy workflow
      1. CI: secret scan · audits · mobile typecheck/lint/tests · backend tests · ai-service tests (+ evals) · edge-function tests
      2. Supabase: migrations (supabase db push) → edge functions        (only if supabase/ changed)
      3. EAS Update: new JavaScript published to the channel              (only if mobile/ changed)
            main → production    dev → preview
```

On the phone (`mobile/src/services/appUpdate.ts`):
- On start, and every time the app comes back to the foreground (at most every 30 min), it checks for and downloads an update in the background. Startup never waits for the network.
- **Simple Mode:** nothing is ever shown. The update is applied when the app comes back after 10+ minutes away and nothing is going on, or else on the next cold start.
- **Smart Mode:** a small "New version ready · Restart" pill.
- It never reloads during a voice conversation, the camera or SOS.

You can push from anywhere, including the GitHub website or the GitHub mobile app.

## 2. When a new APK is needed

Over-the-air updates only carry JavaScript and assets. A **new APK** is needed when native things change: a new native library, a permission or plugin in `app.json`, the icon, or an Expo SDK upgrade. `runtimeVersion` uses the **fingerprint** policy, so an update is never sent to an APK it doesn't fit. The Deploy workflow shows a **warning** when `app.json`, `eas.json`, `package.json`, `plugins/` or `assets/` change.

Release a new APK:
```bash
git tag v1.1.0
git push origin v1.1.0
```
The **Release APK** workflow then:
1. builds the APK on EAS (in the cloud)
2. creates a GitHub Release with `mednexus-v1.1.0.apk` and `mednexus-latest.apk`
3. updates `app_config` in Supabase so older phones see "Update available · Download" (Smart Mode)

The permanent download link is `https://github.com/Anureddy7956/mednexus/releases/latest/download/mednexus-latest.apk`. That link only works while the repo is public; for a private repo, share the release page with the team instead.

## 3. One-time setup (only you can do this)

You type these values yourself; never paste keys into a chat, and never commit them.

1. **Supabase:** create a project at supabase.com (region **Mumbai, ap-south-1**). Note the project ref (in the URL), the database password, the project URL, the anon key and the service-role key (Project Settings → API).
2. **Supabase access token:** supabase.com → Account → Access Tokens → new token.
3. **Expo access token:** expo.dev → Account settings → Access tokens → new token. It must be able to access the **`anyareddy`** account, which owns this EAS project.
4. **GitHub secrets** (repo → Settings → Secrets and variables → Actions). This needs admin on `Anureddy7956/mednexus`:

   | Secret | Value |
   |---|---|
   | `EXPO_TOKEN` | Expo access token |
   | `SUPABASE_ACCESS_TOKEN` | Supabase access token |
   | `SUPABASE_PROJECT_REF` | project ref |
   | `SUPABASE_DB_PASSWORD` | database password |
   | `SUPABASE_URL` | `https://<ref>.supabase.co` |
   | `SUPABASE_ANON_KEY` | publishable key (`sb_publishable_…`) or the legacy `anon` key |
   | `SUPABASE_SERVICE_ROLE_KEY` | secret key (`sb_secret_…`) or the legacy `service_role` key (never in the app) |
   | `GROQ_API_KEY` | optional: turns on the eval suite in CI |

5. **EAS environment variables** (expo.dev → project → Environment variables), for both **preview** and **production**:
   - `EXPO_PUBLIC_API_URL`: the current Render API URL (until P1)
   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`

   These are public by design (they ship inside the app). Never put the service-role or Groq key here.
6. **First APK:** after merging P0, push tag `v1.1.0` and install that APK **once** on each test phone (allow "install unknown apps"). From then on, updates arrive by themselves. Phones still on the old APK won't get updates, because its runtime version used the old policy.

Until the secrets exist, Deploy and Keepalive still run but skip those steps with a notice, so pushes stay green.

## 4. Rollback

- **App (JavaScript):** `npx eas-cli@latest update:list --branch production`, then `npx eas-cli@latest update:republish --group <previous group id>`. Or use `update:rollback`. Phones pick it up on their next open.
- **Edge function:** check out the previous commit and redeploy it: `supabase functions deploy <name> --use-api` (after `supabase link`). Or revert the commit and push.
- **Database:** migrations only move forward. Each migration file has a `-- down:` comment; write a new migration that undoes it and push.
- **APK:** the older APKs stay attached to their GitHub Releases.

## 5. Free-tier limits

- **EAS:** a limited number of free cloud builds a month. Only tags build APKs, so this is rarely an issue. OTA updates are free at our scale.
- **Supabase free:** 500 MB database, 1 GB storage, 500K edge-function calls a month. The project pauses after 7 days of no activity; the weekly **Keep Supabase awake** workflow prevents that.
- **GitHub Actions:** free for public repos; 2,000 minutes a month for private ones.
- **npm audit** currently only warns. Make it fail once the known transitive issues are fixed.

## 6. Workflows

| File | When | What |
|---|---|---|
| `.github/workflows/ci.yml` | pull requests, feature-branch pushes, called by Deploy | all tests and checks |
| `.github/workflows/deploy.yml` | push to `main` / `dev` | CI → Supabase → OTA (one workflow, so the order is guaranteed) |
| `.github/workflows/release-apk.yml` | tag `v*.*.*` or manual | cloud APK → GitHub Release → app_config |
| `.github/workflows/keepalive.yml` | every Monday 03:00 UTC | keeps Supabase awake |
| `scripts/ci-security-scan.mjs` | in CI | fails on tracked `.env` files and secret-looking strings |
