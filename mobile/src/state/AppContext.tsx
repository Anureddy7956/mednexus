import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Profile } from '@/data/types';
import { dictionaries, type Lang, type TKey } from '@/i18n';
import { api, setApiToken, setUnauthorizedHandler } from '@/services/api';
import { cancelReminders } from '@/services/reminders';
import { defaultMode, loadMode, saveMode, type Mode } from '@/services/deviceMode';
import { clearToken, loadToken, saveToken } from '@/services/session';

interface AppState {
  ready: boolean;
  profile: Profile | null;
  signedIn: boolean;
  signIn: (phone: string, name?: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (patch: Partial<Omit<Profile, 'familyDoctor' | 'emergencyContacts'>> & { familyDoctorId?: string | null }) => Promise<void>;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (k: TKey) => string;
  /** Simple (elder, one screen) or Smart (dashboard); per phone, changed behind the family PIN. */
  mode: Mode;
  setMode: (m: Mode) => void;
}

const Ctx = createContext<AppState | null>(null);
const LANG_KEY = 'mednexus.lang';
const isLang = (l: unknown): l is Lang => typeof l === 'string' && l in dictionaries;

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [lang, setLangState] = useState<Lang>('en');
  const [mode, setModeState] = useState<Mode | null>(null);

  const signOut = useCallback(async () => {
    await cancelReminders();
    await clearToken();
    setApiToken(null);
    setProfile(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const p = await api.get<Profile>('/v1/me');
    setProfile(p);
    if (isLang(p.lang)) setLangState(p.lang);
  }, []);

  // Restore the session on launch.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      signOut();
    });
    (async () => {
      const saved = await AsyncStorage.getItem(LANG_KEY).catch(() => null);
      if (isLang(saved)) setLangState(saved);
      setModeState(await loadMode());
      const token = await loadToken().catch(() => null);
      if (token) {
        setApiToken(token);
        await refreshProfile().catch(() => {});
      }
      setReady(true);
    })();
  }, [refreshProfile, signOut]);

  const signIn = useCallback(
    async (phone: string, name?: string) => {
      // Development sign-in. Production swaps this for Firebase phone OTP → /v1/auth/firebase.
      const res = await api.post<{ token: string }>('/v1/auth/dev-login', { phone, name });
      await saveToken(res.token);
      setApiToken(res.token);
      await refreshProfile();
    },
    [refreshProfile],
  );

  const updateProfile = useCallback<AppState['updateProfile']>(async (patch) => {
    const p = await api.patch<Profile>('/v1/me', patch);
    setProfile(p);
  }, []);

  const setLang = useCallback(
    (l: Lang) => {
      setLangState(l);
      AsyncStorage.setItem(LANG_KEY, l).catch(() => {});
      if (profile) api.patch('/v1/me', { lang: l }).catch(() => {});
    },
    [profile],
  );

  const t = useCallback((k: TKey) => dictionaries[lang][k], [lang]);

  const setMode = useCallback((m: Mode) => {
    setModeState(m);
    void saveMode(m);
  }, []);
  const effectiveMode = mode ?? defaultMode(profile?.role);

  const value = useMemo(
    () => ({ ready, profile, signedIn: !!profile, signIn, signOut, refreshProfile, updateProfile, lang, setLang, t, mode: effectiveMode, setMode }),
    [ready, profile, signIn, signOut, refreshProfile, updateProfile, lang, setLang, t, effectiveMode, setMode],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside AppProvider');
  return v;
}
