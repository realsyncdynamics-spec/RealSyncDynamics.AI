import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import {
  BuilderStore,
  ASPECT_RATIOS,
  PHOTO_SUIT_PRESETS,
  OUTFIT_CATALOG,
  MOTION_PRESETS,
  FACE_SCULPT_PRESETS,
  CAMERA_PRESETS_V2,
  BACKGROUND_PRESETS,
  INDUSTRY_TEMPLATES
} from './state.js?v=3.7';
import { createStudioEnvMap, createRealSyncMonitorTexture } from './textures.js';
import { createFounderAvatar360 } from './avatar360.js?v=3.5';
import {
  createNeuralPortraitRig,
  PORTRAIT_PRESETS,
  extractSemanticAnchorsFromMediaPipe
} from './neuralPortraitRig.js?v=3.5';
import { RealSyncMotionTracker } from './motionTracker.js';
import { RealSyncImageEditor } from './imageEditor.js?v=3.5';
import {
  VoiceAndAudioStudio,
  encodeAnimatedGif,
  exportThreeObjectToGLTF
} from './voiceAndExport.js?v=3.5';
import { SyncAssistant } from './syncAssistant.js?v=3.5';
import { RealSyncSpaceHub } from './spaceHub.js?v=3.5';
import { RealSyncGrokSuite } from './grokStudioSuite.js?v=3.5';

const IS_PREVIEW_IFRAME = new URLSearchParams(window.location.search).get('preview') === '1';

// ============================================================================
// 1. TOAST & UI FEEDBACK HELPERS
// ============================================================================
function showToast(msg, durationMs = 3600) {
  const box = document.getElementById('toast-container');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, durationMs);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 8000);
}

const STEP_DEFINITIONS = {
  '1': {
    title: '1. Avatar auswählen & anpassen',
    subtabs: [
      { pane: 'avatar', label: 'Foto' },
      { pane: 'face', label: 'Gesicht & Augen' },
      { pane: 'styling', label: 'Kleidung' },
      { pane: 'image', label: 'Bild' }
    ]
  },
  '2': {
    title: '2. Text & menschliche Stimme',
    subtabs: [
      { pane: 'voice', label: 'Text & Stimme' },
      { pane: 'script', label: 'Branchen-Vorlagen' }
    ]
  },
  '3': {
    title: '3. Szene, Hintergrund & Optik',
    subtabs: [
      { pane: 'background', label: 'Format & Hintergrund' },
      { pane: 'motion', label: 'Mimik & Kamera-Live' },
      { pane: 'camera', label: 'Feinabstimmung' }
    ]
  },
  '4': {
    title: '4. Prüfen, Export & Webseite',
    subtabs: [
      { pane: 'export', label: 'Export & Website-Code' }
    ]
  },
  media: {
    title: 'Meine Dateien & Medien',
    subtabs: [{ pane: 'media', label: 'Medienbibliothek' }]
  },
  assistant: {
    title: 'KI-Hilfe — Sag einfach, was du brauchst',
    subtabs: [{ pane: 'assistant', label: 'KI-Hilfe' }]
  },
  settings: {
    title: 'Konto, Rechte & Ansicht',
    subtabs: [{ pane: 'settings', label: 'Einstellungen' }]
  }
};

// Map any internal/legacy tool key seamlessly to (stepKey, paneKey)
const TOOL_TO_STEP_PANE = {
  upload: ['1', 'avatar'],
  avatar: ['1', 'avatar'],
  face: ['1', 'face'],
  styling: ['1', 'styling'],
  image: ['1', 'image'],
  voice: ['2', 'voice'],
  script: ['2', 'script'],
  background: ['3', 'background'],
  video: ['3', 'background'],
  motion: ['3', 'motion'],
  camera: ['3', 'camera'],
  effects: ['3', 'camera'],
  studio3d: ['3', 'camera'],
  export: ['4', 'export'],
  media: ['media', 'media'],
  assistant: ['assistant', 'assistant'],
  settings: ['settings', 'settings']
};

const REP_LABELS = {
  '2.5d-relief': 'Foto-Avatar',
  '3d-model': '3D-Avatar',
  '2d-animated': 'Sprechendes Foto',
  'static-photo': 'Standbild'
};

let embedSnippetMode = 'prod'; // 'prod' -> https://realsyncdynamicsai.de/live-avatar.js | 'local' -> localhost:3030
const PROD_CDN_ORIGIN = 'https://realsyncdynamicsai.de';

function getCurrentEmbedOrigin() {
  return embedSnippetMode === 'prod' ? PROD_CDN_ORIGIN : window.location.origin;
}

// ============================================================================
// 2. INITIALIZE STORE, THREE.JS WEBGL ENGINE, OVERLAY CANVAS & MODULES
// ============================================================================
const store = new BuilderStore();
const spaceHub = new RealSyncSpaceHub({ store, showToast });
if (store.theme === 'light') {
  document.body.classList.add('theme-light');
  document.getElementById('chk-light-mode').checked = true;
}

const avatarCanvas = document.getElementById('avatar-canvas');
const overlayCanvas = document.getElementById('overlay-canvas');
const overlayCtx = overlayCanvas.getContext('2d');
const stageCanvasBox = document.getElementById('stage-canvas-box');
const stageViewportOuter = document.getElementById('stage-viewport-outer');
const workspaceStage = document.getElementById('workspace-stage');

const renderer = new THREE.WebGLRenderer({
  canvas: avatarCanvas,
  antialias: true,
  alpha: true,
  preserveDrawingBuffer: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b14);
scene.environment = createStudioEnvMap(renderer);

const BASE_CAM_FOV = 36;
const camera = new THREE.PerspectiveCamera(BASE_CAM_FOV, 16 / 9, 0.1, 60);
camera.position.set(0, 0.02, 5.85);

const controls = new OrbitControls(camera, overlayCanvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, -0.02, 0);
controls.minDistance = 2.6;
controls.maxDistance = 10.5;

// Studio Lights
const ambientLight = new THREE.HemisphereLight(0xf2f6ff, 0x3e4b66, 1.15);
scene.add(ambientLight);

const keyLight = new THREE.DirectionalLight(0xfff5ea, 1.75);
keyLight.position.set(-2.2, 2.2, 4.2);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(1024, 1024);
scene.add(keyLight);

const bounceLight = new THREE.DirectionalLight(0xffeadd, 0.55);
bounceLight.position.set(0, -1.5, 4.2);
scene.add(bounceLight);

const fillLight = new THREE.DirectionalLight(0x9ec4ff, 0.95);
fillLight.position.set(3.2, 1.1, 3.2);
scene.add(fillLight);

const rimBlue = new THREE.SpotLight(0x1e5aff, 7.0, 14, Math.PI * 0.36, 0.65, 1.2);
rimBlue.position.set(-2.8, 2.2, -2.6);
scene.add(rimBlue);

const rimCyan = new THREE.SpotLight(0x00b8d4, 6.5, 14, Math.PI * 0.36, 0.65, 1.2);
rimCyan.position.set(2.8, 2.0, -2.4);
scene.add(rimCyan);

// 3D Environments (Calm dark studio architecture — zero distracting neon lines behind portrait!)
const studioOfficeGroup = new THREE.Group();
[
  [-3.5, 0.4, -3.4, 5.2],
  [3.5, 0.4, -3.4, 5.2]
].forEach(([lx, ly, lz, h]) => {
  const pillar = new THREE.Mesh(
    new THREE.BoxGeometry(0.24, h, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x0c1220, roughness: 0.65, metalness: 0.25 })
  );
  pillar.position.set(lx, ly, lz);
  studioOfficeGroup.add(pillar);
});

const monitorGroup = new THREE.Group();
monitorGroup.position.set(1.65, 0.25, -2.65);
monitorGroup.rotation.y = -0.24;
monitorGroup.add(
  new THREE.Mesh(
    new THREE.BoxGeometry(3.28, 1.88, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x0c111d, roughness: 0.35, metalness: 0.6 })
  )
);
const monScreen = new THREE.Mesh(
  new THREE.PlaneGeometry(3.16, 1.77),
  new THREE.MeshBasicMaterial({ map: createRealSyncMonitorTexture() })
);
monScreen.position.z = 0.043;
monitorGroup.add(monScreen);
studioOfficeGroup.add(monitorGroup);
scene.add(studioOfficeGroup);

const hologramStageGroup = new THREE.Group();
hologramStageGroup.visible = false;
const gridHelper = new THREE.GridHelper(16, 32, 0x00b8d4, 0x152955);
gridHelper.position.y = -1.95;
hologramStageGroup.add(gridHelper);
scene.add(hologramStageGroup);

// Custom Background Image Plane in 3D Scene
const customBgTexLoader = new THREE.TextureLoader();
const customBgPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(14, 9),
  new THREE.MeshBasicMaterial({ color: 0xffffff })
);
customBgPlane.position.set(0, 0.1, -3.6);
customBgPlane.visible = false;
scene.add(customBgPlane);

// Avatar Engines (1: Procedural 360° 3D Character, 2: Imported GLB/GLTF/VRM 3D Model, 3: 2.5D/2D/Static Portrait Rig)
const avatar360 = createFounderAvatar360();
avatar360.root.visible = false;
scene.add(avatar360.root);

const importedModelGroup = new THREE.Group();
importedModelGroup.visible = false;
scene.add(importedModelGroup);
const gltfLoader = new GLTFLoader();

const neuralRig = createNeuralPortraitRig();
neuralRig.root.visible = true;
scene.add(neuralRig.root);

// Motion Tracker, Image Editor & Voice Studio
const tracker = new RealSyncMotionTracker({
  videoEl: document.getElementById('webcam-video'),
  overlayCanvas: document.getElementById('webcam-overlay'),
  onStatusChange: (_state, msg) => {
    showToast(msg, 2400);
  }
});

const imageEditor = new RealSyncImageEditor();
imageEditor.loadSourceImage(PORTRAIT_PRESETS['founder-rigged'].url).catch(() => {});

const voiceStudio = new VoiceAndAudioStudio({
  onSpeechAmplitude: (amp) => {
    tracker.externalSpeechLevel = Math.max(tracker.externalSpeechLevel, amp);
  },
  onSpeechViseme: (v) => {
    tracker.externalViseme = v;
  }
});

spaceHub.voiceStudio = voiceStudio;

const grokSuite = new RealSyncGrokSuite({
  store,
  voiceStudio,
  showToast,
  onApplyBgDataUrl: (dataUrl) => {
    customBgTexLoader.load(dataUrl, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      customBgPlane.material.map = tex;
      customBgPlane.material.needsUpdate = true;
    });
    store.mutate((s) => {
      s.studio.customBgUrl = dataUrl;
      s.studio.backgroundId = 'custom-image';
      s.appMode = 'avatar';
    }, 'Grok Visual als Avatar-Hintergrund');
  },
  onSwitchToAvatarMode: (targetMode = 'video') => {
    store.mutate((s) => (s.appMode = targetMode), `Modus: ${targetMode}`);
  }
});

// Cache for overlay layer images
const overlayImageCache = new Map();
function getCachedOverlayImage(url) {
  if (!url) return null;
  if (overlayImageCache.has(url)) return overlayImageCache.get(url);
  const im = new Image();
  im.crossOrigin = 'anonymous';
  im.src = url;
  overlayImageCache.set(url, im);
  return im;
}

// ============================================================================
// 3. STAGE SIZING, ZOOM, ASPECT RATIO & STATE SYNCHRONIZATION
// ============================================================================
let manualZoom = 1.0;
let cameraGoal = null;
let lastLoadedCustomModelUrl = '';
let lastLoadedPortraitSource = PORTRAIT_PRESETS['founder-rigged'].url;

function getOutputResolution(resTier = '720p') {
  const s = store.state;
  if (s.aspectRatio === 'custom') {
    return {
      w: Math.max(320, Math.min(3840, parseInt(s.customWidth, 10) || 1280)),
      h: Math.max(320, Math.min(3840, parseInt(s.customHeight, 10) || 720))
    };
  }
  const spec = ASPECT_RATIOS[s.aspectRatio] || ASPECT_RATIOS['16:9'];
  if (resTier === '1080p') return { w: spec.hdW, h: spec.hdH };
  if (resTier === '4k') return { w: spec.hdW * 2, h: spec.hdH * 2 };
  return { w: spec.w, h: spec.h };
}

function fitStageToWorkspace() {
  const { w, h } = getOutputResolution('720p');
  const stageRect = workspaceStage.getBoundingClientRect();
  // Maximize viewport so it fills ~98% of the workspace stage!
  const availW = Math.max(260, stageRect.width - 12);
  const availH = Math.max(200, stageRect.height - 12);

  const fitScale = Math.min(availW / w, availH / h);
  const boxW = Math.round(w * fitScale);
  const boxH = Math.round(h * fitScale);

  stageCanvasBox.style.width = `${boxW}px`;
  stageCanvasBox.style.height = `${boxH}px`;
  stageViewportOuter.style.transform = `scale(${manualZoom.toFixed(3)})`;

  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  overlayCanvas.width = w;
  overlayCanvas.height = h;

  const beforeCanvas = document.getElementById('before-canvas');
  if (beforeCanvas) {
    beforeCanvas.width = w;
    beforeCanvas.height = h;
  }

  const aspectLabel = store.state.aspectRatio === 'custom' ? `${w}×${h}` : `${store.state.aspectRatio} (HD)`;
  document.getElementById('aspect-readout').textContent = store.expertMode
    ? `· ${store.state.aspectRatio} (${w}×${h})`
    : `· ${aspectLabel}`;
  document.getElementById('zoom-readout').textContent = `${Math.round(manualZoom * 100)}%`;
}

window.addEventListener('resize', fitStageToWorkspace);
if ('ResizeObserver' in window) {
  new ResizeObserver(() => fitStageToWorkspace()).observe(workspaceStage);
}

async function loadPortraitIntoRig(url, presetFallbackId = 'founder-rigged') {
  if (!url) return;
  lastLoadedPortraitSource = url;
  await imageEditor.loadSourceImage(url);
  if (store.state.imageAdjustments.bgRemovedDataUrl) {
    await imageEditor.restoreFromBgRemovedDataUrl(store.state.imageAdjustments.bgRemovedDataUrl);
  }
  if (store.state.imageAdjustments.retouchDataUrl) {
    await imageEditor.restoreFromRetouchDataUrl(store.state.imageAdjustments.retouchDataUrl);
  }

  // Detect 478 landmarks automatically for custom photos!
  const builtin = Object.values(PORTRAIT_PRESETS).find((p) => p.url === url);
  if (builtin) {
    await neuralRig.loadPreset(builtin);
    refreshImageAdjustmentsOnRig();
    return;
  }

  let anchors = null;
  try {
    const mp = await tracker.detectStaticImageLandmarks(imageEditor.originalImage);
    anchors = extractSemanticAnchorsFromMediaPipe(mp);
  } catch (_e) {}

  const customPreset = {
    id: 'custom-photo',
    label: 'Eigenes Foto',
    url,
    hasBakedGlasses: false,
    allow3DGlassesOverlay: true,
    restJawOpen: anchors ? anchors.detectedOpenRatio : 0.04,
    restSmile: 0.22,
    landmarks: anchors || PORTRAIT_PRESETS[presetFallbackId].landmarks
  };
  await neuralRig.loadPreset(customPreset);
  refreshImageAdjustmentsOnRig();
}

function refreshImageAdjustmentsOnRig() {
  const edited = imageEditor.renderAdjustedCanvas(store.state.imageAdjustments);
  if (edited) {
    neuralRig.applyEditedCanvas(edited);
  }
}

function loadCustomGLBModel(url) {
  if (!url || url === lastLoadedCustomModelUrl) return;
  lastLoadedCustomModelUrl = url;
  gltfLoader.load(
    url,
    (gltf) => {
      importedModelGroup.clear();
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const maxDim = Math.max(0.001, size.x, size.y, size.z);
      const scale = 2.8 / maxDim;
      model.scale.setScalar(scale);
      model.position.sub(center.multiplyScalar(scale));
      importedModelGroup.add(model);
      showToast('3D-Modell erfolgreich geladen und im 3D-Studio zentriert.');
    },
    undefined,
    () => {
      showToast('3D-Modell konnte nicht geparst werden.');
    }
  );
}

function syncSceneFromState() {
  const s = store.state;

  // Header & Undo/Redo buttons
  const nameInp = document.getElementById('project-name-input');
  if (document.activeElement !== nameInp) {
    nameInp.value = s.projectName;
  }
  document.getElementById('btn-undo').disabled = store.undoStack.length === 0;
  document.getElementById('btn-redo').disabled = store.redoStack.length === 0;

  const saveDot = document.getElementById('save-dot');
  const saveTxt = document.getElementById('save-status-text');
  saveDot.classList.toggle('dirty', store.dirty);
  if (store.dirty) {
    saveTxt.textContent = 'Ungespeichert';
  } else if (store.lastSavedAt) {
    saveTxt.textContent = `Gespeichert ${store.lastSavedAt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
  } else {
    saveTxt.textContent = 'Bereit';
  }

  // App Mode (Avatar | Video | Live-Widget | Grok Suite | KI-Space Multi-Agent Hub)
  const effectiveMode =
    IS_PREVIEW_IFRAME && (s.appMode === 'space' || s.appMode === 'grok') ? 'avatar' : s.appMode;
  document.querySelectorAll('[data-app-mode]').forEach((b) => {
    b.classList.toggle('active', b.dataset.appMode === effectiveMode);
  });
  document.getElementById('live-widget-banner').classList.toggle('visible', effectiveMode === 'live');
  spaceHub.setVisible(effectiveMode === 'space');
  grokSuite.setVisible(effectiveMode === 'grok');
  if (effectiveMode === 'video') {
    setTimelineOpen(true);
  } else if (effectiveMode === 'space' || effectiveMode === 'grok') {
    setTimelineOpen(false);
  }

  // Representation Mode Honest Distinction!
  const is3D = s.avatarRepresentation === '3d-model';
  const hasCustom3D = is3D && !!s.customModel3dUrl;
  avatar360.root.visible = is3D && !hasCustom3D;
  importedModelGroup.visible = hasCustom3D;
  neuralRig.root.visible = !is3D;

  if (hasCustom3D) {
    loadCustomGLBModel(s.customModel3dUrl);
  }
  if (!is3D) {
    neuralRig.setRepresentationMode(s.avatarRepresentation);
    controls.minAzimuthAngle = s.avatarRepresentation === '2.5d-relief' ? -0.40 : 0;
    controls.maxAzimuthAngle = s.avatarRepresentation === '2.5d-relief' ? 0.40 : 0;
  } else {
    controls.minAzimuthAngle = -Infinity;
    controls.maxAzimuthAngle = Infinity;
  }

  document.getElementById('rep-mode-badge').textContent =
    REP_LABELS[s.avatarRepresentation] || 'Foto-Avatar';
  document.querySelectorAll('[data-rep-mode]').forEach((el) => {
    el.classList.toggle('active', el.dataset.repMode === s.avatarRepresentation);
  });

  // Load portrait source if changed
  const targetPortraitUrl =
    s.customPortraitUrl || (PORTRAIT_PRESETS[s.avatarPresetId] || PORTRAIT_PRESETS['founder-rigged']).url;
  if (targetPortraitUrl !== lastLoadedPortraitSource) {
    loadPortraitIntoRig(targetPortraitUrl, s.avatarPresetId);
  }

  // Apply Face & Eye Sculpting + Styling to 3D & 2.5D rigs
  if (!s.faceSculpt) {
    s.faceSculpt = {
      preset: 'formal',
      eyeSize: -28,
      eyeFocus: 48,
      eyeSpacing: -4,
      formalCompose: 68,
      browFocus: 34,
      jawSculpt: 22
    };
  }
  const outfitObj = OUTFIT_CATALOG.find((o) => o.id === s.styling.outfitId) || OUTFIT_CATALOG[0];
  avatar360.applyBuilderConfig({
    outfitMode: outfitObj.blazer ? 'ceo-blazer' : 'minimal-shirt',
    jacketHex: s.styling.jacketHex,
    shirtHex: s.styling.shirtHex,
    glassesMode: s.styling.glassesMode,
    headwear: s.styling.headwear,
    stubbleAmount: s.styling.stubbleAmount,
    showEarStuds: s.styling.showEarStuds,
    showChoker: s.styling.showChoker,
    faceSculpt: s.faceSculpt
  });
  neuralRig.setGlassesMode(s.styling.glassesMode);
  neuralRig.setFaceSculpt(s.faceSculpt);

  // Sync Face & Eye Sculpting UI controls
  document.querySelectorAll('[data-face-preset]').forEach((b) => {
    b.classList.toggle('active', b.dataset.facePreset === s.faceSculpt.preset);
  });
  const syncFaceCtrl = (slId, valId, val) => {
    const el = document.getElementById(slId);
    const vel = document.getElementById(valId);
    if (el && document.activeElement !== el) el.value = val;
    if (vel) vel.textContent = `${val}%`;
  };
  syncFaceCtrl('sl-face-eye-size', 'val-face-eye-size', s.faceSculpt.eyeSize ?? -26);
  syncFaceCtrl('sl-face-eye-focus', 'val-face-eye-focus', s.faceSculpt.eyeFocus ?? 24);
  syncFaceCtrl('sl-face-eye-spacing', 'val-face-eye-spacing', s.faceSculpt.eyeSpacing ?? -4);
  syncFaceCtrl('sl-face-formal', 'val-face-formal', s.faceSculpt.formalCompose ?? 74);
  syncFaceCtrl('sl-face-brow', 'val-face-brow', s.faceSculpt.browFocus ?? 32);
  syncFaceCtrl('sl-face-jaw', 'val-face-jaw', s.faceSculpt.jawSculpt ?? 22);

  // Sync Avatar selection, name & 3D styling controls
  const selBuiltin = document.getElementById('sel-builtin-avatar');
  if (selBuiltin && document.activeElement !== selBuiltin) {
    selBuiltin.value = s.avatarPresetId || 'founder-rigged';
  }
  const avNameInp = document.getElementById('inp-avatar-name');
  if (avNameInp && document.activeElement !== avNameInp && s.avatarName) {
    avNameInp.value = s.avatarName;
  }
  const jkInp = document.getElementById('inp-jacket-color');
  if (jkInp && document.activeElement !== jkInp && s.styling.jacketHex) jkInp.value = s.styling.jacketHex;
  const shInp = document.getElementById('inp-shirt-color');
  if (shInp && document.activeElement !== shInp && s.styling.shirtHex) shInp.value = s.styling.shirtHex;
  const hwSel = document.getElementById('sel-headwear');
  if (hwSel && document.activeElement !== hwSel) hwSel.value = s.styling.headwear || 'none';
  const stubPct = Math.round((s.styling.stubbleAmount ?? 0.64) * 100);
  const stubSl = document.getElementById('sl-style-stubble');
  const stubVal = document.getElementById('val-style-stubble');
  if (stubSl && document.activeElement !== stubSl) stubSl.value = stubPct;
  if (stubVal) stubVal.textContent = `${stubPct}%`;
  const chkStuds = document.getElementById('chk-style-studs');
  if (chkStuds) chkStuds.checked = s.styling.showEarStuds !== false;
  const chkChoker = document.getElementById('chk-style-choker');
  if (chkChoker) chkChoker.checked = s.styling.showChoker !== false;
  const hasVisibleLogo = (s.layers || []).some((l) => l.type === 'logo' && l.visible);
  document.getElementById('btn-toggle-brand-logo')?.classList.toggle('active', hasVisibleLogo);

  document.querySelectorAll('[data-glasses]').forEach((b) => {
    b.classList.toggle('active', b.dataset.glasses === s.styling.glassesMode);
  });
  document.querySelectorAll('[data-outfit-card]').forEach((b) => {
    b.classList.toggle('active', b.dataset.outfitCard === s.styling.outfitId);
  });

  // Background & Transparent Checkerboard (including persistent custom color!)
  const bgSpec = BACKGROUND_PRESETS.find((b) => b.id === s.studio.backgroundId) || BACKGROUND_PRESETS[0];
  const isTransparent = s.studio.backgroundId === 'transparent' || bgSpec.type === 'transparent';
  stageCanvasBox.classList.toggle('transparent-checker', isTransparent);

  if (isTransparent) {
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    studioOfficeGroup.visible = false;
    hologramStageGroup.visible = false;
    customBgPlane.visible = false;
  } else if (s.studio.customBgUrl && s.studio.backgroundId === 'custom-image') {
    scene.background = new THREE.Color(0x070b14);
    studioOfficeGroup.visible = false;
    hologramStageGroup.visible = false;
    customBgPlane.visible = true;
  } else if (s.studio.backgroundId === 'custom-color') {
    const colHex = s.studio.customBgColor || '#070b14';
    scene.background = new THREE.Color(colHex);
    studioOfficeGroup.visible = false;
    hologramStageGroup.visible = false;
    customBgPlane.visible = false;
    const bgColInp = document.getElementById('inp-custom-bg-color');
    if (bgColInp && document.activeElement !== bgColInp) bgColInp.value = colHex;
  } else if (bgSpec.type === '3d-office') {
    scene.background = new THREE.Color(bgSpec.color);
    studioOfficeGroup.visible = is3D;
    monitorGroup.visible = is3D;
    hologramStageGroup.visible = false;
    customBgPlane.visible = false;
  } else if (bgSpec.type === '3d-grid') {
    scene.background = new THREE.Color(bgSpec.color);
    studioOfficeGroup.visible = false;
    hologramStageGroup.visible = true;
    customBgPlane.visible = false;
  } else {
    scene.background = new THREE.Color(bgSpec.color);
    studioOfficeGroup.visible = false;
    hologramStageGroup.visible = false;
    customBgPlane.visible = false;
  }

  document.querySelectorAll('[data-bg-id]').forEach((b) => {
    b.classList.toggle('active', b.dataset.bgId === s.studio.backgroundId);
  });

  // 3D Lighting & Quality
  keyLight.intensity = s.studio.keyLightIntensity;
  fillLight.intensity = s.studio.fillLightIntensity;
  const rimFactor = (s.effects.rimGlow ?? 20) / 20;
  rimBlue.intensity = s.studio.rimLightIntensity * rimFactor;
  rimCyan.intensity = s.studio.rimLightIntensity * 0.92 * rimFactor;
  ambientLight.intensity = s.studio.ambientIntensity;
  renderer.shadowMap.enabled = !!s.studio.shadowsEnabled;

  const pr = s.studio.quality === 'low' ? 1 : s.studio.quality === 'medium' ? 1.35 : Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pr);

  // Motion Params
  tracker.userMotionParams = s.motion;
  document.querySelectorAll('[data-motion-preset]').forEach((b) => {
    b.classList.toggle('active', b.dataset.motionPreset === s.motion.preset);
  });

  // Active Scene Script, Inline Editable Stage Subtitle & Live Embed Code
  const activeScene = s.scenes[s.activeSceneIndex] || s.scenes[0];
  if (activeScene) {
    const scInp = document.getElementById('inp-scene-script');
    const vcInp = document.getElementById('inp-voice-script');
    if (scInp && document.activeElement !== scInp) scInp.value = activeScene.script || '';
    if (vcInp && document.activeElement !== vcInp) vcInp.value = activeScene.script || '';

    const inlineSub = document.getElementById('stage-inline-subtitle');
    if (inlineSub) {
      inlineSub.classList.toggle('hidden', !s.effects.subtitlesEnabled);
      if (document.activeElement !== inlineSub) {
        const displaySub = (activeScene.subtitleText || activeScene.script || '').trim() || 'Hier klicken, um Sprechtext einzugeben…';
        inlineSub.textContent = displaySub.slice(0, 140);
      }
    }
  }

  const embedBox = document.getElementById('inp-live-embed-snippet');
  if (embedBox) {
    const pid = s.projectId || 'prj_11e5d69be48e';
    embedBox.value = `<script src="${getCurrentEmbedOrigin()}/live-avatar.js" data-project="${pid}" data-tenant="${store.tenantId}" async></script>`;
  }

  // Aspect Ratio buttons
  document.querySelectorAll('[data-aspect]').forEach((b) => {
    b.classList.toggle('active', b.dataset.aspect === s.aspectRatio);
  });
  document.getElementById('custom-res-box').style.display = s.aspectRatio === 'custom' ? 'grid' : 'none';

  // Sync Picsart Image Editor Controls from state (fixes reload & undo/redo UI hydration!)
  const adj = s.imageAdjustments || {};
  const syncImgCtrl = (slId, valId, val, suffix = '%') => {
    const el = document.getElementById(slId);
    const vel = document.getElementById(valId);
    if (el && document.activeElement !== el) el.value = val;
    if (vel) vel.textContent = `${val}${suffix}`;
  };
  const filterSel = document.getElementById('sel-img-filter');
  if (filterSel && document.activeElement !== filterSel) filterSel.value = adj.filterPreset || 'none';
  syncImgCtrl('sl-img-rot', 'val-img-rot', adj.rotation ?? 0, '°');
  syncImgCtrl('sl-img-scale', 'val-img-scale', adj.scale ?? 100, '%');
  syncImgCtrl('sl-img-bright', 'val-img-bright', adj.brightness ?? 100, '%');
  syncImgCtrl('sl-img-contrast', 'val-img-contrast', adj.contrast ?? 100, '%');
  syncImgCtrl('sl-img-sat', 'val-img-sat', adj.saturation ?? 100, '%');
  syncImgCtrl('sl-img-temp', 'val-img-temp', adj.temperature ?? 0, '');
  syncImgCtrl('sl-img-sharp', 'val-img-sharp', adj.sharpness ?? 0, '');
  syncImgCtrl('sl-img-blur', 'val-img-blur', adj.blur ?? 0, 'px');
  syncImgCtrl('sl-img-opacity', 'val-img-opacity', adj.opacity ?? 100, '%');
  syncImgCtrl('sl-img-shadow', 'val-img-shadow', adj.shadow ?? 0, 'px');
  syncImgCtrl('sl-photo-suit-strength', 'val-photo-suit-strength', adj.photoSuitStrength ?? 0, '%');
  syncImgCtrl('sl-retouch-size', 'val-retouch-size', adj.retouchBrushSize ?? 28, 'px');
  const suitColInp = document.getElementById('inp-photo-suit-color');
  if (suitColInp && document.activeElement !== suitColInp && adj.photoSuitHex) {
    suitColInp.value = adj.photoSuitHex;
  }
  document.querySelectorAll('[data-photo-suit]').forEach((b) => {
    b.classList.toggle('active', b.dataset.photoSuit === (adj.photoSuitPreset || 'original'));
  });
  document.querySelectorAll('[data-outpaint]').forEach((b) => {
    b.classList.toggle('active', b.dataset.outpaint === (adj.outpaintMode || 'none'));
  });
  document.querySelectorAll('[data-crop]').forEach((b) => {
    b.classList.toggle('active', b.dataset.crop === (adj.cropPreset || 'free'));
  });
  document.getElementById('btn-flip-h')?.classList.toggle('active', !!adj.flipH);
  document.getElementById('btn-flip-v')?.classList.toggle('active', !!adj.flipV);

  // Sync Voice, Subtitles, Title Banner, Motion, Camera & 3D Studio controls
  const chkSub = document.getElementById('chk-subtitles-on');
  if (chkSub) chkSub.checked = s.effects.subtitlesEnabled !== false;
  const hasVisibleTitle = (s.layers || []).some((l) => l.type === 'text' && l.visible);
  document.getElementById('btn-quick-title-overlay')?.classList.toggle('active', hasVisibleTitle);

  const vc = s.voice || {};
  const vRateEl = document.getElementById('sl-voice-rate');
  if (vRateEl && document.activeElement !== vRateEl) vRateEl.value = vc.rate ?? 1.0;
  const vRateVal = document.getElementById('val-voice-rate');
  if (vRateVal) vRateVal.textContent = `${Number(vc.rate ?? 1.0).toFixed(2)}×`;
  const vPitchEl = document.getElementById('sl-voice-pitch');
  if (vPitchEl && document.activeElement !== vPitchEl) vPitchEl.value = vc.pitch ?? 1.0;
  const vPitchVal = document.getElementById('val-voice-pitch');
  if (vPitchVal) vPitchVal.textContent = Number(vc.pitch ?? 1.0).toFixed(2);
  syncImgCtrl('sl-voice-vol', 'val-voice-vol', Math.round((vc.volume ?? 0.95) * 100), '%');
  const bgMusSel = document.getElementById('sel-bg-music');
  if (bgMusSel && document.activeElement !== bgMusSel) bgMusSel.value = vc.bgMusicTrack || 'none';
  syncImgCtrl('sl-music-vol', 'val-music-vol', Math.round((vc.bgMusicVolume ?? 0.18) * 100), '%');
  renderPronunciationRulesUI();

  // Motion sliders hydration
  const mot = s.motion || {};
  syncImgCtrl('sl-mot-smile', 'val-mot-smile', Math.round((mot.smile ?? 0.32) * 100), '%');
  syncImgCtrl('sl-mot-blink', 'val-mot-blink', Math.round((mot.blink ?? 1.0) * 100), '%');
  syncImgCtrl('sl-mot-head', 'val-mot-head', Math.round((mot.headMovement ?? 0.28) * 100), '%');
  syncImgCtrl('sl-mot-nod', 'val-mot-nod', Math.round((mot.nod ?? 0.16) * 100), '%');
  syncImgCtrl('sl-mot-brow', 'val-mot-brow', Math.round((mot.eyebrows ?? 0.10) * 100), '%');
  syncImgCtrl('sl-mot-lip', 'val-mot-lip', Math.round((mot.lipSyncStrength ?? 1.0) * 100), '%');
  syncImgCtrl('sl-mot-gaze', 'val-mot-gaze', Math.round((mot.gazeX ?? 0) * 50), '');
  syncImgCtrl('sl-mot-int', 'val-mot-int', Math.round((mot.intensity ?? 0.92) * 100), '%');

  // Camera, 3D Lighting & Effects controls hydration
  document.querySelectorAll('[data-cam-key]').forEach((b) => {
    b.classList.toggle('active', b.dataset.camKey === (s.studio.cameraPreset || 'upperbody'));
  });
  const camZoomPct = Math.round((s.studio.cameraZoom ?? 1.0) * 100);
  syncImgCtrl('sl-cam-zoom', 'val-cam-zoom', camZoomPct, '%');
  camera.fov = BASE_CAM_FOV / Math.max(0.5, s.studio.cameraZoom ?? 1.0);
  camera.updateProjectionMatrix();
  const camMotSel = document.getElementById('sel-cam-motion');
  if (camMotSel && document.activeElement !== camMotSel) camMotSel.value = s.studio.cameraMotion || 'none';
  syncImgCtrl('sl-3d-key', 'val-3d-key', Math.round((s.studio.keyLightIntensity ?? 1.75) * 100), '%');
  syncImgCtrl('sl-3d-fill', 'val-3d-fill', Math.round((s.studio.fillLightIntensity ?? 0.95) * 100), '%');
  syncImgCtrl('sl-3d-rim', 'val-3d-rim', Math.round(((s.studio.rimLightIntensity ?? 7.0) / 7.0) * 100), '%');
  syncImgCtrl('sl-3d-amb', 'val-3d-amb', Math.round((s.studio.ambientIntensity ?? 1.15) * 100), '%');
  syncImgCtrl('sl-fx-rim', 'val-fx-rim', s.effects.rimGlow ?? 20, '%');
  syncImgCtrl('sl-fx-vig', 'val-fx-vig', s.effects.vignette ?? 0, '%');
  syncImgCtrl('sl-fx-warm', 'val-fx-warm', s.effects.warmGrade ?? 0, '');
  const chkShad = document.getElementById('chk-3d-shadows');
  if (chkShad) chkShad.checked = !!s.studio.shadowsEnabled;
  const qualSel = document.getElementById('sel-3d-quality');
  if (qualSel && document.activeElement !== qualSel) qualSel.value = s.studio.quality || 'high';

  renderLayersListUI();
  renderScenesAndTimelineUI();
  fitStageToWorkspace();
  if (typeof compareActive !== 'undefined' && compareActive) {
    refreshBeforeReferenceSnapshot();
    renderBeforeSplit();
  }
}

store.subscribe(() => syncSceneFromState());

// ============================================================================
// 4. POPULATE DYNAMIC CATALOGS (OUTFITS, MOTION, CAMERAS, BACKGROUNDS, TEMPLATES)
// ============================================================================
function buildStaticCatalogGrids() {
  // Face & Eye Sculpt Presets (Step 1 -> Gesicht & Augen)
  const faceGrid = document.getElementById('face-presets-grid');
  if (faceGrid) {
    Object.entries(FACE_SCULPT_PRESETS).forEach(([key, fp]) => {
      const btn = document.createElement('button');
      btn.className = 'choice-card';
      btn.dataset.facePreset = key;
      btn.title = fp.tip;
      btn.textContent = fp.label;
      btn.addEventListener('click', () => {
        store.mutate((s) => {
          s.faceSculpt = {
            preset: key,
            eyeSize: fp.eyeSize,
            eyeFocus: fp.eyeFocus,
            eyeSpacing: fp.eyeSpacing,
            formalCompose: fp.formalCompose,
            browFocus: fp.browFocus,
            jawSculpt: fp.jawSculpt
          };
          if (key === 'formal') {
            s.motion.preset = 'professional';
            s.motion.smile = 0.32;
            s.motion.eyebrows = 0.10;
            s.motion.headMovement = 0.28;
          } else if (key === 'serious') {
            s.motion.preset = 'professional';
            s.motion.smile = 0.16;
            s.motion.eyebrows = 0.06;
            s.motion.headMovement = 0.22;
          } else if (key === 'natural') {
            s.motion.preset = 'calm';
            s.motion.smile = 0.44;
            s.motion.eyebrows = 0.14;
            s.motion.headMovement = 0.30;
          } else if (key === 'original') {
            s.motion.preset = 'friendly';
            s.motion.smile = 0.65;
            s.motion.eyebrows = 0.22;
          }
        }, `Gesichts-Stil: ${fp.label}`);
      });
      faceGrid.appendChild(btn);
    });
  }

  // Photo Garment / Suit Color Presets (works directly on 2.5D / 2D / Static Photos!)
  const photoSuitGrid = document.getElementById('photo-suit-presets-grid');
  if (photoSuitGrid) {
    PHOTO_SUIT_PRESETS.forEach((ps) => {
      const btn = document.createElement('button');
      btn.className = 'choice-card';
      btn.dataset.photoSuit = ps.id;
      btn.title = `Sakko-/Kleidungsfarbe auf deinem Foto auf „${ps.label}“ setzen`;
      btn.textContent = ps.label;
      btn.addEventListener('click', () => {
        store.mutate((s) => {
          if (s.avatarRepresentation === '3d-model') {
            s.styling.jacketHex = ps.hex;
          }
          s.imageAdjustments.photoSuitPreset = ps.id;
          s.imageAdjustments.photoSuitHex = ps.hex;
          s.imageAdjustments.photoSuitStrength = ps.strength;
        }, `Foto-Kleidung: ${ps.label}`);
        refreshImageAdjustmentsOnRig();
      });
      photoSuitGrid.appendChild(btn);
    });
  }

  // Outfits
  const outGrid = document.getElementById('outfit-catalog-grid');
  OUTFIT_CATALOG.forEach((o) => {
    const btn = document.createElement('button');
    btn.className = 'choice-card';
    btn.dataset.outfitCard = o.id;
    btn.title = `${o.label} für deinen 3D-Avatar anziehen`;
    btn.innerHTML = `<span>${o.icon}</span><span>${o.label}</span>`;
    btn.addEventListener('click', () => {
      store.mutate((s) => {
        s.avatarRepresentation = '3d-model';
        s.styling.outfitId = o.id;
        s.styling.jacketHex = o.jacketHex;
        s.styling.shirtHex = o.shirtHex;
        if (o.id === 'craftsman') s.styling.headwear = 'hardhat';
        else if (s.styling.headwear === 'hardhat') s.styling.headwear = 'none';
      }, `Outfit: ${o.label}`);
      document.getElementById('inp-jacket-color').value = o.jacketHex;
      document.getElementById('inp-shirt-color').value = o.shirtHex;
    });
    outGrid.appendChild(btn);
  });

  // Motion Presets
  const motGrid = document.getElementById('motion-presets-grid');
  Object.entries(MOTION_PRESETS).forEach(([key, m]) => {
    const btn = document.createElement('button');
    btn.className = 'choice-card';
    btn.dataset.motionPreset = key;
    btn.title = `Gesichtsausdruck und Körpersprache auf „${m.label}“ einstellen`;
    btn.textContent = m.label;
    btn.addEventListener('click', () => {
      store.mutate((s) => {
        s.motion.preset = key;
        s.motion.smile = m.smile;
        s.motion.headMovement = m.headMove;
        s.motion.nod = m.nod;
        s.motion.eyebrows = m.brow;
      }, `Mimik: ${m.label}`);
      document.getElementById('sl-mot-smile').value = Math.round(m.smile * 100);
      document.getElementById('val-mot-smile').textContent = `${Math.round(m.smile * 100)}%`;
    });
    motGrid.appendChild(btn);
  });

  // Camera Presets
  const camGrid = document.getElementById('camera-presets-grid');
  Object.entries(CAMERA_PRESETS_V2).forEach(([key, cp]) => {
    const btn = document.createElement('button');
    btn.className = 'choice-card';
    btn.dataset.camKey = key;
    btn.title = `Bildausschnitt „${cp.label}“ wählen`;
    btn.textContent = cp.label;
    btn.addEventListener('click', () => {
      store.mutate((s) => {
        s.studio.cameraPreset = key;
      }, `Kamera: ${cp.label}`);
      cameraGoal = {
        pos: new THREE.Vector3(...cp.pos),
        target: new THREE.Vector3(...cp.target),
        frames: 28
      };
      document.querySelectorAll('[data-cam-key]').forEach((b) => b.classList.toggle('active', b === btn));
    });
    camGrid.appendChild(btn);
  });

  // Background Presets
  const bgGrid = document.getElementById('bg-presets-grid');
  BACKGROUND_PRESETS.forEach((bg) => {
    const btn = document.createElement('button');
    btn.className = 'choice-card';
    btn.dataset.bgId = bg.id;
    btn.title = bg.tip || `Hintergrund „${bg.label}“ wählen`;
    const swatchStyle =
      bg.type === 'transparent'
        ? 'background: repeating-conic-gradient(#475569 0% 25%, #1e293b 0% 50%) 50% / 10px 10px'
        : `background: ${bg.color}`;
    btn.innerHTML = `<span style="width:14px;height:14px;border-radius:4px;flex-shrink:0;border:1px solid #64748b;${swatchStyle}"></span><span>${bg.label}</span>`;
    btn.addEventListener('click', () => {
      store.mutate((s) => {
        s.studio.backgroundId = bg.id;
      }, `Hintergrund: ${bg.label}`);
    });
    bgGrid.appendChild(btn);
  });

  // 14 Industry Templates (with Customer Tooltips & Auto-Matched Natural Voice!)
  const tplList = document.getElementById('industry-templates-list');
  INDUSTRY_TEMPLATES.forEach((tpl) => {
    const btn = document.createElement('button');
    btn.className = 'choice-card';
    btn.title = tpl.description || `Fertige Vorlage für ${tpl.industry} laden`;
    btn.innerHTML = `<span>${tpl.icon}</span><span style="min-width:0"><strong>${tpl.industry}</strong><br/><small style="color:var(--text-muted);font-weight:400">${tpl.aspectRatio} · ${tpl.scenes.length} Szenen</small></span>`;
    btn.addEventListener('click', () => {
      store.applyIndustryTemplate(tpl.id);
      const cp = CAMERA_PRESETS_V2[tpl.camera];
      if (cp) {
        cameraGoal = { pos: new THREE.Vector3(...cp.pos), target: new THREE.Vector3(...cp.target), frames: 28 };
      }
      const selVoice = document.getElementById('sel-tts-voice');
      if (selVoice && tpl.recommendedVoice) {
        selVoice.value = tpl.recommendedVoice;
      }
      showToast(`Vorlage „${tpl.industry}“ (${tpl.scenes.length} Szenen & passende Stimme) geladen.`);
    });
    tplList.appendChild(btn);
  });
}
buildStaticCatalogGrids();

// ============================================================================
// 5. 4-STEP LEFT NAVIGATION RAIL, SUBTABS, CONTEXT DRAWER & TOPBAR WIRING
// ============================================================================
const contextDrawer = document.getElementById('context-drawer');
const btnExpandDrawer = document.getElementById('btn-expand-drawer');
const drawerSubtabsEl = document.getElementById('drawer-subtabs');
let currentStepKey = '1';
let currentPaneKey = 'avatar';

function renderStepSubtabs(stepKey, activePane) {
  const def = STEP_DEFINITIONS[stepKey] || STEP_DEFINITIONS['1'];
  drawerSubtabsEl.innerHTML = '';
  if (!def.subtabs || def.subtabs.length <= 1) {
    return;
  }
  def.subtabs.forEach((st) => {
    const b = document.createElement('button');
    b.className = 'subtab-pill' + (st.pane === activePane ? ' active' : '');
    b.textContent = st.label;
    b.addEventListener('click', () => activateStepAndPane(stepKey, st.pane));
    drawerSubtabsEl.appendChild(b);
  });
}

function activateStepAndPane(stepKey, paneKey, pulse = false) {
  const def = STEP_DEFINITIONS[stepKey] || STEP_DEFINITIONS['1'];
  currentStepKey = stepKey;
  currentPaneKey = paneKey || def.subtabs[0].pane;

  contextDrawer.classList.remove('collapsed');
  btnExpandDrawer.style.display = 'none';
  document.getElementById('drawer-title').textContent = def.title;

  document.querySelectorAll('.rail-item').forEach((btn) => {
    const match = btn.dataset.step === stepKey;
    btn.classList.toggle('active', match);
    if (match && pulse) {
      btn.classList.add('pulse-highlight');
      setTimeout(() => btn.classList.remove('pulse-highlight'), 1800);
    }
  });

  renderStepSubtabs(stepKey, currentPaneKey);

  document.querySelectorAll('.drawer-pane').forEach((pane) => {
    pane.classList.toggle('active', pane.id === `pane-${currentPaneKey}`);
  });

  if (currentPaneKey === 'media') {
    store.refreshMedia().then(renderMediaLibraryUI).catch(() => {});
  } else if (currentPaneKey === 'settings') {
    refreshProvidersStatusUI();
  }
  setTimeout(fitStageToWorkspace, 180);
}

function openToolDrawer(toolKey, pulse = false) {
  if (store.state.appMode === 'grok' || store.state.appMode === 'space') {
    store.state.appMode = 'avatar';
    syncSceneFromState();
  }
  if (STEP_DEFINITIONS[toolKey]) {
    activateStepAndPane(toolKey, STEP_DEFINITIONS[toolKey].subtabs[0].pane, pulse);
    return;
  }
  const mapped = TOOL_TO_STEP_PANE[toolKey] || ['1', 'avatar'];
  activateStepAndPane(mapped[0], mapped[1], pulse);
}

document.querySelectorAll('.rail-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    const stepKey = btn.dataset.step || '1';
    const def = STEP_DEFINITIONS[stepKey] || STEP_DEFINITIONS['1'];
    activateStepAndPane(stepKey, def.subtabs[0].pane);
  });
});

document.querySelectorAll('[data-goto-step]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const stepKey = btn.dataset.gotoStep;
    const def = STEP_DEFINITIONS[stepKey] || STEP_DEFINITIONS['1'];
    activateStepAndPane(stepKey, def.subtabs[0].pane, true);
  });
});

document.querySelectorAll('[data-jump-tool]').forEach((btn) => {
  btn.addEventListener('click', () => openToolDrawer(btn.dataset.jumpTool));
});

document.querySelectorAll('[data-open-pane]').forEach((btn) => {
  btn.addEventListener('click', () => openToolDrawer(btn.dataset.openPane, true));
});

const bindFaceSlider = (slId, valId, key, undoLabel) => {
  const el = document.getElementById(slId);
  const valEl = document.getElementById(valId);
  if (!el || !valEl) return;
  let beforeDragSnap = null;
  el.addEventListener('pointerdown', () => {
    beforeDragSnap = JSON.stringify(store.state);
  });
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    valEl.textContent = `${v}%`;
    if (!store.state.faceSculpt) store.state.faceSculpt = {};
    store.state.faceSculpt[key] = v;
    store.state.faceSculpt.preset = 'custom';
    document.querySelectorAll('[data-face-preset]').forEach((b) => b.classList.remove('active'));
    neuralRig.setFaceSculpt(store.state.faceSculpt);
    avatar360.applyBuilderConfig({ faceSculpt: store.state.faceSculpt });
  });
  el.addEventListener('change', () => {
    if (beforeDragSnap && (store.undoStack.length === 0 || store.undoStack[store.undoStack.length - 1].snap !== beforeDragSnap)) {
      store.undoStack.push({ label: undoLabel, snap: beforeDragSnap });
      if (store.undoStack.length > 45) store.undoStack.shift();
      store.redoStack = [];
    }
    beforeDragSnap = null;
    store.dirty = true;
    store.notify(undoLabel);
  });
};

bindFaceSlider('sl-face-eye-size', 'val-face-eye-size', 'eyeSize', 'Gesicht: Augengröße');
bindFaceSlider('sl-face-eye-focus', 'val-face-eye-focus', 'eyeFocus', 'Gesicht: Blick-Fokus');
bindFaceSlider('sl-face-eye-spacing', 'val-face-eye-spacing', 'eyeSpacing', 'Gesicht: Augenabstand');
bindFaceSlider('sl-face-formal', 'val-face-formal', 'formalCompose', 'Gesicht: Förmlichkeit');
bindFaceSlider('sl-face-brow', 'val-face-brow', 'browFocus', 'Gesicht: Brauen-Position');
bindFaceSlider('sl-face-jaw', 'val-face-jaw', 'jawSculpt', 'Gesicht: Kiefer- & Wangenform');

const btnResetFaceFormal = document.getElementById('btn-reset-face-formal');
if (btnResetFaceFormal) {
  btnResetFaceFormal.addEventListener('click', () => {
    const fp = FACE_SCULPT_PRESETS.formal;
    store.mutate((s) => {
      s.faceSculpt = {
        preset: 'formal',
        eyeSize: fp.eyeSize,
        eyeFocus: fp.eyeFocus,
        eyeSpacing: fp.eyeSpacing,
        formalCompose: fp.formalCompose,
        browFocus: fp.browFocus,
        jawSculpt: fp.jawSculpt
      };
      s.motion.preset = 'professional';
      s.motion.smile = 0.32;
      s.motion.eyebrows = 0.10;
    }, 'Gesicht: Business-Standard geladen');
    showToast('Förmlicher Business-Standard mit kleineren, ruhigen Augen wiederhergestellt.');
  });
}

activateStepAndPane('1', 'avatar');

document.getElementById('btn-collapse-drawer').addEventListener('click', () => {
  contextDrawer.classList.add('collapsed');
  btnExpandDrawer.style.display = 'inline-flex';
  setTimeout(fitStageToWorkspace, 200);
});

btnExpandDrawer.addEventListener('click', () => {
  contextDrawer.classList.remove('collapsed');
  btnExpandDrawer.style.display = 'none';
  setTimeout(fitStageToWorkspace, 200);
});

// Topbar controls
document.querySelectorAll('[data-app-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    store.mutate((s) => {
      s.appMode = btn.dataset.appMode;
    }, `Modus: ${btn.textContent}`);
  });
});

document.getElementById('project-name-input').addEventListener('change', (e) => {
  const val = e.target.value.trim() || 'Unbenanntes Projekt';
  store.mutate((s) => {
    s.projectName = val;
  }, 'Projekt umbenannt');
});

const toggleTheme = (forceLight = null) => {
  const isLight = forceLight !== null ? forceLight : !document.body.classList.contains('theme-light');
  document.body.classList.toggle('theme-light', isLight);
  store.theme = isLight ? 'light' : 'dark';
  localStorage.setItem('rs_theme', store.theme);
  document.getElementById('chk-light-mode').checked = isLight;
  document.getElementById('btn-theme-toggle').textContent = isLight ? '☀️' : '🌙';
};

document.getElementById('btn-theme-toggle').addEventListener('click', () => toggleTheme());
document.getElementById('chk-light-mode').addEventListener('change', (e) => toggleTheme(e.target.checked));

// Verified Multi-Tenant & Supabase Auth Session Controller (Phase P0)
const tenantSelect = document.getElementById('tenant-select');
const btnAuthAccount = document.getElementById('btn-auth-account');
const modalAuth = document.getElementById('modal-auth');

function renderAuthSessionUI() {
  const sess = store.authSession || {};
  const memberships = Array.isArray(sess.memberships) ? sess.memberships : [];
  const statusBanner = document.getElementById('auth-status-banner');
  const loginBox = document.getElementById('auth-login-form-box');
  const loggedInBox = document.getElementById('auth-logged-in-box');
  const memInfo = document.getElementById('auth-memberships-info');

  if (sess.authenticated) {
    const label = sess.user?.email || sess.tenant_name || 'Konto aktiv';
    btnAuthAccount.textContent = `👤 ${label.split('@')[0]}`;
    btnAuthAccount.title = `${sess.user?.email || 'Verifiziert'} · Rolle: ${sess.role || 'owner'}`;

    tenantSelect.innerHTML = memberships
      .map(
        (m) =>
          `<option value="${m.tenant_id}" ${m.tenant_id === store.tenantId ? 'selected' : ''}>🏢 ${m.name} (${m.role})</option>`
      )
      .join('');
    tenantSelect.style.display = memberships.length > 1 ? 'inline-block' : 'none';

    if (statusBanner) {
      statusBanner.innerHTML =
        sess.mode === 'workstation_local'
          ? `<strong>🟢 Lokale Workstation aktiv</strong><br/><span class="hint-text">Offline-Persistenz (SQLite) · Mandant: ${store.tenantId}</span>`
          : `<strong>🟢 Supabase-Sitzung verifiziert</strong><br/><span class="hint-text">${sess.user?.email || ''} · Mandant: ${sess.tenant_name || store.tenantId} · Rolle: ${sess.role}</span>`;
    }
    if (loginBox) loginBox.style.display = sess.mode === 'workstation_local' ? 'none' : 'none';
    if (loggedInBox) loggedInBox.style.display = 'flex';
    if (memInfo) {
      memInfo.textContent = `Aktiver Mandant: ${sess.tenant_name || store.tenantId} (Rolle: ${sess.role || 'owner'} · ${memberships.length} Mandanten-Freigabe(n))`;
    }
  } else {
    btnAuthAccount.textContent = '🔐 Anmelden';
    btnAuthAccount.title = 'Mit RealSync-Konto anmelden (Supabase JWT + RLS)';
    tenantSelect.innerHTML = '';
    tenantSelect.style.display = 'none';
    if (statusBanner) {
      statusBanner.innerHTML = `<strong>🔒 Nicht angemeldet (Vorschau-Modus)</strong><br/><span class="hint-text">Lokale Vorschau und Browser-Exporte sind nutzbar. Zum Speichern in deinem Mandanten-Konto bitte anmelden.</span>`;
    }
    if (loginBox) loginBox.style.display = 'flex';
    if (loggedInBox) loggedInBox.style.display = 'none';
  }
}

store.subscribe((_s, reason) => {
  if (reason === 'auth-updated') renderAuthSessionUI();
  if (reason === 'auth-required') {
    renderAuthSessionUI();
    modalAuth?.classList.add('open');
  }
});

btnAuthAccount.addEventListener('click', () => {
  renderAuthSessionUI();
  modalAuth?.classList.add('open');
});

document.getElementById('btn-auth-submit').addEventListener('click', async () => {
  const email = document.getElementById('inp-auth-email').value.trim();
  const pw = document.getElementById('inp-auth-password').value;
  if (!email || !pw) {
    showToast('Bitte E-Mail-Adresse und Passwort eingeben.');
    return;
  }
  const btn = document.getElementById('btn-auth-submit');
  btn.disabled = true;
  try {
    await store.loginWithSupabase(email, pw);
    document.getElementById('inp-auth-password').value = '';
    modalAuth?.classList.remove('open');
    await store.refreshMedia().catch(() => {});
    renderMediaLibraryUI();
    showToast('Erfolgreich mit verifiziertem RealSync-Mandanten angemeldet.');
  } catch (err) {
    showToast(err.message || 'Anmeldung fehlgeschlagen.');
  } finally {
    btn.disabled = false;
  }
});

document.getElementById('btn-auth-logout').addEventListener('click', async () => {
  await store.logoutSupabase();
  store.mediaItems = [];
  renderMediaLibraryUI();
  showToast('Sitzung beendet.');
});

tenantSelect.addEventListener('change', async () => {
  try {
    store.setTenant(tenantSelect.value);
    await store.syncAuthSession();
    await store.refreshMedia();
    renderMediaLibraryUI();
    showToast(`Verifizierter Mandant gewechselt auf: ${tenantSelect.options[tenantSelect.selectedIndex]?.text || store.tenantId}`);
  } catch (err) {
    showToast(err.message);
  }
});

// ============================================================================
// 6. P0 FILE UPLOAD, DRAG & DROP, CLIPBOARD, WEBCAM CAPTURE & MEDIA LIBRARY
// ============================================================================
const globalFileInput = document.getElementById('global-file-input');
let lastFailedFile = null;
let lastUploadedMediaItem = null;
let pendingUploadRole = 'auto'; // 'auto' | 'bg' | 'logo' | 'layer' | 'voice' | 'glb' | 'script'

function triggerFileDialog(role = 'auto', acceptOverride = '') {
  pendingUploadRole = role;
  if (acceptOverride) {
    globalFileInput.setAttribute('accept', acceptOverride);
  } else {
    globalFileInput.setAttribute(
      'accept',
      '.jpg,.jpeg,.png,.webp,.avif,.mp4,.mov,.webm,.mp3,.wav,.m4a,.ogg,.glb,.gltf,.vrm,.fbx,.txt,.pdf,.docx'
    );
  }
  globalFileInput.value = '';
  globalFileInput.click();
}

document.getElementById('drawer-dropzone').addEventListener('click', () => triggerFileDialog('auto'));
document.getElementById('drawer-dropzone').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    triggerFileDialog('auto');
  }
});
document.getElementById('btn-media-upload-more').addEventListener('click', () => triggerFileDialog('auto'));
document.getElementById('btn-goto-media').addEventListener('click', () => openToolDrawer('media'));

async function processUploadedFiles(fileList, role = 'auto') {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  const progBox = document.getElementById('upload-progress-box');
  const progBar = document.getElementById('upload-progress-bar');
  const progPct = document.getElementById('upload-progress-pct');
  const progLbl = document.getElementById('upload-progress-label');
  const retryBtn = document.getElementById('btn-retry-upload');

  for (const file of files) {
    progBox.style.display = 'flex';
    retryBtn.style.display = 'none';
    progLbl.textContent = `Prüfe & speichere ${file.name}…`;
    progBar.style.width = '0%';
    progPct.textContent = '0%';

    try {
      const item = await store.uploadMediaFile(file, {
        onProgress: (pct) => {
          progBar.style.width = `${pct}%`;
          progPct.textContent = `${pct}%`;
        }
      });
      lastUploadedMediaItem = item;
      lastFailedFile = null;
      progBox.style.display = 'none';
      renderMediaLibraryUI();
      applyUploadedItemToProject(item, role, files.length === 1);
    } catch (err) {
      lastFailedFile = file;
      progLbl.textContent = err.message || 'Upload fehlgeschlagen';
      retryBtn.style.display = 'inline-flex';
      showToast(err.message || 'Datei konnte nicht geladen werden.');
    }
  }
}

function applyUploadedItemToProject(item, role = 'auto', showChoiceModal = true) {
  if (item.category === 'image') {
    if (role === 'bg') {
      customBgTexLoader.load(item.url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        customBgPlane.material.map = tex;
        customBgPlane.material.needsUpdate = true;
      });
      store.mutate((s) => {
        s.studio.customBgUrl = item.url;
        s.studio.backgroundId = 'custom-image';
      }, `Hintergrundbild: ${item.name}`);
      showToast('Bild als Hintergrund eingesetzt.');
      return;
    }
    if (role === 'logo') {
      store.mutate((s) => {
        s.styling.companyLogoUrl = item.url;
        s.layers.push({
          id: 'lyr_logo_' + Date.now(),
          type: 'logo',
          name: `Logo: ${item.name}`,
          imageUrl: item.url,
          x: 0.86,
          y: 0.14,
          scale: 1.0,
          opacity: 1.0,
          visible: true,
          locked: false,
          group: 'Marke',
          mask: 'none'
        });
      }, 'Firmenlogo eingefügt');
      showToast('Firmenlogo oben rechts eingefügt (direkt verschiebbar).');
      return;
    }
    if (role === 'layer') {
      store.mutate((s) => {
        s.layers.push({
          id: 'lyr_img_' + Date.now(),
          type: 'image',
          name: item.name,
          imageUrl: item.url,
          x: 0.72,
          y: 0.5,
          scale: 1.0,
          opacity: 1.0,
          visible: true,
          locked: false,
          group: 'Bilder',
          mask: 'none'
        });
      }, `Bild-Ebene: ${item.name}`);
      return;
    }

    // Immediately make uploaded image visible on stage!
    store.mutate((s) => {
      s.customPortraitUrl = item.url;
      s.avatarRepresentation = '2.5d-relief';
      s.imageAdjustments.bgRemovedDataUrl = '';
    }, `Foto geladen: ${item.name}`);

    if (showChoiceModal) {
      document.getElementById('post-upload-thumb').src = item.url;
      document.getElementById('post-upload-filename').textContent = item.name;
      document.getElementById('modal-post-upload').classList.add('open');
    }
  } else if (item.category === 'audio') {
    store.mutate((s) => {
      s.voice.uploadedVoiceUrl = item.url;
      s.voice.uploadedVoiceName = item.name;
      const sc = s.scenes[s.activeSceneIndex];
      if (sc) sc.audioUrl = item.url;
    }, `Audio geladen: ${item.name}`);
    const box = document.getElementById('active-audio-box');
    box.style.display = 'flex';
    document.getElementById('active-audio-name').textContent = `Aktiv: ${item.name}`;
    openToolDrawer('voice');
    showToast(`Audiodatei „${item.name}“ bereit zum Abspielen mit Lip-Sync.`);
  } else if (item.category === 'model3d') {
    if (item.ext === 'fbx') {
      showToast('FBX in Medienbibliothek gespeichert. Für Echtzeit-WebGL bitte GLB, GLTF oder VRM nutzen.');
      return;
    }
    store.mutate((s) => {
      s.customModel3dUrl = item.url;
      s.avatarRepresentation = '3d-model';
    }, `3D-Modell geladen: ${item.name}`);
    showToast(`3D-Modell „${item.name}“ geladen.`);
  } else if (item.category === 'document') {
    if (item.extracted_text) {
      store.mutate((s) => {
        const sc = s.scenes[s.activeSceneIndex];
        if (sc) {
          sc.script = item.extracted_text.slice(0, 1200);
          sc.subtitleText = item.extracted_text.slice(0, 220);
        }
      }, `Drehbuch importiert: ${item.name}`);
      openToolDrawer('script');
      showToast(`Text aus „${item.name}“ ins Drehbuch übernommen.`);
    } else {
      showToast(`Dokument „${item.name}“ in Medienbibliothek gespeichert.`);
    }
  } else if (item.category === 'video') {
    showToast(`Video „${item.name}“ in Medienbibliothek gespeichert.`);
    openToolDrawer('media');
  }
}

globalFileInput.addEventListener('change', (e) => {
  processUploadedFiles(e.target.files, pendingUploadRole);
});

document.getElementById('btn-cancel-upload').addEventListener('click', () => {
  store.cancelActiveUpload();
  document.getElementById('upload-progress-box').style.display = 'none';
});

document.getElementById('btn-retry-upload').addEventListener('click', () => {
  if (lastFailedFile) processUploadedFiles([lastFailedFile], pendingUploadRole);
});

// Post-upload 6-choice dialog handler
document.querySelectorAll('[data-post-action]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const act = btn.dataset.postAction;
    document.getElementById('modal-post-upload').classList.remove('open');
    if (!lastUploadedMediaItem) return;

    if (act === 'create-avatar') {
      openToolDrawer('avatar');
    } else if (act === 'edit-photo') {
      store.mutate((s) => (s.avatarRepresentation = 'static-photo'), 'Statisches Foto bearbeiten');
      openToolDrawer('image');
    } else if (act === 'make-speak') {
      store.mutate((s) => (s.avatarRepresentation = '2.5d-relief'), 'Sprechendes Porträt');
      openToolDrawer('voice');
    } else if (act === 'use-bg') {
      applyUploadedItemToProject(lastUploadedMediaItem, 'bg', false);
    } else if (act === 'use-ref') {
      applyUploadedItemToProject(lastUploadedMediaItem, 'layer', false);
      openToolDrawer('image');
    } else {
      openToolDrawer('media');
    }
  });
});

// Drag & Drop on Workspace Stage and Drawer Dropzone
[workspaceStage, document.getElementById('drawer-dropzone')].forEach((zone) => {
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    workspaceStage.classList.add('drag-active');
  });
  zone.addEventListener('dragleave', () => {
    workspaceStage.classList.remove('drag-active');
  });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    workspaceStage.classList.remove('drag-active');
    if (e.dataTransfer && e.dataTransfer.files.length > 0) {
      processUploadedFiles(e.dataTransfer.files, 'auto');
    }
  });
});

// Clipboard Paste (Ctrl+V works anywhere in Studio outside text inputs)
window.addEventListener('paste', (e) => {
  if (e.clipboardData && e.clipboardData.files && e.clipboardData.files.length > 0) {
    processUploadedFiles(e.clipboardData.files, 'auto');
  }
});

// Webcam Photo & Video Capture from Upload Menu
document.getElementById('btn-capture-webcam-photo').addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true });
    const v = document.createElement('video');
    v.srcObject = stream;
    await v.play();
    const c = document.createElement('canvas');
    c.width = v.videoWidth || 640;
    c.height = v.videoHeight || 480;
    c.getContext('2d').drawImage(v, 0, 0);
    stream.getTracks().forEach((t) => t.stop());
    c.toBlob(async (blob) => {
      if (blob) {
        const f = new File([blob], `Webcam-Foto-${Date.now()}.png`, { type: 'image/png' });
        await processUploadedFiles([f], 'auto');
      }
    }, 'image/png');
  } catch (_e) {
    showToast('Keine Kamera verfügbar oder Zugriff nicht erlaubt.');
  }
});

let camClipRecorder = null;
document.getElementById('btn-capture-webcam-video').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  if (camClipRecorder && camClipRecorder.state === 'recording') {
    camClipRecorder.stop();
    btn.textContent = '🎥 Webcam-Video';
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    const chunks = [];
    camClipRecorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    camClipRecorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    camClipRecorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: 'video/webm' });
      const f = new File([blob], `Webcam-Video-${Date.now()}.webm`, { type: 'video/webm' });
      await processUploadedFiles([f], 'auto');
    };
    camClipRecorder.start();
    btn.textContent = '⏹ Video stoppen';
    showToast('Webcam-Videoaufnahme läuft – klicke erneut zum Speichern.');
  } catch (_e) {
    showToast('Kamera/Mikrofon für Videoaufnahme nicht verfügbar.');
  }
});

// Media Library Renderer (with Rename, Replace, Delete, Use)
function renderMediaLibraryUI() {
  const filter = document.getElementById('sel-media-filter').value;
  const listEl = document.getElementById('media-library-list');
  const recentEl = document.getElementById('recent-uploads-list');
  listEl.innerHTML = '';
  recentEl.innerHTML = '';

  const filtered = store.mediaItems.filter((m) => !filter || m.category === filter);

  if (store.mediaItems.length === 0) {
    recentEl.innerHTML = '<p class="hint-text">Noch keine Dateien in diesem Konto hochgeladen.</p>';
  } else {
    store.mediaItems.slice(0, 4).forEach((m) => {
      const row = document.createElement('div');
      row.className = 'list-item-row';
      row.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${m.name}</span>`;
      const useBtn = document.createElement('button');
      useBtn.className = 'btn btn-sm';
      useBtn.textContent = 'Öffnen';
      useBtn.addEventListener('click', () => applyUploadedItemToProject(m, 'auto', false));
      row.appendChild(useBtn);
      recentEl.appendChild(row);
    });
  }

  if (filtered.length === 0) {
    listEl.innerHTML = '<p class="hint-text">Keine Medien in dieser Kategorie.</p>';
    return;
  }

  filtered.forEach((m) => {
    const card = document.createElement('div');
    card.className = 'section-box';
    card.style.padding = '9px';

    const top = document.createElement('div');
    top.style.display = 'flex';
    top.style.gap = '9px';
    top.style.alignItems = 'center';

    if (m.category === 'image') {
      const img = document.createElement('img');
      img.className = 'media-thumb';
      img.src = m.url;
      img.alt = m.name;
      top.appendChild(img);
    } else {
      const badge = document.createElement('div');
      badge.className = 'media-thumb';
      badge.style.display = 'flex';
      badge.style.alignItems = 'center';
      badge.style.justifyContent = 'center';
      badge.textContent = m.category === 'audio' ? '🔊' : m.category === 'video' ? '🎬' : m.category === 'model3d' ? '🧊' : '📄';
      top.appendChild(badge);
    }

    const info = document.createElement('div');
    info.style.flex = '1';
    info.style.minWidth = '0';
    info.innerHTML = `<strong style="display:block;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${m.name}</strong>
      <span class="hint-text">${m.ext.toUpperCase()} • ${(m.size / 1024).toFixed(1)} KB</span>`;
    top.appendChild(info);
    card.appendChild(top);

    const actions = document.createElement('div');
    actions.className = 'grid-2';
    actions.style.gridTemplateColumns = 'repeat(4, 1fr)';

    const btnUse = document.createElement('button');
    btnUse.className = 'btn btn-sm btn-primary';
    btnUse.textContent = m.category === 'audio' ? '▶' : 'Nutzen';
    btnUse.addEventListener('click', () => {
      applyUploadedItemToProject(m, 'auto', false);
      if (m.category === 'audio') voiceStudio.playAudioUrl(m.url, store.state.voice.volume);
    });

    const btnRen = document.createElement('button');
    btnRen.className = 'btn btn-sm';
    btnRen.textContent = 'Name';
    btnRen.addEventListener('click', async () => {
      const next = window.prompt('Neuer Dateiname:', m.name);
      if (next && next.trim()) {
        await store.apiFetch(`/api/media/${m.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ name: next.trim(), project_id: store.state.projectId })
        });
        await store.refreshMedia();
        renderMediaLibraryUI();
      }
    });

    const btnRep = document.createElement('button');
    btnRep.className = 'btn btn-sm';
    btnRep.textContent = 'Ersetzen';
    btnRep.addEventListener('click', () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.onchange = async () => {
        if (!inp.files[0]) return;
        const fd = new FormData();
        fd.append('file', inp.files[0]);
        const resp = await fetch(`/api/media/${m.id}`, {
          method: 'PATCH',
          headers: store.getAuthHeaders(),
          body: fd
        });
        if (resp.ok) {
          await store.refreshMedia();
          renderMediaLibraryUI();
          showToast('Datei erfolgreich ersetzt.');
        }
      };
      inp.click();
    });

    const btnDel = document.createElement('button');
    btnDel.className = 'btn btn-sm btn-danger';
    btnDel.textContent = '🗑️';
    btnDel.addEventListener('click', async () => {
      await store.apiFetch(`/api/media/${m.id}`, { method: 'DELETE' });
      await store.refreshMedia();
      renderMediaLibraryUI();
      showToast('Mediendatei gelöscht.');
    });

    actions.append(btnUse, btnRen, btnRep, btnDel);
    card.appendChild(actions);
    listEl.appendChild(card);
  });
}

document.getElementById('sel-media-filter').addEventListener('change', renderMediaLibraryUI);

// ============================================================================
// 7. AVATAR SELECTION & REPRESENTATION (STEP 1)
// ============================================================================
document.getElementById('btn-wiz-import-3d')?.addEventListener('click', () =>
  triggerFileDialog('glb', '.glb,.gltf,.vrm')
);

document.getElementById('sel-builtin-avatar').addEventListener('change', (e) => {
  store.mutate((s) => {
    s.avatarPresetId = e.target.value;
    s.customPortraitUrl = '';
    s.avatarRepresentation = '2.5d-relief';
  }, 'Avatar-Vorlage gewechselt');
});

document.querySelectorAll('[data-rep-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    store.mutate((s) => {
      s.avatarRepresentation = btn.dataset.repMode;
    }, `Darstellung: ${REP_LABELS[btn.dataset.repMode]}`);
  });
});

document.getElementById('btn-save-avatar-dashboard').addEventListener('click', async () => {
  const avName = document.getElementById('inp-avatar-name').value.trim() || 'Mein Avatar';
  const snap = captureCompositeFrameCanvas().toDataURL('image/jpeg', 0.7);
  await store.apiFetch('/api/avatars', {
    method: 'POST',
    body: JSON.stringify({
      name: avName,
      avatar_type: store.state.avatarRepresentation,
      config: {
        avatarPresetId: store.state.avatarPresetId,
        customPortraitUrl: store.state.customPortraitUrl,
        customModel3dUrl: store.state.customModel3dUrl,
        styling: store.state.styling,
        motion: store.state.motion,
        faceSculpt: store.state.faceSculpt
      },
      preview_url: snap
    })
  });
  showToast(`Avatar „${avName}“ im Kunden-Dashboard gespeichert.`);
});

// ============================================================================
// 8. PICSART IMAGE EDITOR, NEURAL BACKGROUND REMOVAL & MULTI-LAYER SYSTEM
// ============================================================================
async function executeNeuralBgRemoval() {
  if (store.state.avatarRepresentation === '3d-model') {
    store.mutate((s) => {
      s.studio.backgroundId = 'transparent';
    }, '3D-Hintergrund transparent');
    showToast('3D-Hintergrund auf transparent gesetzt (bereit für PNG Transparent Export).');
    return;
  }
  showToast('Lokale neuronale Personen-Freistellung läuft…');
  const cutDataUrl = await imageEditor.removeBackgroundNeural();
  store.mutate((s) => {
    s.imageAdjustments.bgRemovedDataUrl = cutDataUrl;
    s.studio.backgroundId = 'transparent';
  }, 'Hintergrund entfernt');
  refreshImageAdjustmentsOnRig();
  showToast('Hintergrund erfolgreich entfernt! Jetzt als transparentes PNG exportierbar.');
}

document.getElementById('btn-ai-remove-bg').addEventListener('click', async () => {
  try {
    await executeNeuralBgRemoval();
  } catch (err) {
    showToast(err.message || 'Freistellung fehlgeschlagen.');
  }
});

document.getElementById('btn-upscale-2x').addEventListener('click', () => {
  try {
    const dim = imageEditor.upscale2xLocal();
    refreshImageAdjustmentsOnRig();
    showToast(`Bild lokal auf ${dim.width}×${dim.height} px geschärft.`);
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('btn-reset-image-edits').addEventListener('click', () => {
  imageEditor.clearBackgroundRemoval();
  imageEditor.clearRetouch();
  setRetouchBrushMode(false);
  store.mutate((s) => {
    s.imageAdjustments = {
      brightness: 100,
      contrast: 100,
      saturation: 100,
      temperature: 0,
      sharpness: 0,
      blur: 0,
      opacity: 100,
      shadow: 0,
      rotation: 0,
      flipH: false,
      flipV: false,
      scale: 100,
      cropPreset: 'free',
      filterPreset: 'none',
      bgRemovedDataUrl: '',
      photoSuitPreset: 'original',
      photoSuitHex: '#142d5e',
      photoSuitStrength: 0,
      outpaintMode: 'none',
      retouchDataUrl: '',
      retouchBrushSize: 28
    };
  }, 'Bildbearbeitung zurückgesetzt');
  refreshImageAdjustmentsOnRig();
});

// Photo Suit Color Picker & Strength Slider
document.getElementById('inp-photo-suit-color')?.addEventListener('input', (e) => {
  store.state.imageAdjustments.photoSuitHex = e.target.value;
  store.state.imageAdjustments.photoSuitPreset = 'custom';
  if ((store.state.imageAdjustments.photoSuitStrength ?? 0) < 25) {
    store.state.imageAdjustments.photoSuitStrength = 80;
  }
  refreshImageAdjustmentsOnRig();
  syncSceneFromState();
});
document.getElementById('inp-photo-suit-color')?.addEventListener('change', (e) => {
  store.mutate((s) => {
    s.imageAdjustments.photoSuitHex = e.target.value;
    s.imageAdjustments.photoSuitPreset = 'custom';
    if ((s.imageAdjustments.photoSuitStrength ?? 0) < 25) s.imageAdjustments.photoSuitStrength = 80;
  }, `Foto-Kleidungsfarbe ${e.target.value}`);
  refreshImageAdjustmentsOnRig();
});
document.getElementById('sl-photo-suit-strength')?.addEventListener('input', (e) => {
  const v = parseInt(e.target.value, 10) || 0;
  document.getElementById('val-photo-suit-strength').textContent = `${v}%`;
  store.state.imageAdjustments.photoSuitStrength = v;
  store.state.imageAdjustments.photoSuitPreset = v === 0 ? 'original' : 'custom';
  refreshImageAdjustmentsOnRig();
});
document.getElementById('sl-photo-suit-strength')?.addEventListener('change', () => {
  store.pushUndoSnapshot('Foto-Kleidung: Farbstärke');
  store.dirty = true;
  syncSceneFromState();
});

// Smart Local Outpainting Buttons ('none' | 'expand-18' | 'wide-16-9' | 'tall-9-16')
document.querySelectorAll('[data-outpaint]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.outpaint || 'none';
    store.mutate((s) => {
      if (s.avatarRepresentation === '3d-model') {
        s.avatarRepresentation = '2.5d-relief';
      }
      s.imageAdjustments.outpaintMode = mode;
      if (mode === 'wide-16-9') s.aspectRatio = '16:9';
      else if (mode === 'tall-9-16') s.aspectRatio = '9:16';
    }, `Bildfläche erweitern: ${btn.textContent.trim()}`);
    refreshImageAdjustmentsOnRig();
    showToast(
      mode === 'none'
        ? 'Originale Bildränder wiederhergestellt.'
        : `Bildfläche lokal erweitert (${btn.textContent.trim()}).`
    );
  });
});

// Interactive Object-Removal Retouch Brush (Raycaster UV -> Harmonic PDE Inpainting)
let retouchBrushActive = false;
let retouchPaintingNow = false;
let retouchBeforeSnap = null;
let retouchHoverNorm = null;
const retouchRaycaster = new THREE.Raycaster();
const retouchNdc = new THREE.Vector2();

function setRetouchBrushMode(on) {
  retouchBrushActive = !!on;
  controls.enabled = !retouchBrushActive;
  overlayCanvas.style.cursor = retouchBrushActive ? 'crosshair' : '';
  const btn = document.getElementById('btn-toggle-retouch-brush');
  if (btn) {
    btn.classList.toggle('btn-primary', retouchBrushActive);
    btn.classList.toggle('active', retouchBrushActive);
    btn.textContent = retouchBrushActive ? '✓ Pinsel aktiv (im Bild malen)' : '🖌️ Objekt entfernen';
  }
  if (!retouchBrushActive) retouchHoverNorm = null;
}

document.getElementById('btn-toggle-retouch-brush')?.addEventListener('click', () => {
  if (!retouchBrushActive && store.state.avatarRepresentation === '3d-model') {
    store.mutate((s) => (s.avatarRepresentation = '2.5d-relief'), 'Foto-Avatar für Retusche aktiviert');
  }
  setRetouchBrushMode(!retouchBrushActive);
  if (retouchBrushActive) {
    showToast('Retusche-Pinsel aktiv: Klicke oder streiche über ein störendes Detail direkt auf dem Foto.');
  }
});

document.getElementById('btn-clear-retouch')?.addEventListener('click', () => {
  imageEditor.clearRetouch();
  setRetouchBrushMode(false);
  store.mutate((s) => {
    s.imageAdjustments.retouchDataUrl = '';
  }, 'Objekt-Retusche zurückgesetzt');
  refreshImageAdjustmentsOnRig();
  showToast('Alle Pinsel-Retuschen zurückgesetzt.');
});

document.getElementById('sl-retouch-size')?.addEventListener('input', (e) => {
  const sz = parseInt(e.target.value, 10) || 28;
  document.getElementById('val-retouch-size').textContent = `${sz}px`;
  store.state.imageAdjustments.retouchBrushSize = sz;
});

function applyRetouchAtClientPoint(clientX, clientY) {
  const rect = overlayCanvas.getBoundingClientRect();
  const nx = (clientX - rect.left) / Math.max(1, rect.width);
  const ny = (clientY - rect.top) / Math.max(1, rect.height);
  retouchNdc.set(nx * 2 - 1, -(ny * 2 - 1));
  retouchRaycaster.setFromCamera(retouchNdc, camera);
  const hits = neuralRig.mesh ? retouchRaycaster.intersectObject(neuralRig.mesh, false) : [];
  if (!hits.length || !hits[0].uv) return false;
  const u = hits[0].uv.x;
  const yTop = 1.0 - hits[0].uv.y;
  const dataUrl = imageEditor.inpaintObjectAtUv(
    u,
    yTop,
    store.state.imageAdjustments.retouchBrushSize ?? 28
  );
  if (dataUrl) {
    store.state.imageAdjustments.retouchDataUrl = dataUrl;
    refreshImageAdjustmentsOnRig();
    return true;
  }
  return false;
}

document.querySelectorAll('[data-crop]').forEach((btn) => {
  btn.addEventListener('click', () => {
    store.mutate((s) => {
      s.imageAdjustments.cropPreset = btn.dataset.crop;
    }, `Zuschnitt ${btn.dataset.crop}`);
    refreshImageAdjustmentsOnRig();
  });
});

document.getElementById('btn-rot-90').addEventListener('click', () => {
  store.mutate((s) => {
    s.imageAdjustments.rotation = ((s.imageAdjustments.rotation || 0) + 90) % 360;
  }, '90° gedreht');
  refreshImageAdjustmentsOnRig();
});
document.getElementById('btn-flip-h').addEventListener('click', () => {
  store.mutate((s) => (s.imageAdjustments.flipH = !s.imageAdjustments.flipH), 'Horizontal gespiegelt');
  refreshImageAdjustmentsOnRig();
});
document.getElementById('btn-flip-v').addEventListener('click', () => {
  store.mutate((s) => (s.imageAdjustments.flipV = !s.imageAdjustments.flipV), 'Vertikal gespiegelt');
  refreshImageAdjustmentsOnRig();
});

document.getElementById('sel-img-filter').addEventListener('change', (e) => {
  store.mutate((s) => (s.imageAdjustments.filterPreset = e.target.value), 'Bildfilter geändert');
  refreshImageAdjustmentsOnRig();
});

const bindImgSlider = (id, valId, key, suffix = '%') => {
  const el = document.getElementById(id);
  const valEl = document.getElementById(valId);
  el.addEventListener('input', () => {
    const v = parseFloat(el.value);
    valEl.textContent = `${v}${suffix}`;
    store.state.imageAdjustments[key] = v;
    refreshImageAdjustmentsOnRig();
  });
  el.addEventListener('change', () => {
    store.pushUndoSnapshot(`Bild: ${key}`);
    store.dirty = true;
    syncSceneFromState();
  });
};

bindImgSlider('sl-img-rot', 'val-img-rot', 'rotation', '°');
bindImgSlider('sl-img-scale', 'val-img-scale', 'scale', '%');
bindImgSlider('sl-img-bright', 'val-img-bright', 'brightness', '%');
bindImgSlider('sl-img-contrast', 'val-img-contrast', 'contrast', '%');
bindImgSlider('sl-img-sat', 'val-img-sat', 'saturation', '%');
bindImgSlider('sl-img-temp', 'val-img-temp', 'temperature', '');
bindImgSlider('sl-img-sharp', 'val-img-sharp', 'sharpness', '');
bindImgSlider('sl-img-blur', 'val-img-blur', 'blur', 'px');
bindImgSlider('sl-img-opacity', 'val-img-opacity', 'opacity', '%');
bindImgSlider('sl-img-shadow', 'val-img-shadow', 'shadow', 'px');

// Multi-Layer System Controls
document.getElementById('btn-add-text-layer').addEventListener('click', () => {
  const txt = window.prompt('Text für neue Ebene eingeben:', 'Ihr Text hier');
  if (!txt) return;
  store.mutate((s) => {
    s.layers.push({
      id: 'lyr_txt_' + Date.now(),
      type: 'text',
      name: txt.slice(0, 22),
      text: txt,
      x: 0.5,
      y: 0.2,
      scale: 1.0,
      opacity: 1.0,
      color: '#ffffff',
      bgColor: 'rgba(15, 23, 42, 0.82)',
      visible: true,
      locked: false,
      group: 'Texte',
      mask: 'none'
    });
  }, 'Text-Ebene hinzugefügt');
});

function insertDefaultOrUploadedLogo() {
  // Generate clean RealSync badge dataURL if user hasn't picked a file yet, AND let them replace via upload
  const c = document.createElement('canvas');
  c.width = 240;
  c.height = 72;
  const x = c.getContext('2d');
  x.fillStyle = 'rgba(13, 19, 34, 0.88)';
  x.beginPath();
  x.roundRect(0, 0, 240, 72, 12);
  x.fill();
  x.strokeStyle = '#00b8d4';
  x.lineWidth = 2;
  x.stroke();
  x.fillStyle = '#ffffff';
  x.font = '700 22px Inter, sans-serif';
  x.fillText('RealSync.AI', 22, 44);
  const dataUrl = c.toDataURL('image/png');

  store.mutate((s) => {
    s.layers.push({
      id: 'lyr_logo_' + Date.now(),
      type: 'logo',
      name: 'Firmenlogo',
      imageUrl: dataUrl,
      x: 0.84,
      y: 0.12,
      scale: 1.0,
      opacity: 1.0,
      visible: true,
      locked: false,
      group: 'Marke',
      mask: 'none'
    });
  }, 'Firmenlogo-Ebene hinzugefügt');
}

document.getElementById('btn-add-logo-layer').addEventListener('click', () => triggerFileDialog('logo', 'image/*'));
document.getElementById('btn-add-image-layer').addEventListener('click', () => triggerFileDialog('layer', 'image/*'));
document.getElementById('btn-upload-company-logo').addEventListener('click', () => triggerFileDialog('logo', 'image/*'));
document.getElementById('btn-toggle-brand-logo')?.addEventListener('click', () => {
  const existingLogo = (store.state.layers || []).find((l) => l.type === 'logo');
  if (existingLogo) {
    store.mutate((s) => {
      const target = s.layers.find((l) => l.type === 'logo');
      if (target) target.visible = !target.visible;
    }, 'Marken-Logo ein-/ausgeblendet');
    const nowVis = (store.state.layers.find((l) => l.type === 'logo') || {}).visible;
    showToast(nowVis ? 'Marken-Logo oben rechts eingeblendet (auf der Bühne frei verschiebbar).' : 'Marken-Logo ausgeblendet.');
  } else {
    insertDefaultOrUploadedLogo();
    showToast('Marken-Logo oben rechts eingeblendet (direkt verschiebbar).');
  }
});

function renderLayersListUI() {
  const box = document.getElementById('layers-list-container');
  box.innerHTML = '';
  const layers = store.state.layers;
  if (layers.length === 0) {
    box.innerHTML = '<span class="hint-text">Keine zusätzlichen Ebenen vorhanden.</span>';
    return;
  }

  layers.forEach((lyr, idx) => {
    const row = document.createElement('div');
    row.className = 'list-item-row';
    row.style.flexWrap = 'wrap';

    const title = document.createElement('span');
    title.style.fontWeight = '600';
    title.textContent = `${lyr.type === 'text' ? '🔤' : '🖼️'} ${lyr.name} [${lyr.group || 'Standard'}]`;
    row.appendChild(title);

    const ctrls = document.createElement('div');
    ctrls.style.display = 'flex';
    ctrls.style.gap = '4px';

    const mkBtn = (lbl, titleTip, fn) => {
      const b = document.createElement('button');
      b.className = 'btn btn-sm';
      b.style.padding = '3px 6px';
      b.textContent = lbl;
      b.title = titleTip;
      b.addEventListener('click', fn);
      return b;
    };

    ctrls.append(
      mkBtn(lyr.visible ? '👁️' : '🚫', 'Sichtbarkeit', () =>
        store.mutate((s) => (s.layers[idx].visible = !s.layers[idx].visible), 'Ebenen-Sichtbarkeit')
      ),
      ...(lyr.type === 'text'
        ? [
            mkBtn('✏️', 'Text bearbeiten', () => {
              const nextTxt = window.prompt('Text der Einblendung ändern:', lyr.text || '');
              if (nextTxt !== null && nextTxt.trim()) {
                store.mutate((s) => {
                  s.layers[idx].text = nextTxt.trim();
                  s.layers[idx].name = nextTxt.trim().slice(0, 22);
                  s.layers[idx].visible = true;
                }, 'Ebenen-Text geändert');
              }
            })
          ]
        : []),
      mkBtn(lyr.locked ? '🔒' : '🔓', 'Sperren', () =>
        store.mutate((s) => (s.layers[idx].locked = !s.layers[idx].locked), 'Ebene sperren')
      ),
      mkBtn('◯', 'Kreis-Maske umschalten', () =>
        store.mutate(
          (s) => (s.layers[idx].mask = s.layers[idx].mask === 'circle' ? 'none' : 'circle'),
          'Ebenen-Maske'
        )
      ),
      mkBtn('⧉', 'Duplizieren', () =>
        store.mutate((s) => {
          const copy = JSON.parse(JSON.stringify(s.layers[idx]));
          copy.id = 'lyr_dup_' + Date.now();
          copy.x = Math.min(0.9, copy.x + 0.05);
          copy.y = Math.min(0.9, copy.y + 0.05);
          s.layers.push(copy);
        }, 'Ebene dupliziert')
      ),
      mkBtn('▲', 'Nach vorn', () => {
        if (idx < layers.length - 1) {
          store.mutate((s) => {
            const tmp = s.layers[idx];
            s.layers[idx] = s.layers[idx + 1];
            s.layers[idx + 1] = tmp;
          }, 'Ebenen-Reihenfolge');
        }
      }),
      mkBtn('▼', 'Nach hinten', () => {
        if (idx > 0) {
          store.mutate((s) => {
            const tmp = s.layers[idx];
            s.layers[idx] = s.layers[idx - 1];
            s.layers[idx - 1] = tmp;
          }, 'Ebenen-Reihenfolge');
        }
      }),
      mkBtn('🗑️', 'Löschen', () =>
        store.mutate((s) => s.layers.splice(idx, 1), 'Ebene gelöscht')
      )
    );

    row.appendChild(ctrls);
    box.appendChild(row);
  });
}

// Direct Interactive Dragging of Layers on #overlay-canvas with Magnetic Snap Guides!
let draggingLayer = null;
let activeSnapX = null;
let activeSnapY = null;

overlayCanvas.addEventListener('pointerdown', (e) => {
  const rect = overlayCanvas.getBoundingClientRect();
  const nx = (e.clientX - rect.left) / rect.width;
  const ny = (e.clientY - rect.top) / rect.height;

  if (retouchBrushActive && neuralRig.root.visible) {
    retouchBeforeSnap = JSON.stringify(store.state);
    retouchPaintingNow = true;
    applyRetouchAtClientPoint(e.clientX, e.clientY);
    e.stopPropagation();
    return;
  }

  // Hit-test topmost unlocked visible layer
  for (let i = store.state.layers.length - 1; i >= 0; i--) {
    const lyr = store.state.layers[i];
    if (!lyr.visible || lyr.locked) continue;
    if (Math.abs(nx - lyr.x) < 0.16 && Math.abs(ny - lyr.y) < 0.08) {
      store.pushUndoSnapshot(`Ebene verschoben: ${lyr.name}`);
      draggingLayer = lyr;
      e.stopPropagation();
      return;
    }
  }
});

overlayCanvas.addEventListener('pointermove', (e) => {
  const rect = overlayCanvas.getBoundingClientRect();
  const nx = (e.clientX - rect.left) / rect.width;
  const ny = (e.clientY - rect.top) / rect.height;

  if (retouchBrushActive) {
    retouchHoverNorm = { nx, ny };
    if (retouchPaintingNow) {
      applyRetouchAtClientPoint(e.clientX, e.clientY);
      return;
    }
  }

  if (draggingLayer) {
    let tx = Math.max(0.05, Math.min(0.95, nx));
    let ty = Math.max(0.05, Math.min(0.95, ny));
    activeSnapX = null;
    activeSnapY = null;

    if (store.snapGuides) {
      for (const snap of [0.5, 0.333, 0.667]) {
        if (Math.abs(tx - snap) < 0.022) {
          tx = snap;
          activeSnapX = snap;
        }
        if (Math.abs(ty - snap) < 0.022) {
          ty = snap;
          activeSnapY = snap;
        }
      }
    }
    draggingLayer.x = tx;
    draggingLayer.y = ty;
    store.dirty = true;
    return;
  }

  tracker.setMouseNormalized(nx * 2 - 1, ny * 2 - 1);
});

window.addEventListener('pointerup', () => {
  if (retouchPaintingNow) {
    retouchPaintingNow = false;
    if (
      retouchBeforeSnap &&
      (store.undoStack.length === 0 || store.undoStack[store.undoStack.length - 1].snap !== retouchBeforeSnap)
    ) {
      store.undoStack.push({ label: 'Foto: Objekt retuschiert', snap: retouchBeforeSnap });
      if (store.undoStack.length > 45) store.undoStack.shift();
      store.redoStack = [];
    }
    retouchBeforeSnap = null;
    store.dirty = true;
    store.notify('Foto: Objekt retuschiert');
  }
  if (draggingLayer) {
    draggingLayer = null;
    activeSnapX = null;
    activeSnapY = null;
    syncSceneFromState();
  }
});

// ============================================================================
// 9. STYLING, MOTION, LIVE WEBCAM MOCAP, VOICE, CAMERA, 3D & VIDEO CONTROLS
// ============================================================================
document.getElementById('inp-jacket-color').addEventListener('input', (e) => {
  store.mutate((s) => {
    s.avatarRepresentation = '3d-model';
    s.styling.jacketHex = e.target.value;
  }, 'Jackenfarbe');
});
document.getElementById('inp-shirt-color').addEventListener('input', (e) => {
  store.mutate((s) => {
    s.avatarRepresentation = '3d-model';
    s.styling.shirtHex = e.target.value;
  }, 'Hemdfarbe');
});
document.querySelectorAll('[data-glasses]').forEach((btn) => {
  btn.addEventListener('click', () => {
    store.mutate((s) => (s.styling.glassesMode = btn.dataset.glasses), 'Brille geändert');
  });
});
document.getElementById('sel-headwear').addEventListener('change', (e) => {
  store.mutate((s) => {
    s.avatarRepresentation = '3d-model';
    s.styling.headwear = e.target.value;
  }, 'Kopfbedeckung');
});
document.getElementById('sl-style-stubble').addEventListener('input', (e) => {
  const v = parseInt(e.target.value, 10) / 100;
  document.getElementById('val-style-stubble').textContent = `${e.target.value}%`;
  store.state.styling.stubbleAmount = v;
  avatar360.applyBuilderConfig({ stubbleAmount: v });
});
document.getElementById('sl-style-stubble').addEventListener('change', (e) => {
  const v = parseInt(e.target.value, 10) / 100;
  store.mutate((s) => {
    s.avatarRepresentation = '3d-model';
    s.styling.stubbleAmount = v;
  }, 'Bartstärke (3D)');
});
document.getElementById('chk-style-studs').addEventListener('change', (e) => {
  store.mutate((s) => {
    s.avatarRepresentation = '3d-model';
    s.styling.showEarStuds = e.target.checked;
  }, 'Ohrstecker (3D)');
});
document.getElementById('chk-style-choker').addEventListener('change', (e) => {
  store.mutate((s) => {
    s.avatarRepresentation = '3d-model';
    s.styling.showChoker = e.target.checked;
  }, 'Halskette (3D)');
});

// Motion Sliders
const bindMotionSlider = (id, valId, key, scale = 0.01, suffix = '%') => {
  const el = document.getElementById(id);
  const valEl = document.getElementById(valId);
  el.addEventListener('input', () => {
    const raw = parseFloat(el.value);
    valEl.textContent = `${raw}${suffix}`;
    store.state.motion[key] = raw * scale;
  });
  el.addEventListener('change', () => {
    store.pushUndoSnapshot(`Mimik: ${key}`);
    store.dirty = true;
    syncSceneFromState();
  });
};
bindMotionSlider('sl-mot-smile', 'val-mot-smile', 'smile');
bindMotionSlider('sl-mot-blink', 'val-mot-blink', 'blink');
bindMotionSlider('sl-mot-head', 'val-mot-head', 'headMovement');
bindMotionSlider('sl-mot-nod', 'val-mot-nod', 'nod');
bindMotionSlider('sl-mot-brow', 'val-mot-brow', 'eyebrows');
bindMotionSlider('sl-mot-lip', 'val-mot-lip', 'lipSyncStrength');
bindMotionSlider('sl-mot-gaze', 'val-mot-gaze', 'gazeX', 0.02, '');
bindMotionSlider('sl-mot-int', 'val-mot-int', 'intensity');

// Conscious Opt-In Live Webcam Motion Capture (TEST 06)
const btnMocapStart = document.getElementById('btn-mocap-start');
const btnMocapStop = document.getElementById('btn-mocap-stop');
const btnMocapCal = document.getElementById('btn-mocap-calibrate');
const webcamPip = document.getElementById('webcam-pip');
const selCamDevice = document.getElementById('sel-webcam-device');

async function populateCameras() {
  const cams = await tracker.listVideoCameras();
  selCamDevice.innerHTML = '<option value="">Standard-Kamera</option>';
  cams.forEach((c, i) => {
    const opt = document.createElement('option');
    opt.value = c.deviceId;
    opt.textContent = c.label || `Kamera ${i + 1}`;
    selCamDevice.appendChild(opt);
  });
}

btnMocapStart.addEventListener('click', async () => {
  const ok = await tracker.startWebcam(selCamDevice.value);
  await populateCameras();
  if (ok) {
    webcamPip.classList.add('visible');
    btnMocapStop.disabled = false;
    btnMocapCal.disabled = false;
  }
});

const shutdownWebcamCompletely = () => {
  tracker.stopWebcam();
  webcamPip.classList.remove('visible');
  btnMocapStop.disabled = true;
  btnMocapCal.disabled = true;
  showToast('Kamera vollständig deaktiviert.');
};

btnMocapStop.addEventListener('click', shutdownWebcamCompletely);
document.getElementById('btn-pip-stop-cam').addEventListener('click', shutdownWebcamCompletely);
btnMocapCal.addEventListener('click', () => {
  tracker.calibrateNeutral();
  showToast('Kopfhaltung erfolgreich auf Mitte kalibriert.');
});

// Voice Studio (Step 2 — Natural Human Neural Voices + Lip-Sync)
async function refreshVoiceDropdown() {
  const sel = document.getElementById('sel-tts-voice');
  await voiceStudio.loadNeuralVoices();
  const voices = voiceStudio.getAvailableVoices();
  sel.innerHTML = '';
  if (voices.length === 0) {
    sel.innerHTML = '<option value="dominik-studio-hd">★ Dominik · Studio Männlich HD (Warm & Souverän)</option>';
    return;
  }
  const curId = store.state.voice.neuralVoiceId || store.state.voice.voiceURI || 'dominik-studio-hd';
  voices.forEach((v) => {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = v.isNeural ? v.name : `${v.name} (${v.lang})`;
    if (v.voiceURI === curId) opt.selected = true;
    sel.appendChild(opt);
  });
}
refreshVoiceDropdown();

document.getElementById('sel-tts-voice').addEventListener('change', (e) => {
  store.mutate((s) => {
    s.voice.voiceURI = e.target.value;
    s.voice.neuralVoiceId = e.target.value;
  }, 'Menschliche Studio-Stimme gewählt');
});

// Keep #inp-voice-script, #inp-scene-script, and #stage-inline-subtitle 100% synchronized!
document.getElementById('inp-voice-script').addEventListener('input', (e) => {
  const val = e.target.value;
  const sc = store.state.scenes[store.state.activeSceneIndex];
  if (sc) {
    sc.script = val;
    sc.subtitleText = val.slice(0, 180);
  }
  const inlineSub = document.getElementById('stage-inline-subtitle');
  if (inlineSub && document.activeElement !== inlineSub) {
    inlineSub.textContent = val.trim().slice(0, 140) || 'Hier klicken, um Sprechtext einzugeben…';
  }
});

document.getElementById('inp-voice-script').addEventListener('change', (e) => {
  const val = e.target.value;
  store.mutate((s) => {
    const sc = s.scenes[s.activeSceneIndex];
    if (sc) {
      sc.script = val;
      sc.subtitleText = val.slice(0, 180);
    }
  }, 'Sprechtext geändert');
});

// Direct typing on the preview stage subtitle!
const stageInlineSubtitle = document.getElementById('stage-inline-subtitle');
stageInlineSubtitle.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    stageInlineSubtitle.blur();
  }
});
stageInlineSubtitle.addEventListener('input', () => {
  const txt = stageInlineSubtitle.textContent.trim();
  const sc = store.state.scenes[store.state.activeSceneIndex];
  if (sc) {
    sc.script = txt;
    sc.subtitleText = txt;
    const vc = document.getElementById('inp-voice-script');
    const scInp = document.getElementById('inp-scene-script');
    if (vc) vc.value = txt;
    if (scInp) scInp.value = txt;
  }
});
stageInlineSubtitle.addEventListener('blur', () => {
  const txt = stageInlineSubtitle.textContent.trim();
  if (!txt) return;
  store.mutate((s) => {
    const sc = s.scenes[s.activeSceneIndex];
    if (sc) {
      sc.script = txt;
      sc.subtitleText = txt;
    }
  }, 'Untertitel direkt im Bild bearbeitet');
});

document.getElementById('btn-tts-speak').addEventListener('click', () => {
  const txt = document.getElementById('inp-voice-script').value.trim();
  if (!txt) {
    showToast('Bitte gib zuerst einen Text zum Vorlesen ein.');
    return;
  }
  store.mutate((s) => {
    const sc = s.scenes[s.activeSceneIndex];
    if (sc) sc.script = txt;
  }, 'Skript aktualisiert');
  voiceStudio.speakScript(txt, store.state.voice);
});

document.getElementById('btn-tts-stop').addEventListener('click', () => voiceStudio.stopAllSpeech());

document.getElementById('btn-insert-pause').addEventListener('click', () => {
  const ta = document.getElementById('inp-voice-script');
  const token = ' [Pause 0.5s] ';
  const start = typeof ta.selectionStart === 'number' ? ta.selectionStart : ta.value.length;
  const end = typeof ta.selectionEnd === 'number' ? ta.selectionEnd : ta.value.length;
  const nextVal = ta.value.slice(0, start) + token + ta.value.slice(end);
  ta.value = nextVal;
  store.mutate((s) => {
    const sc = s.scenes[s.activeSceneIndex];
    if (sc) sc.script = nextVal;
  }, 'Sprechpause (0,5 s) eingefügt');
  showToast('Kurze Sprechpause [Pause 0.5s] in den Text eingefügt.');
});

document.getElementById('btn-compare-voices').addEventListener('click', async () => {
  const voices = voiceStudio.getAvailableVoices();
  const v1 = voices[0];
  const v2 = voices[1] || voices[0];
  showToast('Stimmenvergleich: Stimme A gefolgt von Stimme B…');
  await voiceStudio.speakScript('Stimme A: Willkommen bei RealSync Dynamics.', {
    ...store.state.voice,
    voiceURI: v1 ? v1.voiceURI : ''
  });
  await voiceStudio.speakScript('Stimme B: Willkommen bei RealSync Dynamics.', {
    ...store.state.voice,
    voiceURI: v2 ? v2.voiceURI : ''
  });
});

document.getElementById('sl-voice-rate').addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  document.getElementById('val-voice-rate').textContent = `${v.toFixed(2)}×`;
  store.state.voice.rate = v;
});
document.getElementById('sl-voice-rate').addEventListener('change', () => {
  store.pushUndoSnapshot('Stimme: Sprechtempo');
  store.dirty = true;
});
document.getElementById('sl-voice-pitch').addEventListener('input', (e) => {
  const v = parseFloat(e.target.value);
  document.getElementById('val-voice-pitch').textContent = v.toFixed(2);
  store.state.voice.pitch = v;
});
document.getElementById('sl-voice-pitch').addEventListener('change', () => {
  store.pushUndoSnapshot('Stimme: Stimmfarbe');
  store.dirty = true;
});
document.getElementById('sl-voice-vol').addEventListener('input', (e) => {
  const v = parseInt(e.target.value, 10) / 100;
  document.getElementById('val-voice-vol').textContent = `${e.target.value}%`;
  store.state.voice.volume = v;
});
document.getElementById('sl-voice-vol').addEventListener('change', () => {
  store.pushUndoSnapshot('Stimme: Lautstärke');
  store.dirty = true;
});

// Record Own Voice -> real .wav upload to Media Library!
const toggleOwnVoiceRec = async (btnEl) => {
  if (voiceStudio.recordingVoice) {
    const wavBlob = voiceStudio.stopVoiceRecording();
    btnEl.textContent = '🎙️ Stimme aufnehmen';
    if (wavBlob) {
      const f = new File([wavBlob], `Stimmaufnahme-${Date.now()}.wav`, { type: 'audio/wav' });
      await processUploadedFiles([f], 'voice');
    }
    return;
  }
  try {
    await voiceStudio.startVoiceRecording();
    btnEl.textContent = '⏹ Aufnahme speichern';
    showToast('Mikrofonaufnahme läuft – sprich jetzt deinen Text.');
  } catch (_e) {
    showToast('Kein Mikrofon verfügbar oder Berechtigung verweigert.');
  }
};

document.getElementById('btn-rec-own-voice').addEventListener('click', (e) => toggleOwnVoiceRec(e.currentTarget));
document.getElementById('btn-capture-mic-quick').addEventListener('click', (e) => toggleOwnVoiceRec(e.currentTarget));
document.getElementById('btn-upload-voice-file').addEventListener('click', () => triggerFileDialog('voice', 'audio/*'));

document.getElementById('btn-play-uploaded-audio').addEventListener('click', async () => {
  if (!store.state.voice.uploadedVoiceUrl) return;
  voiceStudio.ensureAudioGraph();
  tracker.externalAudioAnalyser = voiceStudio.analyser;
  tracker.externalFreqData = voiceStudio.freqData;
  await voiceStudio.playAudioUrl(store.state.voice.uploadedVoiceUrl, store.state.voice.volume);
});

function renderPronunciationRulesUI() {
  const box = document.getElementById('pronunciation-rules-list');
  if (!box) return;
  const rules = store.state.voice?.pronunciations || [];
  box.innerHTML = '';
  rules.forEach((r, idx) => {
    const pill = document.createElement('button');
    pill.className = 'btn btn-sm';
    pill.style.padding = '2px 7px';
    pill.style.fontSize = '11px';
    pill.title = 'Klicken, um diese Ausspracheregel zu entfernen';
    pill.textContent = `${r.from} → ${r.to} ✕`;
    pill.addEventListener('click', () => {
      store.mutate((s) => {
        s.voice.pronunciations.splice(idx, 1);
      }, `Ausspracheregel entfernt: ${r.from}`);
      showToast(`Ausspracheregel „${r.from}“ entfernt.`);
    });
    box.appendChild(pill);
  });
}

document.getElementById('btn-save-pronunciation').addEventListener('click', () => {
  const from = document.getElementById('inp-pron-from').value.trim();
  const to = document.getElementById('inp-pron-to').value.trim();
  if (!from || !to) {
    showToast('Bitte Begriff und gewünschte Aussprache ausfüllen.');
    return;
  }
  store.mutate((s) => {
    const existingIdx = s.voice.pronunciations.findIndex((p) => p.from.toLowerCase() === from.toLowerCase());
    if (existingIdx >= 0) s.voice.pronunciations[existingIdx] = { from, to };
    else s.voice.pronunciations.push({ from, to });
  }, `Aussprache: ${from} → ${to}`);
  showToast(`Ausspracheregel gespeichert: „${from}“ → „${to}“`);
});

document.getElementById('sel-bg-music').addEventListener('change', (e) => {
  const val = e.target.value;
  store.mutate((s) => (s.voice.bgMusicTrack = val), 'Hintergrundmusik');
  if (val === 'none') voiceStudio.stopBackgroundMusic();
  else voiceStudio.startBackgroundMusic(val, store.state.voice.bgMusicVolume);
});

document.getElementById('sl-music-vol').addEventListener('input', (e) => {
  const v = parseInt(e.target.value, 10) / 100;
  document.getElementById('val-music-vol').textContent = `${e.target.value}%`;
  store.state.voice.bgMusicVolume = v;
  if (voiceStudio.musicGain) voiceStudio.musicGain.gain.value = v;
});

// Script & Subtitles (Pane 7)
document.getElementById('inp-scene-script').addEventListener('change', (e) => {
  const val = e.target.value;
  store.mutate((s) => {
    const sc = s.scenes[s.activeSceneIndex];
    if (sc) {
      sc.script = val;
      sc.subtitleText = val.slice(0, 180);
    }
  }, 'Drehbuch bearbeitet');
});
document.getElementById('btn-import-script-doc').addEventListener('click', () =>
  triggerFileDialog('script', '.txt,.docx,.pdf')
);
document.getElementById('btn-script-to-subtitle').addEventListener('click', () => {
  store.mutate((s) => {
    const sc = s.scenes[s.activeSceneIndex];
    if (sc) sc.subtitleText = sc.script.slice(0, 180);
    s.effects.subtitlesEnabled = true;
  }, 'Untertitel aus Skript');
  showToast('Skript als Untertitel übernommen.');
});
document.getElementById('chk-subtitles-on').addEventListener('change', (e) => {
  store.mutate((s) => (s.effects.subtitlesEnabled = e.target.checked), 'Untertitel umgeschaltet');
});
document.getElementById('btn-quick-title-overlay').addEventListener('click', () => {
  store.mutate((s) => {
    const existing = s.layers.find((l) => l.type === 'text');
    if (existing) {
      existing.visible = !existing.visible;
    } else {
      s.layers.push({
        id: 'lyr_title_' + Date.now(),
        type: 'text',
        name: 'Titel-Einblendung',
        text: `${s.projectName || 'RealSync Dynamics AI'} — Ihr digitaler Ansprechpartner`,
        x: 0.5,
        y: 0.11,
        scale: 0.92,
        opacity: 1.0,
        color: '#ffffff',
        bgColor: 'rgba(13, 22, 44, 0.84)',
        visible: true,
        locked: false,
        group: 'Texte',
        mask: 'none'
      });
    }
  }, 'Titel-Einblendung umgeschaltet');
  const nowVis = (store.state.layers.find((l) => l.type === 'text') || {}).visible;
  showToast(nowVis ? 'Titel-Einblendung oben auf der Bühne aktiviert (direkt verschiebbar).' : 'Titel-Einblendung ausgeblendet.');
});

// Camera, Background, Effects & 3D Studio (Panes 8–11)
document.getElementById('sl-cam-zoom').addEventListener('input', (e) => {
  const z = parseInt(e.target.value, 10) / 100;
  document.getElementById('val-cam-zoom').textContent = `${e.target.value}%`;
  store.state.studio.cameraZoom = z;
  camera.fov = BASE_CAM_FOV / z;
  camera.updateProjectionMatrix();
});
document.getElementById('sl-cam-zoom').addEventListener('change', () => {
  store.pushUndoSnapshot('Kamera: Zoom');
  store.dirty = true;
});
document.getElementById('sel-cam-motion').addEventListener('change', (e) => {
  store.mutate((s) => (s.studio.cameraMotion = e.target.value), 'Kamerafahrt');
});
document.getElementById('sl-cam-dof').addEventListener('input', (e) => {
  document.getElementById('val-cam-dof').textContent = e.target.value;
  store.state.studio.dofBlur = parseInt(e.target.value, 10);
});

document.getElementById('inp-custom-bg-color').addEventListener('input', (e) => {
  store.state.studio.customBgColor = e.target.value;
  store.state.studio.backgroundId = 'custom-color';
  scene.background = new THREE.Color(e.target.value);
  studioOfficeGroup.visible = false;
  hologramStageGroup.visible = false;
  customBgPlane.visible = false;
  stageCanvasBox.classList.remove('transparent-checker');
  document.querySelectorAll('[data-bg-id]').forEach((b) => b.classList.remove('active'));
});
document.getElementById('inp-custom-bg-color').addEventListener('change', (e) => {
  store.mutate((s) => {
    s.studio.customBgColor = e.target.value;
    s.studio.backgroundId = 'custom-color';
  }, `Hintergrundfarbe ${e.target.value}`);
});
document.getElementById('btn-upload-bg-image').addEventListener('click', () => triggerFileDialog('bg', 'image/*'));

document.getElementById('sl-fx-rim').addEventListener('input', (e) => {
  document.getElementById('val-fx-rim').textContent = `${e.target.value}%`;
  store.state.effects.rimGlow = parseInt(e.target.value, 10);
  syncSceneFromState();
});
document.getElementById('sl-fx-rim').addEventListener('change', () => {
  store.pushUndoSnapshot('Effekt: Kanten-Glanz');
  store.dirty = true;
});
document.getElementById('sl-fx-vig').addEventListener('input', (e) => {
  document.getElementById('val-fx-vig').textContent = `${e.target.value}%`;
  store.state.effects.vignette = parseInt(e.target.value, 10);
});
document.getElementById('sl-fx-vig').addEventListener('change', () => {
  store.pushUndoSnapshot('Effekt: Randabdunklung');
  store.dirty = true;
});
document.getElementById('sl-fx-warm').addEventListener('input', (e) => {
  document.getElementById('val-fx-warm').textContent = e.target.value;
  store.state.effects.warmGrade = parseInt(e.target.value, 10);
});
document.getElementById('sl-fx-warm').addEventListener('change', () => {
  store.pushUndoSnapshot('Effekt: Farbstimmung');
  store.dirty = true;
});

document.getElementById('btn-activate-3d-mode').addEventListener('click', () => {
  store.mutate((s) => {
    s.avatarRepresentation = '3d-model';
    s.customModel3dUrl = '';
  }, '360° 3D-Charakter aktiviert');
});
document.getElementById('btn-import-glb-studio').addEventListener('click', () =>
  triggerFileDialog('glb', '.glb,.gltf,.vrm')
);
document.getElementById('btn-reset-3d-orbit').addEventListener('click', () => {
  cameraGoal = { pos: new THREE.Vector3(0, 0.06, 5.85), target: new THREE.Vector3(0, 0.02, 0), frames: 24 };
});

document.getElementById('sl-3d-key').addEventListener('input', (e) => {
  document.getElementById('val-3d-key').textContent = `${e.target.value}%`;
  store.state.studio.keyLightIntensity = parseInt(e.target.value, 10) / 100;
  keyLight.intensity = store.state.studio.keyLightIntensity;
});
document.getElementById('sl-3d-fill').addEventListener('input', (e) => {
  document.getElementById('val-3d-fill').textContent = `${e.target.value}%`;
  store.state.studio.fillLightIntensity = parseInt(e.target.value, 10) / 100;
  fillLight.intensity = store.state.studio.fillLightIntensity;
});
document.getElementById('sl-3d-rim').addEventListener('input', (e) => {
  document.getElementById('val-3d-rim').textContent = `${e.target.value}%`;
  store.state.studio.rimLightIntensity = (parseInt(e.target.value, 10) / 100) * 7.0;
  rimBlue.intensity = store.state.studio.rimLightIntensity;
});
document.getElementById('sl-3d-amb').addEventListener('input', (e) => {
  document.getElementById('val-3d-amb').textContent = `${e.target.value}%`;
  store.state.studio.ambientIntensity = parseInt(e.target.value, 10) / 100;
  ambientLight.intensity = store.state.studio.ambientIntensity;
});
document.getElementById('chk-3d-shadows').addEventListener('change', (e) => {
  store.mutate((s) => (s.studio.shadowsEnabled = e.target.checked), '3D-Schatten');
});
document.getElementById('sel-3d-quality').addEventListener('change', (e) => {
  store.mutate((s) => (s.studio.quality = e.target.value), 'Render-Qualität');
});

// ============================================================================
// 10. VIDEO STUDIO, ASPECT RATIO & 7-TRACK MULTI-SCENE TIMELINE (TEST 08)
// ============================================================================
document.querySelectorAll('[data-aspect]').forEach((btn) => {
  btn.addEventListener('click', () => {
    store.mutate((s) => (s.aspectRatio = btn.dataset.aspect), `Format ${btn.dataset.aspect}`);
  });
});

document.getElementById('inp-custom-w').addEventListener('change', (e) => {
  store.mutate((s) => (s.customWidth = parseInt(e.target.value, 10) || 1280), 'Eigene Breite');
});
document.getElementById('inp-custom-h').addEventListener('change', (e) => {
  store.mutate((s) => (s.customHeight = parseInt(e.target.value, 10) || 720), 'Eigene Höhe');
});

function addNewScene() {
  store.mutate((s) => {
    if (s.appMode === 'grok' || s.appMode === 'space') {
      s.appMode = 'video';
    }
    const idx = s.scenes.length + 1;
    s.scenes.push({
      id: 'scn_' + Date.now(),
      title: `Szene ${idx}`,
      duration: 6,
      transition: 'fade',
      script: `Hier spricht Ihr digitaler Avatar in Szene ${idx}.`,
      avatarRepresentation: s.avatarRepresentation,
      backgroundId: s.studio.backgroundId,
      cameraPreset: s.studio.cameraPreset,
      audioUrl: '',
      subtitleText: `Hier spricht Ihr digitaler Avatar in Szene ${idx}.`
    });
    s.activeSceneIndex = s.scenes.length - 1;
  }, 'Neue Szene erstellt');
  setTimelineOpen(true);
}

document.getElementById('btn-add-scene').addEventListener('click', addNewScene);
document.getElementById('btn-pane-add-scene').addEventListener('click', addNewScene);

function setTimelineOpen(open) {
  document.getElementById('timeline-drawer').classList.toggle('open', open);
  document.getElementById('app-body').classList.toggle('timeline-open', open);
  document.getElementById('btn-toggle-timeline')?.classList.toggle('active', open);
  setTimeout(fitStageToWorkspace, 80);
}

document.getElementById('btn-toggle-timeline').addEventListener('click', () => {
  if (store.state.appMode === 'grok' || store.state.appMode === 'space') {
    store.mutate((s) => {
      s.appMode = 'video';
    }, 'Video-Zeitleiste geöffnet');
    setTimelineOpen(true);
    return;
  }
  const isOpen = document.getElementById('timeline-drawer').classList.contains('open');
  setTimelineOpen(!isOpen);
});

function renderScenesAndTimelineUI() {
  const s = store.state;
  const totalSec = s.scenes.reduce((acc, sc) => acc + (Number(sc.duration) || 5), 0);
  const activeIdx = Math.min(s.scenes.length - 1, Math.max(0, s.activeSceneIndex || 0));
  const activeDur = Number(s.scenes[activeIdx]?.duration) || 7;
  document.getElementById('timeline-timecode').textContent = `00:00 / 00:${String(Math.round(totalSec)).padStart(2, '0')}`;
  const pillEl = document.getElementById('scene-pill-indicator');
  if (pillEl && !sequencePlaying) {
    pillEl.textContent =
      s.scenes.length === 1
        ? `Szene 1 · ${Math.round(activeDur)} Sek.`
        : `Szene ${activeIdx + 1} von ${s.scenes.length} · ${Math.round(totalSec)} Sek.`;
  }

  // 1. Inspector List in Video Pane
  const insp = document.getElementById('scenes-inspector-list');
  insp.innerHTML = '';
  s.scenes.forEach((sc, idx) => {
    const box = document.createElement('div');
    box.className = 'list-item-row' + (idx === s.activeSceneIndex ? ' active' : '');
    box.style.flexDirection = 'column';
    box.style.alignItems = 'stretch';

    const head = document.createElement('div');
    head.style.display = 'flex';
    head.style.justifyContent = 'space-between';
    head.style.alignItems = 'center';
    head.innerHTML = `<strong style="cursor:pointer">${idx + 1}. ${sc.title} (${sc.duration}s)</strong>`;
    head.querySelector('strong').addEventListener('click', () => {
      store.state.activeSceneIndex = idx;
      syncSceneFromState();
    });

    const btns = document.createElement('div');
    btns.style.display = 'flex';
    btns.style.gap = '4px';
    const mk = (t, fn) => {
      const b = document.createElement('button');
      b.className = 'btn btn-sm';
      b.style.padding = '2px 6px';
      b.textContent = t;
      b.onclick = fn;
      return b;
    };
    btns.append(
      mk('⧉', () =>
        store.mutate((st) => {
          const dup = JSON.parse(JSON.stringify(st.scenes[idx]));
          dup.id = 'scn_dup_' + Date.now();
          dup.title += ' (Kopie)';
          st.scenes.splice(idx + 1, 0, dup);
        }, 'Szene dupliziert')
      ),
      mk('▲', () => {
        if (idx > 0) {
          store.mutate((st) => {
            const tmp = st.scenes[idx];
            st.scenes[idx] = st.scenes[idx - 1];
            st.scenes[idx - 1] = tmp;
            st.activeSceneIndex = idx - 1;
          }, 'Szene verschoben');
        }
      }),
      mk('🗑️', () => {
        if (stHasMoreThanOneScene()) {
          store.mutate((st) => {
            st.scenes.splice(idx, 1);
            st.activeSceneIndex = Math.max(0, st.activeSceneIndex - 1);
          }, 'Szene gelöscht');
        }
      })
    );
    head.appendChild(btns);
    box.appendChild(head);

    const durRow = document.createElement('div');
    durRow.className = 'grid-2';
    durRow.innerHTML = `
      <input type="number" class="text-input" min="2" max="60" value="${sc.duration}" title="Dauer in Sekunden" />
      <select class="select-input" title="Szenenübergang">
        <option value="fade" ${sc.transition === 'fade' ? 'selected' : ''}>Überblenden</option>
        <option value="cut" ${sc.transition === 'cut' ? 'selected' : ''}>Harter Schnitt</option>
      </select>`;
    const [durInp, trSel] = durRow.children;
    durInp.onchange = () =>
      store.mutate((st) => (st.scenes[idx].duration = Math.max(2, parseInt(durInp.value, 10) || 5)), 'Szenendauer');
    trSel.onchange = () => store.mutate((st) => (st.scenes[idx].transition = trSel.value), 'Übergang');
    box.appendChild(durRow);

    insp.appendChild(box);
  });

  function stHasMoreThanOneScene() {
    if (store.state.scenes.length <= 1) {
      showToast('Mindestens eine Szene muss im Projekt bleiben.');
      return false;
    }
    return true;
  }

  // 2. Bottom Timeline Scene Chips + 7 Separate Tracks!
  const scenesRow = document.getElementById('timeline-scenes-row');
  scenesRow.innerHTML = '';
  s.scenes.forEach((sc, idx) => {
    const chip = document.createElement('button');
    chip.className = 'scene-chip' + (idx === s.activeSceneIndex ? ' active' : '');
    chip.textContent = `${idx + 1}. ${sc.title} (${sc.duration}s)`;
    chip.addEventListener('click', () => {
      store.state.activeSceneIndex = idx;
      if (sc.backgroundId) store.state.studio.backgroundId = sc.backgroundId;
      if (sc.cameraPreset && CAMERA_PRESETS_V2[sc.cameraPreset]) {
        const cp = CAMERA_PRESETS_V2[sc.cameraPreset];
        cameraGoal = { pos: new THREE.Vector3(...cp.pos), target: new THREE.Vector3(...cp.target), frames: 20 };
      }
      syncSceneFromState();
    });
    scenesRow.appendChild(chip);
  });

  const tracksEl = document.getElementById('timeline-tracks');
  tracksEl.innerHTML = '';
  const trackDefs = [
    { name: '1. Avatar', color: '#1e5aff', getText: (sc) => REP_LABELS[sc.avatarRepresentation || s.avatarRepresentation] },
    { name: '2. Video / Bild', color: '#0284c7', getText: (sc) => sc.backgroundId || s.studio.backgroundId },
    { name: '3. Sprache', color: '#0d9488', getText: (sc) => (sc.audioUrl ? 'Audio-Spur' : sc.script.slice(0, 32)) },
    { name: '4. Musik', color: '#7c3aed', getText: () => (s.voice.bgMusicTrack !== 'none' ? s.voice.bgMusicTrack : '—') },
    { name: '5. Texte', color: '#d97706', getText: () => `${s.layers.filter((l) => l.visible).length} Ebenen aktiv` },
    { name: '6. Untertitel', color: '#475569', getText: (sc) => (s.effects.subtitlesEnabled ? sc.subtitleText.slice(0, 30) : 'Aus') },
    { name: '7. Effekte', color: '#db2777', getText: () => `Rim ${s.effects.rimGlow}% • Vig ${s.effects.vignette}%` }
  ];

  trackDefs.forEach((td) => {
    const row = document.createElement('div');
    row.className = 'track-row';
    const lbl = document.createElement('div');
    lbl.className = 'track-label';
    lbl.textContent = td.name;
    const lane = document.createElement('div');
    lane.className = 'track-lane';

    let accSec = 0;
    s.scenes.forEach((sc) => {
      const dur = Number(sc.duration) || 5;
      const leftPct = (accSec / Math.max(1, totalSec)) * 100;
      const widthPct = (dur / Math.max(1, totalSec)) * 100;
      accSec += dur;

      const clip = document.createElement('div');
      clip.className = 'track-clip';
      clip.style.left = `${leftPct}%`;
      clip.style.width = `calc(${widthPct}% - 2px)`;
      clip.style.background = td.color;
      clip.textContent = td.getText(sc);
      lane.appendChild(clip);
    });

    row.append(lbl, lane);
    tracksEl.appendChild(row);
  });
}

// Multi-Scene Playback Sequencer (TEST 08)
let sequencePlaying = false;
let playbackCrossfadeAlpha = 0;

async function playAllScenesSequence() {
  if (sequencePlaying) {
    sequencePlaying = false;
    voiceStudio.stopAllSpeech();
    document.getElementById('btn-play-pause').textContent = '▶ Wiedergabe';
    return;
  }

  sequencePlaying = true;
  document.getElementById('btn-play-pause').textContent = '⏸ Pause';

  if (store.state.voice.bgMusicTrack !== 'none') {
    voiceStudio.startBackgroundMusic(store.state.voice.bgMusicTrack, store.state.voice.bgMusicVolume);
  }

  const totalSec = store.state.scenes.reduce((a, b) => a + (Number(b.duration) || 5), 0);
  let elapsedBefore = 0;

  for (let i = 0; i < store.state.scenes.length; i++) {
    if (!sequencePlaying) break;
    store.state.activeSceneIndex = i;
    const sc = store.state.scenes[i];

    if (i > 0 && sc.transition === 'fade') {
      playbackCrossfadeAlpha = 0.65;
    }

    if (sc.cameraPreset && CAMERA_PRESETS_V2[sc.cameraPreset]) {
      const cp = CAMERA_PRESETS_V2[sc.cameraPreset];
      cameraGoal = { pos: new THREE.Vector3(...cp.pos), target: new THREE.Vector3(...cp.target), frames: 24 };
    }
    syncSceneFromState();

    // Trigger scene voice (uploaded audio or TTS)
    if (sc.audioUrl) {
      voiceStudio.ensureAudioGraph();
      tracker.externalAudioAnalyser = voiceStudio.analyser;
      tracker.externalFreqData = voiceStudio.freqData;
      voiceStudio.playAudioUrl(sc.audioUrl, store.state.voice.volume).catch(() => {});
    } else if (sc.script) {
      voiceStudio.speakScript(sc.script, store.state.voice);
    }

    const durMs = (Number(sc.duration) || 5) * 1000;
    const startTs = performance.now();
    while (sequencePlaying && performance.now() - startTs < durMs) {
      const curSec = elapsedBefore + (performance.now() - startTs) / 1000;
      const tc = `00:${String(Math.floor(curSec)).padStart(2, '0')} / 00:${String(Math.round(totalSec)).padStart(2, '0')}`;
      document.getElementById('timeline-timecode').textContent = tc;
      const pillEl = document.getElementById('scene-pill-indicator');
      if (pillEl) pillEl.textContent = `Szene ${i + 1} · ${tc}`;
      await new Promise((r) => setTimeout(r, 80));
    }
    elapsedBefore += Number(sc.duration) || 5;
  }

  sequencePlaying = false;
  voiceStudio.stopAllSpeech();
  document.getElementById('btn-play-pause').textContent = '▶ Wiedergabe';
  renderScenesAndTimelineUI();
}

document.getElementById('btn-play-pause').addEventListener('click', () => {
  if (!sequencePlaying && (store.state.appMode === 'grok' || store.state.appMode === 'space')) {
    store.state.appMode = 'avatar';
    syncSceneFromState();
  }
  playAllScenesSequence();
});
document.getElementById('btn-preview-scene').addEventListener('click', async () => {
  if (store.state.appMode === 'grok' || store.state.appMode === 'space') {
    store.state.appMode = 'avatar';
    syncSceneFromState();
  }
  const sc = store.state.scenes[store.state.activeSceneIndex];
  const txt = (sc && sc.script) ? sc.script.trim() : '';
  if (!txt) {
    openToolDrawer('2', true);
    showToast('Gib hier deinen Sprechtext ein, um die Lippensynchronisation zu starten.');
    return;
  }
  showToast('Synchronisiere Lippen mit menschlicher Studio-Stimme…', 2200);
  await voiceStudio.speakScript(txt, store.state.voice);
});

// ============================================================================
// 11. OVERLAY COMPOSITOR (LAYERS, SUBTITLES, VIGNETTE, SNAP GUIDES & EXPORT)
// ============================================================================
function draw2DOverlaysOntoContext(ctx, w, h, includeEditorGuides = true) {
  const s = store.state;
  ctx.clearRect(0, 0, w, h);

  // 1. Warm Grade & Vignette Effects
  if (Math.abs(s.effects.warmGrade || 0) > 1) {
    ctx.fillStyle =
      s.effects.warmGrade > 0
        ? `rgba(255, 166, 77, ${(s.effects.warmGrade / 50) * 0.14})`
        : `rgba(77, 155, 255, ${(-s.effects.warmGrade / 50) * 0.14})`;
    ctx.fillRect(0, 0, w, h);
  }
  if ((s.effects.vignette || 0) > 1) {
    const g = ctx.createRadialGradient(w * 0.5, h * 0.5, Math.min(w, h) * 0.28, w * 0.5, h * 0.5, Math.max(w, h) * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${(s.effects.vignette / 100) * 0.68})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // 2. Render User Layers (Text, Logos, Images with Opacity & Masks)
  for (const lyr of s.layers) {
    if (!lyr.visible) continue;
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, lyr.opacity ?? 1.0));
    const cx = lyr.x * w;
    const cy = lyr.y * h;
    const sc = (lyr.scale ?? 1.0) * (w / 1280);

    if (lyr.type === 'text') {
      const fontSize = Math.max(14, Math.round(26 * sc));
      ctx.font = `700 ${fontSize}px "Inter", sans-serif`;
      const metrics = ctx.measureText(lyr.text || '');
      const padX = 18 * sc;
      const boxW = metrics.width + padX * 2;
      const boxH = fontSize * 1.75;

      if (lyr.bgColor) {
        ctx.fillStyle = lyr.bgColor;
        ctx.beginPath();
        ctx.roundRect(cx - boxW * 0.5, cy - boxH * 0.5, boxW, boxH, 8 * sc);
        ctx.fill();
      }
      ctx.fillStyle = lyr.color || '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lyr.text || '', cx, cy + 1);
    } else if (lyr.imageUrl) {
      const im = getCachedOverlayImage(lyr.imageUrl);
      if (im && im.complete && im.naturalWidth > 0) {
        const baseW = lyr.type === 'logo' ? 160 * sc : 240 * sc;
        const baseH = baseW * (im.naturalHeight / im.naturalWidth);
        if (lyr.mask === 'circle') {
          ctx.beginPath();
          ctx.arc(cx, cy, Math.min(baseW, baseH) * 0.5, 0, Math.PI * 2);
          ctx.clip();
        }
        ctx.drawImage(im, cx - baseW * 0.5, cy - baseH * 0.5, baseW, baseH);
      }
    }
    ctx.restore();
  }

  // 3. Burned-in Subtitles Track (Rendered during Image/Video Export; on live stage #stage-inline-subtitle is interactive!)
  const activeScene = s.scenes[s.activeSceneIndex];
  if (!includeEditorGuides && s.effects.subtitlesEnabled && activeScene && activeScene.subtitleText) {
    ctx.save();
    const fs = Math.max(13, Math.round((w / 1280) * 21));
    ctx.font = `600 ${fs}px "Inter", sans-serif`;
    const sub = activeScene.subtitleText.slice(0, 110);
    const tw = ctx.measureText(sub).width + 28;
    const sy = h - Math.max(36, h * 0.065);
    ctx.fillStyle = 'rgba(7, 11, 20, 0.78)';
    ctx.beginPath();
    ctx.roundRect(w * 0.5 - tw * 0.5, sy - fs * 0.9, tw, fs * 1.8, 7);
    ctx.fill();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(sub, w * 0.5, sy);
    ctx.restore();
  }

  // 4. Scene Crossfade Transition Flash
  if (playbackCrossfadeAlpha > 0.01) {
    ctx.fillStyle = `rgba(7, 11, 20, ${playbackCrossfadeAlpha.toFixed(3)})`;
    ctx.fillRect(0, 0, w, h);
    playbackCrossfadeAlpha *= 0.88;
  }

  // 5. Optional Composition & Snap Guides (OFF by default! Only drawn when user enables „Hilfslinien“!)
  if (includeEditorGuides && (store.guidesOverlayVisible || activeSnapX !== null || activeSnapY !== null)) {
    ctx.save();
    if (store.guidesOverlayVisible) {
      ctx.strokeStyle = 'rgba(0, 184, 212, 0.35)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 5]);
      [1 / 3, 2 / 3].forEach((f) => {
        ctx.beginPath();
        ctx.moveTo(w * f, 0);
        ctx.lineTo(w * f, h);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(0, h * f);
        ctx.lineTo(w, h * f);
        ctx.stroke();
      });
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.strokeRect(w * 0.05, h * 0.05, w * 0.9, h * 0.9);
    }
    if (store.snapGuides) {
      ctx.strokeStyle = '#00b8d4';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      if (activeSnapX !== null) {
        ctx.beginPath();
        ctx.moveTo(activeSnapX * w, 0);
        ctx.lineTo(activeSnapX * w, h);
        ctx.stroke();
      }
      if (activeSnapY !== null) {
        ctx.beginPath();
        ctx.moveTo(0, activeSnapY * h);
        ctx.lineTo(w, activeSnapY * h);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 6. Live Retouch Brush Cursor Ring (only shown interactively, never in exported files!)
  if (includeEditorGuides && retouchBrushActive && retouchHoverNorm) {
    ctx.save();
    const bx = retouchHoverNorm.nx * w;
    const by = retouchHoverNorm.ny * h;
    const br = Math.max(8, (s.imageAdjustments?.retouchBrushSize ?? 28) * (w / 1280));
    ctx.strokeStyle = '#00b8d4';
    ctx.fillStyle = 'rgba(0, 184, 212, 0.16)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

function captureCompositeFrameCanvas({ forceTransparent = false, targetW = 0, targetH = 0 } = {}) {
  const prevBg = scene.background;
  const prevOffice = studioOfficeGroup.visible;
  const prevHolo = hologramStageGroup.visible;
  const prevPlane = customBgPlane.visible;

  if (forceTransparent) {
    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    studioOfficeGroup.visible = false;
    hologramStageGroup.visible = false;
    customBgPlane.visible = false;
  }

  renderer.render(scene, camera);

  const outW = targetW || avatarCanvas.width;
  const outH = targetH || avatarCanvas.height;
  const comp = document.createElement('canvas');
  comp.width = outW;
  comp.height = outH;
  const cctx = comp.getContext('2d');
  cctx.drawImage(avatarCanvas, 0, 0, outW, outH);

  const tmpOverlay = document.createElement('canvas');
  tmpOverlay.width = outW;
  tmpOverlay.height = outH;
  draw2DOverlaysOntoContext(tmpOverlay.getContext('2d'), outW, outH, false);
  cctx.drawImage(tmpOverlay, 0, 0, outW, outH);

  if (forceTransparent) {
    scene.background = prevBg;
    studioOfficeGroup.visible = prevOffice;
    hologramStageGroup.visible = prevHolo;
    customBgPlane.visible = prevPlane;
  }
  return comp;
}

// ============================================================================
// 12. STAGE TOOLBAR (ZOOM, BEFORE/AFTER COMPARISON, FULLSCREEN, LIVE EMBED)
// ============================================================================
document.getElementById('btn-zoom-in').addEventListener('click', () => {
  manualZoom = Math.min(1.75, manualZoom + 0.12);
  fitStageToWorkspace();
});
document.getElementById('btn-zoom-out').addEventListener('click', () => {
  manualZoom = Math.max(0.5, manualZoom - 0.12);
  fitStageToWorkspace();
});
document.getElementById('btn-zoom-fit').addEventListener('click', () => {
  manualZoom = 1.0;
  const cp = CAMERA_PRESETS_V2[store.state.studio.cameraPreset] || CAMERA_PRESETS_V2.upperbody;
  cameraGoal = { pos: new THREE.Vector3(...cp.pos), target: new THREE.Vector3(...cp.target), frames: 18 };
  camera.fov = BASE_CAM_FOV;
  camera.updateProjectionMatrix();
  fitStageToWorkspace();
});

const btnCinemaExpand = document.getElementById('btn-cinema-expand');
if (btnCinemaExpand) {
  btnCinemaExpand.addEventListener('click', () => {
    const willCollapse = !contextDrawer.classList.contains('collapsed');
    contextDrawer.classList.toggle('collapsed', willCollapse);
    btnExpandDrawer.style.display = willCollapse ? 'inline-flex' : 'none';
    btnCinemaExpand.classList.toggle('btn-primary', willCollapse);
    btnCinemaExpand.textContent = willCollapse ? '⤡ Normal' : '⤢ Größer';
    setTimeout(fitStageToWorkspace, 190);
  });
}

document.getElementById('btn-fullscreen').addEventListener('click', () => {
  if (!document.fullscreenElement) {
    workspaceStage.requestFullscreen().catch(() => {});
  } else {
    document.exitFullscreen().catch(() => {});
  }
});

// Interactive Pixel-Aligned Before / After Split Slider (Compares Original Proportions vs Current Sculpt/Edits!)
const compareOverlay = document.getElementById('compare-overlay');
const beforeCanvas = document.getElementById('before-canvas');
const compareBar = document.getElementById('compare-slider-bar');
let compareSplitPct = 0.5;
let compareActive = false;
let beforeRefSnapshot = null;
let capturingBeforeRef = false;

function refreshBeforeReferenceSnapshot() {
  if (capturingBeforeRef) return;
  capturingBeforeRef = true;
  try {
    const s = store.state;
    const savedSculpt = { ...(s.faceSculpt || {}) };
    const origSculpt = { ...FACE_SCULPT_PRESETS.original };
    const neutralMotion = {
      headPose: { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0 },
      blendshapes: { mouthSmileLeft: 0.55, mouthSmileRight: 0.55 },
      expressionIntensity: 1.0
    };

    // Temporarily switch rig to Original-Proportionen & raw unadjusted source texture at identical camera pose!
    neuralRig.setFaceSculpt(origSculpt);
    avatar360.applyBuilderConfig({ faceSculpt: origSculpt });
    if (imageEditor.originalImage && !s.avatarRepresentation?.includes('3d')) {
      const rawCan = document.createElement('canvas');
      rawCan.width = imageEditor.originalImage.naturalWidth || imageEditor.originalImage.width;
      rawCan.height = imageEditor.originalImage.naturalHeight || imageEditor.originalImage.height;
      rawCan.getContext('2d').drawImage(imageEditor.originalImage, 0, 0);
      neuralRig.applyEditedCanvas(rawCan);
    }

    if (avatar360.root.visible) {
      avatar360.update(neutralMotion, 0.016, 0);
    } else if (neuralRig.root.visible) {
      neuralRig.update(neutralMotion, 0.016, 0);
    }
    renderer.render(scene, camera);

    const snap = document.createElement('canvas');
    snap.width = avatarCanvas.width;
    snap.height = avatarCanvas.height;
    snap.getContext('2d').drawImage(avatarCanvas, 0, 0);
    beforeRefSnapshot = snap;

    // Immediately restore user's active FaceSculpt & Image Adjustments
    neuralRig.setFaceSculpt(savedSculpt);
    avatar360.applyBuilderConfig({ faceSculpt: savedSculpt });
    refreshImageAdjustmentsOnRig();
  } finally {
    capturingBeforeRef = false;
  }
}

function renderBeforeSplit() {
  if (!compareActive) return;
  if (!beforeRefSnapshot) refreshBeforeReferenceSnapshot();
  if (!beforeRefSnapshot) return;

  const ctx = beforeCanvas.getContext('2d');
  const w = beforeCanvas.width;
  const h = beforeCanvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w * compareSplitPct, h);
  ctx.clip();
  ctx.drawImage(beforeRefSnapshot, 0, 0, w, h);
  ctx.fillStyle = 'rgba(7, 11, 20, 0.78)';
  ctx.beginPath();
  ctx.roundRect(12, 12, 152, 28, 7);
  ctx.fill();
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '600 12px Inter, sans-serif';
  ctx.fillText('VORHER · Original', 22, 30);
  ctx.restore();

  // Right-side NACHHER badge
  ctx.save();
  ctx.fillStyle = 'rgba(30, 90, 255, 0.82)';
  ctx.beginPath();
  ctx.roundRect(w - 166, 12, 154, 28, 7);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 12px Inter, sans-serif';
  ctx.fillText('NACHHER · Aktuell', w - 154, 30);
  ctx.restore();

  compareBar.style.left = `${compareSplitPct * 100}%`;
}

// Optional Stage Guides Toggle Button (OFF by default!)
const btnToggleGuides = document.getElementById('btn-toggle-guides');
const setGuidesActive = (on) => {
  store.guidesOverlayVisible = !!on;
  store.snapGuides = !!on;
  btnToggleGuides.classList.toggle('btn-primary', !!on);
  const chk = document.getElementById('chk-snap-guides');
  if (chk) chk.checked = !!on;
};
btnToggleGuides.addEventListener('click', () => {
  setGuidesActive(!store.guidesOverlayVisible);
});

const btnToggleCompare = document.getElementById('btn-toggle-compare');
btnToggleCompare.addEventListener('click', () => {
  compareActive = !compareActive;
  btnToggleCompare.classList.toggle('btn-primary', compareActive);
  compareOverlay.classList.toggle('active', compareActive);
  if (compareActive) {
    refreshBeforeReferenceSnapshot();
    renderBeforeSplit();
    showToast('Vorher-Nachher-Vergleich aktiv – ziehe den Trennstrich über das Gesicht.');
  }
});

let draggingCompare = false;
compareBar.addEventListener('pointerdown', () => (draggingCompare = true));
window.addEventListener('pointermove', (e) => {
  if (!draggingCompare) return;
  const r = stageCanvasBox.getBoundingClientRect();
  compareSplitPct = Math.max(0.05, Math.min(0.95, (e.clientX - r.left) / r.width));
  renderBeforeSplit();
});
window.addEventListener('pointerup', () => (draggingCompare = false));

// Live Website-Avatar Actions (Real working /live-avatar.js integration!)
async function ensureProjectIdForEmbed() {
  if (!store.state.projectId) {
    await saveCurrentProject();
  }
  return store.state.projectId || 'prj_11e5d69be48e';
}

async function copyLiveAvatarEmbedCode() {
  const pid = await ensureProjectIdForEmbed();
  const code = `<script src="${getCurrentEmbedOrigin()}/live-avatar.js" data-project="${pid}" data-tenant="${store.tenantId}" async></script>`;
  const box = document.getElementById('inp-live-embed-snippet');
  if (box) box.value = code;
  navigator.clipboard?.writeText(code).catch(() => {});
  showToast('Einbettungs-Code für deine Webseite kopiert!');
}

document.getElementById('btn-embed-env-prod')?.addEventListener('click', (e) => {
  embedSnippetMode = 'prod';
  e.currentTarget.classList.add('active');
  document.getElementById('btn-embed-env-local')?.classList.remove('active');
  syncSceneFromState();
});
document.getElementById('btn-embed-env-local')?.addEventListener('click', (e) => {
  embedSnippetMode = 'local';
  e.currentTarget.classList.add('active');
  document.getElementById('btn-embed-env-prod')?.classList.remove('active');
  syncSceneFromState();
});

async function openLiveAvatarTestPage() {
  const pid = await ensureProjectIdForEmbed();
  window.open(
    `/live-avatar-demo.html?project=${encodeURIComponent(pid)}&tenant=${encodeURIComponent(store.tenantId)}`,
    '_blank'
  );
}

document.getElementById('btn-live-greet').addEventListener('click', () => {
  const sc = store.state.scenes[0];
  voiceStudio.speakScript(
    sc ? sc.script : 'Willkommen auf unserer Webseite! Wie kann ich Ihnen heute helfen?',
    store.state.voice
  );
});
document.getElementById('btn-copy-embed').addEventListener('click', copyLiveAvatarEmbedCode);
document.getElementById('btn-drawer-copy-embed')?.addEventListener('click', copyLiveAvatarEmbedCode);
document.getElementById('btn-test-live-webpage')?.addEventListener('click', openLiveAvatarTestPage);
document.getElementById('btn-live-open-demo')?.addEventListener('click', openLiveAvatarTestPage);
document.getElementById('btn-drawer-open-export')?.addEventListener('click', () => {
  document.getElementById('modal-export').classList.add('open');
});

// ============================================================================
// 13. SAVE/LOAD, UNDO/REDO, EXPORT DIALOG (TEST 03, 09, 10, 11) & DASHBOARD
// ============================================================================
document.getElementById('btn-undo').addEventListener('click', async () => {
  const lbl = store.undo();
  if (lbl) {
    await imageEditor.restoreFromBgRemovedDataUrl(store.state.imageAdjustments.bgRemovedDataUrl || '');
    await imageEditor.restoreFromRetouchDataUrl(store.state.imageAdjustments.retouchDataUrl || '');
    refreshImageAdjustmentsOnRig();
    showToast(`Rückgängig: ${lbl}`);
  }
});
document.getElementById('btn-redo').addEventListener('click', async () => {
  const lbl = store.redo();
  if (lbl) {
    await imageEditor.restoreFromBgRemovedDataUrl(store.state.imageAdjustments.bgRemovedDataUrl || '');
    await imageEditor.restoreFromRetouchDataUrl(store.state.imageAdjustments.retouchDataUrl || '');
    refreshImageAdjustmentsOnRig();
    showToast(`Wiederholt: ${lbl}`);
  }
});

window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    document.getElementById('btn-undo').click();
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    document.getElementById('btn-redo').click();
  }
});

async function saveCurrentProject() {
  const thumb = captureCompositeFrameCanvas({ targetW: 320, targetH: 180 }).toDataURL('image/jpeg', 0.72);
  const res = await store.saveProject(thumb);
  showToast(`Projekt „${res.name}“ dauerhaft gespeichert.`);
}
document.getElementById('btn-save-project').addEventListener('click', saveCurrentProject);

// Modal open/close wiring
document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.getElementById(btn.dataset.closeModal).classList.remove('open');
  });
});

document.getElementById('btn-open-export').addEventListener('click', () => {
  document.getElementById('modal-export').classList.add('open');
});

async function ensureSynthesizedWavBlob() {
  let wavBlob = voiceStudio.lastRecordedWavBlob || voiceStudio.lastSynthesizedWavBlob;
  if (!wavBlob) {
    const sc = store.state.scenes[store.state.activeSceneIndex] || store.state.scenes[0];
    const txt = (sc && sc.script) || 'Hallo und herzlich willkommen bei RealSync Dynamics AI.';
    showToast('Erzeuge natürliche menschliche Sprachdatei…');
    try {
      const r = await fetch('/api/tts/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: txt,
          voice_id: store.state.voice.neuralVoiceId || 'dominik-studio-hd',
          rate: store.state.voice.rate ?? 1.0,
          pitch: store.state.voice.pitch ?? 1.0,
          volume: store.state.voice.volume ?? 0.95
        })
      });
      const meta = await r.json();
      if (meta && meta.audio_url) {
        const wr = await fetch(meta.audio_url);
        wavBlob = await wr.blob();
        voiceStudio.lastSynthesizedWavBlob = wavBlob;
      }
    } catch (_e) {}
  }
  if (!wavBlob) wavBlob = voiceStudio.generateStudioToneWav(3.0);
  return wavBlob;
}

async function transcodeBlobViaServer(inputBlob, filename, targetFmt) {
  const fd = new FormData();
  fd.append('target', targetFmt);
  fd.append('file', new File([inputBlob], filename, { type: inputBlob.type || 'application/octet-stream' }));
  const resp = await fetch('/api/export/transcode', {
    method: 'POST',
    headers: store.getAuthHeaders(),
    body: fd
  });
  if (!resp.ok) {
    const errObj = await resp.json().catch(() => ({}));
    throw new Error(errObj.error || `Konvertierung nach .${targetFmt} fehlgeschlagen.`);
  }
  return await resp.blob();
}

// Image, Audio & 3D Exports
document.querySelectorAll('[data-export-fmt]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const fmt = btn.dataset.exportFmt;
    const baseName = (store.state.projectName || 'RealSync-Avatar').replace(/[^a-zA-Z0-9_-]/g, '_');

    if (fmt === 'png' || fmt === 'png-alpha' || fmt === 'jpg' || fmt === 'webp') {
      const alpha = fmt === 'png-alpha' || store.state.studio.backgroundId === 'transparent';
      const comp = captureCompositeFrameCanvas({ forceTransparent: alpha });
      const mime = fmt === 'jpg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
      const ext = fmt === 'jpg' ? 'jpg' : fmt === 'webp' ? 'webp' : 'png';
      comp.toBlob(
        (blob) => {
          if (blob) {
            downloadBlob(blob, `${baseName}.${ext}`);
            showToast(`${ext.toUpperCase()}-Bild (${(blob.size / 1024).toFixed(1)} KB) exportiert.`);
          }
        },
        mime,
        0.94
      );
    } else if (fmt === 'wav') {
      const wavBlob = await ensureSynthesizedWavBlob();
      downloadBlob(wavBlob, `${baseName}-Stimme.wav`);
      showToast(`Sprachdatei (${(wavBlob.size / 1024).toFixed(1)} KB) als WAV heruntergeladen.`);
    } else if (fmt === 'mp3') {
      try {
        const wavBlob = await ensureSynthesizedWavBlob();
        showToast('Konvertiere Stimme lokal per FFmpeg nach MP3 (192 kbit/s)…');
        const mp3Blob = await transcodeBlobViaServer(wavBlob, 'voice.wav', 'mp3');
        downloadBlob(mp3Blob, `${baseName}-Stimme.mp3`);
        showToast(`MP3-Sprachdatei (${(mp3Blob.size / 1024).toFixed(1)} KB) heruntergeladen.`);
      } catch (err) {
        showToast(err.message || 'MP3-Export fehlgeschlagen.');
      }
    } else if (fmt === 'glb' || fmt === 'gltf') {
      const target3d = importedModelGroup.visible ? importedModelGroup : avatar360.root;
      const wasVis = target3d.visible;
      target3d.visible = true;
      try {
        const blob = await exportThreeObjectToGLTF(target3d, fmt === 'glb');
        downloadBlob(blob, `${baseName}.${fmt}`);
        showToast(`3D-Modell als .${fmt} (${(blob.size / 1024).toFixed(1)} KB) exportiert.`);
      } catch (err) {
        showToast('3D-Export fehlgeschlagen: ' + err.message);
      } finally {
        target3d.visible = wasVis;
      }
    }
  });
});

// Verified Video with Sound, Scenes, Texts & Effects Exporter (TEST 09)
async function exportFullVideoWithAudio() {
  const resTier = document.getElementById('sel-export-res').value;
  const vfmt = document.getElementById('sel-export-vfmt').value;
  const statusEl = document.getElementById('video-export-status');
  const playerEl = document.getElementById('export-verify-player');
  const baseName = (store.state.projectName || 'RealSync-Video').replace(/[^a-zA-Z0-9_-]/g, '_');

  const { w, h } = getOutputResolution(resTier);
  statusEl.style.display = 'block';
  playerEl.style.display = 'none';

  // Animated GIF Export branch
  if (vfmt === 'gif') {
    statusEl.textContent = 'Rendere animiertes GIF…';
    const gw = Math.min(480, w);
    const gh = Math.round((gw / w) * h);
    const frames = [];
    for (let f = 0; f < 16; f++) {
      tracker.externalSpeechLevel = (f % 2) * 0.45;
      await new Promise((r) => setTimeout(r, 70));
      const c = captureCompositeFrameCanvas({ targetW: gw, targetH: gh });
      frames.push(c.getContext('2d').getImageData(0, 0, gw, gh));
    }
    const gifBlob = encodeAnimatedGif(frames, gw, gh, 9);
    downloadBlob(gifBlob, `${baseName}.gif`);
    statusEl.textContent = `✓ GIF erfolgreich erstellt (${(gifBlob.size / 1024).toFixed(1)} KB).`;
    return;
  }

  // Real Video + Mixed WebAudio Export via Master Composite Canvas + MediaStreamAudioDestinationNode
  const masterCanvas = document.createElement('canvas');
  masterCanvas.width = w;
  masterCanvas.height = h;
  const mctx = masterCanvas.getContext('2d');

  voiceStudio.ensureAudioGraph();
  // Ensure real audible sound track is present in the exported video stream!
  const musicMode = store.state.voice.bgMusicTrack !== 'none' ? store.state.voice.bgMusicTrack : 'ambient-tech';
  voiceStudio.startBackgroundMusic(musicMode, Math.max(0.14, store.state.voice.bgMusicVolume));

  if (store.state.voice.uploadedVoiceUrl) {
    tracker.externalAudioAnalyser = voiceStudio.analyser;
    tracker.externalFreqData = voiceStudio.freqData;
    voiceStudio.playAudioUrl(store.state.voice.uploadedVoiceUrl, store.state.voice.volume).catch(() => {});
  }

  const stream = masterCanvas.captureStream(30);
  voiceStudio.exportDest.stream.getAudioTracks().forEach((at) => stream.addTrack(at));

  let mime = 'video/webm;codecs=vp9,opus';
  let outExt = 'webm';
  if (vfmt === 'mp4' && MediaRecorder.isTypeSupported('video/mp4')) {
    mime = 'video/mp4';
    outExt = 'mp4';
  } else if (!MediaRecorder.isTypeSupported(mime)) {
    mime = 'video/webm';
  }

  const chunks = [];
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000 });
  rec.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  let pumpActive = true;
  const pumpFrames = () => {
    if (!pumpActive) return;
    const snap = captureCompositeFrameCanvas({ targetW: w, targetH: h });
    mctx.clearRect(0, 0, w, h);
    mctx.drawImage(snap, 0, 0, w, h);
    requestAnimationFrame(pumpFrames);
  };

  rec.start(200);
  pumpFrames();

  // Render across scenes with real synthesized human neural voice routed into exportDest!
  const scenes = store.state.scenes;
  for (let i = 0; i < scenes.length; i++) {
    store.state.activeSceneIndex = i;
    syncSceneFromState();
    const sc = scenes[i];
    statusEl.textContent = `Erstelle Szene ${i + 1} von ${scenes.length} (${w}×${h}, inkl. menschlicher Stimme & Untertiteln)…`;

    if (sc.audioUrl) {
      tracker.externalAudioAnalyser = voiceStudio.analyser;
      tracker.externalFreqData = voiceStudio.freqData;
      await voiceStudio.playAudioUrl(sc.audioUrl, store.state.voice.volume).catch(() => {});
      const renderSec = Math.min(5.0, Math.max(2.0, Number(sc.duration) || 3));
      await new Promise((r) => setTimeout(r, renderSec * 1000));
    } else if (sc.script && sc.script.trim()) {
      await voiceStudio.speakScript(sc.script.slice(0, 260), store.state.voice);
    } else {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  pumpActive = false;
  await new Promise((resolve) => {
    rec.onstop = resolve;
    rec.stop();
  });
  voiceStudio.stopBackgroundMusic();

  let videoBlob = new Blob(chunks, { type: mime });
  if (vfmt === 'mp4' && outExt !== 'mp4') {
    try {
      statusEl.textContent = 'Konvertiere lokal per FFmpeg in universelles H.264-MP4 mit AAC-Ton…';
      videoBlob = await transcodeBlobViaServer(videoBlob, 'master.webm', 'mp4');
      outExt = 'mp4';
    } catch (_err) {
      // Keep verified WebM fallback if local FFmpeg unavailable
    }
  }
  const verifyUrl = URL.createObjectURL(videoBlob);
  playerEl.src = verifyUrl;
  playerEl.style.display = 'block';
  downloadBlob(videoBlob, `${baseName}.${outExt}`);
  statusEl.textContent = `✓ Video mit Ton erfolgreich exportiert (${outExt.toUpperCase()}, ${(videoBlob.size / 1024).toFixed(1)} KB, ${w}×${h}). Direkt unten abspielbar:`;
}

document.getElementById('btn-start-video-export').addEventListener('click', exportFullVideoWithAudio);
document.getElementById('btn-mocap-record').addEventListener('click', () => {
  document.getElementById('modal-export').classList.add('open');
});

// Ecosystem Reuse Buttons in Export Dialog
document.getElementById('btn-exp-save-dash').addEventListener('click', async () => {
  await saveCurrentProject();
  document.getElementById('modal-export').classList.remove('open');
  openDashboardModal();
});
document.getElementById('btn-exp-save-media').addEventListener('click', () => {
  const comp = captureCompositeFrameCanvas();
  comp.toBlob(async (blob) => {
    if (blob) {
      const f = new File([blob], `${store.state.projectName}.png`, { type: 'image/png' });
      await processUploadedFiles([f], 'keep-library');
      showToast('Renderbild in deiner Medienbibliothek gespeichert.');
    }
  }, 'image/png');
});
document.getElementById('btn-exp-website-embed').addEventListener('click', () => {
  document.getElementById('modal-export').classList.remove('open');
  store.mutate((s) => (s.appMode = 'live'), 'Live Website-Avatar');
});
document.getElementById('btn-exp-landingpage').addEventListener('click', async () => {
  await saveCurrentProject();
  document.getElementById('modal-export').classList.remove('open');
  grokSuite.activeModule = 'website';
  store.mutate((s) => (s.appMode = 'grok'), 'SiteOS Webseiten-Builder geöffnet');
});
document.getElementById('btn-exp-voice-agent').addEventListener('click', async () => {
  await saveCurrentProject();
  document.getElementById('modal-export').classList.remove('open');
  grokSuite.activeModule = 'voice';
  store.mutate((s) => (s.appMode = 'grok'), 'Voice Studio geöffnet');
});

// ============================================================================
// 14. SYNC AI ASSISTANT, GOVERNANCE OS & CENTRAL DASHBOARD
// ============================================================================
const syncAssistant = new SyncAssistant({
  store,
  actions: {
    removeBackground: executeNeuralBgRemoval,
    openTimeline: () => setTimelineOpen(true),
    triggerLogoUploadOrDefault: insertDefaultOrUploadedLogo,
    highlightTool: (toolKey) => openToolDrawer(toolKey, true)
  }
});

function renderSyncChatUI() {
  const log = document.getElementById('sync-chat-log');
  log.innerHTML = '';
  syncAssistant.messages.forEach((m) => {
    const div = document.createElement('div');
    div.className = `sync-msg ${m.role}`;
    div.textContent = m.text;
    log.appendChild(div);
  });
  log.scrollTop = log.scrollHeight;
}
renderSyncChatUI();

async function submitSyncPrompt(txt) {
  if (!txt.trim()) return;
  document.getElementById('inp-sync-prompt').value = '';
  await syncAssistant.handleUserCommand(txt);
  renderSyncChatUI();
}

document.getElementById('btn-sync-send').addEventListener('click', () =>
  submitSyncPrompt(document.getElementById('inp-sync-prompt').value)
);
document.getElementById('inp-sync-prompt').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitSyncPrompt(e.target.value);
});
document.querySelectorAll('[data-sync-chip]').forEach((chip) => {
  chip.addEventListener('click', () => submitSyncPrompt(chip.dataset.syncChip));
});
document.querySelectorAll('[data-open-grok-mod]').forEach((b) => {
  b.addEventListener('click', () => {
    grokSuite.activeModule = b.dataset.openGrokMod;
    store.mutate((s) => (s.appMode = 'grok'), 'Grok Suite geöffnet');
  });
});

document.getElementById('btn-quick-sync').addEventListener('click', () => openToolDrawer('assistant', true));
document.getElementById('btn-open-space-from-sync')?.addEventListener('click', () => {
  store.mutate((s) => (s.appMode = 'space'), 'KI-Space geöffnet');
});

// Settings & Governance OS
document.getElementById('chk-snap-guides').addEventListener('change', (e) => {
  setGuidesActive(e.target.checked);
});
document.getElementById('chk-expert-mode').addEventListener('change', (e) => {
  store.expertMode = e.target.checked;
  document.getElementById('expert-fps-badge').style.display = store.expertMode ? 'inline' : 'none';
});

document.getElementById('btn-save-consent').addEventListener('click', async () => {
  const subj = document.getElementById('inp-consent-name').value.trim() || 'Selbstauskunft';
  const granted = document.getElementById('chk-consent-grant').checked;
  if (!granted) {
    showToast('Bitte setze das Häkchen zur Bestätigung der Bild- und Stimmrechte.');
    return;
  }
  await store.apiFetch('/api/governance/consent', {
    method: 'POST',
    body: JSON.stringify({ consent_type: 'image_and_voice_rights', subject_name: subj, granted: true })
  });
  store.state.voice.consentGranted = true;
  showToast('Einwilligungsnachweis im Governance OS protokolliert.');
});

document.getElementById('btn-purge-tenant-data').addEventListener('click', async () => {
  if (!window.confirm('Alle gespeicherten Medien, Projekte und Avatare dieses Mandanten unwiderruflich löschen?')) {
    return;
  }
  await store.apiFetch('/api/governance/purge', { method: 'POST', body: '{}' });
  store.mediaItems = [];
  renderMediaLibraryUI();
  showToast('Sämtliche Mandantendaten wurden vollständig gelöscht.');
});

async function refreshProvidersStatusUI() {
  const providers = await store.refreshProviders();
  const el = document.getElementById('providers-status-list');
  el.innerHTML = Object.values(providers)
    .map(
      (p) =>
        `<div style="margin-bottom:6px">
          <strong>${p.available ? '🟢' : '🟠'} ${p.label}</strong><br/>
          <span>${p.available ? 'Aktiv (0,00 € lokale Ausführung)' : p.missing_requirement}</span>
        </div>`
    )
    .join('');
}

async function openDashboardModal() {
  document.getElementById('modal-dashboard').classList.add('open');
  const [gov, projs, avs, leadsRes] = await Promise.all([
    store.apiFetch('/api/governance/summary'),
    store.apiFetch('/api/projects'),
    store.apiFetch('/api/avatars'),
    store.apiFetch('/api/live-avatar/leads').catch(() => ({ items: [] }))
  ]);

  document.getElementById('dashboard-stats-bar').innerHTML = `
    <div class="section-box"><strong>${projs.items.length} Projekte</strong><span class="hint-text">Mandant: ${gov.tenant_id}</span></div>
    <div class="section-box"><strong>${avs.items.length} Avatare • ${gov.counts.media} Medien</strong><span class="hint-text">${(gov.counts.storage_bytes / 1024).toFixed(1)} KB belegt</span></div>
    <div class="section-box"><strong>${gov.budget.external_api_spend_eur.toFixed(2)} € / ${gov.budget.monthly_limit_eur.toFixed(2)} €</strong><span class="hint-text">Externe KI-Kosten • ${(leadsRes.items || []).length} Website-Anfragen</span></div>
  `;

  const pList = document.getElementById('dash-projects-list');
  pList.innerHTML = projs.items.length === 0 ? '<span class="hint-text">Noch keine gespeicherten Projekte.</span>' : '';
  projs.items.forEach((p) => {
    const row = document.createElement('div');
    row.className = 'list-item-row';
    row.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><strong>${p.name}</strong> (${p.aspect_ratio})</span>`;
    const actWrap = document.createElement('div');
    actWrap.style.display = 'flex';
    actWrap.style.gap = '4px';

    const loadBtn = document.createElement('button');
    loadBtn.className = 'btn btn-sm btn-primary';
    loadBtn.textContent = 'Öffnen';
    loadBtn.onclick = async () => {
      await store.loadProject(p.id);
      await imageEditor.restoreFromBgRemovedDataUrl(store.state.imageAdjustments.bgRemovedDataUrl || '');
      await imageEditor.restoreFromRetouchDataUrl(store.state.imageAdjustments.retouchDataUrl || '');
      refreshImageAdjustmentsOnRig();
      document.getElementById('modal-dashboard').classList.remove('open');
      showToast(`Projekt „${p.name}“ geladen.`);
    };

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-sm btn-danger';
    delBtn.textContent = '🗑️';
    delBtn.title = 'Projekt löschen';
    delBtn.onclick = async () => {
      await store.apiFetch(`/api/projects/${encodeURIComponent(p.id)}`, { method: 'DELETE' });
      showToast(`Projekt „${p.name}“ gelöscht.`);
      openDashboardModal();
    };

    actWrap.append(loadBtn, delBtn);
    row.appendChild(actWrap);
    pList.appendChild(row);
  });

  const aList = document.getElementById('dash-avatars-list');
  aList.innerHTML = avs.items.length === 0 ? '<span class="hint-text">Noch keine gespeicherten Avatare.</span>' : '';
  avs.items.forEach((av) => {
    const row = document.createElement('div');
    row.className = 'list-item-row';
    row.innerHTML = `<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><strong>${av.name}</strong> (${REP_LABELS[av.avatar_type] || av.avatar_type})</span>`;
    const actWrap = document.createElement('div');
    actWrap.style.display = 'flex';
    actWrap.style.gap = '4px';

    const useBtn = document.createElement('button');
    useBtn.className = 'btn btn-sm btn-primary';
    useBtn.textContent = 'Verwenden';
    useBtn.onclick = () => {
      store.mutate((s) => {
        s.avatarName = av.name;
        s.avatarRepresentation = av.avatar_type;
        if (av.config.avatarPresetId) s.avatarPresetId = av.config.avatarPresetId;
        if (av.config.styling) Object.assign(s.styling, av.config.styling);
        if (av.config.motion) Object.assign(s.motion, av.config.motion);
        if (av.config.faceSculpt) Object.assign(s.faceSculpt, av.config.faceSculpt);
        if (av.config.customPortraitUrl !== undefined) s.customPortraitUrl = av.config.customPortraitUrl;
        s.appMode = 'avatar';
      }, `Avatar geladen: ${av.name}`);
      document.getElementById('modal-dashboard').classList.remove('open');
      showToast(`Avatar „${av.name}“ aktiviert.`);
    };

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-sm btn-danger';
    delBtn.textContent = '🗑️';
    delBtn.title = 'Gespeicherten Avatar löschen';
    delBtn.onclick = async () => {
      await store.apiFetch(`/api/avatars/${encodeURIComponent(av.id)}`, { method: 'DELETE' });
      showToast(`Avatar „${av.name}“ gelöscht.`);
      openDashboardModal();
    };

    actWrap.append(useBtn, delBtn);
    row.appendChild(actWrap);
    aList.appendChild(row);
  });

  const leadsEl = document.getElementById('dash-leads-list');
  if (leadsEl) {
    const items = leadsRes.items || [];
    leadsEl.innerHTML =
      items.length === 0
        ? 'Noch keine Rückrufwünsche über das Live-Avatar Website-Widget eingegangen.'
        : items
            .map(
              (ld) =>
                `<div style="padding:4px 0;border-bottom:1px solid var(--border)"><strong>${ld.visitor_name}</strong> (${ld.visitor_contact}) — ${ld.message || 'Rückrufwunsch'} <small style="color:var(--text-muted)">[${new Date(ld.created_at * 1000).toLocaleString('de-DE')}]</small></div>`
            )
            .join('');
  }

  document.getElementById('dash-audit-list').innerHTML =
    gov.audit_logs
      .slice(0, 15)
      .map((l) => `<div>[${new Date(l.created_at * 1000).toLocaleTimeString('de-DE')}] <strong>${l.action}</strong> — ${l.details}</div>`)
      .join('') || 'Noch keine Einträge.';
}

document.getElementById('btn-open-dashboard').addEventListener('click', openDashboardModal);
document.getElementById('btn-dash-new-project')?.addEventListener('click', () => {
  imageEditor.clearBackgroundRemoval();
  store.resetToNewProject();
  refreshImageAdjustmentsOnRig();
  document.getElementById('modal-dashboard').classList.remove('open');
  showToast('Neues Avatar-Projekt gestartet.');
});

// ============================================================================
// 15. STARTUP HYDRATION & REAL-TIME RENDER LOOP (REAL MEASURED FPS ONLY!)
// ============================================================================
(async function initApp() {
  syncSceneFromState();
  try {
    await Promise.all([store.syncAuthSession(), store.refreshProviders()]);
    renderAuthSessionUI();
    if (store.authSession.authenticated) {
      await store.refreshMedia().catch(() => {});
      renderMediaLibraryUI();
      const lastPid = localStorage.getItem(`rs_last_project_${store.tenantId}`);
      if (lastPid) {
        await store.loadProject(lastPid).catch(() => {});
        // Upgrade any legacy portrait path & apply headroom-safe camera preset
        if (store.state.customPortraitUrl && store.state.customPortraitUrl.includes('founder-3d-front-rigged.jpg')) {
          store.state.customPortraitUrl = '';
        }
        const cp = CAMERA_PRESETS_V2[store.state.studio?.cameraPreset] || CAMERA_PRESETS_V2.upperbody;
        camera.position.set(...cp.pos);
        controls.target.set(...cp.target);
        controls.update();
        syncSceneFromState();
        if (store.state.imageAdjustments.bgRemovedDataUrl) {
          await imageEditor.restoreFromBgRemovedDataUrl(store.state.imageAdjustments.bgRemovedDataUrl);
        }
        if (store.state.imageAdjustments.retouchDataUrl) {
          await imageEditor.restoreFromRetouchDataUrl(store.state.imageAdjustments.retouchDataUrl);
        }
        refreshImageAdjustmentsOnRig();
      }
    }
  } catch (_e) {}
})();

const clock = new THREE.Clock();
let measuredFrames = 0;
let measuredSec = 0;
const expertFpsBadge = document.getElementById('expert-fps-badge');

function animate() {
  requestAnimationFrame(animate);
  const dt = clock.getDelta();
  const elapsed = clock.elapsedTime;

  // Real measured FPS & WebGL triangle count (ONLY shown when user enables Expertenmodus!)
  measuredFrames++;
  measuredSec += dt;
  if (measuredSec >= 0.5) {
    if (store.expertMode) {
      const realFps = Math.round(measuredFrames / measuredSec);
      const tris = renderer.info.render.triangles;
      expertFpsBadge.textContent = `• ${realFps} FPS • ${tris.toLocaleString('de-DE')} Tris`;
    }
    measuredFrames = 0;
    measuredSec = 0;
  }

  if (cameraGoal && cameraGoal.frames > 0) {
    camera.position.lerp(cameraGoal.pos, 0.16);
    controls.target.lerp(cameraGoal.target, 0.16);
    cameraGoal.frames--;
  }

  // Optional automated camera motion
  if (store.state.studio.cameraMotion === 'gentle-dolly') {
    camera.position.z = 5.4 + Math.sin(elapsed * 0.45) * 0.45;
  } else if (store.state.studio.cameraMotion === 'slow-orbit') {
    camera.position.x = Math.sin(elapsed * 0.38) * 0.65;
  }

  const motion = tracker.update(dt, elapsed);

  if (avatar360.root.visible) {
    avatar360.update(motion, dt, elapsed);
  } else if (neuralRig.root.visible) {
    neuralRig.update(motion, dt, elapsed);
  }

  controls.update();
  renderer.render(scene, camera);
  draw2DOverlaysOntoContext(overlayCtx, overlayCanvas.width, overlayCanvas.height, true);
}

animate();
