/**
 * Echtzeit-Raum für den Builder.
 * Three.js, Physical-Material, RoomEnvironment, ACES, sRGB.
 * Das ist kein Path Tracing und kein Foto eines Kundenraums.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { detectQuality, type QualityTier } from './capabilities';

export interface OfficeSceneHandle {
  dispose(): void;
}

export function createOfficeScene(container: HTMLElement, reducedMotion: boolean): OfficeSceneHandle {
  const quality: QualityTier = detectQuality();
  const renderer = new THREE.WebGLRenderer({ antialias: quality !== 'low', alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality === 'high' ? 1.5 : 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  renderer.domElement.style.display = 'block';
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#efe6d8');
  scene.fog = new THREE.Fog('#efe6d8', 8, 18);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 40);
  camera.position.set(2.4, 1.45, 4.2);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = env;

  const hemi = new THREE.HemisphereLight('#d7e7f6', '#c4b39a', 0.7);
  const key = new THREE.DirectionalLight('#fff4e5', 2.2);
  key.position.set(-4, 5, 2);
  const fill = new THREE.DirectionalLight('#ffb47a', 0.45);
  fill.position.set(3, 2, 3);
  scene.add(hemi, key, fill);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const g = <T extends THREE.BufferGeometry>(value: T) => (geos.push(value), value);
  const m = <T extends THREE.Material>(value: T) => (mats.push(value), value);

  const floor = new THREE.Mesh(
    g(new THREE.PlaneGeometry(12, 12)),
    m(new THREE.MeshPhysicalMaterial({ color: '#c4b39a', roughness: 0.58, metalness: 0 })),
  );
  floor.rotation.x = -Math.PI / 2;
  const wall = new THREE.Mesh(
    g(new THREE.PlaneGeometry(12, 5)),
    m(new THREE.MeshPhysicalMaterial({ color: '#f6f1e8', roughness: 0.92 })),
  );
  wall.position.set(0, 2.2, -3);
  const glass = new THREE.Mesh(
    g(new THREE.BoxGeometry(1.6, 0.04, 0.8)),
    m(new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.08, metalness: 0, transmission: quality === 'low' ? 0 : 0.86, thickness: 0.2, ior: 1.5 })),
  );
  glass.position.set(0.2, 0.72, 0.2);
  const bottle = new THREE.Mesh(
    g(new THREE.CylinderGeometry(0.08, 0.09, 0.32, 24)),
    m(new THREE.MeshPhysicalMaterial({ color: '#d9e6df', roughness: 0.18, metalness: 0.04, clearcoat: 1, clearcoatRoughness: 0.12 })),
  );
  bottle.position.set(0.15, 0.9, 0.15);
  const cloth = new THREE.Mesh(
    g(new THREE.PlaneGeometry(0.7, 0.45)),
    m(new THREE.MeshPhysicalMaterial({ color: '#f3eee6', roughness: 0.84 })),
  );
  cloth.rotation.x = -Math.PI / 2;
  cloth.position.set(-0.35, 0.75, 0.15);
  scene.add(floor, wall, glass, bottle, cloth);

  let dust: THREE.Points | null = null;
  if (!reducedMotion && quality !== 'low') {
    const count = 36;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (Math.random() - 0.5) * 3;
      positions[i * 3 + 1] = Math.random() * 2.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 2;
    }
    dust = new THREE.Points(
      g(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3))),
      m(new THREE.PointsMaterial({ color: '#fff8ee', size: 0.015, transparent: true, opacity: 0.45, depthWrite: false })),
    );
    scene.add(dust);
  }

  let frame = 0;
  let stopped = false;
  const clock = new THREE.Clock();
  const resize = () => {
    const width = container.clientWidth || 1;
    const height = container.clientHeight || 1;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  const tick = () => {
    if (stopped) return;
    frame = requestAnimationFrame(tick);
    const t = reducedMotion ? 0 : clock.getElapsedTime();
    camera.position.x = 2.4 - Math.min(t, 8) * 0.06;
    camera.lookAt(0, 0.9, 0);
    if (dust) dust.rotation.y = t * 0.02;
    renderer.render(scene, camera);
  };
  tick();

  return {
    dispose() {
      stopped = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      geos.forEach((item) => item.dispose());
      mats.forEach((item) => item.dispose());
      env.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
