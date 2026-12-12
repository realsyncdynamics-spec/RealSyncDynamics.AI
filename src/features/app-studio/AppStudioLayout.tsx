/**
 * Gemeinsamer Rahmen jeder Studio-App: Kopfzeile, Assistent links,
 * Vorschau rechts. Unter `lg` — und immer im Split (`compact`) — werden die
 * beiden Flächen zu Tabs.
 *
 * Optik: Raster und Klassen von `/build` (BuildStudioPage), keine neuen
 * Tokens (Design-Freeze, CLAUDE.md §10).
 */
import { useState, type ReactNode } from 'react';
import { LayoutTemplate, MessageSquare } from 'lucide-react';

export type StudioPane = 'assistant' | 'preview';

export interface AppStudioLayoutProps {
  header: ReactNode;
  assistant: ReactNode;
  preview: ReactNode;
  /** Im Split stehen die Flächen immer als Tabs untereinander. */
  compact?: boolean;
  /** Für Tests und Deep-Links. */
  initialPane?: StudioPane;
  testId?: string;
}

export function AppStudioLayout({
  header,
  assistant,
  preview,
  compact = false,
  initialPane = 'assistant',
  testId,
}: AppStudioLayoutProps) {
  const [pane, setPane] = useState<StudioPane>(initialPane);
  const showAssistant = pane === 'assistant';

  return (
    <section
      className="flex min-h-0 min-w-0 flex-col border border-titanium-800 bg-obsidian-950 text-titanium-50"
      data-testid={testId}
      data-compact={compact ? 'true' : 'false'}
    >
      {header}

      <div
        className={`flex items-center gap-1 border-b border-titanium-800 bg-obsidian-800 p-1 ${compact ? '' : 'lg:hidden'}`}
        role="tablist"
        aria-label="Studio-Fläche"
      >
        <PaneTab
          active={showAssistant}
          onClick={() => setPane('assistant')}
          icon={<MessageSquare size={13} />}
          label="Assistent"
        />
        <PaneTab
          active={!showAssistant}
          onClick={() => setPane('preview')}
          icon={<LayoutTemplate size={13} />}
          label="Vorschau"
        />
      </div>

      <div
        className={
          compact
            ? 'flex min-h-[70vh] flex-col'
            : 'grid min-h-[calc(100vh-12rem)] lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]'
        }
      >
        <aside
          className={`${showAssistant ? 'flex' : 'hidden'} ${compact ? '' : 'lg:flex'} min-h-0 flex-col border-titanium-800 ${compact ? '' : 'lg:border-r'}`}
          aria-label="Assistent"
          data-testid="studio-assistant"
        >
          {assistant}
        </aside>
        <div
          className={`${showAssistant ? 'hidden' : 'flex'} ${compact ? '' : 'lg:flex'} min-w-0 flex-col p-3 sm:p-5`}
          aria-label="Vorschau"
          data-testid="studio-preview"
        >
          {preview}
        </div>
      </div>
    </section>
  );
}

function PaneTab({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold ${
        active ? 'bg-titanium-800 text-titanium-50' : 'text-titanium-500 hover:text-titanium-200'
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
