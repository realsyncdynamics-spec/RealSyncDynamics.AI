import * as THREE from 'three';
import { FilesetResolver, FaceLandmarker } from '@mediapipe/tasks-vision';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

// Key facial contour loops for sleek RealSync HUD wireframe overlay
const HUD_CONTOURS = {
  oval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109, 10],
  lipsOuter: [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185, 61],
  lipsInner: [78, 95, 88, 178, 87, 14, 317, 402, 318, 324, 308, 415, 310, 311, 312, 13, 82, 81, 80, 191, 78],
  eyeL: [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246, 33],
  eyeR: [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466, 263],
  browL: [46, 53, 52, 65, 55, 107, 66, 105, 63, 70],
  browR: [276, 283, 282, 295, 285, 336, 296, 334, 293, 300],
  nose: [168, 6, 197, 195, 5, 4, 1, 19, 94, 2]
};

const LEFT_RIGHT_PAIRS = [
  ['eyeBlinkLeft', 'eyeBlinkRight'],
  ['eyeSquintLeft', 'eyeSquintRight'],
  ['eyeWideLeft', 'eyeWideRight'],
  ['eyeLookInLeft', 'eyeLookInRight'],
  ['eyeLookOutLeft', 'eyeLookOutRight'],
  ['eyeLookUpLeft', 'eyeLookUpRight'],
  ['eyeLookDownLeft', 'eyeLookDownRight'],
  ['browDownLeft', 'browDownRight'],
  ['browOuterUpLeft', 'browOuterUpRight'],
  ['cheekSquintLeft', 'cheekSquintRight'],
  ['mouthSmileLeft', 'mouthSmileRight'],
  ['mouthFrownLeft', 'mouthFrownRight'],
  ['mouthLeft', 'mouthRight'],
  ['noseSneerLeft', 'noseSneerRight']
];

export class RealSyncMotionTracker {
  constructor({ videoEl, overlayCanvas, onStatusChange }) {
    this.videoEl = videoEl;
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas ? overlayCanvas.getContext('2d') : null;
    this.onStatusChange = onStatusChange || (() => {});

    this.visionFileset = null;
    this.faceLandmarker = null;
    this.imageLandmarker = null;

    this.webcamActive = false;
    this.webcamStream = null;
    this.mirrorMode = true;
    this.lastVideoTime = -1;
    this.faceDetected = false;

    // Microphone WebAudio Lip-Sync state
    this.micActive = false;
    this.micStream = null;
    this.audioCtx = null;
    this.analyser = null;
    this.freqData = null;

    // Mouse subtle gaze & head follow when webcam is off
    this.mouseTarget = { x: 0, y: 0 };

    // Demo animation preset ('founder-smile' | 'keynote' | 'brow-focus' | 'cool-nod' | 'neutral')
    this.demoPreset = 'founder-smile';
    this.demoPresetTimer = 0;

    // Calibration offsets (zeroes user's natural webcam angle with 1 click)
    this.calibration = { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0 };
    this.latestRawPose = { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0 };

    this.smoothing = 0.28;
    this.expressionIntensity = 1.05;
    this.hairBounce = 1.0;
    this.torsoFollow = 0.32;
    this.externalSpeechLevel = 0.0;
    this.externalAudioAnalyser = null;
    this.externalFreqData = null;
    this.userMotionParams = null;

    // Live smoothed state passed to 3D engines every frame
    this.blendshapes = {};
    this.targetBlendshapes = {};
    this.headPose = { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0, tz: 0 };
    this.targetPose = { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0, tz: 0 };

    // Blink scheduler for autonomous lifelike blinking
    this.nextBlinkAt = 2.2;
    this.blinkStartAt = -1;

    this._mat4 = new THREE.Matrix4();
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
  }

  async ensureVisionFileset() {
    if (!this.visionFileset) {
      this.onStatusChange('loading', 'MediaPipe Neural Engine wird geladen…');
      this.visionFileset = await FilesetResolver.forVisionTasks(WASM_URL);
    }
    return this.visionFileset;
  }

  async ensureVideoLandmarker() {
    if (this.faceLandmarker) return this.faceLandmarker;
    const vision = await this.ensureVisionFileset();
    try {
      this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: MODEL_URL,
          delegate: 'GPU'
        },
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
        runningMode: 'VIDEO',
        numFaces: 1
      });
    } catch (_gpuErr) {
      this.faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: MODEL_URL,
          delegate: 'CPU'
        },
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
        runningMode: 'VIDEO',
        numFaces: 1
      });
    }
    return this.faceLandmarker;
  }

  /**
   * Auto-detects 478 3D landmarks on any uploaded photo for the RealSync Clone Builder!
   */
  async detectStaticImageLandmarks(imageElement) {
    const vision = await this.ensureVisionFileset();
    if (!this.imageLandmarker) {
      this.imageLandmarker = await FaceLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: MODEL_URL,
          delegate: 'CPU'
        },
        outputFaceBlendshapes: false,
        runningMode: 'IMAGE',
        numFaces: 1
      });
    }
    const res = this.imageLandmarker.detect(imageElement);
    return res && res.faceLandmarks && res.faceLandmarks[0] ? res.faceLandmarks[0] : null;
  }

  async listVideoCameras() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    const devs = await navigator.mediaDevices.enumerateDevices();
    return devs.filter((d) => d.kind === 'videoinput');
  }

  async startWebcam(deviceId = '') {
    if (this.webcamActive) {
      this.stopWebcam();
    }
    try {
      await this.ensureVideoLandmarker();
      this.onStatusChange('loading', 'Kamera-Zugriff wird angefragt…');

      const videoConstraints = {
        width: { ideal: 640 },
        height: { ideal: 480 },
        frameRate: { ideal: 30 }
      };
      if (deviceId) {
        videoConstraints.deviceId = { exact: deviceId };
      } else {
        videoConstraints.facingMode = 'user';
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: false
      });

      this.webcamStream = stream;
      this.videoEl.srcObject = stream;
      await this.videoEl.play();

      if (this.overlayCanvas) {
        this.overlayCanvas.width = this.videoEl.videoWidth || 640;
        this.overlayCanvas.height = this.videoEl.videoHeight || 480;
      }

      this.webcamActive = true;
      this.lastVideoTime = -1;
      this.onStatusChange('live', 'LIVE WEBCAM MOCAP • 52 ARKit Blendshapes');

      // Auto-calibrate neutral head angle shortly after first detection
      setTimeout(() => {
        if (this.webcamActive && this.faceDetected) {
          this.calibrateNeutral();
        }
      }, 650);

      return true;
    } catch (err) {
      console.error('Webcam start failed:', err);
      this.webcamActive = false;
      this.onStatusChange(
        'error',
        err?.name === 'NotAllowedError'
          ? 'Kamera-Berechtigung verweigert (Demo-Modus aktiv)'
          : 'Keine Webcam erkannt (Demo-Modus aktiv)'
      );
      return false;
    }
  }

  stopWebcam() {
    this.webcamActive = false;
    this.faceDetected = false;
    if (this.webcamStream) {
      this.webcamStream.getTracks().forEach((t) => t.stop());
      this.webcamStream = null;
    }
    if (this.videoEl) {
      this.videoEl.srcObject = null;
    }
    if (this.overlayCtx && this.overlayCanvas) {
      this.overlayCtx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    }
    this.onStatusChange('demo', 'DEMO & MAUS-TRACKING • Bereit für Live-MoCap');
  }

  async toggleMicLipSync() {
    if (this.micActive) {
      this.micActive = false;
      if (this.micStream) {
        this.micStream.getTracks().forEach((t) => t.stop());
        this.micStream = null;
      }
      if (this.audioCtx) {
        this.audioCtx.close();
        this.audioCtx = null;
      }
      return false;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      this.micStream = stream;
      const AudioContextCls = window.AudioContext || window.webkitAudioContext;
      this.audioCtx = new AudioContextCls();
      const source = this.audioCtx.createMediaStreamSource(stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.55;
      source.connect(this.analyser);
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.micActive = true;
      return true;
    } catch (err) {
      console.warn('Mic access denied:', err);
      this.micActive = false;
      return false;
    }
  }

  calibrateNeutral() {
    this.calibration = { ...this.latestRawPose };
  }

  setMouseNormalized(nx, ny) {
    this.mouseTarget.x = nx;
    this.mouseTarget.y = ny;
  }

  setDemoPreset(presetName) {
    this.demoPreset = presetName;
    this.demoPresetTimer = 0;
  }

  processWebcamFrame() {
    if (!this.webcamActive || !this.faceLandmarker || !this.videoEl || this.videoEl.readyState < 2) {
      return;
    }
    const nowMs = performance.now();
    if (this.videoEl.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.videoEl.currentTime;

    const result = this.faceLandmarker.detectForVideo(this.videoEl, nowMs);

    if (!result.faceLandmarks || result.faceLandmarks.length === 0) {
      this.faceDetected = false;
      if (this.overlayCtx && this.overlayCanvas) {
        this.overlayCtx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
      }
      return;
    }

    this.faceDetected = true;
    const landmarks = result.faceLandmarks[0];
    this.drawHudWireframe(landmarks);

    // 1. Parse 52 ARKit Blendshapes
    if (result.faceBlendshapes && result.faceBlendshapes[0]) {
      const raw = {};
      const cats = result.faceBlendshapes[0].categories;
      for (let i = 0; i < cats.length; i++) {
        raw[cats[i].categoryName] = cats[i].score;
      }

      // Apply mirror-mode Left <-> Right swap so winking physical left eye winks left side on screen!
      const mapped = { ...raw };
      if (this.mirrorMode) {
        for (const [lKey, rKey] of LEFT_RIGHT_PAIRS) {
          mapped[lKey] = raw[rKey] ?? 0;
          mapped[rKey] = raw[lKey] ?? 0;
        }
      }
      this.targetBlendshapes = mapped;
    }

    // 2. Parse 6DoF Head Transformation Matrix
    if (result.facialTransformationMatrixes && result.facialTransformationMatrixes[0]) {
      const data = result.facialTransformationMatrixes[0].data;
      this._mat4.fromArray(data);
      this._euler.setFromRotationMatrix(this._mat4, 'YXZ');

      const mirrorSign = this.mirrorMode ? -1 : 1;
      // Translation in cm roughly normalized
      const rawTx = (data[12] / 25) * mirrorSign;
      const rawTy = data[13] / 25;

      const rawPose = {
        pitch: -this._euler.x,
        yaw: this._euler.y * mirrorSign,
        roll: this._euler.z * mirrorSign,
        tx: THREE.MathUtils.clamp(rawTx, -0.45, 0.45),
        ty: THREE.MathUtils.clamp(rawTy, -0.35, 0.35)
      };
      this.latestRawPose = rawPose;

      this.targetPose.pitch = THREE.MathUtils.clamp(rawPose.pitch - this.calibration.pitch, -0.65, 0.65);
      this.targetPose.yaw = THREE.MathUtils.clamp(rawPose.yaw - this.calibration.yaw, -0.85, 0.85);
      this.targetPose.roll = THREE.MathUtils.clamp(rawPose.roll - this.calibration.roll, -0.65, 0.65);
      this.targetPose.tx = rawPose.tx - this.calibration.tx;
      this.targetPose.ty = rawPose.ty - this.calibration.ty;
    }
  }

  drawHudWireframe(landmarks) {
    if (!this.overlayCtx || !this.overlayCanvas) return;
    const ctx = this.overlayCtx;
    const w = this.overlayCanvas.width;
    const h = this.overlayCanvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    if (this.mirrorMode) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }

    const drawLoop = (indices, strokeStyle, lineWidth = 1.5) => {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      for (let i = 0; i < indices.length; i++) {
        const pt = landmarks[indices[i]];
        if (!pt) continue;
        if (i === 0) ctx.moveTo(pt.x * w, pt.y * h);
        else ctx.lineTo(pt.x * w, pt.y * h);
      }
      ctx.stroke();
    };

    drawLoop(HUD_CONTOURS.oval, 'rgba(30, 120, 255, 0.55)', 1.4);
    drawLoop(HUD_CONTOURS.nose, 'rgba(79, 212, 232, 0.55)', 1.3);
    drawLoop(HUD_CONTOURS.browL, 'rgba(79, 212, 232, 0.85)', 1.8);
    drawLoop(HUD_CONTOURS.browR, 'rgba(79, 212, 232, 0.85)', 1.8);
    drawLoop(HUD_CONTOURS.eyeL, 'rgba(0, 224, 255, 0.92)', 1.6);
    drawLoop(HUD_CONTOURS.eyeR, 'rgba(0, 224, 255, 0.92)', 1.6);
    drawLoop(HUD_CONTOURS.lipsOuter, 'rgba(54, 214, 255, 0.88)', 1.7);
    drawLoop(HUD_CONTOURS.lipsInner, 'rgba(30, 90, 255, 0.72)', 1.3);

    // Subtle neural landmark dots + Iris tracking points (#468, #473)
    ctx.fillStyle = 'rgba(79, 212, 232, 0.42)';
    for (let i = 0; i < landmarks.length; i += 4) {
      ctx.fillRect(landmarks[i].x * w - 1, landmarks[i].y * h - 1, 2, 2);
    }
    [468, 473].forEach((irisIdx) => {
      const p = landmarks[irisIdx];
      if (p) {
        ctx.fillStyle = '#00f0ff';
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    ctx.restore();
  }

  computeDemoMotion(elapsed, dt) {
    this.demoPresetTimer += dt;
    const t = elapsed;

    // Natural autonomous blinking every 2.6 - 4.8 seconds
    let autoBlink = 0;
    if (t >= this.nextBlinkAt) {
      this.blinkStartAt = t;
      this.nextBlinkAt = t + 2.6 + Math.random() * 2.4;
    }
    if (this.blinkStartAt > 0) {
      const bt = (t - this.blinkStartAt) / 0.17;
      if (bt <= 1.0) {
        autoBlink = Math.sin(bt * Math.PI);
      } else {
        this.blinkStartAt = -1;
      }
    }

    // Subtle lifelike head drift + mouse cursor tracking
    let pitch = -this.mouseTarget.y * 0.16 + Math.sin(t * 0.85) * 0.03;
    let yaw = this.mouseTarget.x * 0.28 + Math.sin(t * 0.55) * 0.05;
    let roll = Math.sin(t * 0.62) * 0.03 - this.mouseTarget.x * 0.04;

    const bs = {
      eyeBlinkLeft: autoBlink,
      eyeBlinkRight: autoBlink,
      mouthSmileLeft: 0.18,
      mouthSmileRight: 0.18,
      jawOpen: 0.02,
      mouthPucker: 0,
      mouthFunnel: 0,
      browInnerUp: 0.05,
      browOuterUpLeft: 0.04,
      browOuterUpRight: 0.04,
      browDownLeft: 0,
      browDownRight: 0
    };

    if (this.demoPreset === 'founder-smile') {
      // Exact charismatic Founder photo vibe!
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.1);
      bs.mouthSmileLeft = 0.68 + pulse * 0.10;
      bs.mouthSmileRight = 0.70 + pulse * 0.10;
      bs.jawOpen = 0.17 + pulse * 0.04;
      bs.browOuterUpLeft = 0.14;
      bs.browOuterUpRight = 0.16;
      roll += 0.035;
    } else if (this.demoPreset === 'keynote') {
      // Natural multi-syllable AI Keynote speech cadence + expressive gestures
      const syllable =
        Math.max(0, Math.sin(t * 9.2)) * 0.45 +
        Math.max(0, Math.sin(t * 14.7 + 0.8)) * 0.35 +
        Math.max(0, Math.sin(t * 5.3)) * 0.2;
      const phraseGate = Math.sin(t * 1.35) > -0.62 ? 1.0 : 0.08;
      bs.jawOpen = syllable * phraseGate * 0.68;
      bs.mouthFunnel = Math.max(0, Math.sin(t * 7.4 + 1.4)) * phraseGate * 0.45;
      bs.mouthPucker = Math.max(0, Math.cos(t * 11.1)) * phraseGate * 0.32;
      bs.mouthSmileLeft = 0.34 + Math.max(0, Math.sin(t * 1.8)) * 0.24;
      bs.mouthSmileRight = 0.34 + Math.max(0, Math.sin(t * 1.8)) * 0.24;
      bs.browInnerUp = Math.max(0, Math.sin(t * 2.3)) * 0.42;
      bs.browOuterUpLeft = Math.max(0, Math.sin(t * 2.3 + 0.3)) * 0.35;
      bs.browOuterUpRight = Math.max(0, Math.sin(t * 2.3 + 0.3)) * 0.35;
      yaw += Math.sin(t * 1.2) * 0.14;
      pitch += Math.sin(t * 2.4) * 0.06;
    } else if (this.demoPreset === 'brow-focus') {
      const wave = 0.5 + 0.5 * Math.sin(t * 2.2);
      bs.browDownLeft = 0.45 * (1 - wave);
      bs.browDownRight = 0.45 * (1 - wave);
      bs.browOuterUpLeft = 0.68 * wave;
      bs.browInnerUp = 0.42 * wave;
      bs.mouthSmileLeft = 0.42;
      bs.mouthSmileRight = 0.18; // confident asymmetric smirk!
      yaw += 0.10 * Math.sin(t * 1.1);
    } else if (this.demoPreset === 'cool-nod') {
      pitch += Math.sin(t * 4.2) * 0.16 * Math.exp(-this.demoPresetTimer * 0.35);
      bs.mouthSmileLeft = 0.62;
      bs.mouthSmileRight = 0.62;
      bs.jawOpen = 0.12;
    }

    this.targetBlendshapes = bs;
    this.targetPose.pitch = pitch;
    this.targetPose.yaw = yaw;
    this.targetPose.roll = roll;
    this.targetPose.tx = this.mouseTarget.x * 0.08;
    this.targetPose.ty = -this.mouseTarget.y * 0.05;
  }

  applyMicAudioLipSync() {
    if (!this.micActive || !this.analyser || !this.freqData) return;
    this.analyser.getByteFrequencyData(this.freqData);

    // Compute low/mid vocal formant energy (bins 2..28 at 48kHz / 256 FFT)
    let lowSum = 0;
    let midSum = 0;
    let highSum = 0;
    for (let i = 2; i < 10; i++) lowSum += this.freqData[i];
    for (let i = 10; i < 26; i++) midSum += this.freqData[i];
    for (let i = 26; i < 48; i++) highSum += this.freqData[i];

    const low = lowSum / (8 * 255);
    const mid = midSum / (16 * 255);
    const high = highSum / (22 * 255);

    const vocalLevel = Math.max(0, (low * 0.55 + mid * 0.65) - 0.05) * 1.85;
    if (vocalLevel > 0.02) {
      this.targetBlendshapes.jawOpen = Math.max(
        this.targetBlendshapes.jawOpen || 0,
        THREE.MathUtils.clamp(vocalLevel * 0.85, 0, 0.92)
      );
      this.targetBlendshapes.mouthFunnel = Math.max(
        this.targetBlendshapes.mouthFunnel || 0,
        THREE.MathUtils.clamp((low - high) * 0.9, 0, 0.65)
      );
      this.targetBlendshapes.mouthSmileLeft = Math.max(
        this.targetBlendshapes.mouthSmileLeft || 0,
        THREE.MathUtils.clamp(high * 0.95, 0.15, 0.65)
      );
      this.targetBlendshapes.mouthSmileRight = Math.max(
        this.targetBlendshapes.mouthSmileRight || 0,
        THREE.MathUtils.clamp(high * 0.95, 0.15, 0.65)
      );
    }
  }

  update(dt, elapsed) {
    if (this.webcamActive) {
      this.processWebcamFrame();
      if (!this.faceDetected) {
        // Gentle fallback drift while waiting for face in frame
        this.computeDemoMotion(elapsed, dt);
      }
    } else {
      this.computeDemoMotion(elapsed, dt);
    }

    // Optional live microphone audio lip-sync boost
    this.applyMicAudioLipSync();

    // Apply user-friendly Motion Settings & Speech/Audio Track Lip-Sync
    if (this.userMotionParams && !this.webcamActive) {
      const mp = this.userMotionParams;
      this.targetBlendshapes.mouthSmileLeft = mp.smile ?? 0.5;
      this.targetBlendshapes.mouthSmileRight = mp.smile ?? 0.5;
      this.targetBlendshapes.browInnerUp = (mp.eyebrows ?? 0.2) * 0.6;
      this.targetBlendshapes.browOuterUpLeft = mp.eyebrows ?? 0.2;
      this.targetBlendshapes.browOuterUpRight = mp.eyebrows ?? 0.2;
      if ((mp.blink ?? 1) <= 0.02) {
        this.targetBlendshapes.eyeBlinkLeft = 0;
        this.targetBlendshapes.eyeBlinkRight = 0;
      }
      const headScale = mp.headMovement ?? 0.45;
      const nodOffset = (mp.nod ?? 0) * Math.sin(elapsed * 3.1) * 0.14;
      this.targetPose.yaw = this.targetPose.yaw * headScale + (mp.gazeX || 0) * 0.25;
      this.targetPose.pitch = this.targetPose.pitch * headScale + nodOffset - (mp.gazeY || 0) * 0.20;
      this.targetPose.roll = this.targetPose.roll * headScale;
      this.expressionIntensity = mp.intensity ?? 1.0;
      this.torsoFollow = mp.postureFollow ?? 0.32;
    }

    // External Audio File / TTS Speech Lip-Sync envelope
    if (this.externalAudioAnalyser && this.externalFreqData) {
      this.externalAudioAnalyser.getByteFrequencyData(this.externalFreqData);
      let low = 0;
      let mid = 0;
      for (let i = 2; i < 10; i++) low += this.externalFreqData[i];
      for (let i = 10; i < 28; i++) mid += this.externalFreqData[i];
      const lvl = Math.max(0, (low / (8 * 255)) * 0.55 + (mid / (18 * 255)) * 0.7 - 0.03) * 1.9;
      this.externalSpeechLevel = Math.max(this.externalSpeechLevel, lvl);
    }

    if (this.externalViseme && (this.externalViseme.jaw > 0.01 || this.externalViseme.pucker > 0.01)) {
      const lipGain = this.userMotionParams ? (this.userMotionParams.lipSyncStrength ?? 1.0) : 1.0;
      const vJaw = THREE.MathUtils.clamp((this.externalViseme.jaw || 0) * lipGain, 0, 0.90);
      const vPuck = THREE.MathUtils.clamp((this.externalViseme.pucker || 0) * lipGain, 0, 0.68);
      const vSmile = THREE.MathUtils.clamp(this.externalViseme.smile || 0, 0, 0.42);
      this.targetBlendshapes.jawOpen = Math.max(this.targetBlendshapes.jawOpen || 0, vJaw);
      this.targetBlendshapes.mouthFunnel = Math.max(this.targetBlendshapes.mouthFunnel || 0, vPuck);
      this.targetBlendshapes.mouthPucker = Math.max(this.targetBlendshapes.mouthPucker || 0, vPuck * 0.85);
      if (vSmile > 0.02) {
        this.targetBlendshapes.mouthSmileLeft = Math.min(0.95, (this.targetBlendshapes.mouthSmileLeft || 0.35) + vSmile * 0.35);
        this.targetBlendshapes.mouthSmileRight = Math.min(0.95, (this.targetBlendshapes.mouthSmileRight || 0.35) + vSmile * 0.35);
      }
      this.externalViseme.jaw *= 0.82;
      this.externalViseme.pucker *= 0.82;
      this.externalViseme.smile *= 0.82;
    } else if (this.externalSpeechLevel > 0.01) {
      const lipGain = this.userMotionParams ? (this.userMotionParams.lipSyncStrength ?? 1.0) : 1.0;
      const openVal = THREE.MathUtils.clamp(this.externalSpeechLevel * lipGain, 0, 0.92);
      this.targetBlendshapes.jawOpen = Math.max(this.targetBlendshapes.jawOpen || 0, openVal);
      this.targetBlendshapes.mouthFunnel = Math.max(
        this.targetBlendshapes.mouthFunnel || 0,
        openVal * (0.28 + 0.22 * Math.sin(elapsed * 13.0))
      );
      this.externalSpeechLevel *= 0.75; // smooth decay
    }

    // Exponential frame-rate independent smoothing
    const alpha = 1.0 - Math.pow(THREE.MathUtils.clamp(this.smoothing, 0.02, 0.92), dt * 60 * 0.35);
    // Keep eye blinks snappy even when head smoothing is high!
    const fastAlpha = Math.min(1.0, alpha * 2.2);

    const allKeys = new Set([
      ...Object.keys(this.blendshapes),
      ...Object.keys(this.targetBlendshapes)
    ]);

    allKeys.forEach((k) => {
      const curr = this.blendshapes[k] || 0;
      const targ = this.targetBlendshapes[k] || 0;
      const a = k.startsWith('eyeBlink') ? fastAlpha : alpha;
      this.blendshapes[k] = curr + (targ - curr) * a;
    });

    this.headPose.pitch += (this.targetPose.pitch - this.headPose.pitch) * alpha;
    this.headPose.yaw += (this.targetPose.yaw - this.headPose.yaw) * alpha;
    this.headPose.roll += (this.targetPose.roll - this.headPose.roll) * alpha;
    this.headPose.tx += (this.targetPose.tx - this.headPose.tx) * alpha;
    this.headPose.ty += (this.targetPose.ty - this.headPose.ty) * alpha;

    return {
      blendshapes: this.blendshapes,
      headPose: this.headPose,
      gazeX: !this.webcamActive ? this.mouseTarget.x * 0.45 : 0,
      gazeY: !this.webcamActive ? -this.mouseTarget.y * 0.35 : 0,
      expressionIntensity: this.expressionIntensity,
      hairBounce: this.hairBounce,
      torsoFollow: this.torsoFollow,
      webcamActive: this.webcamActive,
      faceDetected: this.faceDetected,
      micActive: this.micActive
    };
  }
}
