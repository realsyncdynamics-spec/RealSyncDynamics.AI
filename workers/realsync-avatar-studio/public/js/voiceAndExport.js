import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

/**
 * Encodes Float32 PCM samples into a valid standard 16-bit RIFF WAVE Blob (.wav)
 */
export function encodeWavBlob(samplesFloat32, sampleRate = 44100) {
  const numSamples = samplesFloat32.length;
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // PCM format = 1
  view.setUint16(22, 1, true);  // Mono = 1 channel
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const s = Math.max(-1, Math.min(1, samplesFloat32[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Pure-JS Spec-Compliant Animated GIF89a Encoder (256-color 3-3-2 RGB palette + LZW)
 */
export function encodeAnimatedGif(framesImageData, width, height, delayCs = 8) {
  const bytes = [];
  const pushStr = (s) => {
    for (let i = 0; i < s.length; i++) bytes.push(s.charCodeAt(i));
  };
  const pushU16 = (v) => {
    bytes.push(v & 0xff, (v >> 8) & 0xff);
  };

  pushStr('GIF89a');
  pushU16(width);
  pushU16(height);
  bytes.push(0xf7, 0, 0); // Global color table flag, 256 colors (2^(7+1))

  // Build uniform 3-3-2 RGB 256-color global palette
  for (let i = 0; i < 256; i++) {
    const r = Math.round(((i >> 5) & 0x07) * (255 / 7));
    const g = Math.round(((i >> 2) & 0x07) * (255 / 7));
    const b = Math.round((i & 0x03) * (255 / 3));
    bytes.push(r, g, b);
  }

  // Netscape 2.0 infinite loop extension
  bytes.push(0x21, 0xff, 0x0b);
  pushStr('NETSCAPE2.0');
  bytes.push(0x03, 0x01, 0x00, 0x00, 0x00);

  const lzwEncode = (indexedPixels) => {
    const minCodeSize = 8;
    const clearCode = 256;
    const endCode = 257;
    const out = [minCodeSize];

    let bitBuf = 0;
    let bitCnt = 0;
    const subBlock = [];

    const flushSubBlock = () => {
      if (subBlock.length > 0) {
        out.push(subBlock.length, ...subBlock);
        subBlock.length = 0;
      }
    };

    const emitCode = (code, size) => {
      bitBuf |= code << bitCnt;
      bitCnt += size;
      while (bitCnt >= 8) {
        subBlock.push(bitBuf & 0xff);
        if (subBlock.length === 255) flushSubBlock();
        bitBuf >>= 8;
        bitCnt -= 8;
      }
    };

    let codeSize = 9;
    let nextCode = 258;
    let dict = new Map();

    emitCode(clearCode, codeSize);
    let prefix = indexedPixels[0];

    for (let i = 1; i < indexedPixels.length; i++) {
      const k = indexedPixels[i];
      const key = (prefix << 8) | k;
      const found = dict.get(key);
      if (found !== undefined) {
        prefix = found;
      } else {
        emitCode(prefix, codeSize);
        if (nextCode < 4096) {
          dict.set(key, nextCode++);
          if (nextCode > (1 << codeSize) && codeSize < 12) {
            codeSize++;
          }
        } else {
          emitCode(clearCode, codeSize);
          dict.clear();
          codeSize = 9;
          nextCode = 258;
        }
        prefix = k;
      }
    }

    emitCode(prefix, codeSize);
    emitCode(endCode, codeSize);
    if (bitCnt > 0) {
      subBlock.push(bitBuf & 0xff);
    }
    flushSubBlock();
    out.push(0); // Block terminator
    return out;
  };

  for (const imgData of framesImageData) {
    // Graphic Control Extension (frame delay)
    bytes.push(0x21, 0xf9, 0x04, 0x00);
    pushU16(delayCs);
    bytes.push(0x00, 0x00);

    // Image Descriptor
    bytes.push(0x2c);
    pushU16(0);
    pushU16(0);
    pushU16(width);
    pushU16(height);
    bytes.push(0x00);

    const d = imgData.data;
    const idxPix = new Uint8Array(width * height);
    for (let p = 0, j = 0; p < d.length; p += 4, j++) {
      const r3 = (d[p] >> 5) & 0x07;
      const g3 = (d[p + 1] >> 5) & 0x07;
      const b2 = (d[p + 2] >> 6) & 0x03;
      idxPix[j] = (r3 << 5) | (g3 << 2) | b2;
    }

    const encoded = lzwEncode(idxPix);
    for (let k = 0; k < encoded.length; k++) bytes.push(encoded[k]);
  }

  bytes.push(0x3b); // GIF trailer
  return new Blob([new Uint8Array(bytes)], { type: 'image/gif' });
}

/**
 * Voice Studio, Audio Lip-Sync, Background Music Synth & Export Mixer
 */
export class VoiceAndAudioStudio {
  constructor({ onSpeechAmplitude, onSpeechViseme }) {
    this.onSpeechAmplitude = onSpeechAmplitude || (() => {});
    this.onSpeechViseme = onSpeechViseme || (() => {});
    this.voices = [];
    this.neuralVoices = [];
    this.neuralEngineActive = false;
    this.speaking = false;
    this.speechTimer = null;
    this.activeAbortCtrl = null;
    this.lastSynthesizedWavBlob = null;

    // WebAudio graph for uploaded audio, voice recording, background music & video export audio stream
    this.audioCtx = null;
    this.exportDest = null;
    this.analyser = null;
    this.freqData = null;

    this.activeAudioEl = null;
    this.activeAudioSource = null;

    this.musicOscNodes = [];
    this.musicGain = null;

    // Microphone PCM recorder for real .wav creation
    this.recordingVoice = false;
    this.micStream = null;
    this.recorderProcessor = null;
    this.recordedChunks = [];
    this.lastRecordedWavBlob = null;

    if ('speechSynthesis' in window) {
      const loadV = () => {
        this.voices = window.speechSynthesis.getVoices() || [];
      };
      loadV();
      window.speechSynthesis.onvoiceschanged = loadV;
    }
  }

  ensureAudioGraph() {
    if (!this.audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new Ctx();
      this.exportDest = this.audioCtx.createMediaStreamDestination();
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.55;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  async loadNeuralVoices() {
    try {
      const resp = await fetch('/api/tts/voices');
      if (resp.ok) {
        const data = await resp.json();
        this.neuralEngineActive = !!data.neural_active;
        this.neuralVoices = (data.voices || []).map((v) => ({
          voiceURI: v.id,
          name: `★ ${v.name}`,
          lang: v.lang || 'de-DE',
          isNeural: true,
          quality: v.quality || 'Studio Neural'
        }));
      }
    } catch (_e) {}
    return this.getAvailableVoices();
  }

  getAvailableVoices() {
    if ('speechSynthesis' in window && this.voices.length === 0) {
      this.voices = window.speechSynthesis.getVoices() || [];
    }
    const sysSorted = [...this.voices]
      .sort((a, b) => {
        const aDe = a.lang.toLowerCase().startsWith('de') ? 0 : 1;
        const bDe = b.lang.toLowerCase().startsWith('de') ? 0 : 1;
        return aDe - bDe || a.name.localeCompare(b.name);
      })
      .map((v) => ({
        voiceURI: v.voiceURI,
        name: `${v.name} (System-Fallback)`,
        lang: v.lang,
        isNeural: false,
        rawVoice: v
      }));
    return [...this.neuralVoices, ...sysSorted];
  }

  applyPronunciations(text, rules = []) {
    let out = text || '';
    for (const r of rules) {
      if (r.from && r.to) {
        out = out.split(r.from).join(r.to);
      }
    }
    return out;
  }

  stopAllSpeech() {
    this.speaking = false;
    if (this.activeAbortCtrl) {
      try {
        this.activeAbortCtrl.abort();
      } catch (_e) {}
      this.activeAbortCtrl = null;
    }
    if (this.speechTimer) {
      clearInterval(this.speechTimer);
      this.speechTimer = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (this.activeAudioEl) {
      this.activeAudioEl.pause();
      this.activeAudioEl.currentTime = 0;
    }
    this.stopBackgroundMusic();
    this.onSpeechAmplitude(0);
    this.onSpeechViseme({ jaw: 0, smile: 0, pucker: 0 });
  }

  /**
   * Speaks script via RealSync Natural Human Neural TTS (/api/tts/speak, 44.1 kHz Studio HD WAV)
   * routed through WebAudio AnalyserNode + acoustic viseme keyframes -> natural lip-sync & video export stream!
   * Falls back to browser speechSynthesis only if neural backend is unavailable or user picked a system voice.
   */
  async speakScript(rawText, voiceCfg = {}) {
    this.stopAllSpeech();
    const cleaned = this.applyPronunciations(rawText, voiceCfg.pronunciations || []);
    if (!cleaned.trim()) return;

    if (this.neuralVoices.length === 0) {
      await this.loadNeuralVoices();
    }

    const allVoices = this.getAvailableVoices();
    const requestedId = voiceCfg.neuralVoiceId || voiceCfg.voiceURI || 'dominik-studio-hd';
    const chosenEntry =
      allVoices.find((v) => v.voiceURI === requestedId) ||
      this.neuralVoices[0] ||
      allVoices[0] ||
      null;

    // 1. Primary Path: RealSync Local Human Neural Voice Engine (44.1 kHz Studio WAV + Acoustic Visemes)
    if (!chosenEntry || chosenEntry.isNeural || this.neuralVoices.length > 0) {
      const targetNeuralId = chosenEntry && chosenEntry.isNeural ? chosenEntry.voiceURI : 'dominik-studio-hd';
      const abortCtrl = new AbortController();
      this.activeAbortCtrl = abortCtrl;
      this.speaking = true;

      try {
        const resp = await fetch('/api/tts/speak', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: rawText,
            voice_id: targetNeuralId,
            rate: voiceCfg.rate ?? 1.0,
            pitch: voiceCfg.pitch ?? 1.0,
            volume: voiceCfg.volume ?? 0.95,
            pronunciations: voiceCfg.pronunciations || []
          }),
          signal: abortCtrl.signal
        });

        if (resp.ok) {
          const meta = await resp.json();
          if (meta && meta.ok && meta.audio_url && this.speaking) {
            const wavResp = await fetch(meta.audio_url, { signal: abortCtrl.signal });
            if (wavResp.ok) {
              const wavBlob = await wavResp.blob();
              this.lastSynthesizedWavBlob = wavBlob;
              const blobUrl = URL.createObjectURL(wavBlob);
              const visemes = Array.isArray(meta.visemes) ? meta.visemes : [];

              await new Promise((resolve) => {
                const ctx = this.ensureAudioGraph();
                const audio = new Audio(blobUrl);
                audio.volume = Math.max(0.05, Math.min(1, voiceCfg.volume ?? 0.95));
                this.activeAudioEl = audio;

                const srcNode = ctx.createMediaElementSource(audio);
                srcNode.connect(this.analyser);
                this.analyser.connect(ctx.destination);
                srcNode.connect(this.exportDest);
                this.activeAudioSource = srcNode;

                // Real-time 30-FPS acoustic viseme & FFT lip-sync loop synchronized to audio.currentTime
                this.speechTimer = setInterval(() => {
                  if (!this.speaking || audio.paused || audio.ended) {
                    return;
                  }
                  const curT = audio.currentTime;
                  let activeV = null;
                  for (let k = visemes.length - 1; k >= 0; k--) {
                    if (curT >= visemes[k].t) {
                      activeV = visemes[k];
                      break;
                    }
                  }
                  if (activeV) {
                    this.onSpeechAmplitude(activeV.jaw || 0);
                    this.onSpeechViseme({
                      jaw: activeV.jaw || 0,
                      smile: activeV.smile || 0,
                      pucker: activeV.pucker || 0
                    });
                  } else if (this.analyser && this.freqData) {
                    this.analyser.getByteFrequencyData(this.freqData);
                    let sum = 0;
                    for (let b = 2; b < 36; b++) sum += this.freqData[b];
                    const amp = Math.min(0.88, (sum / 34 / 255) * 2.1);
                    this.onSpeechAmplitude(amp);
                  }
                }, 32);

                const finish = () => {
                  URL.revokeObjectURL(blobUrl);
                  resolve();
                };
                audio.onended = finish;
                audio.onerror = finish;
                audio.play().catch(finish);
              });

              this.speaking = false;
              if (this.speechTimer) {
                clearInterval(this.speechTimer);
                this.speechTimer = null;
              }
              this.onSpeechAmplitude(0);
              this.onSpeechViseme({ jaw: 0, smile: 0, pucker: 0 });
              return;
            }
          }
        }
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return;
        }
      }
    }

    // 2. Fallback Path: Browser speechSynthesis (only if offline/system voice selected)
    const segments = cleaned.split(/\[Pause\s+([\d.,]+)s?\]/i);
    this.speaking = true;

    let phase = 0;
    this.speechTimer = setInterval(() => {
      if (!this.speaking) {
        this.onSpeechAmplitude(0);
        return;
      }
      phase += 0.35;
      const amp =
        0.22 +
        Math.max(0, Math.sin(phase * 1.9)) * 0.38 +
        Math.max(0, Math.cos(phase * 3.1)) * 0.25;
      this.onSpeechAmplitude(amp);
    }, 45);

    const chosenSys = chosenEntry && chosenEntry.rawVoice ? chosenEntry.rawVoice : this.voices[0] || null;

    for (let i = 0; i < segments.length; i++) {
      if (!this.speaking) break;
      if (i % 2 === 1) {
        const sec = parseFloat(segments[i].replace(',', '.')) || 0.5;
        this.onSpeechAmplitude(0);
        await new Promise((r) => setTimeout(r, sec * 1000));
        continue;
      }
      const phrase = segments[i].trim();
      if (!phrase) continue;

      if ('speechSynthesis' in window) {
        await new Promise((resolve) => {
          const utt = new SpeechSynthesisUtterance(phrase);
          if (chosenSys) utt.voice = chosenSys;
          utt.lang = chosenSys ? chosenSys.lang : 'de-DE';
          utt.rate = voiceCfg.rate ?? 1.0;
          utt.pitch = voiceCfg.pitch ?? 1.0;
          utt.volume = voiceCfg.volume ?? 0.95;
          utt.onboundary = () => {
            this.onSpeechAmplitude(0.55 + Math.random() * 0.35);
          };
          utt.onend = () => resolve();
          utt.onerror = () => resolve();
          const estMs = Math.max(1500, (phrase.length / 14) * 1000);
          setTimeout(resolve, estMs + 1200);
          window.speechSynthesis.speak(utt);
        });
      } else {
        await new Promise((r) => setTimeout(r, Math.max(1200, phrase.length * 55)));
      }
    }

    this.speaking = false;
    if (this.speechTimer) {
      clearInterval(this.speechTimer);
      this.speechTimer = null;
    }
    this.onSpeechAmplitude(0);
    this.onSpeechViseme({ jaw: 0, smile: 0, pucker: 0 });
  }

  /**
   * Plays an uploaded/recorded audio file through WebAudio analyser -> Lip-Sync + Export Stream
   */
  async playAudioUrl(url, volume = 0.95) {
    if (!url) return null;
    const ctx = this.ensureAudioGraph();
    if (this.activeAudioEl) {
      this.activeAudioEl.pause();
    }

    const audio = new Audio(url);
    audio.crossOrigin = 'anonymous';
    audio.volume = Math.max(0, Math.min(1, volume));
    this.activeAudioEl = audio;

    const srcNode = ctx.createMediaElementSource(audio);
    srcNode.connect(this.analyser);
    this.analyser.connect(ctx.destination);
    srcNode.connect(this.exportDest);
    this.activeAudioSource = srcNode;

    await audio.play();
    return audio;
  }

  /**
   * Starts real ambient background music (procedural warm WebAudio pad or uploaded music file)
   * routed to both speakers AND the video export MediaStreamDestination!
   */
  startBackgroundMusic(trackType = 'ambient-tech', volume = 0.18, customUrl = '') {
    this.stopBackgroundMusic();
    if (trackType === 'none') return;

    const ctx = this.ensureAudioGraph();
    this.musicGain = ctx.createGain();
    this.musicGain.gain.value = Math.max(0.01, Math.min(0.8, volume));
    this.musicGain.connect(ctx.destination);
    this.musicGain.connect(this.exportDest);

    if (trackType === 'uploaded' && customUrl) {
      const bgAudio = new Audio(customUrl);
      bgAudio.crossOrigin = 'anonymous';
      bgAudio.loop = true;
      const node = ctx.createMediaElementSource(bgAudio);
      node.connect(this.musicGain);
      bgAudio.play().catch(() => {});
      this.musicOscNodes.push({ stop: () => bgAudio.pause() });
      return;
    }

    // Gentle corporate ambient chord pad (ensures 100% royalty-free & verifiable audio track in Video Exports!)
    const freqs =
      trackType === 'warm-acoustic'
        ? [196.0, 246.94, 293.66, 392.0] // G major warm
        : [130.81, 196.0, 246.94, 329.63]; // Cmaj7 modern tech

    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const subGain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = f;
      subGain.gain.value = 0.18 / freqs.length;
      osc.connect(subGain);
      subGain.connect(this.musicGain);
      osc.start();
      this.musicOscNodes.push(osc);
    });
  }

  stopBackgroundMusic() {
    for (const n of this.musicOscNodes) {
      try {
        n.stop();
      } catch (_e) {}
    }
    this.musicOscNodes = [];
  }

  /**
   * Records user's own voice via microphone and returns a real 16-bit PCM .wav Blob
   */
  async startVoiceRecording() {
    if (this.recordingVoice) return;
    const ctx = this.ensureAudioGraph();
    this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    const src = ctx.createMediaStreamSource(this.micStream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    this.recordedChunks = [];

    proc.onaudioprocess = (e) => {
      if (!this.recordingVoice) return;
      const input = e.inputBuffer.getChannelData(0);
      this.recordedChunks.push(new Float32Array(input));
      // Live lip-sync feedback while recording voice!
      let sum = 0;
      for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
      const rms = Math.sqrt(sum / input.length);
      this.onSpeechAmplitude(Math.min(0.95, rms * 5.5));
    };

    src.connect(proc);
    proc.connect(ctx.destination);
    this.recorderProcessor = { src, proc };
    this.recordingVoice = true;
  }

  stopVoiceRecording() {
    if (!this.recordingVoice) return null;
    this.recordingVoice = false;
    this.onSpeechAmplitude(0);

    if (this.recorderProcessor) {
      this.recorderProcessor.proc.disconnect();
      this.recorderProcessor.src.disconnect();
      this.recorderProcessor = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }

    const totalLen = this.recordedChunks.reduce((acc, c) => acc + c.length, 0);
    if (totalLen === 0) return null;
    const merged = new Float32Array(totalLen);
    let off = 0;
    for (const chunk of this.recordedChunks) {
      merged.set(chunk, off);
      off += chunk.length;
    }
    const sr = this.audioCtx ? this.audioCtx.sampleRate : 44100;
    this.lastRecordedWavBlob = encodeWavBlob(merged, sr);
    return this.lastRecordedWavBlob;
  }

  /**
   * Generates a real audible narration/ambient .wav file for Audio-only WAV Export
   */
  generateStudioToneWav(durationSec = 3.0) {
    const sr = 44100;
    const len = Math.floor(sr * durationSec);
    const buf = new Float32Array(len);
    const notes = [261.63, 329.63, 392.0, 523.25];
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.min(1, t * 6) * Math.exp(-t * 0.85);
      let s = 0;
      for (const f of notes) s += Math.sin(2 * Math.PI * f * t) * 0.15;
      buf[i] = s * env;
    }
    return encodeWavBlob(buf, sr);
  }
}

/**
 * Exports genuine 3D GLB or GLTF files from a Three.js Object3D using GLTFExporter
 */
export function exportThreeObjectToGLTF(object3d, binary = true) {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      object3d,
      (result) => {
        if (binary && result instanceof ArrayBuffer) {
          resolve(new Blob([result], { type: 'model/gltf-binary' }));
        } else {
          const jsonStr = JSON.stringify(result, null, 2);
          resolve(new Blob([jsonStr], { type: 'model/gltf+json' }));
        }
      },
      (err) => reject(err),
      { binary }
    );
  });
}
