export type UiMode = 'SIMPLE' | 'SMART';

/**
 * Which face of the app this phone shows.
 * TODO(MASTER-BUILD-PLAN P1): read `profiles.mode` from Supabase once the field exists.
 * Until then every phone is treated as Simple Mode, which is the safe choice: no update banners.
 */
export function getUiMode(): UiMode {
  return 'SIMPLE';
}
