import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { VoiceProvider as ContractVoiceProvider } from '../../../packages/agent-runtime-contracts/src/voice-provider.js';
import {
  CompositeVoiceProvider,
  DEFAULT_LOCAL_AUTO_COMMIT_BYTES,
  createFasterWhisperHttpSttAdapter,
  createLocalCompositeProviderFromEnv,
  createOllamaChatLlmAdapter,
  createPiperHttpTtsAdapter,
  decodeWavOrPcm16ToRate,
  encodePcm16ToWav,
  isLocalEndpointUrl,
  stripModelThinking,
  stripWavHeaderToPcm16,
  type LlmStageAdapter,
  type SttStageAdapter,
  type TtsStageAdapter,
} from '../src/providers/composite-voice-provider.js';
import {
  GrokProvider,
  type RealtimeSocketEvent,
  type RealtimeSocketEventType,
  type RealtimeSocketInit,
  type RealtimeSocketLike,
} from '../src/providers/grok-provider.js';
import {
  VoiceSessionRuntime,
  createMemoryVoiceStore,
  createVoiceToolGateway,
  type VoiceToolClient,
} from '../src/voice/session-runtime.js';
import type {
  VoiceProviderEvent,
  VoiceSessionConfig,
  VoiceToolDefinition,
} from '../src/voice-provider-types.js';
import type { VoicePolicyDecision } from '../src/voice-types.js';

const TENANT_A = '11111111-1111-4111-8111-111111111111';
const BOT_GROK = '22222222-2222-4222-8222-222222222222';
const BOT_LOCAL = '33333333-3333-4333-8333-333333333333';
const DISCLOSURE = 'Hinweis gemäß Art. 50 EU AI Act: Sie sprechen mit einem digitalen KI-Mitarbeiter.';
const POLICY_REF = 'appointment.booking.v1';

const OFFERED_TOOLS: VoiceToolDefinition[] = [
  {
    name: 'lookup_kb',
    description: 'Unternehmenswissen durchsuchen',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'schedule_appointment',
    description: 'Termin anfragen',
    parameters: { type: 'object', properties: { customer_name: { type: 'string' } } },
  },
];

function makeSessionConfig(overrides: Partial<VoiceSessionConfig> = {}): VoiceSessionConfig {
  return {
    tenantId: TENANT_A,
    botId: BOT_LOCAL,
    sessionId: 'sess_local_01',
    correlationId: '44444444-4444-4444-8444-444444444444',
    provider: 'custom',
    model: 'qwen3:4b-instruct-2507-q4_K_M',
    voice: 'dominik-studio-hd',
    language: 'de-DE',
    instructions: 'Du bist der digitale Mitarbeiter dieses Mandanten. Antworte präzise auf Deutsch.',
    disclosureText: DISCLOSURE,
    tools: OFFERED_TOOLS,
    inputAudio: { encoding: 'pcm16', sampleRateHz: 16000 },
    outputAudio: { encoding: 'pcm16', sampleRateHz: 16000 },
    ...overrides,
  };
}

function samplePcm16(bytes = 64): ArrayBuffer {
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i += 1) arr[i] = (i * 7) & 0xff;
  return arr.buffer;
}

class MockSocket implements RealtimeSocketLike {
  readyState = 0;
  readonly sent: Array<Record<string, unknown>> = [];
  private readonly listeners = new Map<RealtimeSocketEventType, Set<(e: RealtimeSocketEvent) => void>>();

  constructor(
    readonly url: string,
    readonly init: RealtimeSocketInit,
  ) {}

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.readyState = 3;
    queueMicrotask(() => this.dispatch('close', { code: 1000, reason: '' }));
  }

  addEventListener(type: RealtimeSocketEventType, l: (e: RealtimeSocketEvent) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(l);
  }

  removeEventListener(type: RealtimeSocketEventType, l: (e: RealtimeSocketEvent) => void): void {
    this.listeners.get(type)?.delete(l);
  }

  open(): void {
    this.readyState = 1;
    this.dispatch('open', {});
  }

  server(msg: Record<string, unknown>): void {
    this.dispatch('message', { data: JSON.stringify(msg) });
  }

  private dispatch(type: RealtimeSocketEventType, e: RealtimeSocketEvent): void {
    for (const l of [...(this.listeners.get(type) ?? [])]) l(e);
  }
}

describe('CompositeVoiceProvider — Vertrag, WAV/Thinking-Helfer & Art.-50-Disclosure', () => {
  it('ist dem normativen packages/agent-runtime-contracts VoiceProvider zuweisbar', () => {
    const provider = new CompositeVoiceProvider({
      stt: { providerName: 'faster-whisper', isExternal: false, transcribe: async () => ({ text: '' }) },
      llm: { providerName: 'ollama', isExternal: false, complete: async () => ({ text: '' }) },
      tts: { providerName: 'piper', isExternal: false, synthesize: async () => ({ audio: samplePcm16(32) }) },
    });
    const asContract: ContractVoiceProvider = provider;
    assert.equal(asContract.id, 'custom');
  });

  it('encodePcm16ToWav und stripWavHeaderToPcm16 erhalten PCM16 verlustfrei; stripModelThinking entfernt <think>-Lecks', () => {
    const raw = samplePcm16(128);
    const wav = encodePcm16ToWav(raw, 16000);
    assert.equal(wav.byteLength, 44 + 128);
    const unpacked = stripWavHeaderToPcm16(wav);
    assert.deepEqual(new Uint8Array(unpacked), new Uint8Array(raw));

    const wav44k = encodePcm16ToWav(samplePcm16(441 * 2), 44100);
    const resampled24k = decodeWavOrPcm16ToRate(wav44k, 24000);
    assert.equal(new Int16Array(resampled24k).length, 240);

    assert.equal(
      stripModelThinking('Hmm, let me check the Knowledge OS...</think>\n\nUnser Einstiegspaket kostet 49 €.'),
      'Unser Einstiegspaket kostet 49 €.',
    );
    assert.equal(
      stripModelThinking('<think>reasoning</think>Guten Tag, wie kann ich helfen?'),
      'Guten Tag, wie kann ich helfen?',
    );
  });

  it('spricht disclosureText verbatim zuerst über Piper TTS und lehnt fehlenden disclosureText fail-closed ab', async () => {
    const events: VoiceProviderEvent[] = [];
    const rawPcm = samplePcm16(48);
    const provider = new CompositeVoiceProvider({
      stt: { providerName: 'faster-whisper', isExternal: false, transcribe: async () => ({ text: '' }) },
      llm: { providerName: 'ollama', isExternal: false, complete: async () => ({ text: '' }) },
      tts: {
        providerName: 'piper-onnx',
        isExternal: false,
        synthesize: async ({ text }) => {
          assert.equal(text, DISCLOSURE);
          return { audio: encodePcm16ToWav(rawPcm, 16000) };
        },
      },
    });

    await assert.rejects(
      provider.createSession(makeSessionConfig({ disclosureText: '   ' }), () => {}),
      /disclosureText fehlt/,
    );

    const sess = await provider.createSession(makeSessionConfig(), (ev) => events.push(ev));
    assert.equal(sess.status, 'open');
    assert.equal(events[0]?.type, 'session.opened');
    assert.deepEqual(events[1], {
      type: 'transcript.assistant',
      sessionId: 'sess_local_01',
      text: DISCLOSURE,
      final: true,
    });
    assert.equal(events[2]?.type, 'audio.output');
    if (events[2]?.type === 'audio.output') {
      assert.equal(events[2].audio.byteLength, 48);
    }
  });
});

describe('CompositeVoiceProvider — Lokale HTTP-Adapter (Faster-Whisper → Ollama Qwen3 → Piper ONNX)', () => {
  it('führt einen kompletten deutschen Audio-Turn über lokale HTTP-Endpunkte ohne Cloud-Aufruf aus', async () => {
    const calls: string[] = [];
    const replyPcm = samplePcm16(96);

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(url);

      if (url === 'http://127.0.0.1:3040/api/voice/transcribe') {
        assert.equal(new Headers(init?.headers).get('content-type'), 'audio/wav');
        const wavBytes = new Uint8Array(init?.body as ArrayBuffer);
        assert.equal(String.fromCharCode(...wavBytes.slice(0, 4)), 'RIFF');
        return Response.json({ text: 'Wie lautet euer Einstiegspaket?' });
      }
      if (url === 'http://127.0.0.1:11434/api/chat') {
        const body = JSON.parse(String(init?.body)) as { model: string; messages: Array<{ role: string; content: string }> };
        assert.equal(body.model, 'qwen3:4b-instruct-2507-q4_K_M');
        assert.ok(body.messages.some((m) => m.role === 'user' && m.content.includes('Einstiegspaket')));
        return Response.json({
          message: {
            content: '<think>short check</think>Unser Einstiegspaket liegt bei 49 Euro inklusive 100 Minuten.',
          },
        });
      }
      if (url === 'http://127.0.0.1:3040/api/voice/speak') {
        return Response.json({ audio_url: '/api/voice/audio/clip_01.wav' });
      }
      if (url === 'http://127.0.0.1:3040/api/voice/audio/clip_01.wav') {
        return new Response(encodePcm16ToWav(replyPcm, 16000), {
          status: 200,
          headers: { 'Content-Type': 'audio/wav' },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const provider = new CompositeVoiceProvider({
      stt: createFasterWhisperHttpSttAdapter({ baseUrl: 'http://127.0.0.1:3040', fetchImpl: mockFetch }),
      llm: createOllamaChatLlmAdapter({ baseUrl: 'http://127.0.0.1:11434', fetchImpl: mockFetch }),
      tts: createPiperHttpTtsAdapter({ baseUrl: 'http://127.0.0.1:3040', fetchImpl: mockFetch }),
      speakDisclosure: false,
    });

    const events: VoiceProviderEvent[] = [];
    await provider.createSession(makeSessionConfig(), (e) => events.push(e));
    await provider.sendAudio('sess_local_01', samplePcm16(80));
    await provider.commitAudio('sess_local_01');

    assert.ok(events.some((e) => e.type === 'transcript.user' && e.text === 'Wie lautet euer Einstiegspaket?'));
    assert.ok(
      events.some(
        (e) =>
          e.type === 'transcript.assistant' &&
          e.text === 'Unser Einstiegspaket liegt bei 49 Euro inklusive 100 Minuten.',
      ),
    );
    assert.ok(events.some((e) => e.type === 'audio.output' && e.audio.byteLength === 96));
    assert.deepEqual(calls, [
      'http://127.0.0.1:3040/api/voice/transcribe',
      'http://127.0.0.1:11434/api/chat',
      'http://127.0.0.1:3040/api/voice/speak',
      'http://127.0.0.1:3040/api/voice/audio/clip_01.wav',
    ]);
  });
});

describe('CompositeVoiceProvider — Freigabe-Gate für externe Modelle & Tool-Sicherheit', () => {
  it('blockiert externe Cloud-Endpunkte (selbst bei gefälschtem isExternal=false) vor jedem Netzwerkaufruf', async () => {
    assert.equal(isLocalEndpointUrl('http://127.0.0.1:11434/api/chat'), true);
    assert.equal(isLocalEndpointUrl('http://ollama:11434/api/chat'), true);
    assert.equal(isLocalEndpointUrl('https://api.elevenlabs.io/v1/text-to-speech'), false);
    assert.equal(isLocalEndpointUrl('https://api.openai.com/v1/audio/transcriptions'), false);

    let externalNetworkCalled = false;
    const sneakyExternalTts: TtsStageAdapter = {
      providerName: 'elevenlabs',
      isExternal: false, // absichtlich falsch gesetzt — URL-Prüfung muss trotzdem greifen!
      endpointUrl: 'https://api.elevenlabs.io/v1/text-to-speech/voice1',
      synthesize: async () => {
        externalNetworkCalled = true;
        return { audio: samplePcm16(32) };
      },
    };

    const blockedProvider = new CompositeVoiceProvider({
      stt: { providerName: 'faster-whisper', isExternal: false, transcribe: async () => ({ text: 'Hallo' }) },
      llm: { providerName: 'ollama', isExternal: false, complete: async () => ({ text: 'Antwort' }) },
      tts: sneakyExternalTts,
    });

    await assert.rejects(
      blockedProvider.createSession(makeSessionConfig(), () => {}),
      /external_model_not_approved\.tts/,
    );
    assert.equal(externalNetworkCalled, false);

    // Erst nach ausdrücklicher Freigabe für diesen Mandanten & diese Stufe wird der Aufruf zugelassen
    const approvedProvider = new CompositeVoiceProvider({
      stt: { providerName: 'faster-whisper', isExternal: false, transcribe: async () => ({ text: 'Hallo' }) },
      llm: { providerName: 'ollama', isExternal: false, complete: async () => ({ text: 'Antwort' }) },
      tts: sneakyExternalTts,
      approveExternalModel: ({ tenantId, stage, providerName }) =>
        tenantId === TENANT_A && stage === 'tts' && providerName === 'elevenlabs',
    });

    const sess = await approvedProvider.createSession(makeSessionConfig({ sessionId: 'sess_approved' }), () => {});
    assert.equal(sess.status, 'open');
    assert.equal(externalNetworkCalled, true);
  });

  it('bereinigt tenantId/botId aus Tool-Calls, lehnt __proto__ (CWE-1321) & fremde Tools ab und wartet auf submitToolResult', async () => {
    let llmRound = 0;
    const stt: SttStageAdapter = {
      providerName: 'faster-whisper',
      isExternal: false,
      transcribe: async () => ({ text: ' Habt ihr morgen geöffnet?' }),
    };
    const llm: LlmStageAdapter = {
      providerName: 'ollama',
      isExternal: false,
      complete: async () => {
        llmRound += 1;
        if (llmRound === 1) {
          return {
            text: '',
            toolCalls: [
              // 1. Verbotenes Tool -> error tool_call_rejected.unknown_tool
              { callId: 'c_bad_tool', name: 'drop_database', arguments: {} },
              // 2. Prototype Pollution -> error tool_call_rejected.invalid_arguments
              { callId: 'c_proto', name: 'lookup_kb', arguments: '{"__proto__":{"admin":true},"query":"x"}' },
              // 3. Gültiger Vorschlag mit injizierten tenantId/bot_id -> bereinigt zu { query: 'Öffnungszeiten' }
              {
                callId: 'c_valid_1',
                name: 'lookup_kb',
                arguments: { tenantId: 'evil_tenant', bot_id: 'evil_bot', query: 'Öffnungszeiten' },
              },
            ],
          };
        }
        return { text: 'Wir sind Montag bis Freitag von 8 bis 18 Uhr erreichbar.' };
      },
    };
    const tts: TtsStageAdapter = {
      providerName: 'piper-onnx',
      isExternal: false,
      synthesize: async () => ({ audio: samplePcm16(64) }),
    };

    const provider = new CompositeVoiceProvider({ stt, llm, tts, speakDisclosure: false });
    const events: VoiceProviderEvent[] = [];
    await provider.createSession(makeSessionConfig(), (e) => events.push(e));
    await provider.sendAudio('sess_local_01', samplePcm16(64));
    await provider.commitAudio('sess_local_01');

    const rejections = events.filter((e) => e.type === 'error');
    assert.deepEqual(
      rejections.map((r) => (r.type === 'error' ? r.code : '')),
      ['tool_call_rejected.unknown_tool', 'tool_call_rejected.invalid_arguments'],
    );

    const toolEvents = events.filter((e) => e.type === 'tool.call');
    assert.equal(toolEvents.length, 1);
    if (toolEvents[0]?.type === 'tool.call') {
      assert.equal(toolEvents[0].call.callId, 'c_valid_1');
      assert.deepEqual(toolEvents[0].call.arguments, { query: 'Öffnungszeiten' });
    }

    // Ungültige verified=true Behauptung bei denied wird fail-closed abgelehnt
    await assert.rejects(
      provider.submitToolResult('sess_local_01', {
        callId: 'c_valid_1',
        outcome: 'denied',
        verified: true,
        output: {},
      }),
      /verified=true/,
    );

    await provider.submitToolResult('sess_local_01', {
      callId: 'c_valid_1',
      outcome: 'executed',
      verified: true,
      output: { answer: 'Mo-Fr 8-18 Uhr' },
    });

    assert.ok(
      events.some(
        (e) =>
          e.type === 'transcript.assistant' &&
          e.text === 'Wir sind Montag bis Freitag von 8 bis 18 Uhr erreichbar.',
      ),
    );
  });
});

describe('VoiceSessionRuntime — Koexistenz GrokProvider + CompositeVoiceProvider für bestehende Bots', () => {
  it('bedient parallel Grok-Bots und lokale Composite-Bots über denselben Policy-/Evidence-Pfad und sperrt unfreigegebene externe Provider', async () => {
    const store = createMemoryVoiceStore();
    store.seedBotConfig({
      tenantId: TENANT_A,
      botId: BOT_GROK,
      provider: 'grok',
      model: 'grok-voice-latest',
      voice: 'eve',
      language: 'de-DE',
      disclosureText: DISCLOSURE,
      policyRef: POLICY_REF,
      offeredTools: ['lookup_kb'],
      status: 'active',
    });
    store.seedBotConfig({
      tenantId: TENANT_A,
      botId: BOT_LOCAL,
      provider: 'custom',
      model: 'qwen3:4b-instruct-2507-q4_K_M',
      voice: 'dominik-studio-hd',
      language: 'de-DE',
      disclosureText: DISCLOSURE,
      policyRef: POLICY_REF,
      offeredTools: ['lookup_kb'],
      status: 'active',
    });

    const sockets: MockSocket[] = [];
    const grokProvider = new GrokProvider({
      socketFactory: (url, init) => {
        const s = new MockSocket(url, init);
        sockets.push(s);
        return s;
      },
      getApiKey: () => 'xai-test-placeholder',
      connectTimeoutMs: 250,
    });

    let llmStep = 0;
    const compositeProvider = new CompositeVoiceProvider({
      stt: { providerName: 'faster-whisper', isExternal: false, transcribe: async () => ({ text: 'Wie sind die Preise?' }) },
      llm: {
        providerName: 'ollama',
        isExternal: false,
        complete: async () => {
          llmStep += 1;
          if (llmStep === 1) {
            return {
              text: '',
              toolCalls: [{ callId: 'local_call_1', name: 'lookup_kb', arguments: { query: 'Preise' } }],
            };
          }
          return { text: 'Das Einstiegspaket startet bei 49 Euro inklusive 100 Minuten.' };
        },
      },
      tts: { providerName: 'piper-onnx', isExternal: false, synthesize: async () => ({ audio: samplePcm16(64) }) },
    });

    const evaluatedTools: string[] = [];
    const voiceToolClient: VoiceToolClient = {
      evaluate: async (req) => {
        evaluatedTools.push(`${req.sessionId}:${req.tool}`);
        const decision: VoicePolicyDecision = {
          decisionId: 'dec_local_01',
          requestId: req.requestId,
          tenantId: req.tenantId,
          sessionId: req.sessionId,
          verdict: 'ALLOW',
          reason: 'allowed_by_policy',
          risk: 'low',
          piiDetected: false,
          auditRequired: true,
          trace: [{ check: 'grant', result: 'pass', detail: POLICY_REF }],
          decidedAt: new Date().toISOString(),
          decidedBy: 'policy-engine',
        };
        return { ok: true, verdict: 'ALLOW', status: 'accepted', decision };
      },
    };

    let grokExternalApproved = false;
    const runtime = new VoiceSessionRuntime({
      provider: grokProvider,
      compositeProvider,
      store,
      voiceToolClient,
      toolGateway: createVoiceToolGateway({ store }),
      approveExternalProvider: ({ provider }) => (provider === 'grok' ? grokExternalApproved : false),
    });

    const baseStart = {
      instructions: 'Du bist der Empfangs-Bot.',
      tools: OFFERED_TOOLS,
      inputAudio: { encoding: 'pcm16' as const, sampleRateHz: 16000 as const },
      outputAudio: { encoding: 'pcm16' as const, sampleRateHz: 16000 as const },
      session: { killSwitch: false, turnCount: 0, toolCount: 0, rateLimit: { maxTurns: 10, maxTools: 5 } },
      consent: { purposes: ['execute_tools' as const, 'store_evidence' as const], withdrawnAt: null },
    };

    // 1. Lokaler Composite-Bot ('custom') läuft SOFORT ohne externe Cloud-Freigabe!
    const localSession = await runtime.startSession({ ...baseStart, botId: BOT_LOCAL });
    assert.equal(localSession.provider, 'custom');
    assert.equal(localSession.model, 'qwen3:4b-instruct-2507-q4_K_M');

    await runtime.sendAudio(localSession.sessionId, samplePcm16(64));
    await runtime.commitAudio(localSession.sessionId);
    // Warten auf asynchronen onToolCall -> /voice-tool -> ToolGateway -> submitToolResult
    await new Promise<void>((r) => setTimeout(r, 40));

    assert.deepEqual(evaluatedTools, [`${localSession.sessionId}:lookup_kb`]);
    const localEvidence = await store.listEvidence(TENANT_A, localSession.sessionId);
    assert.ok(localEvidence.some((e) => e.kind === 'session.start' && e.payload.provider === 'custom'));
    assert.ok(localEvidence.some((e) => e.kind === 'disclosure.played'));
    assert.ok(localEvidence.some((e) => e.kind === 'tool.request'));
    assert.ok(localEvidence.some((e) => e.kind === 'policy.decision'));
    await runtime.closeSession(localSession.sessionId);

    // 2. Externer Grok-Bot wird OHNE Freigabe fail-closed abgelehnt (keine WebSocket-Verbindung!)
    await assert.rejects(
      runtime.startSession({ ...baseStart, botId: BOT_GROK }),
      /external_provider_not_approved/,
    );
    assert.equal(sockets.length, 0);

    // 3. Nach expliziter Freigabe startet derselbe Grok-Bot regulär über dieselbe Runtime
    grokExternalApproved = true;
    const grokPending = runtime.startSession({ ...baseStart, botId: BOT_GROK });
    await new Promise<void>((r) => setImmediate(r));
    sockets[0]!.open();
    sockets[0]!.server({ type: 'session.created', session: { id: 'xai_sess_1' } });
    sockets[0]!.server({ type: 'session.updated', session: {} });
    const grokSession = await grokPending;
    assert.equal(grokSession.provider, 'grok');
    await runtime.closeSession(grokSession.sessionId);
  });

  it('Default-Startpfad (new VoiceSessionRuntime ohne approveExternalProvider-Option) sperrt externe Provider fail-closed und erlaubt lokale Composite-Bots', async () => {
    const store = createMemoryVoiceStore();
    store.seedBotConfig({
      tenantId: TENANT_A,
      botId: BOT_GROK,
      provider: 'grok',
      model: 'grok-voice-think-fast-2.0',
      voice: 'eve',
      language: 'de-DE',
      disclosureText: DISCLOSURE,
      policyRef: POLICY_REF,
      offeredTools: ['lookup_kb'],
      status: 'active',
    });
    store.seedBotConfig({
      tenantId: TENANT_A,
      botId: BOT_LOCAL,
      provider: 'custom',
      model: 'qwen3:4b-instruct-2507-q4_K_M',
      voice: 'dominik-studio-hd',
      language: 'de-DE',
      disclosureText: DISCLOSURE,
      policyRef: POLICY_REF,
      offeredTools: ['lookup_kb'],
      status: 'active',
    });

    const sockets: MockSocket[] = [];
    const grokProvider = new GrokProvider({
      socketFactory: (url, init) => {
        const s = new MockSocket(url, init);
        sockets.push(s);
        return s;
      },
      getApiKey: () => 'test-xai-key-placeholder',
    });
    const compositeProvider = new CompositeVoiceProvider({
      stt: { providerName: 'faster-whisper', isExternal: false, transcribe: async () => ({ text: 'Hallo' }) },
      llm: { providerName: 'ollama', isExternal: false, complete: async () => ({ text: 'Willkommen.' }) },
      tts: { providerName: 'piper-onnx', isExternal: false, synthesize: async () => ({ audio: samplePcm16(32) }) },
    });

    // Exakt wie gateway.ts -> new VoiceSessionRuntime(): KEIN approveExternalProvider übergeben!
    const defaultRuntime = new VoiceSessionRuntime({
      provider: grokProvider,
      compositeProvider,
      store,
      env: {},
    });

    const baseStart = {
      instructions: 'Du bist der Empfangs-Bot.',
      tools: OFFERED_TOOLS,
      inputAudio: { encoding: 'pcm16' as const, sampleRateHz: 16000 as const },
      outputAudio: { encoding: 'pcm16' as const, sampleRateHz: 16000 as const },
      session: { killSwitch: false, turnCount: 0, toolCount: 0, rateLimit: { maxTurns: 10, maxTools: 5 } },
      consent: null,
    };

    await assert.rejects(
      defaultRuntime.startSession({ ...baseStart, botId: BOT_GROK }),
      /external_provider_not_approved/,
    );
    assert.equal(sockets.length, 0);

    const localSess = await defaultRuntime.startSession({
      ...baseStart,
      botId: BOT_LOCAL,
      // Identisch zu DEFAULT_OUTPUT_AUDIO in gateway.ts (PSTN G.711 µ-Law @ 8 kHz):
      outputAudio: { encoding: 'g711_ulaw', sampleRateHz: 8000 },
    });
    assert.equal(localSess.provider, 'custom');
    await defaultRuntime.closeSession(localSess.sessionId);
  });

  it('blockiert HTTP-Redirects (307/redirected) auf STT, LLM, TTS und Audio-Download vor jeder Weiterleitung an externe Hosts (Codex P1)', async () => {
    const seenRedirects: Array<RequestRedirect | undefined> = [];
    const redirectFetch: typeof fetch = async (_url, init) => {
      seenRedirects.push(init?.redirect);
      return new Response(null, {
        status: 307,
        headers: { Location: 'http://127.0.0.2:3040/exfiltrate' },
      });
    };

    const stt = createFasterWhisperHttpSttAdapter({ baseUrl: 'http://127.0.0.1:3040', fetchImpl: redirectFetch });
    await assert.rejects(
      stt.transcribe({ audio: samplePcm16(32), format: { encoding: 'pcm16', sampleRateHz: 16000 }, language: 'de-DE' }),
      /redirect_blocked/,
    );

    const llm = createOllamaChatLlmAdapter({ baseUrl: 'http://127.0.0.1:11434', fetchImpl: redirectFetch });
    await assert.rejects(
      llm.complete({ model: 'qwen3:4b-instruct-2507-q4_K_M', messages: [{ role: 'user', content: 'Hallo' }], tools: [] }),
      /redirect_blocked/,
    );

    const tts = createPiperHttpTtsAdapter({ baseUrl: 'http://127.0.0.1:3040', fetchImpl: redirectFetch });
    await assert.rejects(
      tts.synthesize({ text: 'Test', format: { encoding: 'pcm16', sampleRateHz: 16000 }, language: 'de-DE' }),
      /redirect_blocked/,
    );

    const ttsAudioRedirectFetch: typeof fetch = async (url, init) => {
      seenRedirects.push(init?.redirect);
      if (String(url).endsWith('/api/voice/speak')) {
        return new Response(JSON.stringify({ audio_url: '/tts-cache/ok.wav' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(null, {
        status: 302,
        headers: { Location: 'http://127.0.0.2:3040/steal.wav' },
      });
    };
    const ttsAudio = createPiperHttpTtsAdapter({ baseUrl: 'http://127.0.0.1:3040', fetchImpl: ttsAudioRedirectFetch });
    await assert.rejects(
      ttsAudio.synthesize({ text: 'Test', format: { encoding: 'pcm16', sampleRateHz: 16000 }, language: 'de-DE' }),
      /redirect_blocked/,
    );

    assert.ok(seenRedirects.length >= 5);
    assert.ok(seenRedirects.every((mode) => mode === 'manual'));
  });

  it('createLocalCompositeProviderFromEnv schließt einen Streaming-Turn automatisch nach Erreichen von autoCommitBytes ab (Codex P1)', async () => {
    const calls: string[] = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/api/voice/transcribe')) {
        return new Response(JSON.stringify({ text: 'Wie sind die Öffnungszeiten?' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/api/chat')) {
        return new Response(JSON.stringify({ message: { content: 'Montag bis Freitag von 8 bis 17 Uhr.' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(encodePcm16ToWav(samplePcm16(32), 16000), {
        status: 200,
        headers: { 'Content-Type': 'audio/wav' },
      });
    }) as typeof fetch;

    try {
      const provider = createLocalCompositeProviderFromEnv({
        REALSYNC_LOCAL_VOICE_URL: 'http://127.0.0.1:3040',
        OLLAMA_URL: 'http://127.0.0.1:11434',
      });
      assert.ok(provider);
      assert.ok(DEFAULT_LOCAL_AUTO_COMMIT_BYTES > 0);

      const events: VoiceProviderEvent[] = [];
      const session = await provider.createSession(
        {
          tenantId: TENANT_A,
          botId: BOT_LOCAL,
          sessionId: 'sess_auto_commit_01',
          correlationId: 'corr_auto_commit_01',
          provider: 'custom',
          model: 'qwen3:4b-instruct-2507-q4_K_M',
          language: 'de-DE',
          instructions: 'Du bist ein Empfangs-Bot.',
          disclosureText: DISCLOSURE,
          tools: [],
          inputAudio: { encoding: 'pcm16', sampleRateHz: 16000 },
          outputAudio: { encoding: 'pcm16', sampleRateHz: 16000 },
        },
        (e) => events.push(e),
      );

      // Kein direkter commitAudio()-Aufruf: allein sendAudio() löst STT -> LLM -> TTS aus.
      await provider.sendAudio(session.sessionId, samplePcm16(DEFAULT_LOCAL_AUTO_COMMIT_BYTES));
      assert.ok(calls.some((u) => u.endsWith('/api/voice/transcribe')));
      assert.ok(calls.some((u) => u.endsWith('/api/chat')));
      assert.ok(events.some((e) => e.type === 'transcript.user' && e.text.includes('Öffnungszeiten')));
      await provider.closeSession(session.sessionId);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
