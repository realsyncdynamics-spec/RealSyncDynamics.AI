import type { ReactNode } from 'react';
import type { RunStatus, Severity } from '../catalog';

export function Panel({
  children,
  className = '',
  as: Tag = 'section',
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'article' | 'div';
}) {
  return (
    <Tag className={`border border-titanium-800 bg-obsidian-900/70 ${className}`}>
      {children}
    </Tag>
  );
}

export function PanelHead({
  kicker,
  title,
  action,
}: {
  kicker?: string;
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-titanium-800 px-4 py-3">
      <div>
        {kicker && (
          <p className="font-mono text-[10px] font-semibold tracking-[0.18em] text-titanium-500 uppercase">
            {kicker}
          </p>
        )}
        <h2 className="font-display text-sm font-semibold text-titanium-50">{title}</h2>
      </div>
      {action}
    </div>
  );
}

export function SeverityChip({ level, label }: { level: Severity | RunStatus | string; label?: string }) {
  const styles: Record<string, string> = {
    critical: 'border-risk-critical/50 bg-risk-critical-soft text-risk-critical',
    high: 'border-risk-high/50 bg-risk-high-soft text-risk-high',
    medium: 'border-risk-medium/50 bg-risk-medium-soft text-risk-medium',
    low: 'border-risk-low/50 bg-risk-low-soft text-risk-low',
    ok: 'border-risk-passed/50 bg-risk-passed-soft text-risk-passed',
    running: 'border-security-500/50 bg-security-500/10 text-security-300',
    waiting: 'border-brass-500/50 bg-brass-500/10 text-brass-300',
    idle: 'border-titanium-700 bg-obsidian-800 text-titanium-400',
    failed: 'border-risk-critical/50 bg-risk-critical-soft text-risk-critical',
    done: 'border-risk-passed/50 bg-risk-passed-soft text-risk-passed',
    grün: 'border-risk-passed/50 bg-risk-passed-soft text-risk-passed',
    gelb: 'border-risk-medium/50 bg-risk-medium-soft text-risk-medium',
    orange: 'border-risk-high/50 bg-risk-high-soft text-risk-high',
    rot: 'border-risk-critical/50 bg-risk-critical-soft text-risk-critical',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 border px-2 py-0.5 font-mono text-[10px] font-semibold tracking-wider uppercase ${styles[level] ?? styles.idle}`}
    >
      <span className="h-1.5 w-1.5 bg-current" />
      {label ?? level}
    </span>
  );
}

export function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="border border-titanium-800 bg-obsidian-900/80 px-4 py-3">
      <p className="font-mono text-[10px] tracking-[0.16em] text-titanium-500 uppercase">{label}</p>
      <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-titanium-50">{value}</p>
      {hint && <p className="mt-1 text-xs text-titanium-500">{hint}</p>}
    </div>
  );
}

export function HardButton({
  children,
  onClick,
  variant = 'primary',
  disabled,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'ghost' | 'warn';
  disabled?: boolean;
  type?: 'button' | 'submit';
}) {
  const styles = {
    primary: 'border-security-500 bg-security-500 text-white hover:bg-security-400',
    ghost: 'border-titanium-700 bg-transparent text-titanium-200 hover:border-titanium-400',
    warn: 'border-brass-500 bg-brass-500/15 text-brass-200 hover:bg-brass-500/25',
  }[variant];
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex items-center justify-center gap-2 border px-3 py-1.5 font-mono text-[11px] font-semibold tracking-wider uppercase disabled:pointer-events-none disabled:opacity-40 ${styles}`}
    >
      {children}
    </button>
  );
}

export function DataTable({
  headers,
  rows,
}: {
  headers: string[];
  rows: ReactNode[][];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <thead>
          <tr className="border-b border-titanium-800">
            {headers.map((h) => (
              <th key={h} className="px-4 py-2 font-mono text-[10px] font-semibold tracking-wider text-titanium-500 uppercase">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-b border-titanium-800/80 last:border-0">
              {row.map((cell, j) => (
                <td key={j} className="px-4 py-2.5 align-top text-sm text-titanium-200">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PageIntro({
  kicker,
  title,
  body,
}: {
  kicker: string;
  title: string;
  body: string;
}) {
  return (
    <header className="mb-5">
      <p className="font-mono text-[10px] font-semibold tracking-[0.2em] text-brass-400 uppercase">{kicker}</p>
      <h1 className="mt-1 font-display text-2xl font-semibold text-titanium-50">{title}</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-titanium-400">{body}</p>
    </header>
  );
}
