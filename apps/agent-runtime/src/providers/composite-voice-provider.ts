/**
 * CompositeVoiceProvider — Modulare providerunabhängige Sprachpipeline (Phase P1.1).
 *
 * Verbindet lokale Sprach- und Modellstufen ("RealSync Local" / J.A.R.V.I.S.-Engine:
 * Faster-Whisper STT → Ollama/Qwen3 LLM → Piper ONNX TTS) sowie optionale externe
 * Stufen hinter demselben `VoiceProvider`-Vertrag wie `GrokProvider`.
 *
 * Harte Sicherheits- & Governance-Invarianten:
 *  - Führt NIE selbst ein Tool aus. Vom LLM vorgeschlagene Tool-Calls werden gegen
 *    den freigegebenen Katalog + `offeredTools` geprüft, von `tenantId`/`botId` sowie
 *    Prototype-Pollution-Schlüsseln (CWE-1321) bereinigt und ausschließlich als
 *    `tool.call`-Event gemeldet. Das Ergebnis kommt nur über `submitToolResult`.
 *  - Externe Modellaufrufe sind standardmäßig gesperrt (fail-closed): Jede Stufe
 *    (`stt`, `llm`, `tts`), die als extern markiert ist ODER deren `endpointUrl`
 *    nicht auf Loopback / interne Container-Hosts zeigt, wird vor jedem Aufruf gegen
 *    `approveExternalModel` geprüft. Ohne explizite Freigabe → Abbruch ohne Netzwerk-Call.
 *  - Pflicht-Hinweis gemäß Art. 50 EU AI Act (`disclosureText`) wird beim Session-Start
 *    verbatim zuerst gesprochen. Fehlt `disclosureText` → keine Session.
 *  - Keine Secrets im Code oder in Events.
 */

import { randomUUID } from 'node:crypto';

import {
  RESERVED_PAYLOAD_KEYS,
  UnsupportedAudioFormatError,
} from './grok-provider.js';
import {
  isContractToolName,
  type AudioFormat,
  type ProviderToolCall,
  type ToolCallRejection,
  type VoiceProvider,
  type VoiceProviderEvent,
  type VoiceProviderId,
  type VoiceProviderSession,
  type VoiceProviderSessionStatus,
  type VoiceSessionConfig,
  type VoiceToolDefinition,
  type VoiceToolResult,
} from '../voice-provider-types.js';
import { VOICE_AGENT_TOOLS } from '../voice-types.js';

export type CompositeStageName = 'stt' | 'llm' | 'tts';

export interface CompositeChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  toolCallId?: string;
  toolCalls?: Array<{ id: string; name: string; arguments: Record<string, unknown> }>;
}

export interface SttStageAdapter {
  readonly providerName: string;
  readonly isExternal: boolean;
  readonly endpointUrl?: string;
  transcribe(input: {
    audio: ArrayBuffer;
    format: AudioFormat;
    language: string;
  }): Promise<{ text: string }>;
}

export interface LlmStageAdapter {
  readonly providerName: string;
  readonly isExternal: boolean;
  readonly endpointUrl?: string;
  complete(input: {
    model: string;
    messages: readonly CompositeChatMessage[];
    tools: readonly VoiceToolDefinition[];
  }): Promise<{
    text: string;
    toolCalls?: readonly ProviderToolCall[];
  }>;
}

export interface TtsStageAdapter {
  readonly providerName: string;
  readonly isExternal: boolean;
  readonly endpointUrl?: string;
  synthesize(input: {
    text: string;
    voice?: string;
    language: string;
    format: AudioFormat;
  }): Promise<{ audio: ArrayBuffer }>;
}

export interface ExternalModelApprovalInput {
  tenantId: string;
  botId: string;
  sessionId: string;
  correlationId: string;
  stage: CompositeStageName;
  providerName: string;
  endpointUrl: string | null;
  model: string;
}

export type ExternalModelApprovalCheck = (
  input: ExternalModelApprovalInput,
) => boolean | Promise<boolean>;

export interface CompositeVoiceProviderOptions {
  /** Provider-ID im Vertrag. Default: 'custom' (kompatibel mit voice_bot_configs CHECK). */
  id?: VoiceProviderId;
  stt: SttStageAdapter;
  llm: LlmStageAdapter;
  tts: TtsStageAdapter;
  /**
   * Freigabe-Gate für externe KI-Stufen (z. B. ElevenLabs, OpenAI).
   * Default: `() => false` (fail-closed — nur lokale Stufen erlaubt).
   */
  approveExternalModel?: ExternalModelApprovalCheck;
  /** Pflicht-Hinweis beim Session-Start direkt per TTS ausgeben. Default: true. */
  speakDisclosure?: boolean;
  /**
   * Optionaler Schwellwert in Bytes, ab dem `sendAudio` automatisch einen Turn
   * auslöst. `0` / weggelassen = explizites Turn-Ende über `commitAudio(sessionId)`.
   */
  autoCommitBytes?: number;
  /** Obergrenze des Audio-Puffers je Turn gegen Speichererschöpfung. Default: 5 MiB. */
  maxUtteranceBytes?: number;
  /** Freigegebene Tool-Namen. Default: VOICE_AGENT_TOOLS. */
  allowedTools?: readonly string[];
}

const DEFAULT_MAX_UTTERANCE_BYTES = 5 * 1024 * 1024;
const FORBIDDEN_PROTO_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

/** Interne Loopback- und Container-Hostnamen der RealSync-Local-Umgebung. */
const LOCAL_HOSTNAMES: ReadonlySet<string> = new Set([
  '127.0.0.1',
  'localhost',
  '::1',
  '[::1]',
  'ollama',
  'piper',
  'whisper',
  'faster-whisper',
  'jarvis-local',
]);

/**
 * Prüft strikt, ob eine Endpunkt-URL lokal/intern ist. Jede öffentliche oder
 * unbekannte Domain gilt zwingend als extern (auch wenn der Adapter
 * fälschlich `isExternal: false` gesetzt hat).
 */
export function isLocalEndpointUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return LOCAL_HOSTNAMES.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isStageExternal(stage: { isExternal: boolean; endpointUrl?: string }): boolean {
  if (stage.isExternal) return true;
  if (stage.endpointUrl !== undefined) {
    return !isLocalEndpointUrl(stage.endpointUrl);
  }
  return false;
}

function assertSupportedPcmFormat(direction: 'input' | 'output', format: AudioFormat): void {
  const enc = format?.encoding;
  const rate = format?.sampleRateHz;
  const validPcm = enc === 'pcm16' && (rate === 8000 || rate === 16000 || rate === 24000 || rate === 48000);
  const validG711 = (enc === 'g711_ulaw' || enc === 'g711_alaw') && rate === 8000;
  if (!validPcm && !validG711) {
    throw new UnsupportedAudioFormatError(
      direction,
      format,
      'CompositeVoiceProvider unterstützt pcm16 @ 8/16/24/48 kHz sowie g711_ulaw/g711_alaw @ 8 kHz.',
    );
  }
}

function mulawByteToPcm16(uVal: number): number {
  const u = (~uVal) & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let sample = ((mantissa << 3) + 0x84) << exponent;
  sample -= 0x84;
  return sign ? -sample : sample;
}

function pcm16ToMulawByte(sampleIn: number): number {
  let sample = Math.max(-32635, Math.min(32635, sampleIn));
  const sign = sample < 0 ? 0x80 : 0;
  if (sample < 0) sample = -sample;
  sample += 0x84;
  let exponent = 7;
  for (let expMask = 0x4000; (sample & expMask) === 0 && exponent > 0; exponent -= 1, expMask >>= 1) {
    // ITU-T G.711 Segment-Suche
  }
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

function alawByteToPcm16(aVal: number): number {
  const a = aVal ^ 0x55;
  let t = (a & 0x0f) << 4;
  const seg = (a & 0x70) >> 4;
  if (seg === 0) t += 8;
  else if (seg === 1) t += 0x108;
  else {
    t += 0x108;
    t <<= seg - 1;
  }
  return a & 0x80 ? t : -t;
}

function pcm16ToAlawByte(sampleIn: number): number {
  let pcm = Math.max(-32768, Math.min(32767, sampleIn));
  let mask = 0xd5;
  if (pcm < 0) {
    pcm = -pcm - 1;
    mask = 0x55;
  }
  let seg = 7;
  for (let expMask = 0x4000; (pcm & expMask) === 0 && seg > 0; seg -= 1, expMask >>= 1) {
    // ITU-T G.711 A-Law Segment-Suche
  }
  const aval = seg << 4;
  const mant = seg < 2 ? (pcm >> 4) & 0x0f : (pcm >> (seg + 3)) & 0x0f;
  return (aval | mant) ^ mask;
}

function normalizeInputToPcm16(
  audio: ArrayBuffer,
  format: AudioFormat,
): { pcm16: ArrayBuffer; pcmFormat: AudioFormat } {
  if (format.encoding === 'pcm16') {
    return { pcm16: audio, pcmFormat: format };
  }
  const src = new Uint8Array(audio);
  const dst = new Int16Array(src.byteLength);
  const decode = format.encoding === 'g711_ulaw' ? mulawByteToPcm16 : alawByteToPcm16;
  for (let i = 0; i < src.byteLength; i += 1) {
    dst[i] = decode(src[i]!);
  }
  return {
    pcm16: dst.buffer,
    pcmFormat: { encoding: 'pcm16', sampleRateHz: format.sampleRateHz },
  };
}

function encodePcm16ToOutputAudio(pcm16: ArrayBuffer, format: AudioFormat): ArrayBuffer {
  if (format.encoding === 'pcm16') return pcm16;
  const view = new DataView(pcm16);
  const frames = Math.floor(pcm16.byteLength / 2);
  const out = new Uint8Array(frames);
  const encode = format.encoding === 'g711_ulaw' ? pcm16ToMulawByte : pcm16ToAlawByte;
  for (let i = 0; i < frames; i += 1) {
    out[i] = encode(view.getInt16(i * 2, true));
  }
  return out.buffer;
}

/** Verpackt rohes Mono-PCM16 in einen gültigen 44-Byte-RIFF-WAVE-Container (kein Temp-File). */
export function encodePcm16ToWav(pcm16: ArrayBuffer, sampleRateHz: number): ArrayBuffer {
  const pcmBytes = new Uint8Array(pcm16);
  const out = new ArrayBuffer(44 + pcmBytes.byteLength);
  const view = new DataView(out);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.byteLength, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, sampleRateHz * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, pcmBytes.byteLength, true);
  new Uint8Array(out, 44).set(pcmBytes);
  return out;
}

/** Extrahiert den reinen PCM16-Datenblock aus einem RIFF-WAVE-Puffer (oder gibt rohes PCM zurück). */
export function stripWavHeaderToPcm16(wavOrPcm: ArrayBuffer): ArrayBuffer {
  const bytes = new Uint8Array(wavOrPcm);
  if (
    bytes.byteLength >= 44 &&
    bytes[0] === 0x52 && // 'R'
    bytes[1] === 0x49 && // 'I'
    bytes[2] === 0x46 && // 'F'
    bytes[3] === 0x46 && // 'F'
    bytes[8] === 0x57 && // 'W'
    bytes[9] === 0x41 && // 'A'
    bytes[10] === 0x56 && // 'V'
    bytes[11] === 0x45 // 'E'
  ) {
    let offset = 12;
    const view = new DataView(wavOrPcm);
    while (offset + 8 <= bytes.byteLength) {
      const isData =
        bytes[offset] === 0x64 && // 'd'
        bytes[offset + 1] === 0x61 && // 'a'
        bytes[offset + 2] === 0x74 && // 't'
        bytes[offset + 3] === 0x61; // 'a'
      const chunkLen = view.getUint32(offset + 4, true);
      if (isData) {
        const start = offset + 8;
        const end = Math.min(bytes.byteLength, start + chunkLen);
        return wavOrPcm.slice(start, end);
      }
      offset += 8 + chunkLen + (chunkLen % 2);
    }
    return wavOrPcm.slice(44);
  }
  return wavOrPcm;
}

/**
 * Extrahiert Mono-PCM16 aus einem RIFF-WAVE-Container (oder rohem PCM16) und
 * resampelt linear auf `targetSampleRateHz` (z. B. Piper 44.1 kHz WAV -> 16/24 kHz PCM16).
 */
export function decodeWavOrPcm16ToRate(wavOrPcm: ArrayBuffer, targetSampleRateHz: number): ArrayBuffer {
  const bytes = new Uint8Array(wavOrPcm);
  const isRiffWave =
    bytes.byteLength >= 44 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45;
  if (!isRiffWave) {
    return wavOrPcm;
  }

  const view = new DataView(wavOrPcm);
  let channels = 1;
  let sourceRate = targetSampleRateHz;
  let offset = 12;
  while (offset + 8 <= bytes.byteLength) {
    const isFmt =
      bytes[offset] === 0x66 &&
      bytes[offset + 1] === 0x6d &&
      bytes[offset + 2] === 0x74 &&
      bytes[offset + 3] === 0x20;
    const chunkLen = view.getUint32(offset + 4, true);
    if (isFmt && offset + 8 + 16 <= bytes.byteLength) {
      channels = Math.max(1, view.getUint16(offset + 10, true));
      sourceRate = view.getUint32(offset + 12, true) || targetSampleRateHz;
      break;
    }
    offset += 8 + chunkLen + (chunkLen % 2);
  }

  const rawPcm = stripWavHeaderToPcm16(wavOrPcm);
  const pcmView = new DataView(rawPcm);
  const totalFrames = Math.floor(rawPcm.byteLength / (2 * channels));
  if (totalFrames <= 0) return new ArrayBuffer(0);
  if (channels === 1 && sourceRate === targetSampleRateHz) {
    return rawPcm;
  }

  const mono = new Int16Array(totalFrames);
  for (let i = 0; i < totalFrames; i += 1) {
    if (channels === 1) {
      mono[i] = pcmView.getInt16(i * 2, true);
    } else {
      let acc = 0;
      for (let c = 0; c < channels; c += 1) {
        acc += pcmView.getInt16((i * channels + c) * 2, true);
      }
      mono[i] = Math.round(acc / channels);
    }
  }
  if (sourceRate === targetSampleRateHz || sourceRate <= 0 || targetSampleRateHz <= 0) {
    return mono.buffer;
  }

  const outFrames = Math.max(1, Math.round((totalFrames * targetSampleRateHz) / sourceRate));
  const out = new Int16Array(outFrames);
  const ratio = sourceRate / targetSampleRateHz;
  for (let j = 0; j < outFrames; j += 1) {
    const srcPos = j * ratio;
    const idx0 = Math.min(totalFrames - 1, Math.floor(srcPos));
    const idx1 = Math.min(totalFrames - 1, idx0 + 1);
    const frac = srcPos - idx0;
    out[j] = Math.round(mono[idx0]! * (1 - frac) + mono[idx1]! * frac);
  }
  return out.buffer;
}

/** Entfernt `<think>...</think>` sowie präfixlose `...reasoning...</think>`-Blöcke (Qwen3). */
export function stripModelThinking(raw: string): string {
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '');
  if (cleaned.includes('</think>')) {
    cleaned = cleaned.split('</think>').pop() ?? '';
  }
  return cleaned.trim();
}

function hasForbiddenProtoKey(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false;
  if (Array.isArray(value)) return value.some(hasForbiddenProtoKey);
  for (const key of Object.getOwnPropertyNames(value)) {
    if (FORBIDDEN_PROTO_KEYS.has(key)) return true;
    if (hasForbiddenProtoKey((value as Record<string, unknown>)[key])) return true;
  }
  return false;
}

function stripReservedKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (RESERVED_PAYLOAD_KEYS.includes(key) || FORBIDDEN_PROTO_KEYS.has(key)) continue;
    out[key] = obj[key];
  }
  return { ...out };
}

interface CompositeSessionState {
  readonly tenantId: string;
  readonly botId: string;
  readonly sessionId: string;
  readonly correlationId: string;
  readonly model: string;
  readonly voice: string | undefined;
  readonly language: string;
  readonly inputAudio: AudioFormat;
  readonly outputAudio: AudioFormat;
  readonly tools: readonly VoiceToolDefinition[];
  readonly offeredTools: ReadonlySet<string>;
  readonly onEvent: (event: VoiceProviderEvent) => void;
  readonly messages: CompositeChatMessage[];
  readonly pendingCalls: Map<string, string>;
  readonly seenCalls: Set<string>;
  audioChunks: Uint8Array[];
  bufferedBytes: number;
  status: VoiceProviderSessionStatus;
  turnInFlight: boolean;
}

export class CompositeVoiceProvider implements VoiceProvider {
  readonly id: VoiceProviderId;
  private readonly stt: SttStageAdapter;
  private readonly llm: LlmStageAdapter;
  private readonly tts: TtsStageAdapter;
  private readonly approveExternalModel: ExternalModelApprovalCheck;
  private readonly speakDisclosure: boolean;
  private readonly autoCommitBytes: number;
  private readonly maxUtteranceBytes: number;
  private readonly allowedTools: ReadonlySet<string>;
  private readonly sessions = new Map<string, CompositeSessionState>();

  constructor(options: CompositeVoiceProviderOptions) {
    if (!options?.stt || !options?.llm || !options?.tts) {
      throw new Error('composite-voice: stt, llm und tts Adapter sind Pflicht.');
    }
    this.id = options.id ?? 'custom';
    this.stt = options.stt;
    this.llm = options.llm;
    this.tts = options.tts;
    this.approveExternalModel = options.approveExternalModel ?? (() => false);
    this.speakDisclosure = options.speakDisclosure ?? true;
    this.autoCommitBytes = options.autoCommitBytes ?? 0;
    this.maxUtteranceBytes = options.maxUtteranceBytes ?? DEFAULT_MAX_UTTERANCE_BYTES;
    this.allowedTools = new Set(options.allowedTools ?? VOICE_AGENT_TOOLS);
  }

  async createSession(
    config: VoiceSessionConfig,
    onEvent: (event: VoiceProviderEvent) => void,
  ): Promise<VoiceProviderSession> {
    if (config.provider !== this.id) {
      throw new Error(`composite-voice: erwarteter Provider "${this.id}", erhalten "${config.provider}".`);
    }
    if (!config.tenantId?.trim() || !config.botId?.trim() || !config.sessionId?.trim()) {
      throw new Error('composite-voice: tenantId, botId und sessionId sind Pflicht.');
    }
    if (!config.disclosureText?.trim()) {
      throw new Error('composite-voice: disclosureText fehlt (Art. 50 EU AI Act).');
    }
    if (this.sessions.has(config.sessionId)) {
      throw new Error('composite-voice: Session existiert bereits.');
    }

    assertSupportedPcmFormat('input', config.inputAudio);
    assertSupportedPcmFormat('output', config.outputAudio);

    for (const tool of config.tools ?? []) {
      if (!isContractToolName(tool.name) || !this.allowedTools.has(tool.name)) {
        throw new Error(`composite-voice: Tool "${String(tool.name)}" ist nicht im freigegebenen Katalog.`);
      }
    }

    // Vorab-Prüfung aller konfigurierten Stufen auf externe Modellfreigabe (fail-closed)
    await this.assertStageApproved('stt', this.stt, config);
    await this.assertStageApproved('llm', this.llm, config);
    await this.assertStageApproved('tts', this.tts, config);

    const providerSessionRef = `local_${randomUUID()}`;
    const state: CompositeSessionState = {
      tenantId: config.tenantId.trim(),
      botId: config.botId.trim(),
      sessionId: config.sessionId.trim(),
      correlationId: config.correlationId?.trim() || randomUUID(),
      model: config.model.trim(),
      voice: config.voice,
      language: config.language?.trim() || 'de-DE',
      inputAudio: config.inputAudio,
      outputAudio: config.outputAudio,
      tools: [...(config.tools ?? [])],
      offeredTools: new Set((config.tools ?? []).map((t) => t.name)),
      onEvent,
      messages: [
        {
          role: 'system',
          content: config.instructions.trim(),
        },
      ],
      pendingCalls: new Map(),
      seenCalls: new Set(),
      audioChunks: [],
      bufferedBytes: 0,
      status: 'open',
      turnInFlight: false,
    };

    this.sessions.set(state.sessionId, state);
    onEvent({
      type: 'session.opened',
      sessionId: state.sessionId,
      providerSessionRef,
    });

    if (this.speakDisclosure) {
      const disclosure = config.disclosureText.trim();
      try {
        await this.speakAssistantText(state, disclosure);
      } catch {
        this.sessions.delete(state.sessionId);
        state.status = 'failed';
        throw new Error('composite-voice: disclosure_tts_failed');
      }
    }

    return {
      sessionId: state.sessionId,
      provider: this.id,
      model: state.model,
      providerSessionRef,
      status: 'open',
    };
  }

  async sendAudio(sessionId: string, audio: ArrayBuffer): Promise<void> {
    const state = this.requireOpenSession(sessionId);
    if (audio.byteLength === 0) return;
    if (state.bufferedBytes + audio.byteLength > this.maxUtteranceBytes) {
      state.audioChunks = [];
      state.bufferedBytes = 0;
      state.onEvent({
        type: 'error',
        sessionId: state.sessionId,
        code: 'audio_buffer_overflow',
        retryable: true,
      });
      throw new Error('composite-voice: audio_buffer_overflow');
    }

    state.audioChunks.push(new Uint8Array(audio.slice(0)));
    state.bufferedBytes += audio.byteLength;

    if (this.autoCommitBytes > 0 && state.bufferedBytes >= this.autoCommitBytes && !state.turnInFlight) {
      await this.commitAudio(sessionId);
    }
  }

  /** Schließt den aktuellen Nutzer-Audio-Turn ab: Faster-Whisper STT → Ollama/Qwen → Piper TTS / Tool-Vorschlag. */
  async commitAudio(sessionId: string): Promise<void> {
    const state = this.requireOpenSession(sessionId);
    if (state.bufferedBytes === 0 || state.turnInFlight) return;

    const merged = new Uint8Array(state.bufferedBytes);
    let offset = 0;
    for (const chunk of state.audioChunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    state.audioChunks = [];
    state.bufferedBytes = 0;
    state.turnInFlight = true;

    try {
      await this.assertStageApprovedForState('stt', this.stt, state);
      const normalizedIn = normalizeInputToPcm16(merged.buffer, state.inputAudio);
      const sttRes = await this.stt.transcribe({
        audio: normalizedIn.pcm16,
        format: normalizedIn.pcmFormat,
        language: state.language,
      });
      if (state.status !== 'open') return;

      const transcript = (sttRes.text ?? '').trim();
      if (!transcript) return;

      state.onEvent({
        type: 'transcript.user',
        sessionId: state.sessionId,
        text: transcript,
        final: true,
      });
      state.messages.push({ role: 'user', content: transcript });

      await this.runLlmStep(state);
    } catch (err) {
      if (state.status === 'open') {
        const code =
          err instanceof Error && err.message.startsWith('external_model_not_approved.')
            ? err.message
            : 'composite_turn_failed';
        state.onEvent({
          type: 'error',
          sessionId: state.sessionId,
          code,
          retryable: false,
        });
      }
      throw err;
    } finally {
      state.turnInFlight = false;
    }
  }

  async submitToolResult(sessionId: string, result: VoiceToolResult): Promise<void> {
    const state = this.requireOpenSession(sessionId);
    const callId = typeof result?.callId === 'string' ? result.callId.trim() : '';
    if (!callId || !state.pendingCalls.has(callId)) {
      throw new Error('composite-voice: unbekannte oder bereits abgeschlossene callId.');
    }
    if (result.verified === true && result.outcome !== 'executed') {
      throw new Error('composite-voice: verified=true ist nur bei outcome="executed" zulässig.');
    }
    if (typeof result.output !== 'object' || result.output === null || Array.isArray(result.output)) {
      throw new Error('composite-voice: output muss ein Objekt sein.');
    }

    state.pendingCalls.delete(callId);
    state.messages.push({
      role: 'tool',
      toolCallId: callId,
      content: JSON.stringify({
        outcome: result.outcome,
        verified: result.verified,
        output: result.output,
      }),
    });

    // Erst wenn alle parallelen Tool-Calls einer Runde beantwortet sind, formuliert das LLM die Antwort
    if (state.pendingCalls.size === 0 && state.status === 'open') {
      await this.runLlmStep(state);
    }
  }

  async closeSession(sessionId: string): Promise<void> {
    const state = this.sessions.get(sessionId);
    if (!state || state.status === 'closed' || state.status === 'closing') return;
    state.status = 'closing';
    state.pendingCalls.clear();
    state.audioChunks = [];
    state.bufferedBytes = 0;
    this.sessions.delete(sessionId);
    state.status = 'closed';
    state.onEvent({
      type: 'session.closed',
      sessionId,
      reason: 'runtime',
    });
  }

  private requireOpenSession(sessionId: string): CompositeSessionState {
    const state = this.sessions.get(sessionId);
    if (!state || state.status !== 'open') {
      throw new Error('composite-voice: Session ist nicht offen.');
    }
    return state;
  }

  private async assertStageApproved(
    stageName: CompositeStageName,
    adapter: { providerName: string; isExternal: boolean; endpointUrl?: string },
    config: Pick<VoiceSessionConfig, 'tenantId' | 'botId' | 'sessionId' | 'correlationId' | 'model'>,
  ): Promise<void> {
    if (!isStageExternal(adapter)) return;
    let approved = false;
    try {
      approved = await this.approveExternalModel({
        tenantId: config.tenantId,
        botId: config.botId,
        sessionId: config.sessionId,
        correlationId: config.correlationId,
        stage: stageName,
        providerName: adapter.providerName,
        endpointUrl: adapter.endpointUrl ?? null,
        model: config.model,
      });
    } catch {
      approved = false;
    }
    if (approved !== true) {
      throw new Error(`external_model_not_approved.${stageName}`);
    }
  }

  private async assertStageApprovedForState(
    stageName: CompositeStageName,
    adapter: { providerName: string; isExternal: boolean; endpointUrl?: string },
    state: CompositeSessionState,
  ): Promise<void> {
    await this.assertStageApproved(stageName, adapter, {
      tenantId: state.tenantId,
      botId: state.botId,
      sessionId: state.sessionId,
      correlationId: state.correlationId,
      model: state.model,
    });
  }

  private async runLlmStep(state: CompositeSessionState): Promise<void> {
    await this.assertStageApprovedForState('llm', this.llm, state);
    const completion = await this.llm.complete({
      model: state.model,
      messages: state.messages,
      tools: state.tools,
    });
    if (state.status !== 'open') return;

    const rawCalls = completion.toolCalls ?? [];
    if (rawCalls.length > 0) {
      const acceptedCalls: Array<{ id: string; name: string; arguments: Record<string, unknown> }> = [];
      for (const rawCall of rawCalls) {
        const validated = this.validateToolCall(state, rawCall);
        if (!validated.ok) {
          state.onEvent({
            type: 'error',
            sessionId: state.sessionId,
            code: `tool_call_rejected.${validated.reason}`,
            retryable: false,
          });
          continue;
        }
        state.seenCalls.add(validated.callId);
        state.pendingCalls.set(validated.callId, validated.name);
        acceptedCalls.push({
          id: validated.callId,
          name: validated.name,
          arguments: validated.args,
        });
      }

      if (acceptedCalls.length > 0) {
        state.messages.push({
          role: 'assistant',
          content: '',
          toolCalls: acceptedCalls,
        });
        for (const call of acceptedCalls) {
          if (state.status !== 'open') return;
          state.onEvent({
            type: 'tool.call',
            sessionId: state.sessionId,
            call: {
              callId: call.id,
              name: call.name,
              arguments: call.arguments,
            },
          });
        }
        return;
      }
    }

    const cleanReply = stripModelThinking(completion.text ?? '');
    if (!cleanReply) return;

    state.messages.push({ role: 'assistant', content: cleanReply });
    await this.speakAssistantText(state, cleanReply);
  }

  private validateToolCall(
    state: CompositeSessionState,
    call: ProviderToolCall,
  ):
    | { ok: true; callId: string; name: string; args: Record<string, unknown> }
    | { ok: false; reason: ToolCallRejection | 'duplicate_call_id' } {
    const callId = typeof call?.callId === 'string' ? call.callId.trim() : '';
    if (!callId) return { ok: false, reason: 'missing_call_id' };
    if (state.seenCalls.has(callId)) return { ok: false, reason: 'duplicate_call_id' };
    if (!isContractToolName(call.name) || !this.allowedTools.has(call.name)) {
      return { ok: false, reason: 'unknown_tool' };
    }
    if (!state.offeredTools.has(call.name)) {
      return { ok: false, reason: 'tool_not_offered' };
    }

    let parsed: unknown = call.arguments ?? {};
    if (typeof parsed === 'string') {
      try {
        parsed = parsed.trim() === '' ? {} : JSON.parse(parsed);
      } catch {
        return { ok: false, reason: 'invalid_arguments' };
      }
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, reason: 'invalid_arguments' };
    }
    if (hasForbiddenProtoKey(parsed)) {
      return { ok: false, reason: 'invalid_arguments' };
    }

    return {
      ok: true,
      callId,
      name: call.name,
      args: stripReservedKeys(parsed as Record<string, unknown>),
    };
  }

  private async speakAssistantText(state: CompositeSessionState, text: string): Promise<void> {
    await this.assertStageApprovedForState('tts', this.tts, state);
    const ttsRes = await this.tts.synthesize({
      text,
      voice: state.voice,
      language: state.language,
      format: state.outputAudio,
    });
    if (state.status !== 'open') return;

    state.onEvent({
      type: 'transcript.assistant',
      sessionId: state.sessionId,
      text,
      final: true,
    });
    const pcmAudio = decodeWavOrPcm16ToRate(ttsRes.audio, state.outputAudio.sampleRateHz);
    const outAudio = encodePcm16ToOutputAudio(pcmAudio, state.outputAudio);
    if (outAudio.byteLength > 0) {
      state.onEvent({
        type: 'audio.output',
        sessionId: state.sessionId,
        audio: outAudio,
      });
    }
  }
}

// ─── Vorgefertigte RealSync-Local HTTP-Adapter (Faster-Whisper, Ollama, Piper) ──

export interface HttpAdapterCommonOptions {
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

/**
 * Verhindert automatische HTTP-Weiterleitungen (301/302/307/308), damit lokale
 * Voice-Adapter Sprachdaten oder Gesprächsinhalte niemals an ungeprüfte externe
 * Redirect-Ziele weiterleiten.
 */
async function fetchWithoutRedirect(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  stageLabel: string,
): Promise<Response> {
  const resp = await fetchFn(url, { ...init, redirect: 'manual' });
  if (resp.redirected || (resp.status >= 300 && resp.status < 400)) {
    throw new Error(`${stageLabel}: redirect_blocked (${resp.status})`);
  }
  return resp;
}

/** Lokaler Faster-Whisper STT-Adapter (kompatibel mit J.A.R.V.I.S. /api/voice/transcribe). */
export function createFasterWhisperHttpSttAdapter(options: HttpAdapterCommonOptions): SttStageAdapter {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const endpointUrl = `${baseUrl}/api/voice/transcribe`;

  return {
    providerName: 'faster-whisper',
    isExternal: !isLocalEndpointUrl(endpointUrl),
    endpointUrl,
    async transcribe({ audio, format }) {
      const wav = encodePcm16ToWav(audio, format.sampleRateHz);
      const resp = await fetchWithoutRedirect(
        fetchFn,
        endpointUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'audio/wav' },
          body: wav,
        },
        'faster-whisper',
      );
      if (!resp.ok) {
        throw new Error(`faster-whisper: HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as { text?: string };
      return { text: typeof data?.text === 'string' ? data.text : '' };
    },
  };
}

/** Lokaler Ollama Chat- & Tool-Proposal-Adapter (Qwen3 4B Instruct / Qwen3 0.6B / Gemma3). */
export function createOllamaChatLlmAdapter(
  options: HttpAdapterCommonOptions & { fastNoThink?: boolean },
): LlmStageAdapter {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const endpointUrl = `${baseUrl}/api/chat`;
  const fastNoThink = options.fastNoThink ?? true;

  return {
    providerName: 'ollama',
    isExternal: !isLocalEndpointUrl(endpointUrl),
    endpointUrl,
    async complete({ model, messages, tools }) {
      const ollamaTools = tools.map((t) => ({
        type: 'function',
        function: {
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        },
      }));

      const wireMessages = messages.map((m, idx) => {
        const isLast = idx === messages.length - 1;
        let content = m.content;
        if (
          isLast &&
          m.role === 'user' &&
          fastNoThink &&
          model.toLowerCase().includes('qwen3') &&
          !model.toLowerCase().includes('instruct') &&
          !content.includes('/no_think')
        ) {
          content = `${content} /no_think`;
        }
        return {
          role: m.role,
          content,
          ...(m.toolCalls
            ? {
                tool_calls: m.toolCalls.map((tc) => ({
                  id: tc.id,
                  function: { name: tc.name, arguments: tc.arguments },
                })),
              }
            : {}),
        };
      });

      const resp = await fetchWithoutRedirect(
        fetchFn,
        endpointUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages: wireMessages,
            ...(ollamaTools.length > 0 ? { tools: ollamaTools } : {}),
            stream: false,
            options: { temperature: 0.25 },
          }),
        },
        'ollama',
      );
      if (!resp.ok) {
        throw new Error(`ollama: HTTP ${resp.status}`);
      }

      const payload = (await resp.json()) as {
        message?: {
          content?: string;
          tool_calls?: Array<{
            id?: string;
            function?: { name?: string; arguments?: unknown };
          }>;
        };
      };
      const msg = payload?.message ?? {};
      const toolCalls: ProviderToolCall[] = (msg.tool_calls ?? []).map((tc, i) => ({
        callId: typeof tc.id === 'string' && tc.id.trim() !== '' ? tc.id : `ollama_call_${randomUUID().slice(0, 8)}_${i}`,
        name: typeof tc.function?.name === 'string' ? tc.function.name : '',
        arguments: tc.function?.arguments ?? {},
      }));

      return {
        text: stripModelThinking(typeof msg.content === 'string' ? msg.content : ''),
        toolCalls,
      };
    },
  };
}

/** Lokaler Piper ONNX TTS-Adapter (kompatibel mit RealSync Studio & J.A.R.V.I.S. /api/voice/speak). */
export function createPiperHttpTtsAdapter(
  options: HttpAdapterCommonOptions & { endpointPath?: string },
): TtsStageAdapter {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  const endpointPath = options.endpointPath ?? '/api/voice/speak';
  const endpointUrl = `${baseUrl}${endpointPath}`;

  return {
    providerName: 'piper-onnx',
    isExternal: !isLocalEndpointUrl(endpointUrl),
    endpointUrl,
    async synthesize({ text, voice }) {
      const resp = await fetchWithoutRedirect(
        fetchFn,
        endpointUrl,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text,
            voice_id: voice || 'dominik-studio-hd',
          }),
        },
        'piper-onnx',
      );
      if (!resp.ok) {
        throw new Error(`piper-onnx: HTTP ${resp.status}`);
      }

      const ct = (resp.headers.get('content-type') ?? '').toLowerCase();
      if (ct.includes('audio/')) {
        return { audio: await resp.arrayBuffer() };
      }

      const meta = (await resp.json()) as { audio_url?: string; audio_base64?: string };
      if (typeof meta.audio_base64 === 'string' && meta.audio_base64.length > 0) {
        const buf = Buffer.from(meta.audio_base64, 'base64');
        return { audio: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
      }
      if (typeof meta.audio_url === 'string' && meta.audio_url.length > 0) {
        const resolvedUrl = meta.audio_url.startsWith('http')
          ? meta.audio_url
          : `${baseUrl}${meta.audio_url.startsWith('/') ? '' : '/'}${meta.audio_url}`;
        if (!isLocalEndpointUrl(resolvedUrl) && isLocalEndpointUrl(endpointUrl)) {
          throw new Error('piper-onnx: externe Audio-Weiterleitung im Lokal-Modus verweigert.');
        }
        const wavResp = await fetchWithoutRedirect(fetchFn, resolvedUrl, { method: 'GET' }, 'piper-onnx');
        if (!wavResp.ok) {
          throw new Error(`piper-onnx: Audio-Abruf HTTP ${wavResp.status}`);
        }
        return { audio: await wavResp.arrayBuffer() };
      }
      throw new Error('piper-onnx: keine Audiodaten in der Antwort.');
    },
  };
}

/** Standard-Auto-Commit für Streaming-Puffer (ca. 2 s PCM16 @ 16 kHz), verhindert unbegrenztes Puffern ohne explizites commitAudio(). */
export const DEFAULT_LOCAL_AUTO_COMMIT_BYTES = 64_000;

/**
 * Erzeugt einen vorkonfigurierten lokalen `CompositeVoiceProvider` aus Umgebungsvariablen
 * (`OLLAMA_URL`, `JARVIS_LOCAL_VOICE_URL`, optional `VOICE_LOCAL_AUTO_COMMIT_BYTES`),
 * sofern ein lokaler Voice-Endpunkt für Faster-Whisper & Piper ONNX konfiguriert ist.
 */
export function createLocalCompositeProviderFromEnv(
  env: NodeJS.Dict<string | undefined> = process.env,
  overrides: Partial<Pick<CompositeVoiceProviderOptions, 'approveExternalModel' | 'autoCommitBytes' | 'speakDisclosure'>> = {},
): CompositeVoiceProvider | null {
  const localVoiceUrl = env.JARVIS_LOCAL_VOICE_URL?.trim() || env.REALSYNC_LOCAL_VOICE_URL?.trim();
  if (!localVoiceUrl) return null;
  const ollamaUrl = env.OLLAMA_URL?.trim() || 'http://127.0.0.1:11434';
  const rawCommitBytes = env.VOICE_LOCAL_AUTO_COMMIT_BYTES?.trim();
  const parsedCommitBytes = rawCommitBytes ? Number.parseInt(rawCommitBytes, 10) : Number.NaN;
  const envAutoCommitBytes =
    Number.isFinite(parsedCommitBytes) && parsedCommitBytes >= 0
      ? parsedCommitBytes
      : DEFAULT_LOCAL_AUTO_COMMIT_BYTES;

  return new CompositeVoiceProvider({
    id: 'custom',
    stt: createFasterWhisperHttpSttAdapter({ baseUrl: localVoiceUrl }),
    llm: createOllamaChatLlmAdapter({ baseUrl: ollamaUrl }),
    tts: createPiperHttpTtsAdapter({ baseUrl: localVoiceUrl }),
    autoCommitBytes: envAutoCommitBytes,
    ...overrides,
  });
}
