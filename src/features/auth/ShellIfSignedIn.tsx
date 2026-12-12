import type { ReactNode } from 'react';
import { useSupabaseAuth } from '../supabase/SupabaseAuthContext';
import { GovernanceBrowserShell } from '../../components/governance-os/GovernanceBrowserShell';

/**
 * Öffentliche Produktabläufe (z. B. /build, /claude-code-optimizer) bleiben ohne
 * Anmeldung erreichbar. Angemeldete sehen sie im Arbeitsbereich – mit linker
 * Programmleiste und SYNC-Eingabefeld (Owner 07.12.2026: alles im Dashboard).
 * Keine Rechteentscheidung: Zugriffe prüfen weiterhin RLS und Entitlements.
 */
export function ShellIfSignedIn({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useSupabaseAuth();
  if (isLoading || !isAuthenticated) return <>{children}</>;
  return <GovernanceBrowserShell>{children}</GovernanceBrowserShell>;
}
