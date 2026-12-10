import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { OrbitalSingularityCanvas } from './OrbitalSingularityCanvas';

interface PhotorealOrbitalHero3DProps {
  isExecuting?: boolean;
  compact?: boolean;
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

/** Erzeugt eine weiche prozedurale Radial-Glow-Textur für Halo, Partikel & Anamorphic Flare. */
function createGlowTexture(width: number, height: number, anamorphic = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, width, height);
    if (anamorphic) {
      const g = ctx.createLinearGradient(0, height / 2, width, height / 2);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.28, 'rgba(232,221,200,0.16)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.95)');
      g.addColorStop(0.72, 'rgba(232,221,200,0.16)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, height * 0.36, width, height * 0.28);

      const vg = ctx.createRadialGradient(
        width / 2,
        height / 2,
        1,
        width / 2,
        height / 2,
        height * 0.5,
      );
      vg.addColorStop(0, 'rgba(255,255,255,0.95)');
      vg.addColorStop(0.4, 'rgba(244,235,216,0.32)');
      vg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, width, height);
    } else {
      const g = ctx.createRadialGradient(
        width / 2,
        height / 2,
        0,
        width / 2,
        height / 2,
        width / 2,
      );
      g.addColorStop(0, 'rgba(255, 255, 255, 1)');
      g.addColorStop(0.22, 'rgba(255, 252, 245, 0.78)');
      g.addColorStop(0.52, 'rgba(228, 207, 162, 0.22)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function PhotorealOrbitalHero3D({
  isExecuting = false,
  compact = false,
}: PhotorealOrbitalHero3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const executingRef = useRef(isExecuting);
  executingRef.current = isExecuting;
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // JSDOM / Headless-Testumgebung oder reduzierte Bewegung → leichter Fallback
    if (
      typeof navigator !== 'undefined' &&
      /jsdom/i.test(navigator.userAgent)
    ) {
      setWebglUnavailable(true);
      return;
    }

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.22;
    renderer.domElement.className = 'rsu-webgl-canvas';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 2.8, 0.1, 100);
    camera.position.set(0, 0.38, compact ? 7.3 : 6.5);
    camera.lookAt(0, 0, 0);

    // Physikalische IBL-Studio-Umgebung (echte Metall- & Clearcoat-Reflexionen ohne externes HDR)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.035);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Mehrschichtige Studio-Beleuchtung (strikt Weiß / Silber / Champagner-Gold — kein Blau!)
    const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
    keyLight.position.set(4.5, 5.2, 6.0);
    scene.add(keyLight);

    const warmRimLight = new THREE.DirectionalLight(0xe4cfa2, 2.1);
    warmRimLight.position.set(-5.5, -2.2, -3.5);
    scene.add(warmRimLight);

    const topSpecularLight = new THREE.PointLight(0xfffcf5, 3.4, 18, 1.6);
    topSpecularLight.position.set(0, 2.6, 2.4);
    scene.add(topSpecularLight);

    const corePointLight = new THREE.PointLight(0xfff7e6, 5.2, 14, 1.4);
    corePointLight.position.set(0, 0, 0);
    scene.add(corePointLight);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // ── PBR Materialien (Uhrmacher-Titan, Spiegel-Chrom, Obsidian-Glas & Champagner-Gold) ──
    const brushedTitaniumMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#23252b'),
      metalness: 0.96,
      roughness: 0.18,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 2.4,
    });

    const mirrorSilverMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#e8eaee'),
      metalness: 1.0,
      roughness: 0.07,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.8,
    });

    const champagneGoldMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#e4cfa2'),
      metalness: 0.98,
      roughness: 0.14,
      clearcoat: 0.95,
      clearcoatRoughness: 0.05,
      envMapIntensity: 2.5,
    });

    const obsidianGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#0c0d10'),
      metalness: 0.35,
      roughness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      reflectivity: 1.0,
      envMapIntensity: 2.6,
    });

    // ── 1. Photorealistischer Singularitäts-Kern + Fresnel-Volumen-Korona ──
    const coreGeo = new THREE.SphereGeometry(0.42, 64, 64);
    const coreMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      emissive: new THREE.Color('#fffaf0'),
      emissiveIntensity: 3.2,
      roughness: 0.05,
      metalness: 0.1,
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    rootGroup.add(coreMesh);

    // Custom GLSL Fresnel-Korona-Schale um den Kern
    const coronaGeo = new THREE.SphereGeometry(0.62, 64, 64);
    const coronaMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 1.0 },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uIntensity;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float fresnel = pow(1.0 - max(dot(vNormal, vViewDir), 0.0), 2.4);
          float pulse = 0.9 + 0.1 * sin(uTime * 3.0);
          vec3 col = mix(vec3(1.0, 0.98, 0.94), vec3(0.894, 0.812, 0.635), fresnel * 0.55);
          gl_FragColor = vec4(col, fresnel * 0.85 * pulse * uIntensity);
        }
      `,
    });
    const coronaMesh = new THREE.Mesh(coronaGeo, coronaMat);
    rootGroup.add(coronaMesh);

    // Radialer Licht-Halo & Anamorphic Lens-Streak
    const radialTex = createGlowTexture(256, 256, false);
    const flareTex = createGlowTexture(512, 128, true);

    const haloSpriteMat = new THREE.SpriteMaterial({
      map: radialTex,
      color: 0xfffaf0,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloSprite = new THREE.Sprite(haloSpriteMat);
    haloSprite.scale.set(2.9, 2.9, 1);
    rootGroup.add(haloSprite);

    const streakSpriteMat = new THREE.SpriteMaterial({
      map: flareTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.76,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const streakSprite = new THREE.Sprite(streakSpriteMat);
    streakSprite.scale.set(7.4, 0.85, 1);
    rootGroup.add(streakSprite);

    // ── 2. Präzisionsgefräste 3D-Kardanringe (Gimbals) ──
    // Ring A: Breiter äußerer Titan-Präzisionsring mit 36 Kalibrier-Stiften
    const outerGimbal = new THREE.Group();
    outerGimbal.rotation.set(1.36, -0.09, -0.05);
    const outerTorus = new THREE.Mesh(
      new THREE.TorusGeometry(2.85, 0.036, 32, 220),
      brushedTitaniumMat,
    );
    outerGimbal.add(outerTorus);

    const tickGeo = new THREE.BoxGeometry(0.022, 0.09, 0.055);
    for (let i = 0; i < 36; i++) {
      const ang = (i / 36) * Math.PI * 2;
      const tick = new THREE.Mesh(tickGeo, i % 3 === 0 ? champagneGoldMat : mirrorSilverMat);
      tick.position.set(Math.cos(ang) * 2.85, Math.sin(ang) * 2.85, 0);
      tick.rotation.z = ang + Math.PI / 2;
      outerGimbal.add(tick);
    }
    rootGroup.add(outerGimbal);

    // Ring B: Primärer Spiegel-Silber Äquatorial-Ring
    const eqGimbal = new THREE.Group();
    eqGimbal.rotation.set(1.43, -0.03, 0.02);
    const eqTorus = new THREE.Mesh(
      new THREE.TorusGeometry(1.98, 0.044, 36, 200),
      mirrorSilverMat,
    );
    eqGimbal.add(eqTorus);

    // Begleitender feiner Obsidian-Glas-Innenring
    const obsidianCompanion = new THREE.Mesh(
      new THREE.TorusGeometry(1.72, 0.055, 32, 180),
      obsidianGlassMat,
    );
    eqGimbal.add(obsidianCompanion);
    rootGroup.add(eqGimbal);

    // Ring C: Steiler Champagner-Gold Uhrmacher-Kardanring
    const goldGimbal = new THREE.Group();
    goldGimbal.rotation.set(0.95, 0.68, -0.45);
    const goldTorus = new THREE.Mesh(
      new THREE.TorusGeometry(1.38, 0.032, 32, 180),
      champagneGoldMat,
    );
    goldGimbal.add(goldTorus);
    rootGroup.add(goldGimbal);

    // Ring D: Gegenläufiger innerer Hochpräzisions-Gyro
    const innerGimbal = new THREE.Group();
    innerGimbal.rotation.set(1.05, -0.74, 0.38);
    const innerTorus = new THREE.Mesh(
      new THREE.TorusGeometry(1.08, 0.024, 28, 160),
      mirrorSilverMat,
    );
    innerGimbal.add(innerTorus);
    rootGroup.add(innerGimbal);

    // ── 3. Orbitierende 3D-Satelliten-Kugeln auf den Bahnen ──
    const satGeo = new THREE.SphereGeometry(0.052, 24, 24);
    const satMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xf6e7c8,
      emissiveIntensity: 1.8,
      metalness: 0.9,
      roughness: 0.1,
    });
    const satellites = [
      { mesh: new THREE.Mesh(satGeo, satMat), parent: outerGimbal, radius: 2.85, speed: 0.42, angle: 0.4 },
      { mesh: new THREE.Mesh(satGeo, satMat), parent: eqGimbal, radius: 1.98, speed: -0.68, angle: 2.1 },
      { mesh: new THREE.Mesh(satGeo, satMat), parent: goldGimbal, radius: 1.38, speed: 0.95, angle: 4.0 },
      { mesh: new THREE.Mesh(satGeo, satMat), parent: innerGimbal, radius: 1.08, speed: -1.25, angle: 1.2 },
    ];
    satellites.forEach((s) => s.parent.add(s.mesh));

    // ── 4. Deterministisches 3D-Bokeh-Sternenfeld ──
    const rng = createSeededRng(20261210);
    const starCount = 130;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 2.2 + rng() * 5.2;
      const theta = rng() * Math.PI * 2;
      const ySpread = (rng() - 0.5) * 2.1;
      starPositions[i * 3] = Math.cos(theta) * r;
      starPositions[i * 3 + 1] = ySpread;
      starPositions[i * 3 + 2] = (rng() - 0.5) * 3.8 - 0.6;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.065,
      map: radialTex,
      transparent: true,
      opacity: 0.68,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      color: 0xf7f3ea,
    });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

    // ── Maus-Parallaxe & Viewport-Handling ──
    let targetPtrX = 0;
    let targetPtrY = 0;
    let curPtrX = 0;
    let curPtrY = 0;

    const onPointerMove = (e: PointerEvent) => {
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      targetPtrX = (e.clientX / w - 0.5) * 2;
      targetPtrY = (e.clientY / h - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const resize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null;
    ro?.observe(container);

    let visible = true;
    let disposed = false;
    let raf = 0;
    let elapsed = 0;
    let lastTime = performance.now();

    const loop = () => {
      if (disposed || raf) return;
      const tick = () => {
        raf = 0;
        if (disposed || !visible || document.hidden) return;
        const now = performance.now();
        const dt = Math.min(0.08, (now - lastTime) / 1000);
        lastTime = now;

        const speedMult = executingRef.current ? 2.35 : 1.0;
        elapsed += dt * speedMult;

        // Sanfte physikalische Kamera-Parallaxe
        curPtrX += (targetPtrX - curPtrX) * Math.min(1, dt * 3.5);
        curPtrY += (targetPtrY - curPtrY) * Math.min(1, dt * 3.5);
        rootGroup.rotation.y = curPtrX * 0.22;
        rootGroup.rotation.x = curPtrY * 0.11;

        // 3D-Kardanrotation mit echter Specular-Lichtwanderung
        outerGimbal.rotation.z += dt * 0.14 * speedMult;
        outerGimbal.rotation.x = 1.36 + Math.sin(elapsed * 0.45) * 0.045;

        eqGimbal.rotation.z -= dt * 0.24 * speedMult;
        eqGimbal.rotation.y = -0.03 + Math.cos(elapsed * 0.38) * 0.04;

        goldGimbal.rotation.z += dt * 0.48 * speedMult;
        goldGimbal.rotation.x += dt * 0.16 * speedMult;

        innerGimbal.rotation.z -= dt * 0.65 * speedMult;
        innerGimbal.rotation.y += dt * 0.22 * speedMult;

        for (const sat of satellites) {
          sat.angle += dt * sat.speed * speedMult;
          sat.mesh.position.set(
            Math.cos(sat.angle) * sat.radius,
            Math.sin(sat.angle) * sat.radius,
            0,
          );
        }

        // Pulsierender Singularitätskern
        const pulse = 1 + Math.sin(elapsed * 2.6) * (executingRef.current ? 0.08 : 0.035);
        coreMesh.scale.setScalar(pulse);
        coronaMat.uniforms.uTime!.value = elapsed;
        coronaMat.uniforms.uIntensity!.value = executingRef.current ? 1.35 : 1.0;
        haloSprite.scale.setScalar((executingRef.current ? 3.35 : 2.9) * pulse);
        streakSprite.scale.x = (executingRef.current ? 8.4 : 7.4) * pulse;

        starField.rotation.y = elapsed * 0.025;

        renderer.render(scene, camera);
        raf = requestAnimationFrame(tick);
      };
      lastTime = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const io =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(([entry]) => {
            visible = Boolean(entry?.isIntersecting);
            if (visible) loop();
          })
        : null;
    io?.observe(container);

    const onVisChange = () => {
      if (!document.hidden) loop();
    };
    document.addEventListener('visibilitychange', onVisChange);

    loop();

    return () => {
      disposed = true;
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisChange);
      ro?.disconnect();
      io?.disconnect();

      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose?.();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
      starGeo.dispose();
      starMat.dispose();
      radialTex.dispose();
      flareTex.dispose();
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [compact]);

  if (webglUnavailable) {
    return <OrbitalSingularityCanvas isExecuting={isExecuting} compact={compact} />;
  }

  return (
    <div
      ref={containerRef}
      className={`rsu-hero3d-stage ${compact ? 'rsu-hero3d-stage--compact' : ''}`}
      data-testid="photoreal-orbital-hero-3d"
      aria-hidden="true"
    />
  );
}
