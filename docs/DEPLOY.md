# Putting MedNexus online for the team

When you're done:

- **The server** (API, AI service, database, Redis) runs on **Render**, on the free plan. Your laptop can be off.
- **Teammates** install the **MedNexus Android app (APK)** from a link. They don't need Expo Go.
- **When you change the app's code**, you publish an update with one command, and teammates' installed apps download it the next time they open them.

```
Phone app (APK) ──HTTPS──▶ mednexus-api (Node) ──▶ mednexus-db (Postgres)
                                │   └──────────▶ mednexus-redis (reminders)
                                └──secret──▶ mednexus-ai-us (Python) ──▶ Gemini
```

You need: a GitHub account (you have one), a **Render** account, an **Expo** account, and your **Gemini API key**.
All three accounts are free.

---

## Step 1: Put the code on GitHub

Render deploys from GitHub, so every change you want online has to be pushed:

```bash
cd ~/mednexus_app
git add -A && git commit -m "Deploy setup" && git push
```

## Step 2: Create the server on Render (about 15 minutes)

1. Go to **https://render.com** and sign up with GitHub. Allow Render to see the `mednexus` repository.
2. Click **New → Blueprint**, choose the `mednexus` repo, and click **Connect**.
   Render reads [`render.yaml`](../render.yaml) and lists 4 things to create: `mednexus-api`, `mednexus-ai-us`, `mednexus-redis` and `mednexus-db`.
3. Render asks for the values that are kept out of GitHub:

   | Setting | What to enter |
   |---|---|
   | `GEMINI_API_KEY` | your Gemini key (from https://aistudio.google.com/apikey) |
   | `GROQ_API_KEY` | your Groq key (from https://console.groq.com/keys): voice input uses Groq Whisper, Gemini only as a fallback |
   | `DEMO_LOGIN_PHONES` | your team's numbers, separated by commas, e.g. `+919740066913,+919845012345` |
   | `DEMO_DOCTOR_PHONES` | numbers that should act as **doctors** (they can sign in too), e.g. `+919900011122`. You can leave it empty. |
   | `AI_SERVICE_URL` | enter `https://mednexus-ai-us.onrender.com` for now (you'll check it in step 5) |

4. Click **Apply**. The first deploy takes 5–10 minutes. Wait until both web services show **Live**.
5. Open **mednexus-ai-us** and copy its URL from the top of the page (for example `https://mednexus-ai-us.onrender.com`, sometimes with extra letters).
   If it's different from what you entered, open **mednexus-api → Environment**, change `AI_SERVICE_URL` to it, and save. The API redeploys by itself.
6. Open **mednexus-api** and copy its URL, for example `https://mednexus-api.onrender.com`.
   Check it in a browser: `https://<your-api-url>/health` should show `{"ok":true}`.
   **You need this URL in step 3.**

## Step 3: Build the Android app with Expo (about 20 minutes, mostly waiting)

Create a free account at **https://expo.dev**, then run:

```bash
cd ~/mednexus_app/mobile
npx eas-cli@latest login                 # your Expo account
npx eas-cli@latest init                  # creates the project on expo.dev (adds its id to app.json)
npx eas-cli@latest update:configure      # turns on over-the-air updates (adds updates.url to app.json)
```

Tell the build where the server is. Use the URL from step 2.6, with no `/` at the end:

```bash
npx eas-cli@latest env:set --name EXPO_PUBLIC_API_URL --value https://<your-api-url> --environment preview --visibility plaintext
```

If that command isn't recognised, add the variable on the website instead: **expo.dev → your project → Environment variables → Add**. Use name `EXPO_PUBLIC_API_URL`, environment **preview**, visibility **Plain text**.

> The local `mobile/.env` is **not** used by the cloud build. That's on purpose, because it holds your laptop's development settings.

Build the APK:

```bash
npx eas-cli@latest build -p android --profile preview
```

When it finishes, the terminal prints a link to the build page, and that page has an **Install** button.
Commit the `app.json` changes that `init` and `update:configure` made (`git commit -am "EAS project" && git push`).

## Step 4: Teammates install it

1. Send them the build page link (or the APK link on it).
2. They open it **on their Android phone**, tap **Install**, and allow "install unknown apps" if Android asks.
3. They open MedNexus and sign in with **a number that's in `DEMO_LOGIN_PHONES`**. Any other number gets "This number is not on the MedNexus test list".

**To add a teammate later:** Render → mednexus-api → Environment → edit `DEMO_LOGIN_PHONES` → Save. The server redeploys in about 2 minutes, and nobody needs to reinstall.

**iPhone teammates:** an APK only works on Android. Installing on an iPhone needs an Apple Developer account ($99/year). Until you have one, an iPhone user can use **Expo Go** against the hosted server, with your laptop serving the app code:
`cd mobile && EXPO_PUBLIC_API_URL=https://<your-api-url> npx expo start --tunnel` and they scan the QR code.

**Check the AI link at any time:** open `https://<your-api-url>/health/ai`.
`{"ai":"ok"}` means the API reaches the AI service and Google accepts the Gemini key. Otherwise the message says what's wrong.
The AI service runs in **Oregon** because Gemini refuses requests from Render's Singapore region.

## Step 5: Shipping changes

| You changed | Do this |
|---|---|
| Backend or AI service code | `git push`. Render redeploys automatically. |
| App screens or logic (JavaScript/TypeScript) | `cd mobile && npx eas-cli@latest update --channel preview --environment preview --message "what changed"`. Phones get it the next time the app is opened (sometimes it takes two restarts). |
| A new native package, a permission, or the app icon/name in `app.json` | Run a new `build` (step 3) and send the new link. Updates can't change native code. |

---

## What the free plan means for testing

- **The first request after a quiet period is slow.** Render puts free services to sleep after 15 minutes without traffic, and waking takes about a minute. The login screen may spin for a while, so ask testers to wait or retry once. While the API is awake, it keeps the AI service awake too.
- **Medicine reminders only run while the API is awake.** On the free plan they run inside the API process, which sleeps when nobody is using the app. A paid instance (from about $7/month) keeps it awake.
- **The free database is deleted 30 days after it's created.** Render emails you before that. Before day 30, upgrade `mednexus-db`, or move `DATABASE_URL` to another Postgres host (for example Neon's free plan).
- **Photos are stored in the database** (`STORAGE=db`), because free services have no lasting disk. That's fine for a test group. For real users, set `S3_BUCKET` (AWS S3, or Cloudflare R2 with `S3_ENDPOINT`).
- **Sign-in is phone-only, with no OTP**, and limited to your test list. Before letting the public in, set up Firebase phone OTP and set `AUTH_DEV_LOGIN=false`. The server refuses phone-only login in production unless `DEMO_LOGIN_PHONES` is set.
- **This is a test with real people's data.** Ask testers to enter test information, not real medical records, until OTP, S3 and a paid database are in place.
