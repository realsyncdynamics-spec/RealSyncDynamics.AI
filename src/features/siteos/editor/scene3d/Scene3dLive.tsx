// Leinwand-Darstellung der 3D-Bühne im Editor.
//
// Grundlage ist immer das Markup des Kern-Renderers — mit dem Standbild, das
// auch ausgeliefert wird. Nur wenn das Gerät geeignet ist (`canRun3D`: keine
// reduzierte Bewegung, kein Datensparmodus, kein schwaches Gerät, WebGL da),
// wird die three.js-Szene nachgeladen und über das Standbild gelegt. Ein
// sichtbarer Hinweis sagt, dass die veröffentlichte Seite das Standbild
// zeigt — die Vorschau verspricht nichts, was nicht ausgeliefert wird.
//
// Scheitert Laden oder Initialisierung, bleibt das Standbild.

import { useEffect, useLayoutEffect, useRef, type ReactElement } from 'react';
import { canRun3D } from '../../../../components/landing/v3/HeroStage';
import {
  resolveScene3dPalette,
  scene3dWorld,
  type SiteBlock,
} from '../../../../../packages/siteos-core/src/index';
import type { Scene3dHandle } from './scene3dThree';

export const SCENE3D_LIVE_LABEL = '3D-Vorschau · veröffentlicht als Standbild';

interface Props {
  block: SiteBlock;
  html: string;
  wrapperProps: Record<string, string>;
}

/** Hängt die Szene (falls geladen) in die Bühne des aktuellen Markups. */
function attach(root: HTMLElement | null, handle: Scene3dHandle | null): void {
  if (!root || !handle) return;
  const stage = root.querySelector<HTMLElement>('.s3d-stage');
  if (!stage) return;
  if (handle.canvas.parentElement !== stage) stage.appendChild(handle.canvas);
  stage.setAttribute('data-live', '');
  if (!root.querySelector('[data-s3d-live-tag]')) {
    const tag = root.ownerDocument.createElement('span');
    tag.setAttribute('data-s3d-live-tag', '');
    tag.textContent = SCENE3D_LIVE_LABEL;
    stage.parentElement?.appendChild(tag);
  }
}

export function Scene3dLive({ block, html, wrapperProps }: Props): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const handleRef = useRef<Scene3dHandle | null>(null);
  const world = scene3dWorld(block.content.world);
  const palette = resolveScene3dPalette(world, block.content.colors);
  const paletteKey = JSON.stringify(palette);
  const latest = useRef({ world, palette });
  latest.current = { world, palette };

  // Einmal beim Einhängen: Eignung prüfen, Szene nachladen.
  useEffect(() => {
    const root = ref.current;
    const view = root?.ownerDocument.defaultView ?? undefined;
    if (!root || !view || !canRun3D(view)) return;
    let cancelled = false;
    import('./scene3dThree')
      .then(({ mountScene3d }) => {
        if (cancelled || !ref.current) return;
        handleRef.current = mountScene3d(ref.current.ownerDocument, latest.current.world.id, latest.current.palette);
        attach(ref.current, handleRef.current);
      })
      .catch(() => {
        // Standbild bleibt.
      });
    return () => {
      cancelled = true;
      handleRef.current?.dispose();
      handleRef.current = null;
    };
  }, []);

  // Neues Markup ersetzt den Inhalt des Wrappers — die Szene wieder einhängen.
  useLayoutEffect(() => {
    attach(ref.current, handleRef.current);
  }, [html]);

  // Welt oder Farben geändert: Figur neu aufbauen, Renderer behalten.
  useEffect(() => {
    handleRef.current?.update(world.id, palette);
    // `paletteKey` fasst die Palette als Wert zusammen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world.id, paletteKey]);

  return <div ref={ref} {...wrapperProps} dangerouslySetInnerHTML={{ __html: html }} />;
}
