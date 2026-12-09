import { useEffect, useRef, useState } from 'react';
import { isWebGLAvailable } from '../../../components/visual/demo-3d/capabilities';

/**
 * Hero-Szene im Builder. Läuft außerhalb des HTML-Sandkastens.
 * Bei reduzierter Bewegung oder ohne WebGL bleibt ein Standbild.
 */
export function OfficeScenePreview() {
  const host = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'webgl' | 'still'>('still');

  useEffect(() => {
    const node = host.current;
    if (!node || !isWebGLAvailable()) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let disposed = false;
    let stop = () => {};
    void import('../../../components/visual/demo-3d/officeScene').then(({ createOfficeScene }) => {
      if (disposed || !node.isConnected) return;
      const handle = createOfficeScene(node, reduced);
      stop = () => handle.dispose();
      setMode('webgl');
    });
    return () => {
      disposed = true;
      stop();
    };
  }, []);

  return (
    <figure className="mb-3 border border-titanium-800 bg-[#efe6d8]" data-testid="office-scene">
      <div ref={host} className="h-72 w-full" style={{ background: 'linear-gradient(160deg, #f6f1e8 0%, #d7e7f6 42%, #c4b39a 100%)' }} />
      <figcaption className="px-3 py-2 text-[11px] leading-5 text-titanium-400">
        {mode === 'webgl' ? 'Echtzeit-PBR mit Three.js. ' : 'Standbild, weil WebGL fehlt oder Bewegung reduziert ist. '}
        Kein Path Tracing, kein Kundenfoto, keine Personen.
      </figcaption>
    </figure>
  );
}
