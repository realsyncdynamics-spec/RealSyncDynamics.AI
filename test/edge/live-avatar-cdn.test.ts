import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { handleLiveAvatarRequest } from '../../src/lib/live-avatar/endpoint';

describe('Live-Avatar CDN SDK & Edge Endpoint (/api/live-avatar)', () => {
  it('returns CORS headers on OPTIONS preflight', async () => {
    const res = await handleLiveAvatarRequest(
      new Request('https://realsyncdynamicsai.de/api/live-avatar', { method: 'OPTIONS' }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
  });

  it('serves widget config with Art. 50 EU AI Act disclosure and neural greeting clip', async () => {
    const res = await handleLiveAvatarRequest(
      new Request(
        'https://realsyncdynamicsai.de/api/live-avatar?action=config&project=prj_11e5d69be48e&tenant=realsync_main',
      ),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.ok).toBe(true);
    expect(body.project_id).toBe('prj_11e5d69be48e');
    expect(body.greeting_audio_url).toBe('https://realsyncdynamicsai.de/live-avatar/greeting.wav');
    expect(String(body.ai_disclosure)).toContain('Art. 50 EU AI Act');
  });

  it('answers founder question deterministically from curatedFacts with neural audio URL', async () => {
    const res = await handleLiveAvatarRequest(
      new Request(
        'https://realsyncdynamicsai.de/api/live-avatar?action=ask&q=' +
          encodeURIComponent('Wer steht hinter dem Unternehmen?'),
      ),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; covered: boolean; answer: string; audio_url: string };
    expect(body.ok).toBe(true);
    expect(body.covered).toBe(true);
    expect(body.answer).toContain('Dominik Steiner');
    expect(body.answer).toContain('Neuhaus am Rennweg');
    expect(body.audio_url).toBe('https://realsyncdynamicsai.de/live-avatar/founder.wav');
  });

  it('ships public/live-avatar.js, public/sdk/live-avatar.js, portrait, and all 4 neural WAV clips', () => {
    const root = process.cwd();
    expect(existsSync(join(root, 'public/live-avatar.js'))).toBe(true);
    expect(existsSync(join(root, 'public/sdk/live-avatar.js'))).toBe(true);
    expect(readFileSync(join(root, 'public/live-avatar.js'), 'utf8')).toBe(
      readFileSync(join(root, 'public/sdk/live-avatar.js'), 'utf8'),
    );
    for (const asset of ['founder-avatar.jpg', 'greeting.wav', 'founder.wav', 'services.wav', 'contact.wav']) {
      expect(existsSync(join(root, 'public/live-avatar', asset))).toBe(true);
    }
    expect(existsSync(join(root, 'src/pages/DigitalTwin2027Page.tsx'))).toBe(true);
  });
});
