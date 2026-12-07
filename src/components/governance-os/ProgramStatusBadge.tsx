import type { ImplementationStatus } from '../../product/implementation-status';

// Portfolio-Begriffe (Zielbild 06.12.2026): LIVE, PREVIEW, IN PLANUNG.
// `live` steht nur, wenn implementation-status.ts es so führt.
const LABEL: Record<ImplementationStatus, string> = {
  live: 'Live',
  preview: 'Preview',
  'coming-soon': 'In Planung',
};

const CLASS: Record<ImplementationStatus, string> = {
  live: 'badge-live',
  preview: 'badge-beta',
  'coming-soon': 'badge-roadmap',
};

export function ProgramStatusBadge({ status, compact = false }: { status: ImplementationStatus; compact?: boolean }) {
  return (
    <span
      className={`${CLASS[status]} font-mono ${compact ? 'text-[8px]' : 'text-[9px]'} uppercase tracking-widest px-1.5 py-0.5 shrink-0`}
      data-testid="program-status"
    >
      {LABEL[status]}
    </span>
  );
}
