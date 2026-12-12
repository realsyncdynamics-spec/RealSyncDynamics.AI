import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import '../../styles/workspace-layout.css';

/** Desktop tools can dock beside the workspace; small screens use a native modal. */
export function WorkspaceSidePanel({ open, onClose, title, children, dock = false }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; dock?: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const [wide, setWide] = useState(false);
  const isDocked = dock && wide;

  useEffect(() => {
    if (!dock || typeof window.matchMedia !== 'function') return;
    const media = window.matchMedia('(min-width: 1200px)');
    const update = () => setWide(media.matches);
    update();
    media.addEventListener?.('change', update);
    return () => media.removeEventListener?.('change', update);
  }, [dock]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open, isDocked]);

  useEffect(() => {
    if (!isDocked || !open) return;
    const opener = document.activeElement as HTMLElement | null;
    const panel = dockRef.current;
    closeRef.current?.focus();
    return () => {
      if ((panel?.contains(document.activeElement) || document.activeElement === document.body) && opener?.isConnected) opener.focus();
    };
  }, [isDocked, open]);

  const content = <div className="sync-side-panel__surface">
    <header><div><small>SEITEN-OS</small><h2 id={titleId}>{title}</h2></div>
      <button ref={closeRef} type="button" className="sync-button" aria-label={`${title} schließen`} onClick={onClose}><X size={18} /></button>
    </header>
    <div className="sync-side-panel__body">{children}</div>
  </div>;

  if (isDocked) return <aside ref={dockRef} hidden={!open} className="sync-side-panel sync-side-panel--docked" aria-labelledby={titleId}
    onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); onClose(); } }}>{content}</aside>;

  return <dialog ref={dialogRef} className="sync-side-panel" aria-labelledby={titleId}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>{content}</dialog>;
}
