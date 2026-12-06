import { describe, expect, it } from '@jest/globals';
import { createVad, isConversationEnd, isEchoOfAssistant, rememberSpoken } from '@/services/voiceLoop';

describe('createVad', () => {
  it('stops after 1.6 s of quiet following speech', () => {
    let t = 0;
    const vad = createVad(() => t);
    for (let i = 0; i < 3; i++) {
      t += 150;
      expect(vad.sample(-60)).toBe('continue');
    }
    t += 150;
    expect(vad.sample(-25)).toBe('continue');
    t += 800;
    expect(vad.sample(-60)).toBe('continue');
    t += 800;
    expect(vad.sample(-60)).toBe('stop');
    expect(vad.heardSpeech()).toBe(true);
  });

  it('returns nospeech after 3.5 s of quiet', () => {
    let t = 0;
    const vad = createVad(() => t);
    for (let i = 0; i < 3; i++) {
      t += 150;
      expect(vad.sample(-60)).toBe('continue');
    }
    t = 3600;
    expect(vad.sample(-60)).toBe('nospeech');
    expect(vad.heardSpeech()).toBe(false);
  });

  it('continues during a short 0.8 s pause mid-speech', () => {
    let t = 0;
    const vad = createVad(() => t);
    for (let i = 0; i < 3; i++) {
      t += 150;
      vad.sample(-60);
    }
    t += 150;
    expect(vad.sample(-25)).toBe('continue');
    t += 800;
    expect(vad.sample(-60)).toBe('continue');
    t += 150;
    expect(vad.sample(-25)).toBe('continue');
  });

  it('detects speech even when user speaks from the very first sample', () => {
    let t = 0;
    const vad = createVad(() => t);
    for (let i = 0; i < 3; i++) {
      t += 150;
      expect(vad.sample(-20)).toBe('continue');
    }
    t += 150;
    expect(vad.sample(-20)).toBe('continue');
    t += 800;
    expect(vad.sample(-60)).toBe('continue');
    t += 800;
    expect(vad.sample(-60)).toBe('stop');
  });

  it('stops on pause even in a noisy room (-32 dBFS floor)', () => {
    let t = 0;
    const vad = createVad(() => t);
    for (let i = 0; i < 3; i++) {
      t += 150;
      expect(vad.sample(-32)).toBe('continue');
    }
    t += 150;
    expect(vad.sample(-12)).toBe('continue');
    t += 800;
    expect(vad.sample(-28)).toBe('continue');
    t += 800;
    expect(vad.sample(-28)).toBe('stop');
    expect(vad.heardSpeech()).toBe(true);
  });

  it('ignores -160 warmup samples when calibrating noise floor', () => {
    let t = 0;
    const vad = createVad(() => t);
    expect(vad.sample(-160)).toBe('continue');
    t += 150;
    expect(vad.sample(-32)).toBe('continue');
    t += 150;
    expect(vad.sample(-32)).toBe('continue');
    t += 150;
    expect(vad.sample(-12)).toBe('continue');
    t += 800;
    expect(vad.sample(-28)).toBe('continue');
    t += 800;
    expect(vad.sample(-28)).toBe('stop');
  });
});

describe('isConversationEnd', () => {
  it('recognises closing phrases and rejects mixed sentences', () => {
    expect(isConversationEnd('ಧನ್ಯವಾದ')).toBe(true);
    expect(isConversationEnd('thank you bye')).toBe(true);
    expect(isConversationEnd('my knee hurts thank you')).toBe(false);
  });
});

describe('echo guard', () => {
  it('detects repeats of recent assistant speech and ignores short answers', () => {
    const now = 10_000;
    const spoken = rememberSpoken([], 'Rest your leg and keep it raised today', now);
    expect(isEchoOfAssistant('rest your leg and keep it raised today', spoken, now + 2000)).toBe(true);
    expect(isEchoOfAssistant('yes book it', spoken, now + 2000)).toBe(false);
  });
});
