import * as THREE from 'three';

/**
 * Procedural PBR Textures & Studio Environment Maps for RealSyncDynamics.AI 3D Avatar Studio
 */

export function createStudioEnvMap(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Deep midnight studio base
  const bg = ctx.createLinearGradient(0, 0, 0, 512);
  bg.addColorStop(0, '#0a1428');
  bg.addColorStop(0.5, '#070b14');
  bg.addColorStop(1, '#04060c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 512);

  // Soft warm key light box (front-left)
  const keyGrad = ctx.createRadialGradient(340, 180, 10, 340, 180, 180);
  keyGrad.addColorStop(0, 'rgba(255, 244, 230, 0.95)');
  keyGrad.addColorStop(0.4, 'rgba(255, 225, 195, 0.35)');
  keyGrad.addColorStop(1, 'rgba(255, 220, 185, 0)');
  ctx.fillStyle = keyGrad;
  ctx.fillRect(140, 0, 400, 380);

  // Crisp studio fill strip (front-right)
  const fillGrad = ctx.createRadialGradient(690, 200, 8, 690, 200, 150);
  fillGrad.addColorStop(0, 'rgba(210, 232, 255, 0.8)');
  fillGrad.addColorStop(0.5, 'rgba(120, 180, 255, 0.25)');
  fillGrad.addColorStop(1, 'rgba(30, 90, 255, 0)');
  ctx.fillStyle = fillGrad;
  ctx.fillRect(520, 40, 340, 340);

  // Electric Blue & Cyan vertical LED reflection strips (iconic RealSync office reflections on sunglasses!)
  const strips = [
    { x: 110, w: 18, c: '#1E5AFF' },
    { x: 165, w: 10, c: '#00B8D4' },
    { x: 470, w: 12, c: '#4fd4e8' },
    { x: 830, w: 22, c: '#1E5AFF' },
    { x: 885, w: 12, c: '#00B8D4' }
  ];
  strips.forEach((s) => {
    ctx.save();
    ctx.shadowColor = s.c;
    ctx.shadowBlur = 24;
    ctx.fillStyle = s.c;
    ctx.fillRect(s.x, 45, s.w, 390);
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.65;
    ctx.fillRect(s.x + s.w * 0.25, 55, s.w * 0.5, 370);
    ctx.restore();
  });

  const envTex = new THREE.CanvasTexture(canvas);
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  envTex.colorSpace = THREE.SRGBColorSpace;

  const rt = pmrem.fromEquirectangular(envTex);
  envTex.dispose();
  pmrem.dispose();
  return rt.texture;
}

/**
 * Generates high-resolution stylized skin albedo + bump + roughness maps
 * UV convention on sculpted head mesh:
 *   u = 0.5 is front center (+Z), u in [0.25..0.75] is front hemisphere (-X to +X)
 *   v = 0.0 is chin/bottom, v = 1.0 is skull crown
 */
export function createSkinTextures({
  skinHex = '#d5926c',
  stubbleAmount = 0.68
} = {}) {
  const size = 1024;
  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const ctx = albedoCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d');

  // Base skin color (use direct sRGB hex string so CanvasTexture SRGBColorSpace doesn't double-gamma!)
  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, size, size);

  bctx.fillStyle = 'rgb(128,128,128)';
  bctx.fillRect(0, 0, size, size);

  // Subtle sun-kissed subsurface warmth gradients (forehead glow, cheek warmth, nose warmth)
  const addSoftZone = (ux, vy, rx, ry, colorStr) => {
    ctx.save();
    ctx.translate(ux * size, (1 - vy) * size);
    ctx.scale(1, ry / rx);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx * size);
    grad.addColorStop(0, colorStr);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx * size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Forehead golden highlight
  addSoftZone(0.5, 0.74, 0.18, 0.11, 'rgba(255, 215, 175, 0.24)');
  // Cheekbone subtle warm subsurface blush
  addSoftZone(0.39, 0.50, 0.09, 0.07, 'rgba(210, 92, 68, 0.17)');
  addSoftZone(0.61, 0.50, 0.09, 0.07, 'rgba(210, 92, 68, 0.17)');
  // Nose bridge & tip warmth
  addSoftZone(0.5, 0.49, 0.045, 0.09, 'rgba(225, 115, 85, 0.16)');
  // Subtle orbital socket depth shading
  addSoftZone(0.415, 0.585, 0.058, 0.038, 'rgba(95, 48, 32, 0.22)');
  addSoftZone(0.585, 0.585, 0.058, 0.038, 'rgba(95, 48, 32, 0.22)');

  // Tapered hair fade shadow along upper temples & back of head
  const fadeGrad = ctx.createLinearGradient(0, 0, 0, size * 0.45);
  fadeGrad.addColorStop(0, 'rgba(58, 38, 24, 0.75)');
  fadeGrad.addColorStop(0.55, 'rgba(72, 48, 30, 0.25)');
  fadeGrad.addColorStop(1, 'rgba(72, 48, 30, 0)');
  ctx.save();
  // Apply fade mainly on sides/back (u < 0.34 or u > 0.66) and extreme crown
  ctx.fillStyle = fadeGrad;
  ctx.fillRect(0, 0, size * 0.33, size * 0.46);
  ctx.fillRect(size * 0.67, 0, size * 0.33, size * 0.46);
  ctx.restore();

  // 3-Day Designer Stubble (3-Tage-Bart) along jawline, chin, moustache & sideburns
  if (stubbleAmount > 0.01) {
    // Soft beard shadow base
    const shadowAlpha = 0.16 * stubbleAmount;
    addSoftZone(0.5, 0.19, 0.17, 0.14, `rgba(52, 38, 30, ${shadowAlpha})`);
    addSoftZone(0.5, 0.355, 0.085, 0.028, `rgba(50, 36, 28, ${shadowAlpha * 1.15})`);
    addSoftZone(0.34, 0.34, 0.055, 0.15, `rgba(52, 38, 30, ${shadowAlpha * 0.9})`);
    addSoftZone(0.66, 0.34, 0.055, 0.15, `rgba(52, 38, 30, ${shadowAlpha * 0.9})`);

    // Micro-hair follicles (deterministic PRNG so texture never flickers)
    let seed = 421337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const follicleCount = Math.floor(14000 * stubbleAmount);
    for (let i = 0; i < follicleCount; i++) {
      const u = 0.26 + rand() * 0.48;
      const v = 0.06 + rand() * 0.46; // lower half of head

      const dx = Math.abs(u - 0.5);
      // Exclude lip vermilion & oral pocket (around u in [0.42..0.58], v in [0.26..0.335])
      const inMouthBox = dx < 0.078 && v > 0.255 && v < 0.338;
      if (inMouthBox) continue;

      // Stubble density mask: jaw/chin U-zone + moustache + sideburn fade
      let mask = 0;
      // Chin & lower jaw
      if (v < 0.26 && dx < 0.18) {
        mask = Math.max(mask, (1 - dx / 0.19) * (v > 0.08 ? 1 : v / 0.08));
      }
      // Side jawline & sideburns rising toward temples
      if (dx > 0.10 && dx < 0.22 && v >= 0.18 && v < 0.50) {
        const band = 1 - Math.abs(dx - 0.155) / 0.065;
        mask = Math.max(mask, Math.max(0, band) * 0.85);
      }
      // Upper lip moustache arch
      if (dx < 0.082 && v >= 0.338 && v < 0.382) {
        mask = Math.max(mask, (1 - dx / 0.085) * 0.9);
      }
      // Soul patch under lower lip
      if (dx < 0.032 && v >= 0.22 && v <= 0.258) {
        mask = Math.max(mask, 0.85);
      }

      if (rand() > mask) continue;

      const px = u * size;
      const py = (1 - v) * size;
      const len = 1.6 + rand() * 2.4;
      const angle = Math.PI * 0.5 + (u - 0.5) * 0.8 + (rand() - 0.5) * 0.25;

      ctx.strokeStyle = `rgba(46, 32, 22, ${(0.22 + rand() * 0.28) * stubbleAmount})`;
      ctx.lineWidth = 0.9 + rand() * 0.6;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px + Math.cos(angle) * len, py + Math.sin(angle) * len);
      ctx.stroke();

      bctx.strokeStyle = `rgba(92, 92, 92, ${0.35 * stubbleAmount})`;
      bctx.lineWidth = 1.0;
      bctx.beginPath();
      bctx.moveTo(px, py);
      bctx.lineTo(px + Math.cos(angle) * len, py + Math.sin(angle) * len);
      bctx.stroke();
    }
  }

  // Sculpted Lip Vermilion Tint & Dark Oral Cavity Pocket (around v = 0.296, u in [0.42..0.58])
  // Outer lips subtle natural warm rose-terracotta tint
  addSoftZone(0.5, 0.324, 0.075, 0.017, 'rgba(168, 76, 66, 0.48)');
  addSoftZone(0.5, 0.270, 0.072, 0.019, 'rgba(176, 82, 70, 0.52)');

  // Inner oral cavity pocket (exact center band v in [0.284..0.310], u in [0.422..0.578])
  ctx.save();
  const mouthGrad = ctx.createRadialGradient(
    0.5 * size,
    (1 - 0.297) * size,
    4,
    0.5 * size,
    (1 - 0.297) * size,
    0.082 * size
  );
  mouthGrad.addColorStop(0, 'rgba(24, 6, 10, 0.98)');
  mouthGrad.addColorStop(0.75, 'rgba(45, 12, 16, 0.92)');
  mouthGrad.addColorStop(1, 'rgba(140, 58, 52, 0)');
  ctx.fillStyle = mouthGrad;
  ctx.beginPath();
  ctx.ellipse(0.5 * size, (1 - 0.297) * size, 0.078 * size, 0.015 * size, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Micro skin pores on bump map for rich stylized PBR sheen
  let pSeed = 99123;
  const pRand = () => {
    pSeed = (pSeed * 1664525 + 1013904223) % 4294967296;
    return pSeed / 4294967296;
  };
  bctx.fillStyle = 'rgba(116,116,116,0.18)';
  for (let i = 0; i < 9000; i++) {
    bctx.fillRect(pRand() * size, pRand() * size, 1.3, 1.3);
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.needsUpdate = true;

  return { map, bumpMap };
}

/**
 * Generates chest/neck skin texture with optional subtle left-chest tattoo peek
 * (matching the founder's open white shirt V-neck detail)
 */
export function createChestSkinTexture({ skinHex = '#d5926c', showTattoo = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, 512, 512);

  // Collarbone & sternal shadow contour
  const shade = ctx.createRadialGradient(256, 150, 20, 256, 220, 220);
  shade.addColorStop(0, 'rgba(120, 62, 42, 0.18)');
  shade.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 512, 512);

  if (showTattoo) {
    // Subtle dark ink ornamental/geometric chest tattoo peeking on viewer's right (his left chest)
    ctx.save();
    ctx.translate(302, 325);
    ctx.rotate(-0.22);
    ctx.strokeStyle = 'rgba(28, 34, 38, 0.56)';
    ctx.fillStyle = 'rgba(26, 32, 36, 0.34)';
    ctx.lineWidth = 3.2;

    for (let k = 0; k < 4; k++) {
      ctx.beginPath();
      ctx.arc(0, k * 14, 26 - k * 4, Math.PI * 0.9, Math.PI * 1.95);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(-18, -10);
    ctx.bezierCurveTo(-4, -36, 22, -22, 16, 18);
    ctx.bezierCurveTo(12, 44, -12, 56, -22, 34);
    ctx.stroke();

    // Fine shading stipple
    for (let s = 0; s < 12; s++) {
      ctx.beginPath();
      ctx.arc(-8 + (s % 4) * 7, -4 + Math.floor(s / 4) * 14, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Stylized Hazel-Brown 3D Iris Texture (matching turnaround panel 02)
 */
export function createIrisTexture(irisHex = '#8b5724') {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  // Sclera white with subtle warm edge vascularity
  const sclera = ctx.createRadialGradient(256, 256, 110, 256, 256, 256);
  sclera.addColorStop(0, '#fcfdff');
  sclera.addColorStop(0.7, '#f2f4f8');
  sclera.addColorStop(1, '#dfd6d4');
  ctx.fillStyle = sclera;
  ctx.fillRect(0, 0, size, size);

  const cx = 256;
  const cy = 256;
  const irisR = 122;

  // Limbal dark ring
  const limbal = ctx.createRadialGradient(cx, cy, irisR * 0.2, cx, cy, irisR);
  limbal.addColorStop(0, '#b97c38');
  limbal.addColorStop(0.55, irisHex);
  limbal.addColorStop(0.88, '#4a2c12');
  limbal.addColorStop(1, '#1e1208');
  ctx.fillStyle = limbal;
  ctx.beginPath();
  ctx.arc(cx, cy, irisR, 0, Math.PI * 2);
  ctx.fill();

  // Radial iris fibers
  for (let i = 0; i < 180; i++) {
    const a = (i / 180) * Math.PI * 2;
    const inner = 42 + (i % 5) * 3;
    const outer = irisR - 8 - (i % 7) * 3;
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(235, 178, 96, 0.34)' : 'rgba(58, 32, 12, 0.32)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    ctx.stroke();
  }

  // Pupil
  ctx.fillStyle = '#07080c';
  ctx.beginPath();
  ctx.arc(cx, cy, 44, 0, Math.PI * 2);
  ctx.fill();

  // Crisp Pixar-style dual corneal catchlight baked subtly + real 3D clearcoat reflection on top
  ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.beginPath();
  ctx.arc(cx - 28, cy - 30, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(160, 225, 255, 0.55)';
  ctx.beginPath();
  ctx.arc(cx + 26, cy + 24, 7, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Longitudinal anisotropic hair strand bump texture
 */
export function createHairStrandBump() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 256, 512);

  for (let i = 0; i < 220; i++) {
    const x = (i / 220) * 256;
    const shade = 90 + ((i * 37) % 75);
    ctx.strokeStyle = `rgb(${shade},${shade},${shade})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 4, 170, x - 4, 340, x, 512);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Pocket square dark navy micro-pattern texture
 */
export function createPocketSquareTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#0e1729';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = '#3b6cb8';
  for (let y = 6; y < 128; y += 12) {
    for (let x = 6; x < 128; x += 12) {
      ctx.beginPath();
      ctx.arc(x + ((y / 12) % 2) * 6, y, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * RealSyncDynamics.AI Studio Monitor Canvas (matches the background screen in the founder's photo!)
 */
export function createRealSyncMonitorTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 576;
  const ctx = canvas.getContext('2d');

  // Deep navy-black screen gradient
  const bg = ctx.createRadialGradient(512, 420, 40, 512, 320, 560);
  bg.addColorStop(0, '#092458');
  bg.addColorStop(0.55, '#051026');
  bg.addColorStop(1, '#020610');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 576);

  // Glowing neural globe arc & nodes (bottom half)
  ctx.save();
  ctx.strokeStyle = 'rgba(0, 184, 212, 0.32)';
  ctx.lineWidth = 1.5;
  for (let r = 180; r <= 440; r += 52) {
    ctx.beginPath();
    ctx.arc(512, 590, r, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }

  // Neural network constellation lines & glowing nodes
  const nodes = [];
  let s = 7711;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 68; i++) {
    const angle = Math.PI * (1.14 + rnd() * 0.72);
    const rad = 180 + rnd() * 240;
    nodes.push({
      x: 512 + Math.cos(angle) * rad * 1.25,
      y: 600 + Math.sin(angle) * rad * 0.85,
      bright: rnd() > 0.65
    });
  }

  ctx.strokeStyle = 'rgba(30, 130, 255, 0.28)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      if (d < 92) {
        ctx.beginPath();
        ctx.moveTo(nodes[i].x, nodes[i].y);
        ctx.lineTo(nodes[j].x, nodes[j].y);
        ctx.stroke();
      }
    }
  }

  nodes.forEach((n) => {
    const g = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.bright ? 11 : 6);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, '#4fd4e8');
    g.addColorStop(1, 'rgba(30, 90, 255, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(n.x, n.y, n.bright ? 11 : 6, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();

  // Futuristic cyan-blue "R" Emblem + RealSyncDynamics.AI Typography
  ctx.save();
  const rGrad = ctx.createLinearGradient(170, 130, 255, 235);
  rGrad.addColorStop(0, '#36d6ff');
  rGrad.addColorStop(1, '#1E5AFF');
  ctx.fillStyle = rGrad;

  // Stylized italic R mark
  ctx.beginPath();
  ctx.moveTo(192, 138);
  ctx.lineTo(246, 138);
  ctx.quadraticCurveTo(274, 138, 268, 168);
  ctx.quadraticCurveTo(264, 189, 242, 195);
  ctx.lineTo(266, 232);
  ctx.lineTo(241, 232);
  ctx.lineTo(219, 196);
  ctx.lineTo(204, 196);
  ctx.lineTo(193, 232);
  ctx.lineTo(170, 232);
  ctx.closePath();
  ctx.fill();

  // Inner counter cutout of R
  ctx.fillStyle = '#051026';
  ctx.beginPath();
  ctx.moveTo(210, 156);
  ctx.lineTo(238, 156);
  ctx.quadraticCurveTo(248, 156, 246, 168);
  ctx.quadraticCurveTo(244, 179, 233, 179);
  ctx.lineTo(205, 179);
  ctx.closePath();
  ctx.fill();

  // Brand title
  ctx.font = '700 50px "Inter Tight", "Segoe UI", sans-serif';
  ctx.fillStyle = '#f4f8ff';
  ctx.fillText('RealSyncDynamics', 295, 188);
  const wMain = ctx.measureText('RealSyncDynamics').width;
  ctx.fillStyle = '#36d6ff';
  ctx.fillText('.AI', 295 + wMain + 2, 188);

  // Subtitle
  ctx.font = '500 18px "JetBrains Mono", "Segoe UI", monospace';
  ctx.fillStyle = 'rgba(205, 224, 255, 0.82)';
  ctx.letterSpacing = '6px';
  ctx.fillText('EUROPEAN  AI  SOLUTIONS', 299, 224);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
