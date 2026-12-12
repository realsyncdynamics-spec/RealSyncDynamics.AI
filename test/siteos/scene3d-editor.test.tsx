import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

/**
 * 3D-Bühne im Block-Editor (P1-02).
 *
 * jsdom hat kein WebGL. Geprüft wird deshalb vor allem der Fallback: Ohne
 * geeignetes Gerät bleibt das Standbild des Renderers stehen, three.js wird
 * gar nicht erst geladen. Der Ladepfad selbst ist mit einer Attrappe der
 * Szene abgesichert (Einhängen in die Bühne, sichtbarer Hinweis).
 */

const { canRun3D, mountScene3d } = vi.hoisted(() => ({
  canRun3D: vi.fn(() => false),
  mountScene3d: vi.fn(),
}));
vi.mock('../../src/components/landing/v3/HeroStage', () => ({ canRun3D: () => canRun3D() }));
vi.mock('../../src/features/siteos/editor/scene3d/scene3dThree', () => ({ mountScene3d: (...args: unknown[]) => mountScene3d(...args) }));

import {
  SCENE3D_WORLDS,
  buildBlock,
  buildSiteFromPrompt,
  canonicalHash,
  applyPageEdits,
  parseBrief,
  renderBlockHtml,
  type SiteBlueprint,
} from '../../packages/siteos-core/src/index';
import { createSiteOsPuckConfig } from '../../src/features/siteos/editor/puckConfig';
import { isStoredId, pageToPuckData, puckDataToBlueprint } from '../../src/features/siteos/editor/blueprintPuckAdapter';
import { renderCanvasCss } from '../../src/features/siteos/editor/editorCss';
import { applyScene3dWorldSwitch } from '../../src/features/siteos/editor/scene3d/worldSwitch';
import { ColorField } from '../../src/features/siteos/editor/scene3d/ColorField';
import { SCENE3D_LIVE_LABEL, Scene3dLive } from '../../src/features/siteos/editor/scene3d/Scene3dLive';
import { THEME_FALLBACK } from '../../packages/siteos-core/src/render/theme';

async function site(): Promise<SiteBlueprint> {
  return (await buildSiteFromPrompt('Erstelle eine Website für eine Tischlerei in Erfurt.', {
    model: 'test-model', createdAt: '2026-12-07T00:00:00.000Z',
  })).blueprint;
}

afterEach(() => {
  cleanup();
  canRun3D.mockReset();
  canRun3D.mockReturnValue(false);
  mountScene3d.mockReset();
});

describe('Puck-Konfiguration der 3D-Bühne', () => {
  it('bietet Welt, Texte und Farben als Felder an', async () => {
    const config = createSiteOsPuckConfig(await site());
    const component = config.components.scene3d;
    expect(component.label).toBe('3D-Bühne');
    const fields = component.fields as Record<string, { type: string; options?: { value: string; label: string }[]; objectFields?: Record<string, { type: string }> }>;
    expect(Object.keys(fields)).toEqual(['world', 'eyebrow', 'headline', 'subline', 'primaryCta', 'colors']);
    expect(fields.world.type).toBe('select');
    expect(fields.world.options!.map((o) => o.value)).toEqual(['handwerk', 'gastro', 'gesundheit']);
    expect(fields.world.options!.map((o) => o.label)).toEqual(['Handwerk · Atelier', 'Gastro · Terroir', 'Gesundheit · Praxis Lumen']);
    expect(fields.headline.type).toBe('text');
    expect(fields.subline.type).toBe('textarea');
    expect(Object.keys(fields.colors.objectFields!)).toEqual(['background', 'ink', 'accent']);
    expect(fields.colors.objectFields!.accent.type).toBe('custom');
  });

  it('führt die Bühne in eigener Kategorie, ohne Schalter nicht einfügbar', async () => {
    const config = createSiteOsPuckConfig(await site());
    const categories = config.categories as Record<string, { components?: string[]; visible?: boolean }>;
    expect(categories.vorlagen3d.components).toEqual(['scene3d']);
    // VITE_SITEOS_SCENE3D ist im Test nicht gesetzt ⇒ aus.
    expect(categories.vorlagen3d.visible).toBe(false);
    expect(categories.inhalt.components).not.toContain('scene3d');
  });

  it('zieht beim Weltwechsel unveränderte Vorbelegungen mit', () => {
    const hw = SCENE3D_WORLDS.handwerk.defaults;
    const ga = SCENE3D_WORLDS.gastro.defaults;
    const before = { world: 'handwerk', eyebrow: hw.eyebrow, headline: 'Eigene Zeile', subline: hw.subline, primaryCta: { label: hw.ctaLabel, href: '/anfrage' } };
    const after = applyScene3dWorldSwitch(before, { ...before, world: 'gastro' });
    expect(after.eyebrow).toBe(ga.eyebrow);
    expect(after.subline).toBe(ga.subline);
    expect(after.headline).toBe('Eigene Zeile');
    expect(after.primaryCta).toEqual({ label: ga.ctaLabel, href: '/anfrage' });

    const same = { ...before };
    expect(applyScene3dWorldSwitch(before, same)).toBe(same);
    expect(applyScene3dWorldSwitch(undefined, same)).toBe(same);
  });

  it('übersteht den Rundweg Blueprint → Puck → Blueprint mit Bühne hash-gleich', async () => {
    const base = await site();
    const home = base.pages.find((p) => p.path === '/')!;
    const bp = applyPageEdits(base, [{
      path: '/',
      blocks: [{ kind: 'scene3d', content: { world: 'gesundheit' } }, ...home.blocks.map((b) => ({ id: b.id, kind: b.kind }))],
    }]).blueprint;
    const page = bp.pages.find((p) => p.path === '/')!;
    const stage = page.blocks.find((b) => b.kind === 'scene3d')!;
    expect(isStoredId(stage.id)).toBe(true);

    const back = puckDataToBlueprint(bp, '/', pageToPuckData(page));
    expect(await canonicalHash(back)).toBe(await canonicalHash(bp));
  });

  it('bringt das Bühnen-Stylesheet in die Leinwand', () => {
    const css = renderCanvasCss(THEME_FALLBACK);
    expect(css).toContain('section[data-scene3d]');
    expect(css).toContain('.s3d-stage[data-live]>svg{visibility:hidden;}');
  });
});

describe('Leinwand: Standbild-Fallback und nachgeladene Szene', () => {
  async function stage() {
    const bp = await site();
    const block = buildBlock('scene3d', 1, '/', parseBrief('Tischlerei in Erfurt'), false);
    const html = renderBlockHtml(bp, block, 'h1');
    return { block, html };
  }

  beforeEach(() => {
    canRun3D.mockReturnValue(false);
  });

  it('zeigt ohne WebGL das Standbild und lädt three.js nicht', async () => {
    const { block, html } = await stage();
    const { container } = render(<Scene3dLive block={block} html={html} wrapperProps={{ 'data-siteos-block': 'scene3d' }} />);
    await act(async () => { await Promise.resolve(); });

    expect(container.querySelector('.s3d-stage svg')).not.toBeNull();
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelector('[data-s3d-live-tag]')).toBeNull();
    expect(mountScene3d).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(SCENE3D_WORLDS.handwerk.defaults.headline);
  });

  it('hängt die Szene bei geeignetem Gerät in die Bühne und kennzeichnet die Vorschau', async () => {
    canRun3D.mockReturnValue(true);
    const canvas = document.createElement('canvas');
    const handle = { canvas, update: vi.fn(), dispose: vi.fn() };
    mountScene3d.mockReturnValue(handle);

    const { block, html } = await stage();
    const { container, unmount } = render(<Scene3dLive block={block} html={html} wrapperProps={{ 'data-siteos-block': 'scene3d' }} />);
    await vi.waitFor(() => expect(mountScene3d).toHaveBeenCalledTimes(1));

    expect(mountScene3d.mock.calls[0][1]).toBe('handwerk');
    expect(container.querySelector('.s3d-stage')!.contains(canvas)).toBe(true);
    expect(container.querySelector('.s3d-stage')!.hasAttribute('data-live')).toBe(true);
    expect(container.querySelector('[data-s3d-live-tag]')).toHaveTextContent(SCENE3D_LIVE_LABEL);
    // Das Standbild bleibt im Markup — die Vorschau ersetzt es nur optisch.
    expect(container.querySelector('.s3d-stage svg')).not.toBeNull();

    unmount();
    expect(handle.dispose).toHaveBeenCalled();
  });
});

describe('Farbfeld', () => {
  it('übernimmt nur #rrggbb und setzt auf die Vorlage zurück', () => {
    const onChange = vi.fn();
    render(<ColorField label="Akzent" value="#c8423b" onChange={onChange} />);
    const text = screen.getByLabelText('Akzent');

    fireEvent.change(text, { target: { value: '#12' } });
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.change(text, { target: { value: '#ABCDEF' } });
    expect(onChange).toHaveBeenLastCalledWith('#abcdef');

    fireEvent.click(screen.getByRole('button', { name: 'Vorlage' }));
    expect(onChange).toHaveBeenLastCalledWith('');
  });
});
