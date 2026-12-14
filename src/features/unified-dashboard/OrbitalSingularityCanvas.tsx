import { useEffect, useRef } from 'react';

interface OrbitalSingularityCanvasProps {
  isExecuting?: boolean;
  compact?: boolean;
}

/** Deterministische Halton-/Sinus-Folge für Partikelkoordinaten (kein Math-Zufall). */
function detUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function OrbitalSingularityCanvas({
  isExecuting = false,
  compact = false,
}: OrbitalSingularityCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeRef = useRef(isExecuting);
  activeRef.current = isExecuting;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const ringPresets = [
      { rx: 146, ry: 21, tilt: -0.04 },
      { rx: 194, ry: 29, tilt: -0.07 },
      { rx: 96, ry: 42, tilt: -0.82 },
      { rx: 110, ry: 36, tilt: 0.65 },
      { rx: 325, ry: 56, tilt: -0.09 },
    ];

    const particles = Array.from({ length: 52 }, (_, i) => {
      const p = ringPresets[i % ringPresets.length]!;
      const u1 = detUnit(i + 1);
      const u2 = detUnit(i + 101);
      const u3 = detUnit(i + 211);
      return {
        angle: (i / 52) * Math.PI * 2 + u1 * 0.45,
        rx: p.rx * (0.93 + u2 * 0.14),
        ry: p.ry * (0.91 + u3 * 0.18),
        tilt: p.tilt + (u1 - 0.5) * 0.05,
        speed: (0.0034 + u2 * 0.0048) * (i % 2 === 0 ? 1 : -1),
        size: 0.75 + u3 * 1.2,
        alpha: 0.28 + u1 * 0.62,
      };
    });

    const stars = Array.from({ length: 38 }, (_, i) => ({
      x: (detUnit(i + 307) - 0.5) * 650,
      y: (detUnit(i + 409) - 0.5) * 185,
      r: 0.55 + detUnit(i + 503) * 0.95,
      a: 0.12 + detUnit(i + 601) * 0.44,
      phase: detUnit(i + 709) * Math.PI * 2,
    }));

    let animId = 0;
    let t = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener('resize', resize);

    const drawRing = (
      cx: number,
      cy: number,
      rx: number,
      ry: number,
      rot: number,
      alpha: number,
      lw: number,
      sc: number,
    ) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx * sc, ry * sc, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
      ctx.lineWidth = lw;
      ctx.stroke();
      ctx.restore();
    };

    const render = () => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      if (w <= 0 || h <= 0) {
        animId = requestAnimationFrame(render);
        return;
      }

      const cx = w / 2;
      const cy = h * 0.52;
      const boost = activeRef.current ? 2.3 : 1.0;
      t += 0.012 * boost;

      ctx.clearRect(0, 0, w, h);

      const sc = Math.min(w / 820, 1.04) * (compact ? 0.72 : 1);

      // Monochrome white/titanium nebula glow (strictly zero blue)
      const ambient = ctx.createRadialGradient(cx, cy, 4, cx, cy, 230 * sc);
      ambient.addColorStop(0, activeRef.current ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.23)');
      ambient.addColorStop(0.24, 'rgba(232, 221, 200, 0.08)');
      ambient.addColorStop(0.58, 'rgba(180, 180, 185, 0.024)');
      ambient.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = ambient;
      ctx.fillRect(0, 0, w, h);

      for (const s of stars) {
        const tw = 0.65 + 0.35 * Math.sin(t * 1.4 + s.phase);
        ctx.beginPath();
        ctx.arc(cx + s.x * sc, cy + s.y * sc, s.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${s.a * tw})`;
        ctx.fill();
      }

      // Wide outer sweep orbit & inner accretion rings
      drawRing(cx, cy, 355, 60, -0.095 + Math.sin(t * 0.15) * 0.008, 0.13, 0.9, sc);
      drawRing(cx, cy, 272, 43, -0.08, 0.09, 0.75, sc);
      drawRing(cx, cy, 174, 24, -0.02 + Math.sin(t * 0.24) * 0.01, 0.48, 1.15, sc);
      drawRing(cx, cy, 140, 18, -0.015, 0.66, 1.25, sc);
      drawRing(cx, cy, 110, 13, 0.01, 0.54, 1.0, sc);
      drawRing(cx, cy, 206, 29, -0.03, 0.24, 0.85, sc);

      // Gyroscope cross-orbits
      drawRing(cx, cy, 94, 34, -0.86 + Math.sin(t * 0.32) * 0.03, 0.44, 1.1, sc);
      drawRing(cx, cy, 82, 26, -0.78 - Math.cos(t * 0.28) * 0.025, 0.32, 0.9, sc);
      drawRing(cx, cy, 74, 28, 0.62 + Math.sin(t * 0.22) * 0.03, 0.26, 0.85, sc);

      for (const p of particles) {
        p.angle += p.speed * boost;
        const lx = Math.cos(p.angle) * p.rx * sc;
        const ly = Math.sin(p.angle) * p.ry * sc;
        const c = Math.cos(p.tilt);
        const s = Math.sin(p.tilt);
        const px = cx + lx * c - ly * s;
        const py = cy + lx * s + ly * c;
        ctx.beginPath();
        ctx.arc(px, py, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha})`;
        ctx.fill();
      }

      // Horizontal anamorphic streak
      const fw = (activeRef.current ? 275 : 225) * sc;
      const hf = ctx.createLinearGradient(cx - fw, cy, cx + fw, cy);
      hf.addColorStop(0, 'rgba(255,255,255,0)');
      hf.addColorStop(0.35, 'rgba(255,255,255,0.18)');
      hf.addColorStop(0.5, 'rgba(255,255,255,0.86)');
      hf.addColorStop(0.65, 'rgba(255,255,255,0.18)');
      hf.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hf;
      ctx.fillRect(cx - fw, cy - 1.25, fw * 2, 2.5);

      // Luminous white core
      const pulse = 1 + Math.sin(t * 2.2) * (activeRef.current ? 0.11 : 0.045);
      const r = 21 * sc * pulse;
      const halo = ctx.createRadialGradient(cx, cy, 2, cx, cy, r * 2.8);
      halo.addColorStop(0, 'rgba(255, 255, 255, 1)');
      halo.addColorStop(0.32, 'rgba(255, 255, 255, 0.92)');
      halo.addColorStop(0.58, 'rgba(232, 221, 200, 0.28)');
      halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.beginPath();
      ctx.arc(cx, cy, r * 2.8, 0, Math.PI * 2);
      ctx.fillStyle = halo;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();

      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, [compact]);

  return (
    <div className={`rsu-core-wrap ${compact ? 'rsu-core-wrap--compact' : ''}`} aria-hidden="true">
      <canvas ref={canvasRef} className="rsu-core-canvas" />
    </div>
  );
}
