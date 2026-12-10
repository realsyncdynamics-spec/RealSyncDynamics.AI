import { useEffect, useRef } from 'react';

interface PhotorealOrbitalHero3DProps {
  isExecuting?: boolean;
  compact?: boolean;
}

interface PhotonParticle {
  angle: number;
  radius: number;
  speed: number;
  size: number;
  alpha: number;
  warm: boolean;
}

/** Deterministischer PRNG (mulberry32) — 100% reproduzierbar ohne Zufallsgenerator. */
function createSeededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fotorealistisches Weißes Loch (Hero):
 * Kombiniert den hochauflösenden Cinema-Render (/images/studio-orbit-photoreal-v1.webp)
 * nahtlos im tiefschwarzen Raum mit sanfter Maus-Parallaxe, atmendem Singularitätskern
 * und feinem relativistischem Photonen-Staub entlang der geneigten Akkretionsscheibe.
 */
export function PhotorealOrbitalHero3D({
  isExecuting = false,
  compact = false,
}: PhotorealOrbitalHero3DProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const executingRef = useRef(isExecuting);
  executingRef.current = isExecuting;

  useEffect(() => {
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      return;
    }

    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rng = createSeededRng(20261210);
    const particles: PhotonParticle[] = Array.from({ length: 64 }, () => ({
      angle: rng() * Math.PI * 2,
      radius: 0.12 + rng() * 0.42,
      speed: (0.045 + rng() * 0.11) * (rng() > 0.15 ? 1 : -1),
      size: 0.6 + rng() * 1.45,
      alpha: 0.18 + rng() * 0.55,
      warm: rng() > 0.45,
    }));

    let targetX = 0;
    let targetY = 0;
    let curX = 0;
    let curY = 0;

    const onPointerMove = (e: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      targetX = (e.clientX / w - 0.5) * 2;
      targetY = (e.clientY / h - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, stage.clientWidth);
      const h = Math.max(1, stage.clientHeight);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(stage);

    let raf = 0;
    let disposed = false;
    let elapsed = 0;
    let last = performance.now();

    const tick = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.08, (now - last) / 1000);
      last = now;

      const mult = executingRef.current ? 2.2 : 1.0;
      elapsed += dt * mult;

      curX += (targetX - curX) * Math.min(1, dt * 3.2);
      curY += (targetY - curY) * Math.min(1, dt * 3.2);

      if (imgRef.current) {
        imgRef.current.style.transform = `translate3d(${(curX * -9).toFixed(2)}px, ${(curY * -5).toFixed(2)}px, 0) scale(1.04)`;
      }

      const w = stage.clientWidth;
      const h = stage.clientHeight;
      ctx.clearRect(0, 0, w, h);

      // Zentrum des Weißen Lochs passend zum Photoreal-Render (52.2% / 48.5%, Neigung -14°)
      const cx = w * 0.522 + curX * -7;
      const cy = h * 0.485 + curY * -4;
      const tilt = -0.245;

      // Sanft atmender weißer Singularitäts-Halo
      const pulse = 1 + Math.sin(elapsed * 1.9) * (executingRef.current ? 0.11 : 0.045);
      const coreR = Math.min(w, h) * 0.22 * pulse;
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
      glow.addColorStop(0, executingRef.current ? 'rgba(255, 255, 255, 0.52)' : 'rgba(255, 255, 255, 0.28)');
      glow.addColorStop(0.28, 'rgba(255, 246, 228, 0.14)');
      glow.addColorStop(0.65, 'rgba(228, 207, 162, 0.04)');
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
      ctx.fill();

      // Feiner Photonen-Staub auf der geneigten Akkretionsscheibe
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(tilt);
      for (const p of particles) {
        p.angle += dt * p.speed * mult;
        const rx = w * p.radius;
        const ry = rx * 0.23;
        const x = Math.cos(p.angle) * rx;
        const y = Math.sin(p.angle) * ry;
        const depthFade = 0.55 + 0.45 * Math.sin(p.angle);
        ctx.beginPath();
        ctx.arc(x, y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = p.warm
          ? `rgba(236, 216, 178, ${(p.alpha * depthFade).toFixed(3)})`
          : `rgba(255, 255, 255, ${(p.alpha * depthFade).toFixed(3)})`;
        ctx.fill();
      }
      ctx.restore();

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointerMove);
      ro?.disconnect();
    };
  }, []);

  return (
    <div
      ref={stageRef}
      className={`rsu-whitehole-hero ${compact ? 'rsu-whitehole-hero--compact' : ''}`}
      data-testid="photoreal-orbital-hero-3d"
      aria-hidden="true"
    >
      <img
        ref={imgRef}
        src="/images/studio-orbit-photoreal-v1.webp"
        width={1774}
        height={887}
        alt=""
        className="rsu-whitehole-img"
        fetchPriority="high"
        decoding="async"
      />
      <canvas ref={canvasRef} className="rsu-whitehole-canvas" />
    </div>
  );
}
