import { usePerformanceMonitor } from '../../../lib/performance';
import { CommandCenterDashboard } from './CommandCenterDashboard';
import './command-center-density.css';

/**
 * Gemeinsamer Einstieg für /app/dashboard und /app/studio.
 * App Studio bleibt die Startfläche; Einrichtung und Live-Compliance
 * bleiben als aufklappbare Bereiche im Command Center erhalten.
 */
export function DashboardRouter() {
  usePerformanceMonitor('DashboardRouter', { threshold: 500 });
  return <CommandCenterDashboard />;
}
