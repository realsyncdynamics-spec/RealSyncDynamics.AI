import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';

const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm';
const SEGMENTER_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';

export const FILTER_PRESETS = {
  none: { label: 'Original', css: '' },
  studio: { label: 'Studio Klar', css: 'contrast(1.08) saturate(1.06) brightness(1.03)' },
  warm: { label: 'Warm Editorial', css: 'sepia(0.16) saturate(1.14) brightness(1.03)' },
  cool: { label: 'Kühl Business', css: 'hue-rotate(8deg) saturate(0.94) contrast(1.08)' },
  bw: { label: 'Schwarz-Weiß', css: 'grayscale(1) contrast(1.16)' },
  vivid: { label: 'Kontrast Pro', css: 'contrast(1.22) saturate(1.18)' }
};

/**
 * Non-destructive Picsart-style Image & Multi-Layer Editor + Real Neural Person Segmenter
 */
export class RealSyncImageEditor {
  constructor() {
    this.originalImage = null;
    this.originalUrl = '';
    this.segmentedCanvas = null; // Stores transparent cutout when AI bg removal is active
    this.retouchedCanvas = null; // Stores non-destructive object-removal inpainting layer
    this.lastOutpaintRemap = null;
    this.replacementBgImage = null;
    this.workCanvas = document.createElement('canvas');
    this.workCtx = this.workCanvas.getContext('2d', { willReadFrequently: true });
    this.outpaintCanvas = document.createElement('canvas');
    this.outpaintCtx = this.outpaintCanvas.getContext('2d', { willReadFrequently: true });

    this.segmenter = null;
  }

  async loadSourceImage(url) {
    if (!url) return null;
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.originalImage = img;
        this.originalUrl = url;
        this.segmentedCanvas = null;
        this.retouchedCanvas = null;
        this.lastOutpaintRemap = null;
        resolve(img);
      };
      img.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
      img.src = url;
    });
  }

  async ensureSegmenter() {
    if (this.segmenter) return this.segmenter;
    const vision = await FilesetResolver.forVisionTasks(WASM_URL);
    try {
      this.segmenter = await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: SEGMENTER_MODEL_URL,
          delegate: 'GPU'
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true
      });
    } catch (_e) {
      this.segmenter = await ImageSegmenter.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: SEGMENTER_MODEL_URL,
          delegate: 'CPU'
        },
        runningMode: 'IMAGE',
        outputCategoryMask: false,
        outputConfidenceMasks: true
      });
    }
    return this.segmenter;
  }

  /**
   * Runs real neural MediaPipe Selfie Segmenter locally in the browser to remove background!
   */
  async removeBackgroundNeural() {
    if (!this.originalImage) {
      throw new Error('Kein Ausgangsbild geladen.');
    }
    const seg = await this.ensureSegmenter();

    const w = this.originalImage.naturalWidth || this.originalImage.width;
    const h = this.originalImage.naturalHeight || this.originalImage.height;

    const cutCanvas = document.createElement('canvas');
    cutCanvas.width = w;
    cutCanvas.height = h;
    const ctx = cutCanvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(this.originalImage, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const pixels = imgData.data;

    const result = seg.segment(this.originalImage);
    if (!result || !result.confidenceMasks || result.confidenceMasks.length === 0) {
      throw new Error('Personen-Freistellung lieferte keine Maske.');
    }

    // selfie_segmenter confidenceMasks[0] = person confidence (float32 0..1)
    const maskObj = result.confidenceMasks[0];
    const maskFloats = maskObj.getAsFloat32Array();

    for (let i = 0; i < maskFloats.length; i++) {
      const conf = maskFloats[i];
      // Smooth feathered alpha transition around 0.38..0.68
      let alpha = (conf - 0.36) / 0.32;
      if (alpha < 0) alpha = 0;
      if (alpha > 1) alpha = 1;
      alpha = alpha * alpha * (3 - 2 * alpha); // smoothstep
      pixels[i * 4 + 3] = Math.round(pixels[i * 4 + 3] * alpha);
    }

    maskObj.close();
    ctx.putImageData(imgData, 0, 0);
    this.segmentedCanvas = cutCanvas;
    return cutCanvas.toDataURL('image/png');
  }

  async restoreFromBgRemovedDataUrl(dataUrl) {
    if (!dataUrl) {
      this.segmentedCanvas = null;
      return;
    }
    await new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.width;
        c.height = im.height;
        c.getContext('2d').drawImage(im, 0, 0);
        this.segmentedCanvas = c;
        resolve();
      };
      im.onerror = () => resolve();
      im.src = dataUrl;
    });
  }

  clearBackgroundRemoval() {
    this.segmentedCanvas = null;
    this.replacementBgImage = null;
  }

  clearRetouch() {
    this.retouchedCanvas = null;
  }

  async restoreFromRetouchDataUrl(dataUrl) {
    if (!dataUrl) {
      this.retouchedCanvas = null;
      return;
    }
    await new Promise((resolve) => {
      const im = new Image();
      im.onload = () => {
        const c = document.createElement('canvas');
        c.width = im.width;
        c.height = im.height;
        c.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0);
        this.retouchedCanvas = c;
        resolve();
      };
      im.onerror = () => resolve();
      im.src = dataUrl;
    });
  }

  /**
   * Maps rendered canvas UV (0..1, 0..1 top-to-bottom) back to original portrait UV when outpainting is active,
   * and executes fast Harmonic PDE Boundary-Diffusion Inpainting to seamlessly erase unwanted spots/objects!
   */
  inpaintObjectAtUv(uRendered, yTopRendered, radiusPx = 24) {
    const baseSrc = this.retouchedCanvas || this.segmentedCanvas || this.originalImage;
    if (!baseSrc) return '';

    let u = uRendered;
    let yTop = yTopRendered;
    if (this.lastOutpaintRemap) {
      const r = this.lastOutpaintRemap;
      u = (uRendered - r.offsetX) / Math.max(0.01, r.scaleX);
      yTop = (yTopRendered - r.offsetY) / Math.max(0.01, r.scaleY);
    }
    if (u < 0 || u > 1 || yTop < 0 || yTop > 1) return this.retouchedCanvas ? this.retouchedCanvas.toDataURL('image/png') : '';

    const w = baseSrc.naturalWidth || baseSrc.width;
    const h = baseSrc.naturalHeight || baseSrc.height;
    if (!this.retouchedCanvas || this.retouchedCanvas.width !== w || this.retouchedCanvas.height !== h) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      c.getContext('2d', { willReadFrequently: true }).drawImage(baseSrc, 0, 0, w, h);
      this.retouchedCanvas = c;
    }

    const rctx = this.retouchedCanvas.getContext('2d', { willReadFrequently: true });
    const cx = Math.round(u * w);
    const cy = Math.round(yTop * h);
    const rad = Math.max(6, Math.min(84, Math.round((radiusPx / 620) * Math.max(w, h))));
    const pad = 4;

    const x0 = Math.max(1, cx - rad - pad);
    const y0 = Math.max(1, cy - rad - pad);
    const x1 = Math.min(w - 2, cx + rad + pad);
    const y1 = Math.min(h - 2, cy + rad + pad);
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    if (bw <= 2 || bh <= 2) return this.retouchedCanvas.toDataURL('image/png');

    const imgData = rctx.getImageData(x0, y0, bw, bh);
    const data = imgData.data;
    const bufA = new Float32Array(data.length);
    const bufB = new Float32Array(data.length);
    const mask = new Float32Array(bw * bh);

    for (let i = 0; i < data.length; i++) {
      bufA[i] = data[i];
      bufB[i] = data[i];
    }

    const radSq = rad * rad;
    for (let py = 0; py < bh; py++) {
      const dy = y0 + py - cy;
      for (let px = 0; px < bw; px++) {
        const dx = x0 + px - cx;
        const d2 = dx * dx + dy * dy;
        if (d2 <= radSq) {
          const distNorm = Math.sqrt(d2) / rad;
          // Smooth feather near brush edge (1.0 inside, tapering at 0.78..1.0)
          mask[py * bw + px] = distNorm < 0.76 ? 1.0 : Math.max(0, (1.0 - distNorm) / 0.24);
        }
      }
    }

    // 48-iteration Harmonic PDE Laplace relaxation propagates surrounding skin/fabric gradients seamlessly inward
    const iters = 48;
    for (let it = 0; it < iters; it++) {
      const src = it % 2 === 0 ? bufA : bufB;
      const dst = it % 2 === 0 ? bufB : bufA;
      for (let py = 1; py < bh - 1; py++) {
        for (let px = 1; px < bw - 1; px++) {
          const m = mask[py * bw + px];
          if (m <= 0.001) continue;
          const idx = (py * bw + px) * 4;
          const l = idx - 4;
          const r = idx + 4;
          const uIdx = idx - bw * 4;
          const dIdx = idx + bw * 4;
          const ul = uIdx - 4;
          const ur = uIdx + 4;
          const dl = dIdx - 4;
          const dr = dIdx + 4;
          for (let c = 0; c < 3; c++) {
            const avg =
              (src[l + c] + src[r + c] + src[uIdx + c] + src[dIdx + c]) * 0.175 +
              (src[ul + c] + src[ur + c] + src[dl + c] + src[dr + c]) * 0.075;
            dst[idx + c] = m >= 0.999 ? avg : data[idx + c] * (1 - m) + avg * m;
          }
        }
      }
    }

    const finalBuf = iters % 2 === 0 ? bufA : bufB;
    for (let py = 1; py < bh - 1; py++) {
      for (let px = 1; px < bw - 1; px++) {
        const m = mask[py * bw + px];
        if (m <= 0.001) continue;
        const idx = (py * bw + px) * 4;
        // Subtle deterministic micro-grain prevents plastic look on skin/fabric
        const hashNoise = (((px * 73856093) ^ (py * 19349663)) & 255) / 255 - 0.5;
        const grain = hashNoise * 3.2 * m;
        data[idx] = Math.max(0, Math.min(255, Math.round(finalBuf[idx] + grain)));
        data[idx + 1] = Math.max(0, Math.min(255, Math.round(finalBuf[idx + 1] + grain)));
        data[idx + 2] = Math.max(0, Math.min(255, Math.round(finalBuf[idx + 2] + grain)));
      }
    }

    rctx.putImageData(imgData, x0, y0);
    return this.retouchedCanvas.toDataURL('image/png');
  }

  async setReplacementBackground(url) {
    if (!url) {
      this.replacementBgImage = null;
      return;
    }
    return new Promise((resolve) => {
      const im = new Image();
      im.crossOrigin = 'anonymous';
      im.onload = () => {
        this.replacementBgImage = im;
        resolve(im);
      };
      im.onerror = () => resolve(null);
      im.src = url;
    });
  }

  /**
   * Local 2x edge-enhanced upscale (non-generative, 100% local & fast)
   */
  upscale2xLocal() {
    const src = this.segmentedCanvas || this.originalImage;
    if (!src) throw new Error('Kein Bild zum Hochskalieren vorhanden.');
    const sw = src.naturalWidth || src.width;
    const sh = src.naturalHeight || src.height;
    const scale = sw >= 2048 ? 1 : 2;
    const c = document.createElement('canvas');
    c.width = sw * scale;
    c.height = sh * scale;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, c.width, c.height);
    this.applySharpenKernel(ctx, c.width, c.height, 0.35);

    if (this.segmentedCanvas) {
      this.segmentedCanvas = c;
    } else {
      const upImg = new Image();
      upImg.src = c.toDataURL('image/png');
      this.originalImage = c;
    }
    return { width: c.width, height: c.height };
  }

  /**
   * Renders non-destructive adjusted portrait canvas (feeding both 2.5D Avatar & Image Export!)
   */
  renderAdjustedCanvas(adj = {}, { replacementBgHex = '' } = {}) {
    let src = this.originalImage;
    if (adj.retouchDataUrl && this.retouchedCanvas) {
      src = this.retouchedCanvas;
    } else if (adj.bgRemovedDataUrl && this.segmentedCanvas) {
      src = this.segmentedCanvas;
    }
    if (!src) return null;

    const srcW = src.naturalWidth || src.width;
    const srcH = src.naturalHeight || src.height;

    // 1. Crop region calculation
    let sx = 0;
    let sy = 0;
    let sw = srcW;
    let sh = srcH;
    const cropMap = { '1:1': 1, '4:5': 4 / 5, '16:9': 16 / 9, '9:16': 9 / 16 };
    const targetRatio = cropMap[adj.cropPreset];
    if (targetRatio) {
      const currRatio = srcW / srcH;
      if (currRatio > targetRatio) {
        sw = Math.round(srcH * targetRatio);
        sx = Math.round((srcW - sw) * 0.5);
      } else {
        sh = Math.round(srcW / targetRatio);
        sy = Math.round((srcH - sh) * 0.35); // slightly higher bias to keep head/face centered
      }
    }

    this.workCanvas.width = sw;
    this.workCanvas.height = sh;
    const ctx = this.workCtx;
    ctx.clearRect(0, 0, sw, sh);

    // Optional replacement background behind cut-out subject
    if (this.replacementBgImage) {
      ctx.drawImage(this.replacementBgImage, 0, 0, sw, sh);
    } else if (replacementBgHex) {
      ctx.fillStyle = replacementBgHex;
      ctx.fillRect(0, 0, sw, sh);
    }

    ctx.save();
    // CSS filter chain for hardware-accelerated Brightness / Contrast / Saturation / Blur / Preset
    const b = adj.brightness ?? 100;
    const c = adj.contrast ?? 100;
    const s = adj.saturation ?? 100;
    const blur = adj.blur ?? 0;
    const presetCss = (FILTER_PRESETS[adj.filterPreset] || FILTER_PRESETS.none).css;
    ctx.filter = `brightness(${b}%) contrast(${c}%) saturate(${s}%) blur(${blur}px) ${presetCss}`.trim();

    ctx.globalAlpha = Math.max(0, Math.min(1, (adj.opacity ?? 100) / 100));

    if ((adj.shadow ?? 0) > 0) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = adj.shadow;
      ctx.shadowOffsetY = Math.round(adj.shadow * 0.35);
    }

    // Center transforms (Rotate, Flip, Scale)
    ctx.translate(sw * 0.5, sh * 0.5);
    const rad = ((adj.rotation ?? 0) * Math.PI) / 180;
    ctx.rotate(rad);
    const scaleFactor = (adj.scale ?? 100) / 100;
    ctx.scale((adj.flipH ? -1 : 1) * scaleFactor, (adj.flipV ? -1 : 1) * scaleFactor);

    ctx.drawImage(src, sx, sy, sw, sh, -sw * 0.5, -sh * 0.5, sw, sh);
    ctx.restore();

    // Pixel-level Color Temperature shift (Kelvin warm/cool)
    const temp = adj.temperature ?? 0;
    if (Math.abs(temp) > 1) {
      const imgData = ctx.getImageData(0, 0, sw, sh);
      const d = imgData.data;
      const rShift = temp * 1.15;
      const bShift = -temp * 1.15;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        d[i] = Math.max(0, Math.min(255, d[i] + rShift));
        d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + bShift));
      }
      ctx.putImageData(imgData, 0, 0);
    }

    // Pixel-level 3x3 Unsharp Convolution Kernel for Sharpness
    const sharp = adj.sharpness ?? 0;
    if (sharp > 2) {
      this.applySharpenKernel(ctx, sw, sh, (sharp / 100) * 0.65);
    }

    // Non-destructive Photo Garment / Suit Recoloring (preserves lapels, fabric folds, white shirt & warm skin!)
    const suitStrength = (adj.photoSuitStrength ?? 0) / 100;
    if (suitStrength > 0.01 && adj.photoSuitHex) {
      this.applyPhotoGarmentRecolor(ctx, sw, sh, adj.photoSuitHex, suitStrength);
    }

    // Smart Local Outpainting / Canvas Expansion ('expand-18' | 'wide-16-9' | 'tall-9-16')
    this.lastOutpaintRemap = null;
    this.workCanvas.__outpaintRemap = null;
    const outMode = adj.outpaintMode || 'none';
    if (outMode !== 'none') {
      return this.buildOutpaintedCanvas(this.workCanvas, outMode);
    }

    return this.workCanvas;
  }

  applyPhotoGarmentRecolor(ctx, w, h, hexColor, strength) {
    const cleanHex = (hexColor || '#142d5e').replace('#', '');
    const num = parseInt(cleanHex, 16);
    if (Number.isNaN(num)) return;
    const tr = (num >> 16) & 255;
    const tg = (num >> 8) & 255;
    const tb = num & 255;

    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    const smooth = (edge0, edge1, x) => {
      const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
      return t * t * (3 - 2 * t);
    };

    for (let y = Math.floor(h * 0.56); y < h; y++) {
      const yNorm = y / h;
      const shoulderBand = smooth(0.57, 0.66, yNorm);
      if (shoulderBand <= 0.001) continue;

      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (d[idx + 3] < 20) continue;

        const r = d[idx];
        const g = d[idx + 1];
        const b = d[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC - minC;
        const xDist = Math.abs(x / w - 0.5);

        // 1. Exclude warm neck/chest skin
        const isWarmSkin = r > g && g >= b - 8 && r - b > 24;
        const skinMask = isWarmSkin && xDist < 0.22 && yNorm < 0.86 ? smooth(22, 46, r - b) : 0;

        // 2. Exclude crisp white/light shirt collar & placket
        const shirtMask = smooth(132, 168, lum) * (1 - smooth(32, 65, sat));

        // 3. Exclude dark blue studio backdrop outside shoulder contour when not cut out
        const blueBgExcess = b - r;
        const outerZone = smooth(0.32, 0.44, xDist) * (1 - smooth(0.68, 0.79, yNorm));
        const bgMask = smooth(13, 26, blueBgExcess) * Math.max(outerZone, 1 - smooth(0.60, 0.69, yNorm));

        const garmentWeight =
          shoulderBand *
          (1 - skinMask) *
          (1 - shirtMask) *
          (1 - bgMask) *
          strength;

        if (garmentWeight <= 0.01) continue;

        // Luminance-mapped fabric shading preserves lapel creases, buttons & studio light sheen!
        const shade = 0.22 + (lum / 95) * 1.12;
        const nr = Math.min(255, tr * shade + Math.max(0, lum - 105) * 0.45);
        const ng = Math.min(255, tg * shade + Math.max(0, lum - 105) * 0.45);
        const nb = Math.min(255, tb * shade + Math.max(0, lum - 105) * 0.45);

        d[idx] = Math.round(r * (1 - garmentWeight) + nr * garmentWeight);
        d[idx + 1] = Math.round(g * (1 - garmentWeight) + ng * garmentWeight);
        d[idx + 2] = Math.round(b * (1 - garmentWeight) + nb * garmentWeight);
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }

  buildOutpaintedCanvas(srcCan, mode) {
    const sw = srcCan.width;
    const sh = srcCan.height;
    let outW = sw;
    let outH = sh;
    let ox = 0;
    let oy = 0;

    if (mode === 'expand-18') {
      outW = Math.round(sw * 1.36);
      outH = Math.round(sh * 1.24);
      ox = Math.round((outW - sw) * 0.5);
      oy = Math.round((outH - sh) * 0.62); // more headroom at top, anchored shoulders near bottom
    } else if (mode === 'wide-16-9') {
      const targetRatio = 16 / 9;
      if (sw / sh < targetRatio) {
        outH = sh;
        outW = Math.round(sh * targetRatio);
        ox = Math.round((outW - sw) * 0.5);
        oy = 0;
      } else {
        return srcCan;
      }
    } else if (mode === 'tall-9-16') {
      const targetRatio = 9 / 16;
      if (sw / sh > targetRatio) {
        outW = sw;
        outH = Math.round(sw / targetRatio);
        ox = 0;
        oy = Math.round((outH - sh) * 0.5);
      } else {
        return srcCan;
      }
    } else {
      return srcCan;
    }

    this.outpaintCanvas.width = outW;
    this.outpaintCanvas.height = outH;
    const octx = this.outpaintCtx;
    octx.clearRect(0, 0, outW, outH);

    // 1. Edge-aware border-strip studio continuation (prevents central face/skin colors bleeding into side backdrop!)
    const stripW = Math.max(12, Math.round(sw * 0.12));
    const stripH = Math.max(12, Math.round(sh * 0.12));
    const fw = ox > 4 ? Math.min(48, Math.round(sw * 0.09)) : 0;
    const fh = oy > 4 ? Math.min(40, Math.round(sh * 0.08)) : 0;

    octx.save();
    octx.filter = 'blur(26px) brightness(92%)';
    // Base fill from outer corners
    octx.drawImage(srcCan, 0, 0, stripW, sh, 0, oy, Math.max(stripW, ox + fw + 28), sh);
    octx.drawImage(srcCan, sw - stripW, 0, stripW, sh, Math.max(0, ox + sw - fw - 28), oy, outW - Math.max(0, ox + sw - fw - 28), sh);
    if (oy > 0) {
      octx.drawImage(srcCan, 0, 0, sw, stripH, ox, 0, sw, oy + fh + 24);
      if (ox > 0) {
        octx.drawImage(srcCan, 0, 0, stripW, stripH, 0, 0, ox + fw + 24, oy + fh + 24);
        octx.drawImage(srcCan, sw - stripW, 0, stripW, stripH, ox + sw - fw - 24, 0, outW - (ox + sw - fw - 24), oy + fh + 24);
      }
      const botY = oy + sh;
      if (botY < outH) {
        octx.drawImage(srcCan, 0, sh - stripH, sw, stripH, ox, botY - 24, sw, outH - (botY - 24));
      }
    }
    octx.filter = 'none';
    octx.restore();

    // 2. Subtle dark radial studio vignette on outer expanded margins for seamless executive polish
    const grad = octx.createRadialGradient(
      ox + sw * 0.5,
      oy + sh * 0.45,
      Math.min(sw, sh) * 0.42,
      outW * 0.5,
      outH * 0.5,
      Math.max(outW, outH) * 0.72
    );
    grad.addColorStop(0, 'rgba(7, 11, 20, 0)');
    grad.addColorStop(1, 'rgba(7, 11, 20, 0.44)');
    octx.fillStyle = grad;
    octx.fillRect(0, 0, outW, outH);

    // 3. Feathered inner transition + 100% razor-sharp original center portrait
    const featherCan = document.createElement('canvas');
    featherCan.width = sw;
    featherCan.height = sh;
    const fctx = featherCan.getContext('2d');
    fctx.drawImage(srcCan, 0, 0);

    if (fw > 0 || fh > 0) {
      const maskCan = document.createElement('canvas');
      maskCan.width = sw;
      maskCan.height = sh;
      const mctx = maskCan.getContext('2d');
      mctx.fillStyle = '#ffffff';
      mctx.fillRect(0, 0, sw, sh);
      // destination-out ONLY attenuates alpha inside the drawn edge strips, leaving the central portrait 100% opaque!
      mctx.globalCompositeOperation = 'destination-out';

      if (fw > 0) {
        const lg = mctx.createLinearGradient(0, 0, fw, 0);
        lg.addColorStop(0, 'rgba(0,0,0,1)');
        lg.addColorStop(1, 'rgba(0,0,0,0)');
        mctx.fillStyle = lg;
        mctx.fillRect(0, 0, fw, sh);

        const rg = mctx.createLinearGradient(sw - fw, 0, sw, 0);
        rg.addColorStop(0, 'rgba(0,0,0,0)');
        rg.addColorStop(1, 'rgba(0,0,0,1)');
        mctx.fillStyle = rg;
        mctx.fillRect(sw - fw, 0, fw, sh);
      }
      if (fh > 0) {
        const tg = mctx.createLinearGradient(0, 0, 0, fh);
        tg.addColorStop(0, 'rgba(0,0,0,1)');
        tg.addColorStop(1, 'rgba(0,0,0,0)');
        mctx.fillStyle = tg;
        mctx.fillRect(0, 0, sw, fh);

        const botMargin = outH - (oy + sh);
        if (botMargin > 4) {
          const bg = mctx.createLinearGradient(0, sh - fh, 0, sh);
          bg.addColorStop(0, 'rgba(0,0,0,0)');
          bg.addColorStop(1, 'rgba(0,0,0,1)');
          mctx.fillStyle = bg;
          mctx.fillRect(0, sh - fh, sw, fh);
        }
      }

      fctx.globalCompositeOperation = 'destination-in';
      fctx.drawImage(maskCan, 0, 0);
    }

    octx.drawImage(featherCan, ox, oy, sw, sh);

    const remap = {
      offsetX: ox / outW,
      offsetY: oy / outH,
      scaleX: sw / outW,
      scaleY: sh / outH
    };
    this.lastOutpaintRemap = remap;
    this.outpaintCanvas.__outpaintRemap = remap;
    return this.outpaintCanvas;
  }

  applySharpenKernel(ctx, w, h, amount) {
    const srcData = ctx.getImageData(0, 0, w, h);
    const outData = ctx.createImageData(w, h);
    const s = srcData.data;
    const dst = outData.data;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || s[idx + 3] === 0) {
          dst[idx] = s[idx];
          dst[idx + 1] = s[idx + 1];
          dst[idx + 2] = s[idx + 2];
          dst[idx + 3] = s[idx + 3];
          continue;
        }
        const up = ((y - 1) * w + x) * 4;
        const dn = ((y + 1) * w + x) * 4;
        const lf = (y * w + (x - 1)) * 4;
        const rt = (y * w + (x + 1)) * 4;

        for (let ch = 0; ch < 3; ch++) {
          const lap = 5 * s[idx + ch] - s[up + ch] - s[dn + ch] - s[lf + ch] - s[rt + ch];
          const val = s[idx + ch] * (1 - amount) + lap * amount;
          dst[idx + ch] = val < 0 ? 0 : val > 255 ? 255 : val;
        }
        dst[idx + 3] = s[idx + 3];
      }
    }
    ctx.putImageData(outData, 0, 0);
  }
}
