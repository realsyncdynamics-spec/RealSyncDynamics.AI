import * as THREE from 'three';
import { createWayfarerGlasses } from './wayfarer3d.js';

/**
 * Pre-calibrated normalized landmarks (u: 0..1 left-to-right, yTop: 0..1 top-to-bottom)
 * for instant startup on built-in Founder Character presets, plus automatic MediaPipe
 * 478-landmark conversion for any uploaded Clone Builder portrait.
 */
export const PORTRAIT_PRESETS = {
  'founder-rigged': {
    id: 'founder-rigged',
    label: 'Founder Foto-Avatar (Studio Klar • Volle Mimik)',
    url: './assets/founder-3d-front-clean.jpg',
    hasBakedGlasses: false,
    allow3DGlassesOverlay: true,
    restJawOpen: 0.20,
    restSmile: 0.42,
    landmarks: {
      hairTop: [0.50, 0.045],
      headCenter: [0.50, 0.322],
      leftEye: [0.408, 0.326],
      rightEye: [0.594, 0.326],
      eyeRadiusX: 0.054,
      eyeRadiusY: 0.028,
      leftBrow: [0.398, 0.278],
      rightBrow: [0.602, 0.278],
      noseTip: [0.499, 0.405],
      mouthCenter: [0.500, 0.469],
      mouthLeft: [0.414, 0.462],
      mouthRight: [0.586, 0.462],
      upperLipY: 0.455,
      lowerLipY: 0.488,
      chin: [0.500, 0.573],
      faceHalfW: 0.195,
      neckPivot: [0.500, 0.615],
      shoulderY: 0.68
    }
  },
  'founder-hero': {
    id: 'founder-hero',
    label: '3D CEO Studio Hero (RealSyncDynamics.AI)',
    url: './assets/founder-3d-hero.jpg',
    hasBakedGlasses: true,
    allow3DGlassesOverlay: false,
    restJawOpen: 0.16,
    restSmile: 0.65,
    landmarks: {
      hairTop: [0.445, 0.045],
      headCenter: [0.448, 0.335],
      leftEye: [0.408, 0.342],
      rightEye: [0.492, 0.345],
      eyeRadiusX: 0.028,
      eyeRadiusY: 0.018,
      leftBrow: [0.405, 0.285],
      rightBrow: [0.495, 0.292],
      noseTip: [0.452, 0.408],
      mouthCenter: [0.448, 0.478],
      mouthLeft: [0.404, 0.465],
      mouthRight: [0.488, 0.472],
      upperLipY: 0.462,
      lowerLipY: 0.498,
      chin: [0.446, 0.578],
      faceHalfW: 0.098,
      neckPivot: [0.446, 0.63],
      shoulderY: 0.68
    }
  },
  'founder-photo': {
    id: 'founder-photo',
    label: 'Founder Original-Foto (Photoreal Neural Clone)',
    url: './assets/founder-reference.jpg',
    hasBakedGlasses: true,
    allow3DGlassesOverlay: false,
    restJawOpen: 0.16,
    restSmile: 0.65,
    landmarks: {
      hairTop: [0.445, 0.048],
      headCenter: [0.446, 0.315],
      leftEye: [0.405, 0.305],
      rightEye: [0.492, 0.308],
      eyeRadiusX: 0.032,
      eyeRadiusY: 0.020,
      leftBrow: [0.402, 0.262],
      rightBrow: [0.495, 0.268],
      noseTip: [0.450, 0.365],
      mouthCenter: [0.448, 0.418],
      mouthLeft: [0.402, 0.405],
      mouthRight: [0.492, 0.410],
      upperLipY: 0.404,
      lowerLipY: 0.436,
      chin: [0.447, 0.495],
      faceHalfW: 0.102,
      neckPivot: [0.447, 0.56],
      shoulderY: 0.60
    }
  }
};

export function extractSemanticAnchorsFromMediaPipe(mpLandmarks) {
  if (!mpLandmarks || mpLandmarks.length < 468) return null;
  const pt = (idx) => [mpLandmarks[idx].x, mpLandmarks[idx].y];

  const lEyeOuter = pt(33);
  const lEyeInner = pt(133);
  const lEyeTop = pt(159);
  const lEyeBot = pt(145);

  const rEyeInner = pt(362);
  const rEyeOuter = pt(263);
  const rEyeTop = pt(386);
  const rEyeBot = pt(374);

  const leftEye = [(lEyeOuter[0] + lEyeInner[0]) * 0.5, (lEyeTop[1] + lEyeBot[1]) * 0.5];
  const rightEye = [(rEyeOuter[0] + rEyeInner[0]) * 0.5, (rEyeTop[1] + rEyeBot[1]) * 0.5];

  const eyeRadiusX = Math.max(0.022, Math.abs(lEyeInner[0] - lEyeOuter[0]) * 0.55);
  const eyeRadiusY = Math.max(0.011, Math.abs(lEyeBot[1] - lEyeTop[1]) * 0.65);

  const forehead = pt(10);
  const chin = pt(152);
  const faceH = Math.max(0.18, chin[1] - forehead[1]);

  const cheekL = pt(234);
  const cheekR = pt(454);
  const faceHalfW = Math.max(0.08, Math.abs(cheekR[0] - cheekL[0]) * 0.52);

  const uLip = pt(13);
  const lLip = pt(14);
  const mLeft = pt(61);
  const mRight = pt(291);
  const mouthGap = Math.max(0, lLip[1] - uLip[1]);

  return {
    hairTop: [forehead[0], Math.max(0.02, forehead[1] - faceH * 0.42)],
    headCenter: [(leftEye[0] + rightEye[0]) * 0.5, (leftEye[1] + rightEye[1]) * 0.5],
    leftEye,
    rightEye,
    eyeRadiusX,
    eyeRadiusY,
    leftBrow: pt(105),
    rightBrow: pt(334),
    noseTip: pt(4),
    mouthCenter: [(mLeft[0] + mRight[0]) * 0.5, (uLip[1] + lLip[1]) * 0.5],
    mouthLeft: mLeft,
    mouthRight: mRight,
    upperLipY: uLip[1],
    lowerLipY: lLip[1],
    chin,
    faceHalfW,
    neckPivot: [chin[0], Math.min(0.92, chin[1] + faceH * 0.22)],
    shoulderY: Math.min(0.95, chin[1] + faceH * 0.42),
    detectedOpenRatio: THREE.MathUtils.clamp(mouthGap / (faceH * 0.14), 0, 0.5)
  };
}

/**
 * Cinema HD Neural-3D Depth Relief & Live Facial-Warp Rig
 */
export function createNeuralPortraitRig() {
  const root = new THREE.Group();
  root.name = 'CinemaNeuralPortraitRig';

  const NX = 140;
  const NY = 172;
  const vertCount = (NX + 1) * (NY + 1);

  const basePos = new Float32Array(vertCount * 3);
  const livePos = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const weights = new Array(vertCount);

  const indices = [];
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const a = j * (NX + 1) + i;
      const b = a + 1;
      const c = (j + 1) * (NX + 1) + (i + 1);
      const d = (j + 1) * (NX + 1) + i;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(livePos, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geom.setAttribute('position', posAttr);
  const uvAttr = new THREE.BufferAttribute(uvs, 2);
  geom.setAttribute('uv', uvAttr);
  geom.setIndex(indices);

  // Cinema-fidelity ShaderMaterial: preserves 100% crisp UE5 render lighting without muddy shadows,
  // while adding subtle dynamic 3D cyber rim-light response as the head rotates in 3D!
  const shaderUniforms = {
    uMap: { value: null },
    uHasMap: { value: 0.0 },
    uHeadYaw: { value: 0.0 },
    uHeadPitch: { value: 0.0 },
    uEyeRealism: { value: 0.45 },
    uLeftEyeUV: { value: new THREE.Vector2(0.408, 0.674) },
    uRightEyeUV: { value: new THREE.Vector2(0.594, 0.674) },
    uEyeRadiiUV: { value: new THREE.Vector2(0.056, 0.030) },
    uFormalMouth: { value: 0.74 },
    uMouthCenterUV: { value: new THREE.Vector2(0.500, 0.531) },
    uMouthRadiiUV: { value: new THREE.Vector2(0.082, 0.022) }
  };

  const mat = new THREE.ShaderMaterial({
    uniforms: shaderUniforms,
    transparent: true,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      void main() {
        vUv = uv;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform float uHeadYaw;
      uniform float uHeadPitch;
      uniform float uEyeRealism;
      uniform vec2 uLeftEyeUV;
      uniform vec2 uRightEyeUV;
      uniform vec2 uEyeRadiiUV;
      uniform float uFormalMouth;
      uniform vec2 uMouthCenterUV;
      uniform vec2 uMouthRadiiUV;
      varying vec2 vUv;
      varying vec3 vNormalView;

      float eyeOrbitalShade(vec2 uv, vec2 center, vec2 rad) {
        vec2 d = (uv - center) / max(rad, vec2(0.008));
        float r2 = dot(d, d);
        if (r2 > 1.35) return 0.0;
        float inside = exp(-r2 * 1.55);
        // Gentle upper-lid lash shadow (keeps pupil catchlights bright & alert!)
        float upperShadow = smoothstep(0.10, 0.92, d.y) * inside;
        return upperShadow * 0.15 + inside * 0.035;
      }

      void main() {
        if (uHasMap < 0.5) {
          gl_FragColor = vec4(0.05, 0.08, 0.16, 1.0);
          return;
        }
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.015) discard;

        // Seamlessly feather top & upper-side backdrop edges into the studio stage (preserving shoulders at bottom)
        float yTop = 1.0 - vUv.y;
        float topFade = smoothstep(0.0, 0.036, yTop);
        float upperZone = 1.0 - smoothstep(0.54, 0.68, yTop);
        float sideDist = min(vUv.x, 1.0 - vUv.x);
        float sideFade = mix(1.0, smoothstep(0.0, 0.075, sideDist), upperZone);
        float outAlpha = texel.a * topFade * sideFade;
        if (outAlpha < 0.01) discard;

        vec3 baseRgb = texel.rgb;
        if (uEyeRealism > 0.01) {
          float shadeL = eyeOrbitalShade(vUv, uLeftEyeUV, uEyeRadiiUV);
          float shadeR = eyeOrbitalShade(vUv, uRightEyeUV, uEyeRadiiUV);
          float eyeShade = clamp((shadeL + shadeR) * uEyeRealism, 0.0, 0.22);
          baseRgb *= (1.0 - eyeShade);
        }

        // Formal Resting Mouth Composure: smoothly shade exposed neutral-white teeth strip into natural warm closed-lip line at rest,
        // releasing automatically to 0.0 whenever the avatar opens its mouth to speak!
        if (uFormalMouth > 0.01) {
          vec2 md = (vUv - uMouthCenterUV) / max(uMouthRadiiUV, vec2(0.008));
          float mr2 = dot(md, md);
          if (mr2 < 1.35) {
            float oralInside = exp(-mr2 * 1.65);
            float lum = dot(baseRgb, vec3(0.299, 0.587, 0.114));
            float warmth = baseRgb.r - baseRgb.b;
            float toothMask = oralInside * smoothstep(0.36, 0.60, lum) * (1.0 - smoothstep(0.09, 0.23, warmth));
            vec3 naturalLipSeam = vec3(0.45, 0.25, 0.22);
            baseRgb = mix(baseRgb, naturalLipSeam, clamp(toothMask * uFormalMouth * 0.96, 0.0, 0.95));
          }
        }

        float rim = pow(1.0 - clamp(abs(vNormalView.z), 0.0, 1.0), 2.6);
        vec3 rimCol = mix(vec3(0.12, 0.35, 1.0), vec3(0.0, 0.78, 0.92), clamp(vNormalView.x * 0.5 + 0.5, 0.0, 1.0));
        float motionShift = abs(uHeadYaw) * 0.45 + abs(uHeadPitch) * 0.35;
        vec3 col = baseRgb + rimCol * rim * (0.05 + motionShift * 0.16);
        gl_FragColor = vec4(col, outAlpha);
        #include <colorspace_fragment>
      }
    `
  });

  const portraitMesh = new THREE.Mesh(geom, mat);
  // Positioned flush to bottom frame edge with generous top headroom so the entire hair quiff is 100% visible
  portraitMesh.position.set(0, -0.21, 0);
  root.add(portraitMesh);

  // Frame border disabled by default so no technical blue border lines distract from the portrait
  const frameBorderMat = new THREE.LineBasicMaterial({
    color: 0x2468ff,
    transparent: true,
    opacity: 0.0
  });
  const borderGroup = new THREE.Group();
  borderGroup.visible = false;
  portraitMesh.add(borderGroup);

  // Attachable 3D Glossy Black Wayfarer Sunglasses for rigged no-glasses portraits!
  const overlayGlasses = createWayfarerGlasses({ includeTemples: false });
  overlayGlasses.visible = false;
  portraitMesh.add(overlayGlasses);

  let basePreset = PORTRAIT_PRESETS['founder-rigged'];
  let currentPreset = PORTRAIT_PRESETS['founder-rigged'];
  let glassesMode = 'dark';
  let representationMode = '2.5d-relief'; // 'static-photo' | '2d-animated' | '2.5d-relief'
  let planeW = 3.2;
  let planeH = 4.48;
  let neckPivot3D = new THREE.Vector3(0, -0.5, 0.2);
  let leftEyeWorld = new THREE.Vector2(-0.3, 0.6);
  let rightEyeWorld = new THREE.Vector2(0.3, 0.6);
  let headCenterWorldX = 0.0;
  let glassesAnchor3D = new THREE.Vector3(0, 0.78, 0.56);
  let glassesScale = 1.0;
  let faceSculpt = {
    eyeSize: -28,
    eyeFocus: 48,
    eyeSpacing: -4,
    formalCompose: 68,
    browFocus: 34,
    jawSculpt: 22
  };

  const texLoader = new THREE.TextureLoader();

  const gauss2D = (u, y, cx, cy, sx, sy) => {
    const dx = (u - cx) / sx;
    const dy = (y - cy) / sy;
    return Math.exp(-(dx * dx + dy * dy));
  };

  function rebuildRigGeometry(aspect, presetObj) {
    currentPreset = presetObj;
    const lm = presetObj.landmarks;

    if (aspect >= 1.25) {
      planeH = 3.56;
      planeW = planeH * aspect;
    } else {
      planeH = 3.50;
      planeW = planeH * aspect;
    }

    borderGroup.clear();
    const frameGeo = new THREE.EdgesGeometry(new THREE.PlaneGeometry(planeW + 0.04, planeH + 0.04));
    const frameLines = new THREE.LineSegments(frameGeo, frameBorderMat);
    frameLines.position.z = -0.01;
    borderGroup.add(frameLines);

    const fw = Math.max(0.06, lm.faceHalfW);
    const fh = Math.max(0.12, lm.chin[1] - lm.headCenter[1]);
    const headCx = lm.headCenter[0];
    const headCy = (lm.hairTop[1] + lm.chin[1]) * 0.5;
    const headRx = fw * 1.32;
    const headRy = Math.max(0.14, (lm.chin[1] - lm.hairTop[1]) * 0.58);

    const uToX = (u) => (u - 0.5) * planeW;
    const yToY = (yTop) => (0.5 - yTop) * planeH;

    neckPivot3D.set(uToX(lm.neckPivot[0]), yToY(lm.neckPivot[1]), 0.24);
    leftEyeWorld.set(uToX(lm.leftEye[0]), yToY(lm.leftEye[1]));
    rightEyeWorld.set(uToX(lm.rightEye[0]), yToY(lm.rightEye[1]));
    headCenterWorldX = uToX(headCx);

    shaderUniforms.uLeftEyeUV.value.set(lm.leftEye[0], 1.0 - lm.leftEye[1]);
    shaderUniforms.uRightEyeUV.value.set(lm.rightEye[0], 1.0 - lm.rightEye[1]);
    shaderUniforms.uEyeRadiiUV.value.set(lm.eyeRadiusX * 1.08, lm.eyeRadiusY * 1.18);
    shaderUniforms.uMouthCenterUV.value.set(lm.mouthCenter[0], 1.0 - lm.mouthCenter[1]);
    shaderUniforms.uMouthRadiiUV.value.set(
      Math.max(0.035, (lm.mouthRight[0] - lm.mouthLeft[0]) * 0.48),
      Math.max(0.014, (lm.lowerLipY - lm.upperLipY) * 0.68)
    );

    for (let j = 0; j <= NY; j++) {
      const v = j / NY;
      const yTop = 1.0 - v;

      for (let i = 0; i <= NX; i++) {
        const u = i / NX;

        const x = uToX(u);
        const y = yToY(yTop);

        const edgeX = THREE.MathUtils.smoothstep(Math.min(u, 1 - u), 0.0, 0.08);
        const edgeY = THREE.MathUtils.smoothstep(Math.min(yTop, 1 - yTop), 0.0, 0.06);
        const edgePin = edgeX * edgeY;

        // Smooth C-infinity Gaussian 3D Cranial + Hair Quiff Relief (zero ring discontinuity, zero NaN!)
        const hdx = (u - headCx) / headRx;
        const hdy = (yTop - headCy) / headRy;
        const hr2 = hdx * hdx + hdy * hdy;
        const headDome = Math.exp(-hr2 * 1.18);

        const hairRelief = gauss2D(u, yTop, headCx + fw * 0.05, lm.hairTop[1] + headRy * 0.25, fw * 1.08, headRy * 0.38);
        const noseRelief =
          gauss2D(u, yTop, lm.noseTip[0], lm.noseTip[1], fw * 0.24, fh * 0.28) * 0.14 +
          gauss2D(u, yTop, headCx, (lm.headCenter[1] + lm.noseTip[1]) * 0.5, fw * 0.18, fh * 0.34) * 0.09;
        const browRelief =
          (gauss2D(u, yTop, lm.leftBrow[0], lm.leftBrow[1], fw * 0.36, fh * 0.15) +
            gauss2D(u, yTop, lm.rightBrow[0], lm.rightBrow[1], fw * 0.36, fh * 0.15)) *
          0.045;
        const cheekRelief =
          (gauss2D(u, yTop, lm.leftEye[0] - fw * 0.14, lm.noseTip[1], fw * 0.34, fh * 0.28) +
            gauss2D(u, yTop, lm.rightEye[0] + fw * 0.14, lm.noseTip[1], fw * 0.34, fh * 0.28)) *
          0.045;
        const lipRelief = gauss2D(u, yTop, lm.mouthCenter[0], lm.mouthCenter[1], fw * 0.46, fh * 0.18) * 0.055;
        const chinRelief = gauss2D(u, yTop, lm.chin[0], lm.chin[1] - fh * 0.08, fw * 0.40, fh * 0.18) * 0.045;

        // Safe Math.abs() inside fractional power!
        const torsoHoriz = Math.abs(u - headCx) / (fw * 2.85);
        const torsoMask =
          yTop > lm.chin[1] - fh * 0.1
            ? THREE.MathUtils.smoothstep(yTop, lm.chin[1] - fh * 0.1, lm.shoulderY + 0.06) *
              Math.exp(-Math.pow(torsoHoriz, 2.2))
            : 0;

        const z =
          (headDome * 0.42 +
            hairRelief * 0.10 +
            noseRelief +
            browRelief +
            cheekRelief +
            lipRelief +
            chinRelief +
            torsoMask * 0.24) *
          edgePin;

        const idx = j * (NX + 1) + i;
        basePos[idx * 3] = x;
        basePos[idx * 3 + 1] = y;
        basePos[idx * 3 + 2] = z;

        livePos[idx * 3] = x;
        livePos[idx * 3 + 1] = y;
        livePos[idx * 3 + 2] = z;

        uvs[idx * 2] = u;
        uvs[idx * 2 + 1] = v;

        const headMask =
          Math.exp(-Math.pow(Math.max(0, hr2), 1.3) * 0.82) *
          (1.0 - THREE.MathUtils.smoothstep(yTop, lm.chin[1] + fh * 0.02, lm.neckPivot[1] + fh * 0.34)) *
          edgePin;

        const hairWave =
          gauss2D(u, yTop, headCx + fw * 0.1, lm.hairTop[1] + headRy * 0.22, fw * 1.15, headRy * 0.34) * edgePin;

        let blinkWeightL = 0;
        let blinkWeightR = 0;
        let squintWeightL = 0;
        let squintWeightR = 0;
        if (!presetObj.hasBakedGlasses) {
          const ex = lm.eyeRadiusX * 1.18;
          const ey = lm.eyeRadiusY * 1.35;
          if (yTop <= lm.leftEye[1] + ey * 0.35) {
            blinkWeightL = gauss2D(u, yTop, lm.leftEye[0], lm.leftEye[1] - ey * 0.42, ex, ey * 0.85);
          } else {
            squintWeightL = gauss2D(u, yTop, lm.leftEye[0], lm.leftEye[1] + ey * 0.65, ex * 1.1, ey * 0.85);
          }
          if (yTop <= lm.rightEye[1] + ey * 0.35) {
            blinkWeightR = gauss2D(u, yTop, lm.rightEye[0], lm.rightEye[1] - ey * 0.42, ex, ey * 0.85);
          } else {
            squintWeightR = gauss2D(u, yTop, lm.rightEye[0], lm.rightEye[1] + ey * 0.65, ex * 1.1, ey * 0.85);
          }
        }

        const browL = gauss2D(u, yTop, lm.leftBrow[0], lm.leftBrow[1], fw * 0.38, fh * 0.15) * edgePin;
        const browR = gauss2D(u, yTop, lm.rightBrow[0], lm.rightBrow[1], fw * 0.38, fh * 0.15) * edgePin;
        const browInner =
          gauss2D(u, yTop, headCx, (lm.leftBrow[1] + lm.rightBrow[1]) * 0.5, fw * 0.28, fh * 0.16) * edgePin;

        const mouthSplitY = (lm.upperLipY + lm.lowerLipY) * 0.5;
        let jawLower = 0;
        if (yTop > mouthSplitY - 0.004) {
          const belowSplit = THREE.MathUtils.smoothstep(yTop, mouthSplitY - 0.004, lm.lowerLipY + 0.008);
          const aboveNeck = 1.0 - THREE.MathUtils.smoothstep(yTop, lm.chin[1] - 0.01, lm.neckPivot[1] + 0.05);
          const jawDistX = Math.abs(u - lm.mouthCenter[0]) / (fw * 0.88);
          const horizJaw = Math.exp(-Math.pow(jawDistX, 2.2));
          jawLower = belowSplit * aboveNeck * horizJaw * edgePin;
        }

        const upperLipW =
          yTop <= mouthSplitY + 0.005
            ? gauss2D(u, yTop, lm.mouthCenter[0], lm.upperLipY, fw * 0.48, fh * 0.11) * edgePin
            : 0;
        const lowerLipCloseW =
          yTop >= mouthSplitY - 0.005
            ? gauss2D(u, yTop, lm.mouthCenter[0], lm.lowerLipY, fw * 0.50, fh * 0.13) * edgePin
            : 0;

        const cornerL = gauss2D(u, yTop, lm.mouthLeft[0], lm.mouthLeft[1], fw * 0.28, fh * 0.20) * edgePin;
        const cornerR = gauss2D(u, yTop, lm.mouthRight[0], lm.mouthRight[1], fw * 0.28, fh * 0.20) * edgePin;

        // Smooth C-infinity local diffeomorphism fields for Proportional Eye Downsizing & Chiseled Formal Jawline
        let eyeFieldL = 0;
        let eyeFieldR = 0;
        if (!presetObj.hasBakedGlasses) {
          eyeFieldL = gauss2D(u, yTop, lm.leftEye[0], lm.leftEye[1], lm.eyeRadiusX * 2.08, lm.eyeRadiusY * 2.45) * edgePin;
          eyeFieldR = gauss2D(u, yTop, lm.rightEye[0], lm.rightEye[1], lm.eyeRadiusX * 2.08, lm.eyeRadiusY * 2.45) * edgePin;
        }
        const jawYBand =
          THREE.MathUtils.smoothstep(yTop, lm.leftEye[1] + fh * 0.10, lm.noseTip[1] + fh * 0.08) *
          (1.0 - THREE.MathUtils.smoothstep(yTop, lm.chin[1] - fh * 0.04, lm.neckPivot[1] + fh * 0.14));
        const jawHorizBand = gauss2D(Math.abs(u - headCx), 0, fw * 0.92, 1.0, fw * 0.48, 10.0);
        const cheekJawField = jawYBand * jawHorizBand * edgePin;

        weights[idx] = {
          headMask,
          torsoMask: torsoMask * edgePin,
          hairWave,
          blinkWeightL,
          blinkWeightR,
          squintWeightL,
          squintWeightR,
          browL,
          browR,
          browInner,
          jawLower,
          upperLipW,
          lowerLipCloseW,
          cornerL,
          cornerR,
          eyeFieldL,
          eyeFieldR,
          cheekJawField
        };
      }
    }

    // Precision fit for 3D Wayfarer Sunglasses overlay across eye bridge
    const eyeMidU = (lm.leftEye[0] + lm.rightEye[0]) * 0.5;
    const eyeMidY = (lm.leftEye[1] + lm.rightEye[1]) * 0.5;
    const interPupilWorld = Math.abs(uToX(lm.rightEye[0]) - uToX(lm.leftEye[0]));
    glassesScale = (interPupilWorld / 0.62) * 1.01;
    glassesAnchor3D.set(uToX(eyeMidU), yToY(eyeMidY) - 0.006 * planeH, 0.555);

    overlayGlasses.scale.setScalar(glassesScale);
    overlayGlasses.position.copy(glassesAnchor3D);
    updateGlassesVisibility();

    posAttr.needsUpdate = true;
    uvAttr.needsUpdate = true;
    geom.computeVertexNormals();
    geom.computeBoundingSphere();
  }

  function updateGlassesVisibility() {
    if (!currentPreset.allow3DGlassesOverlay || glassesMode === 'off') {
      overlayGlasses.visible = false;
    } else {
      overlayGlasses.userData.setMode(glassesMode);
      overlayGlasses.visible = true;
    }
  }

  function remapPresetLandmarks(preset, remap) {
    if (!remap || (remap.scaleX === 1 && remap.scaleY === 1 && remap.offsetX === 0 && remap.offsetY === 0)) {
      return preset;
    }
    const lm = preset.landmarks;
    const mapPt = (pt) => [remap.offsetX + pt[0] * remap.scaleX, remap.offsetY + pt[1] * remap.scaleY];
    return {
      ...preset,
      landmarks: {
        ...lm,
        hairTop: mapPt(lm.hairTop),
        headCenter: mapPt(lm.headCenter),
        leftEye: mapPt(lm.leftEye),
        rightEye: mapPt(lm.rightEye),
        eyeRadiusX: lm.eyeRadiusX * remap.scaleX,
        eyeRadiusY: lm.eyeRadiusY * remap.scaleY,
        leftBrow: mapPt(lm.leftBrow),
        rightBrow: mapPt(lm.rightBrow),
        noseTip: mapPt(lm.noseTip),
        mouthCenter: mapPt(lm.mouthCenter),
        mouthLeft: mapPt(lm.mouthLeft),
        mouthRight: mapPt(lm.mouthRight),
        upperLipY: remap.offsetY + lm.upperLipY * remap.scaleY,
        lowerLipY: remap.offsetY + lm.lowerLipY * remap.scaleY,
        chin: mapPt(lm.chin),
        faceHalfW: lm.faceHalfW * remap.scaleX,
        neckPivot: mapPt(lm.neckPivot),
        shoulderY: remap.offsetY + (lm.shoulderY ?? 0.68) * remap.scaleY
      }
    };
  }

  function loadPreset(presetKeyOrCustom) {
    const preset =
      typeof presetKeyOrCustom === 'string'
        ? PORTRAIT_PRESETS[presetKeyOrCustom] || PORTRAIT_PRESETS['founder-rigged']
        : presetKeyOrCustom;
    basePreset = preset;

    return new Promise((resolve) => {
      texLoader.load(
        preset.url,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          tex.magFilter = THREE.LinearFilter;
          if (shaderUniforms.uMap.value) shaderUniforms.uMap.value.dispose();
          shaderUniforms.uMap.value = tex;
          shaderUniforms.uHasMap.value = 1.0;

          const img = tex.image;
          const aspect = img && img.height ? img.width / img.height : 443 / 621;
          rebuildRigGeometry(aspect, preset);
          resolve(tex);
        },
        undefined,
        () => resolve(null)
      );
    });
  }

  rebuildRigGeometry(443 / 621, PORTRAIT_PRESETS['founder-rigged']);
  loadPreset('founder-rigged');

  const headEuler = new THREE.Euler();
  const headQuat = new THREE.Quaternion();
  const torsoEuler = new THREE.Euler();
  const torsoQuat = new THREE.Quaternion();
  const tmpVec = new THREE.Vector3();
  let frameCounter = 0;

  function update(motion, dt = 0.016, elapsed = 0) {
    const isStatic = representationMode === 'static-photo';
    const isFlat2D = representationMode === '2d-animated';
    const depthScale = isStatic || isFlat2D ? 0.0 : 1.0;

    const bs = isStatic ? {} : motion.blendshapes || {};
    const pose = isStatic
      ? { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0 }
      : motion.headPose || { pitch: 0, yaw: 0, roll: 0, tx: 0, ty: 0 };
    const intensity = isStatic ? 0 : motion.expressionIntensity ?? 1.0;
    const lm = currentPreset.landmarks;
    const fsEyeSize = THREE.MathUtils.clamp((faceSculpt.eyeSize ?? -28) / 100, -0.50, 0.25);
    const fsEyeFocus = THREE.MathUtils.clamp((faceSculpt.eyeFocus ?? 48) / 100, 0.0, 1.0);
    const fsEyeSpacing = THREE.MathUtils.clamp((faceSculpt.eyeSpacing ?? -4) / 100, -0.30, 0.30);
    const fsFormal = THREE.MathUtils.clamp((faceSculpt.formalCompose ?? 68) / 100, 0.0, 1.0);
    const fsBrowFocus = THREE.MathUtils.clamp((faceSculpt.browFocus ?? 34) / 100, -0.35, 0.70);
    const fsJawSculpt = THREE.MathUtils.clamp((faceSculpt.jawSculpt ?? 22) / 100, -0.30, 0.50);

    shaderUniforms.uEyeRealism.value = currentPreset.hasBakedGlasses
      ? 0.0
      : THREE.MathUtils.clamp(fsEyeFocus * 0.85 + Math.max(0, -fsEyeSize) * 0.55, 0.0, 0.95);

    const postureSteady = 1.0 - fsFormal * 0.34;
    const yaw = isFlat2D ? 0 : THREE.MathUtils.clamp(pose.yaw * 0.48 * postureSteady, -0.34, 0.34);
    const pitch = isFlat2D ? 0 : THREE.MathUtils.clamp(pose.pitch * 0.45 * postureSteady, -0.28, 0.28);
    const roll = THREE.MathUtils.clamp(pose.roll * (isFlat2D ? 0.22 : 0.52) * postureSteady, -0.30, 0.30);

    shaderUniforms.uHeadYaw.value = yaw;
    shaderUniforms.uHeadPitch.value = pitch;

    headEuler.set(pitch, yaw, roll, 'YXZ');
    headQuat.setFromEuler(headEuler);

    const breath = Math.sin(elapsed * 1.9) * 0.012 * postureSteady;
    torsoEuler.set(pitch * 0.22, yaw * 0.24, roll * 0.18, 'YXZ');
    torsoQuat.setFromEuler(torsoEuler);

    const eyeSpanWorld = Math.max(0.08, lm.eyeRadiusY * 1.85 * planeH);
    const restingUpperLid = fsEyeFocus * 0.095;
    const restingLowerLid = fsEyeFocus * 0.105;
    const blinkViewerL = THREE.MathUtils.clamp(Math.max(restingUpperLid, bs.eyeBlinkRight || 0), 0, 1);
    const blinkViewerR = THREE.MathUtils.clamp(Math.max(restingUpperLid, bs.eyeBlinkLeft || 0), 0, 1);

    const rawJaw = THREE.MathUtils.clamp((bs.jawOpen || 0) * intensity, 0, 1.05);
    // Smoothly release formal resting mouth-close whenever the avatar speaks syllables!
    const speakingRelease = 1.0 - THREE.MathUtils.clamp(rawJaw * 2.6, 0.0, 1.0);
    const activeFormal = fsFormal * speakingRelease;
    shaderUniforms.uFormalMouth.value = currentPreset.hasBakedGlasses ? 0.0 : activeFormal;

    const smileDamp = 1.0 - activeFormal * 0.65;
    const smileViewerL = THREE.MathUtils.clamp((bs.mouthSmileRight || 0) * intensity * smileDamp, 0, 1.15);
    const smileViewerR = THREE.MathUtils.clamp((bs.mouthSmileLeft || 0) * intensity * smileDamp, 0, 1.15);
    const avgSmile = (smileViewerL + smileViewerR) * 0.5;
    const deltaSmile = avgSmile - (currentPreset.restSmile || 0) - activeFormal * 0.24;

    const formalJawClose = activeFormal * 0.26;
    const deltaJaw = rawJaw - (currentPreset.restJawOpen || 0) - formalJawClose;
    const mouthGapWorld = Math.max(0.015, (lm.lowerLipY - lm.upperLipY) * planeH);
    const pucker = THREE.MathUtils.clamp(
      Math.max(bs.mouthPucker || 0, (bs.mouthFunnel || 0) * 0.8) * intensity,
      0,
      1.0
    );

    const bInner = THREE.MathUtils.clamp((bs.browInnerUp || 0) * intensity * (1 - fsFormal * 0.5), 0, 1.1);
    const bOutL = THREE.MathUtils.clamp((bs.browOuterUpRight || 0) * intensity * (1 - fsFormal * 0.5), 0, 1.1);
    const bOutR = THREE.MathUtils.clamp((bs.browOuterUpLeft || 0) * intensity * (1 - fsFormal * 0.5), 0, 1.1);
    const bDownL = THREE.MathUtils.clamp((bs.browDownRight || 0) * intensity + fsBrowFocus * 0.72, -0.4, 1.2);
    const bDownR = THREE.MathUtils.clamp((bs.browDownLeft || 0) * intensity + fsBrowFocus * 0.72, -0.4, 1.2);

    const hairSwayX = (Math.sin(elapsed * 2.4) * 0.006 - roll * 0.035) * postureSteady;
    const spacingShiftWorld = fsEyeSpacing * 0.045 * planeW;

    for (let idx = 0; idx < vertCount; idx++) {
      const w = weights[idx];
      let x = basePos[idx * 3];
      let y = basePos[idx * 3 + 1];
      let z = basePos[idx * 3 + 2] * depthScale;

      // 1. Real-time Proportional Eye Downsizing (smaller, crisp, wide-awake eyes!) & Inter-Pupil Spacing
      if (w.eyeFieldL > 0.002) {
        const dx = x - leftEyeWorld.x;
        const dy = y - leftEyeWorld.y;
        x += dx * (fsEyeSize * w.eyeFieldL) - spacingShiftWorld * w.eyeFieldL;
        y += dy * (fsEyeSize * 1.02 * w.eyeFieldL);
      }
      if (w.eyeFieldR > 0.002) {
        const dx = x - rightEyeWorld.x;
        const dy = y - rightEyeWorld.y;
        x += dx * (fsEyeSize * w.eyeFieldR) + spacingShiftWorld * w.eyeFieldR;
        y += dy * (fsEyeSize * 1.02 * w.eyeFieldR);
      }

      // 2. Chiseled Masculine Cheekbone & Jawline Taper ("das Förmliche")
      if (w.cheekJawField > 0.002 && Math.abs(fsJawSculpt) > 0.002) {
        x -= (x - headCenterWorldX) * (fsJawSculpt * 0.14 * w.cheekJawField);
      }

      if (w.blinkWeightL > 0.002) {
        y -= w.blinkWeightL * blinkViewerL * eyeSpanWorld;
      }
      if (w.blinkWeightR > 0.002) {
        y -= w.blinkWeightR * blinkViewerR * eyeSpanWorld;
      }
      if (w.squintWeightL > 0.002) {
        y += w.squintWeightL * Math.max(restingLowerLid, blinkViewerL * 0.25, smileViewerL * 0.28) * eyeSpanWorld * 0.48;
      }
      if (w.squintWeightR > 0.002) {
        y += w.squintWeightR * Math.max(restingLowerLid, blinkViewerR * 0.25, smileViewerR * 0.28) * eyeSpanWorld * 0.48;
      }

      if (w.browL > 0.002) {
        y += w.browL * (bOutL * 0.055 - bDownL * 0.042) * (planeH * 0.25);
      }
      if (w.browR > 0.002) {
        y += w.browR * (bOutR * 0.055 - bDownR * 0.042) * (planeH * 0.25);
      }
      if (w.browInner > 0.002) {
        y += w.browInner * (bInner * 0.058 - (bDownL + bDownR) * 0.025) * (planeH * 0.25);
      }

      if (w.jawLower > 0.002) {
        y -= w.jawLower * deltaJaw * (planeH * 0.048);
        z -= w.jawLower * Math.max(0, deltaJaw) * 0.04;
      }
      if (w.lowerLipCloseW > 0.002 && activeFormal > 0.01) {
        y += w.lowerLipCloseW * activeFormal * mouthGapWorld * 0.44;
      }
      if (w.upperLipW > 0.002) {
        y += w.upperLipW * (deltaJaw * 0.012 + deltaSmile * 0.008) * planeH - w.upperLipW * activeFormal * mouthGapWorld * 0.24;
        z += w.upperLipW * pucker * 0.045;
      }

      if (w.cornerL > 0.002) {
        x -= w.cornerL * (deltaSmile * 0.022 - pucker * 0.024) * planeW;
        y += w.cornerL * deltaSmile * 0.018 * planeH;
      }
      if (w.cornerR > 0.002) {
        x += w.cornerR * (deltaSmile * 0.022 - pucker * 0.024) * planeW;
        y += w.cornerR * deltaSmile * 0.018 * planeH;
      }

      if (w.hairWave > 0.002) {
        x += w.hairWave * hairSwayX;
      }

      if (w.headMask > 0.002) {
        tmpVec.set(x - neckPivot3D.x, y - neckPivot3D.y, z - neckPivot3D.z);
        tmpVec.applyQuaternion(headQuat);
        const rx = neckPivot3D.x + tmpVec.x + (pose.tx || 0) * 0.22;
        const ry = neckPivot3D.y + tmpVec.y + (pose.ty || 0) * 0.16 + breath;
        const rz = neckPivot3D.z + tmpVec.z;

        x = THREE.MathUtils.lerp(x, rx, w.headMask);
        y = THREE.MathUtils.lerp(y, ry, w.headMask);
        z = THREE.MathUtils.lerp(z, rz, w.headMask);
      } else if (w.torsoMask > 0.002) {
        tmpVec.set(x - neckPivot3D.x, y - neckPivot3D.y, z - neckPivot3D.z);
        tmpVec.applyQuaternion(torsoQuat);
        const tx = neckPivot3D.x + tmpVec.x;
        const ty = neckPivot3D.y + tmpVec.y + breath;
        const tz = neckPivot3D.z + tmpVec.z;

        x = THREE.MathUtils.lerp(x, tx, w.torsoMask * 0.55);
        y = THREE.MathUtils.lerp(y, ty, w.torsoMask * 0.65);
        z = THREE.MathUtils.lerp(z, tz, w.torsoMask * 0.55);
      }

      livePos[idx * 3] = x;
      livePos[idx * 3 + 1] = y;
      livePos[idx * 3 + 2] = z;
    }

    if (overlayGlasses.visible) {
      tmpVec.copy(glassesAnchor3D).sub(neckPivot3D).applyQuaternion(headQuat).add(neckPivot3D);
      overlayGlasses.position.set(
        tmpVec.x + (pose.tx || 0) * 0.22,
        tmpVec.y + (pose.ty || 0) * 0.16 + breath,
        tmpVec.z
      );
      overlayGlasses.quaternion.copy(headQuat);
    }

    posAttr.needsUpdate = true;
    frameCounter = (frameCounter + 1) % 3;
    if (frameCounter === 0) {
      geom.computeVertexNormals();
    }
  }

  function setGlassesMode(mode) {
    glassesMode = mode;
    updateGlassesVisibility();
  }

  function setRepresentationMode(mode) {
    representationMode = mode;
    borderGroup.visible = false;
  }

  function applyEditedCanvas(sourceCanvas) {
    if (!sourceCanvas) return;
    const tex = new THREE.CanvasTexture(sourceCanvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    if (shaderUniforms.uMap.value) shaderUniforms.uMap.value.dispose();
    shaderUniforms.uMap.value = tex;
    shaderUniforms.uHasMap.value = 1.0;
    const aspect = sourceCanvas.width / Math.max(1, sourceCanvas.height);
    const activePreset = sourceCanvas.__outpaintRemap
      ? remapPresetLandmarks(basePreset, sourceCanvas.__outpaintRemap)
      : basePreset;
    rebuildRigGeometry(aspect, activePreset);
  }

  function setFaceSculpt(nextSculpt) {
    if (nextSculpt && typeof nextSculpt === 'object') {
      faceSculpt = { ...faceSculpt, ...nextSculpt };
    }
  }

  return {
    root,
    mesh: portraitMesh,
    loadPreset,
    setGlassesMode,
    setRepresentationMode,
    setFaceSculpt,
    applyEditedCanvas,
    update,
    getCurrentPreset: () => currentPreset,
    getBasePreset: () => basePreset
  };
}
