# MedNexus — mobile app

Expo SDK 58 · React Native · TypeScript · Expo Router. Talks to `../backend`.

See the [root README](../README.md) to run everything and
[docs/HOW-IT-WORKS.md](../docs/HOW-IT-WORKS.md) for how each screen works.

```bash
npm install
cp .env.example .env    # set EXPO_PUBLIC_API_URL to your computer's Wi-Fi IP, port 4000
npx expo start
```

```
src/
  app/          screens (Expo Router): (tabs)/, login, profile, medicines, notifications, sos, locker
  components/   reusable UI
  hooks/        useApi — loads data when a screen is focused
  services/     api client, session (SecureStore), speech (record + TTS), chat, triage, emergency
  state/        AppContext — signed-in user, profile, language
  i18n/         kn, hi, te, ta, en
```
