import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AUTOMATIONS,
  SEED_EVENTS,
  type AutomationDef,
  type LiveEvent,
  type RunStatus,
} from './catalog';

interface GovOsState {
  now: Date;
  automations: AutomationDef[];
  events: LiveEvent[];
  startAutomation: (id: string) => void;
  pauseAutomation: (id: string) => void;
  approveGate: (id: string) => void;
}

const GovOsContext = createContext<GovOsState | null>(null);

export function GovOsProvider({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(() => new Date());
  const [automations, setAutomations] = useState<AutomationDef[]>(AUTOMATIONS);
  const [events, setEvents] = useState<LiveEvent[]>(SEED_EVENTS);

  useEffect(() => {
    const tick = window.setInterval(() => {
      setNow(new Date());
      setAutomations((prev) =>
        prev.map((item) => {
          if (item.status !== 'running') return item;
          const nextStep = item.currentStep + (Math.random() > 0.82 ? 1 : 0);
          if (nextStep >= item.steps.length) {
            return { ...item, currentStep: 0, status: 'idle', runsToday: item.runsToday + 1 };
          }
          if (item.humanGate && nextStep === item.steps.length - 3) {
            return { ...item, currentStep: nextStep, status: 'waiting' };
          }
          return { ...item, currentStep: nextStep };
        }),
      );
    }, 1400);
    return () => window.clearInterval(tick);
  }, []);

  const pushEvent = useCallback((title: string, detail: string, href: string) => {
    const stamp = new Date();
    const at = stamp.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const next: LiveEvent = {
      id: `live-${stamp.getTime()}`,
      at,
      title,
      detail,
      severity: 'ok',
      href,
    };
    setEvents((prev) => [next, ...prev].slice(0, 18));
  }, []);

  const setStatus = useCallback((id: string, status: RunStatus, extra?: Partial<AutomationDef>) => {
    setAutomations((prev) => prev.map((item) => (item.id === id ? { ...item, status, ...extra } : item)));
  }, []);

  const startAutomation = useCallback((id: string) => {
    setStatus(id, 'running');
    const item = AUTOMATIONS.find((a) => a.id === id);
    pushEvent('Automation gestartet', item?.name ?? id, '/gov/os/automatisierung');
  }, [pushEvent, setStatus]);

  const pauseAutomation = useCallback((id: string) => {
    setStatus(id, 'idle');
    const item = AUTOMATIONS.find((a) => a.id === id);
    pushEvent('Automation pausiert', item?.name ?? id, '/gov/os/automatisierung');
  }, [pushEvent, setStatus]);

  const approveGate = useCallback((id: string) => {
    setAutomations((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const next = Math.min(item.currentStep + 1, item.steps.length - 1);
        return { ...item, status: 'running', currentStep: next };
      }),
    );
    const item = AUTOMATIONS.find((a) => a.id === id);
    pushEvent('Human Gate freigegeben', item?.name ?? id, '/gov/os/pruefpfad');
  }, [pushEvent]);

  const value = useMemo(
    () => ({ now, automations, events, startAutomation, pauseAutomation, approveGate }),
    [now, automations, events, startAutomation, pauseAutomation, approveGate],
  );

  return <GovOsContext.Provider value={value}>{children}</GovOsContext.Provider>;
}

export function useGovOs() {
  const ctx = useContext(GovOsContext);
  if (!ctx) throw new Error('useGovOs must be used inside GovOsProvider');
  return ctx;
}
