// Wechsel der Welt einer 3D-Bühne im Editor.
//
// Wählt ein Redakteur eine andere Welt, sollen die Vorbelegungen mitwechseln
// — aber nur dort, wo noch die Vorbelegung der alten Welt (oder nichts)
// steht. Was ein Mensch geschrieben oder gefärbt hat, bleibt stehen.
// Farben sind leer, solange sie der Welt folgen; sie wechseln dadurch von
// selbst mit.

import { SCENE3D_WORLDS, isScene3dWorld } from '../../../../../packages/siteos-core/src/index';

type Props = Record<string, unknown>;

const TEXT_FIELDS = ['eyebrow', 'headline', 'subline'] as const;

function keepsDefault(value: unknown, oldDefault: string): boolean {
  return typeof value !== 'string' || value.trim() === '' || value === oldDefault;
}

/**
 * Liefert die Props nach einem Weltwechsel. Ohne Wechsel (oder ohne
 * Vorgänger) kommen die Props unverändert zurück — dieselbe Referenz, damit
 * Puck keinen Unterschied sieht.
 */
export function applyScene3dWorldSwitch<P extends Props>(previous: Props | undefined, next: P): P {
  if (!previous || previous.world === next.world) return next;
  if (!isScene3dWorld(previous.world) || !isScene3dWorld(next.world)) return next;

  const from = SCENE3D_WORLDS[previous.world].defaults;
  const to = SCENE3D_WORLDS[next.world].defaults;
  const out: Props = { ...next };

  for (const field of TEXT_FIELDS) {
    if (keepsDefault(next[field], from[field])) out[field] = to[field];
  }

  const cta = typeof next.primaryCta === 'object' && next.primaryCta !== null ? (next.primaryCta as Props) : {};
  if (keepsDefault(cta.label, from.ctaLabel)) out.primaryCta = { ...cta, label: to.ctaLabel };

  return out as P;
}
