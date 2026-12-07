/**
 * 3D-Bühne im Editor — three.js-Szene je Welt. Eigener Chunk: wird nur per
 * `import()` aus `Scene3dLive` geladen, wenn das Gerät geeignet ist
 * (`canRun3D`, gleiche Prüfung wie die Startseite). Sonst bleibt das
 * Standbild des Renderers stehen.
 *
 * Die Figuren entsprechen dem Standbild (`packages/siteos-core/src/render/
 * scene3d.ts`): Bohlen (Handwerk), Gläser und Kerze (Gastro), ruhige Flächen
 * und Kugeln (Gesundheit). Keine Texturen, keine externen Dateien — alles
 * prozedural, gefärbt aus der geprüften Palette des Blocks.
 */
import * as THREE from 'three';
import type { Scene3dPalette, Scene3dWorld } from '../../../../../packages/siteos-core/src/index';

export interface Scene3dHandle {
  readonly canvas: HTMLCanvasElement;
  update(world: Scene3dWorld, palette: Scene3dPalette): void;
  dispose(): void;
}

function mix(a: string, b: string, t: number): THREE.Color {
  return new THREE.Color(a).lerp(new THREE.Color(b), t);
}

function buildFigure(world: Scene3dWorld, p: Scene3dPalette): { group: THREE.Group; animate: (t: number) => void } {
  const group = new THREE.Group();
  const accent = new THREE.MeshStandardMaterial({ color: new THREE.Color(p.accent), metalness: 0.15, roughness: 0.55 });
  const light = new THREE.MeshStandardMaterial({ color: mix(p.accent, '#ffffff', 0.35), metalness: 0.1, roughness: 0.6 });
  const dark = new THREE.MeshStandardMaterial({ color: mix(p.accent, '#000000', 0.4), metalness: 0.1, roughness: 0.7 });

  if (world === 'gastro') {
    const profile = [
      [0, 0], [0.42, 0.02], [0.44, 0.05], [0.05, 0.1], [0.04, 0.95], [0.12, 1.05],
      [0.42, 1.35], [0.48, 1.8], [0.46, 2.05],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const glassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(p.ink), transparent: true, opacity: 0.22, metalness: 0.4, roughness: 0.08, side: THREE.DoubleSide,
    });
    const glasses = [-0.55, 0.65].map((x, i) => {
      const glass = new THREE.Group();
      glass.add(new THREE.Mesh(new THREE.LatheGeometry(profile, 48), glassMat));
      const wine = new THREE.Mesh(new THREE.SphereGeometry(0.4, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), accent);
      wine.position.y = 1.55;
      wine.scale.y = 0.9;
      glass.add(wine);
      glass.position.set(x, -1.1 + i * 0.1, i * 0.3);
      glass.scale.setScalar(i === 0 ? 1 : 0.85);
      group.add(glass);
      return glass;
    });
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.8, 24), light);
    candle.position.set(0.05, -0.75, -0.4);
    group.add(candle);
    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 16, 12),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(p.glow) }),
    );
    flame.scale.y = 2;
    flame.position.set(0.05, -0.22, -0.4);
    group.add(flame);
    const candleLight = new THREE.PointLight(new THREE.Color(p.glow), 6, 6);
    candleLight.position.copy(flame.position);
    group.add(candleLight);
    return {
      group,
      animate: (t) => {
        candleLight.intensity = 5.5 + Math.sin(t * 7.3) * 0.5 + Math.sin(t * 3.1) * 0.4;
        glasses.forEach((g, i) => { g.rotation.y = t * 0.2 + i; });
        group.rotation.y = Math.sin(t * 0.25) * 0.25;
      },
    };
  }

  if (world === 'gesundheit') {
    const slabA = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 1.4), light);
    slabA.position.set(0, -1.1, 0);
    const slabB = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.24, 0.9), accent);
    slabB.position.set(-0.1, -0.84, 0.05);
    group.add(slabA, slabB);
    const orbMat = new THREE.MeshStandardMaterial({ color: mix(p.accent, '#ffffff', 0.55), metalness: 0.05, roughness: 0.25 });
    const orbs = [[0.55, 0.45, 0.5], [-0.7, 0.1, 0.28]].map(([x, y, r]) => {
      const orb = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 32), orbMat);
      orb.position.set(x, y, 0);
      group.add(orb);
      return orb;
    });
    return {
      group,
      animate: (t) => {
        orbs.forEach((o, i) => { o.position.y = (i === 0 ? 0.45 : 0.1) + Math.sin(t * 0.8 + i * 1.7) * 0.12; });
        group.rotation.y = -0.5 + Math.sin(t * 0.2) * 0.2;
      },
    };
  }

  // Handwerk: gestapelte Bohlen.
  const beams = [
    { size: [2.4, 0.32, 0.9], pos: [0, -1.05, 0], mat: accent },
    { size: [1.9, 0.28, 0.7], pos: [0.1, -0.74, 0.05], mat: light },
    { size: [1.3, 0.26, 0.55], pos: [-0.05, -0.2, 0.1], mat: dark },
  ].map(({ size, pos, mat }) => {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), mat);
    beam.position.set(pos[0], pos[1], pos[2]);
    group.add(beam);
    return beam;
  });
  return {
    group,
    animate: (t) => {
      beams[2].position.y = -0.2 + Math.sin(t * 0.9) * 0.08;
      beams[2].rotation.y = Math.sin(t * 0.5) * 0.15;
      group.rotation.y = -0.6 + Math.sin(t * 0.2) * 0.2;
    },
  };
}

function disposeGroup(group: THREE.Object3D): void {
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(material)) material.forEach((m) => m.dispose());
    else material?.dispose();
  });
}

export function mountScene3d(doc: Document, world: Scene3dWorld, palette: Scene3dPalette): Scene3dHandle {
  const canvas = doc.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  const view = doc.defaultView ?? window;

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(2, view.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 50);
  camera.position.set(0, 0.6, 7);
  camera.lookAt(0, -0.3, 0);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 0.9);
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(4, 5, 4);
  scene.add(hemi, key);

  let figure = buildFigure(world, palette);
  // Rechts im Bild — links steht der Text.
  const holder = new THREE.Group();
  holder.position.set(1.7, 0.2, 0);
  holder.add(figure.group);
  scene.add(holder);

  const applyLights = (p: Scene3dPalette) => {
    key.color = new THREE.Color(p.glow);
    hemi.groundColor = new THREE.Color(p.background);
  };
  applyLights(palette);

  let frame = 0;
  let disposed = false;
  const start = performance.now();
  const resize = () => {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Schmale Bühne: Figur mittig statt rechts.
    holder.position.x = camera.aspect < 1 ? 0 : 1.7;
    camera.updateProjectionMatrix();
  };
  const tick = () => {
    if (disposed) return;
    if (canvas.isConnected) {
      if (canvas.width !== Math.round((canvas.clientWidth || 1) * renderer.getPixelRatio())) resize();
      figure.animate((performance.now() - start) / 1000);
      renderer.render(scene, camera);
    }
    frame = view.requestAnimationFrame(tick);
  };
  frame = view.requestAnimationFrame(tick);

  return {
    canvas,
    update(nextWorld, nextPalette) {
      holder.remove(figure.group);
      disposeGroup(figure.group);
      figure = buildFigure(nextWorld, nextPalette);
      holder.add(figure.group);
      applyLights(nextPalette);
    },
    dispose() {
      disposed = true;
      view.cancelAnimationFrame(frame);
      disposeGroup(scene);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
