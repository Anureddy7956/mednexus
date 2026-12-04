import type { ChatMessage } from '@/data/types';
import { api, ApiError } from './api';
import { uid } from './id';
import { detectRedFlag } from './triage';

/**
 * Sends a chat message to the backend. If the network is down and the message
 * contains a danger sign, the on-device red-flag check still answers with SOS.
 */
export async function sendChat(text: string, imageKey?: string): Promise<ChatMessage> {
  try {
    return await api.post<ChatMessage>('/v1/chat', { text, imageKey }, 60000);
  } catch (e) {
    const flag = detectRedFlag(text);
    if (flag && e instanceof ApiError && e.code === 'network') {
      return {
        id: uid('offline'), role: 'ASSISTANT', severity: 'EMERGENCY', createdAt: new Date().toISOString(),
        text: `This may be serious (${flag}). You are offline — press SOS now to call for help.`,
        actions: [{ label: 'SOS now', action: 'sos' }],
      };
    }
    throw e;
  }
}
