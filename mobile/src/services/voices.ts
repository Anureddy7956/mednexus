import * as Speech from 'expo-speech';

const cache = new Map<string, string | null>();

/** Best installed voice for a BCP-47 tag like "kn-IN": exact tag, then same language; Enhanced quality first. */
export async function bestVoice(tag: string): Promise<string | undefined> {
  if (cache.has(tag)) return cache.get(tag) ?? undefined;
  let id: string | null = null;
  try {
    const all = await Speech.getAvailableVoicesAsync();
    const lang = tag.split('-')[0].toLowerCase();
    const same = all.filter((v) => v.language?.toLowerCase().replace('_', '-').startsWith(lang));
    const exact = same.filter((v) => v.language?.toLowerCase().replace('_', '-') === tag.toLowerCase());
    const pool = exact.length ? exact : same;
    const enhanced = pool.filter((v) => v.quality === Speech.VoiceQuality.Enhanced);
    id = (enhanced[0] ?? pool[0])?.identifier ?? null;
  } catch {
    id = null;
  }
  cache.set(tag, id);
  return id ?? undefined;
}
