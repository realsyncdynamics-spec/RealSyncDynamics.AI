// Puck-Konfiguration für den SiteOS-Block-Editor.
//
// Jede Block-Art des Blueprints ist eine Puck-Komponente. Ihre Felder kommen
// aus `EDITABLE_CONTENT` (siteos-core) — dieselbe Liste, gegen die der Server
// eine Bearbeitung bereinigt. Was dort nicht steht, zeigt der Editor nicht an.
//
// Gerendert wird **nicht** mit eigenen React-Bausteinen, sondern mit dem
// Renderer des Kerns (`renderBlockHtml`): Die Leinwand zeigt das Markup, das
// ausgeliefert würde. Ein zweiter Satz Bausteine wäre die Stelle, an der
// Vorschau und Website auseinanderliefen.

import type { ReactElement } from 'react';
import type { Config, Field, Fields } from '@puckeditor/core';
import { SITEOS_AI_IMAGE_ENABLED } from '../../../config/siteosAiImage';
import { SITEOS_SCENE3D_ENABLED } from '../../../config/siteosScene3d';
import {
  ADDABLE_KINDS,
  EDITABLE_CONTENT,
  FORM_FIELD_NAMES,
  SCENE3D_WORLDS,
  SCENE3D_WORLD_IDS,
  briefFromBlueprint,
  buildBlock,
  isPinnedKind,
  labelFor,
  renderBlockHtml,
  type BlockKind,
  type FieldShape,
  type SiteBlueprint,
} from '../../../../packages/siteos-core/src/index';
import { blockToProps, propsToBlock, type BlockProps } from './blueprintPuckAdapter';
import { BLOCK_WRAPPER_ATTR } from './editorCss';
import { HeroImageField } from './HeroImageField';
import { ColorField } from './scene3d/ColorField';
import { Scene3dLive } from './scene3d/Scene3dLive';
import { applyScene3dWorldSwitch } from './scene3d/worldSwitch';

/** Was der Editor jedem Block beim Rendern mitgibt (Puck: `metadata`). */
export interface CanvasMetadata {
  /** Der Blueprint mit angewandter Design-Vorlage — für Theme-Werte und Namen. */
  blueprint: SiteBlueprint;
  /** Überschriftenebene je Block-ID, aus `renderPageBlocks` der aktuellen Seite. */
  headings: Record<string, 'h1' | 'h2'>;
}

const FIELD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  brand: 'Wortmarke',
  links: 'Links',
  label: 'Bezeichnung',
  href: 'Link',
  headline: 'Überschrift',
  subline: 'Unterzeile',
  primaryCta: 'Schaltfläche',
  emphasis: 'Höhe',
  heading: 'Überschrift',
  items: 'Einträge',
  description: 'Beschreibung',
  body: 'Text',
  members: 'Mitglieder',
  name: 'Name',
  quote: 'Zitat',
  question: 'Frage',
  answer: 'Antwort',
  fields: 'Formularfelder',
  consentText: 'Einwilligungstext',
  media: 'Bild',
  world: 'Welt (Vorlage)',
  eyebrow: 'Kopfzeile',
  colors: 'Farben',
  background: 'Hintergrund',
  ink: 'Text',
  accent: 'Akzent',
});

const FORM_FIELD_LABELS: Readonly<Record<string, string>> = Object.freeze({
  name: 'Name',
  email: 'E-Mail-Adresse',
  phone: 'Telefonnummer',
  message: 'Nachricht',
  slot: 'Wunschtermin',
});

const EMPHASIS_LABELS: Readonly<Record<string, string>> = Object.freeze({
  '': 'Standard',
  compact: 'Kompakt',
  tall: 'Hoch',
  // Welten der 3D-Bühne: Branche · Name aus dem Showcase.
  ...Object.fromEntries(SCENE3D_WORLD_IDS.map((id) => [id, `${SCENE3D_WORLDS[id].label} · ${SCENE3D_WORLDS[id].name}`])),
});

function labelOf(key: string): string {
  return FIELD_LABELS[key] ?? key;
}

/** Übersetzt eine Feldform aus dem Kern in ein Puck-Feld. */
export function toPuckField(key: string, shape: FieldShape): Field {
  const label = labelOf(key);
  switch (shape.type) {
    case 'text':
    case 'url':
      return { type: 'text', label };
    case 'textarea':
      return { type: 'textarea', label };
    case 'enum':
      return {
        type: 'select',
        label,
        options: [
          ...(shape.optional ? [{ label: EMPHASIS_LABELS[''], value: '' }] : []),
          ...shape.values.map((value) => ({ label: EMPHASIS_LABELS[value] ?? value, value })),
        ],
      };
    case 'object':
      return {
        type: 'object',
        label,
        objectFields: Object.fromEntries(Object.entries(shape.fields).map(([k, s]) => [k, toPuckField(k, s)])),
      };
    case 'list': {
      const firstKey = Object.keys(shape.item)[0];
      return {
        type: 'array',
        label,
        max: shape.max,
        arrayFields: Object.fromEntries(Object.entries(shape.item).map(([k, s]) => [k, toPuckField(k, s)])),
        defaultItemProps: Object.fromEntries(Object.keys(shape.item).map((k) => [k, ''])),
        getItemSummary: (item: Record<string, unknown>, index?: number) => {
          const value = item[firstKey];
          return typeof value === 'string' && value.trim() !== '' ? value : `${label} ${(index ?? 0) + 1}`;
        },
      };
    }
    case 'hero-media':
      // Eigenes Feld: Bild über ai-gateway erzeugen, Ergebnis gekennzeichnet.
      return {
        type: 'custom',
        label,
        render: ({ value, onChange, readOnly }) => (
          <HeroImageField value={value} onChange={onChange} readOnly={readOnly} />
        ),
      };
    case 'color':
      // Leer = Farbe der Vorlage; der Renderer erzwingt lesbaren Kontrast.
      return {
        type: 'custom',
        label,
        render: ({ value, onChange, readOnly }) => (
          <ColorField label={label} value={typeof value === 'string' ? value : ''} onChange={onChange} readOnly={readOnly} />
        ),
      };
    case 'form-fields':
      return {
        type: 'array',
        label,
        max: FORM_FIELD_NAMES.length,
        arrayFields: {
          name: {
            type: 'select',
            label: 'Feld',
            options: FORM_FIELD_NAMES.map((name) => ({ label: FORM_FIELD_LABELS[name] ?? name, value: name })),
          },
        },
        defaultItemProps: { name: 'name' },
        getItemSummary: (item: { name?: string }) => FORM_FIELD_LABELS[item.name ?? ''] ?? item.name ?? 'Feld',
      };
  }
}

function fieldsFor(kind: BlockKind): Fields<BlockProps> {
  return Object.fromEntries(
    Object.entries(EDITABLE_CONTENT[kind])
      // KI-Bildfeld nur bei eingeschaltetem Schalter; gespeicherte Werte bleiben unberührt.
      .filter(([, shape]) => shape.type !== 'hero-media' || SITEOS_AI_IMAGE_ENABLED)
      .map(([key, shape]) => [key, toPuckField(key, shape)]),
  ) as Fields<BlockProps>;
}

/**
 * Leinwand-Darstellung eines Blocks: das Markup des Kern-Renderers in einem
 * Wrapper, den das Leinwand-Stylesheet wie den Seitenrumpf gestaltet.
 */
function BlockCanvas({ kind, props, metadata }: { kind: BlockKind; props: BlockProps; metadata: CanvasMetadata }): ReactElement {
  const block = propsToBlock(kind, props);
  const heading = metadata.headings[block.id] ?? 'h2';
  const html = renderBlockHtml(metadata.blueprint, block, heading);
  const wrapperProps = { [BLOCK_WRAPPER_ATTR]: kind } as Record<string, string>;

  if (kind === 'scene3d') {
    // Standbild wie ausgeliefert; die 3D-Szene kommt nur nachgeladen dazu.
    return <Scene3dLive block={block} html={html} wrapperProps={wrapperProps} />;
  }

  if (html === '') {
    // Der Renderer lässt leere Referenzlisten bewusst weg (§ 5 UWG). In der
    // Leinwand bleibt der Block sichtbar, damit klar ist, warum nichts
    // erscheint — und dass er so nicht ausgeliefert wird.
    return (
      <div {...wrapperProps} style={{ padding: '1.5rem', border: '1px dashed currentColor', opacity: 0.6, fontSize: '.9rem' }}>
        {labelFor(kind)}: keine Einträge — dieser Block wird ohne Inhalt nicht ausgeliefert.
      </div>
    );
  }

  return <div {...wrapperProps} dangerouslySetInnerHTML={{ __html: html }} />;
}

/**
 * Baut die Konfiguration für einen Blueprint. Vorbelegungen neuer Blöcke
 * kommen aus `buildBlock` mit dem Brief dieser Site — derselbe Bauer, den
 * auch der Server nutzt, mit Rechtsgrundlage und Datenschutz-Link.
 */
export function createSiteOsPuckConfig(blueprint: SiteBlueprint): Config<Record<BlockKind, BlockProps>> {
  const brief = briefFromBlueprint(blueprint);
  const kinds = Object.keys(EDITABLE_CONTENT) as BlockKind[];

  const components = Object.fromEntries(kinds.map((kind) => {
    const template = blockToProps(buildBlock(kind, 0, '/', brief, false));
    // Die ID vergibt Puck beim Einfügen; die Vorlage darf keine mitbringen.
    const { id: _id, ...defaultProps } = template;
    void _id;
    const pinned = isPinnedKind(kind);
    return [kind, {
      label: labelFor(kind),
      fields: fieldsFor(kind),
      defaultProps: defaultProps as Omit<BlockProps, 'id'>,
      permissions: pinned ? { drag: false, delete: false, duplicate: false } : { duplicate: false },
      // Weltwechsel der 3D-Bühne zieht unveränderte Vorbelegungen mit.
      ...(kind === 'scene3d'
        ? {
            resolveData: (
              data: { props: BlockProps },
              params: { lastData?: { props?: Record<string, unknown> } | null },
            ) => ({ props: applyScene3dWorldSwitch(params.lastData?.props, data.props) }),
          }
        : {}),
      render: ({ puck, ...props }) => (
        <BlockCanvas kind={kind} props={props as unknown as BlockProps} metadata={puck.metadata as CanvasMetadata} />
      ),
    }];
  })) as Config<Record<BlockKind, BlockProps>>['components'];

  const addable = ADDABLE_KINDS.filter((k) => k !== 'scene3d');

  return {
    components,
    categories: {
      inhalt: { title: 'Bausteine', components: addable, defaultExpanded: true },
      // Die 3D-Bühne erst mit Schalter einfügbar (siehe config/siteosScene3d).
      // Gespeicherte Bühnen rendern und bearbeiten sich trotzdem.
      vorlagen3d: { title: '3D-Vorlagen', components: ['scene3d'], defaultExpanded: true, visible: SITEOS_SCENE3D_ENABLED },
      // Angeheftete Blöcke lassen sich nicht einfügen — sie sind auf jeder
      // Seite genau einmal da (Navigation, Fuß) oder folgen dem Bauplan.
      fest: { title: 'Fest', components: kinds.filter((k) => !ADDABLE_KINDS.includes(k)), visible: false },
    },
    root: {
      fields: {},
      render: ({ children }) => <>{children}</>,
    },
  };
}
