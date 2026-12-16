import { useCallback, useState } from 'react';

// Auf-/Zuklappen der linken Leiste (wie in der Claude-Oberfläche), pro
// Browser gemerkt. localStorage kann fehlen oder werfen → dann nur im Speicher.
const KEY = 'rsd-sidebar-collapsed';

function read(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function useSidebarCollapsed(): [boolean, (next: boolean) => void] {
  const [collapsed, setState] = useState<boolean>(read);
  const set = useCallback((next: boolean) => {
    setState(next);
    try {
      window.localStorage.setItem(KEY, next ? '1' : '0');
    } catch {
      /* Speicher nicht verfügbar — Zustand gilt nur bis zum Neuladen */
    }
  }, []);
  return [collapsed, set];
}
