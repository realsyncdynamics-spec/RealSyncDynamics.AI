import { Link } from 'react-router-dom';
import { GOVERNANCE_MODULES } from '../../../components/governance-os/governanceModules';
import { navLockTitle, useNavLock } from '../../../components/governance-os/useNavLock';
import { STATUS_LABEL, getImplementation } from '../../../product/implementation-status';

interface DashboardProduct {
  id: string;
  name: string;
  description: string;
  route: string | null;
  statusRef?: string;
  moduleId?: string;
}

/**
 * Nine platform products based on PR #2518's workspace register.
 * Routes point to surfaces present on main; status labels use the product SSoT.
 */
const DASHBOARD_PRODUCTS: readonly DashboardProduct[] = [
  {
    id: 'sync-pages',
    name: 'Sync Pages',
    description: 'Websites und Landingpages erstellen und vor der Veröffentlichung prüfen.',
    route: '/build?kind=website',
    statusRef: 'web-builder',
  },
  {
    id: 'app-builder',
    name: 'App Builder',
    description: 'Web-Apps erstellen und in der Vorschau kontrollieren.',
    route: '/build?kind=web_app',
    statusRef: 'web-builder',
  },
  {
    id: 'voice',
    name: 'Voice',
    description: 'Telefonagenten und Gesprächsübersicht; der Telefoniekanal ist noch nicht produktiv freigegeben.',
    route: '/app/voice',
    statusRef: 'voice-telephony',
    moduleId: 'voice',
  },
  {
    id: 'ads',
    name: 'Ads',
    description: 'Kampagnenbilder und Videos; Generierung ist noch nicht bereitgestellt.',
    route: null,
    statusRef: 'creative-studio',
  },
  {
    id: 'insights',
    name: 'Insights',
    description: 'Berichte und Auswertungen im vorhandenen Workspace.',
    route: '/app/reports',
    moduleId: 'reports',
  },
  {
    id: 'creator-seal',
    name: 'CreatorSeal',
    description: 'Ansicht für Signatur und Herkunftsnachweise.',
    route: '/app/provenance',
    moduleId: 'provenance',
  },
  {
    id: 'compliance',
    name: 'Compliance',
    description: 'Governance-Runtime, Richtlinien, Risiken und Compliance-Nachweise.',
    route: '/app/modules',
    statusRef: 'governance-runtime-core',
    moduleId: 'modules',
  },
  {
    id: 'workflow',
    name: 'Workflow',
    description: 'Automatisierungen mit Auslösern, Freigaben und Verlauf.',
    route: '/app/workflows',
    statusRef: 'automation-n8n',
    moduleId: 'workflows',
  },
  {
    id: 'agent-os-api',
    name: 'Agent OS API',
    description: 'Governed API-Einstieg für Agenten und SDKs.',
    route: '/app/governance/router',
    statusRef: 'agent-governance',
    moduleId: 'governance-router',
  },
];

const CORE_MODULE_IDS = new Set([
  'overview',
  'home',
  'modules',
  'voice',
  'reports',
  'provenance',
  'workflows',
  'governance-router',
]);

function productStatus(product: DashboardProduct): string {
  const status = product.statusRef ? getImplementation(product.statusRef)?.status : undefined;
  if (status) return STATUS_LABEL[status];
  return product.route ? 'VORHANDEN' : 'GEPLANT';
}

export function DashboardPlatformCatalog() {
  const lockFor = useNavLock();
  const extraTools = GOVERNANCE_MODULES.filter(
    (module) => Boolean(module.route) && !CORE_MODULE_IDS.has(module.id),
  );

  return (
    <section
      className="mx-4 my-5 sm:mx-6"
      aria-labelledby="dashboard-platform-products"
      data-testid="dashboard-platform-catalog"
    >
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-slate-500">
            Sync &amp; AI Plattform
          </p>
          <h2 id="dashboard-platform-products" className="mt-1 text-xl font-semibold text-slate-900">
            Produkte &amp; Werkzeuge
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Neun Produktbereiche, ergänzt um die vorhandenen Governance- und Betriebswerkzeuge.
          </p>
        </div>
        <Link
          to="/app/modules"
          className="text-sm font-medium text-slate-700 underline underline-offset-4 hover:text-slate-950"
        >
          Alle Module öffnen
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {DASHBOARD_PRODUCTS.map((product) => {
          const module = product.moduleId
            ? GOVERNANCE_MODULES.find((candidate) => candidate.id === product.moduleId)
            : undefined;
          const path = product.route?.split('?')[0] ?? null;
          const lock = path ? lockFor({ route: path, module }) : null;
          const locked = !product.route || Boolean(lock?.locked);
          const title = product.route && lock
            ? navLockTitle(product.name, lock)
            : `${product.name} ist geplant und noch nicht verfügbar.`;
          const status = productStatus(product);
          const className =
            'flex min-h-32 flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors';

          return (
            <article key={product.id} data-testid={`platform-product-${product.id}`}>
              {locked ? (
                <div
                  className={`${className} cursor-not-allowed bg-slate-50 opacity-75`}
                  aria-disabled="true"
                  title={title}
                >
                  <ProductCardContent product={product} status={status} locked={Boolean(lock?.locked)} />
                </div>
              ) : (
                <Link
                  to={product.route!}
                  className={`${className} hover:border-slate-400 hover:bg-slate-50`}
                  title={title}
                >
                  <ProductCardContent product={product} status={status} locked={false} />
                </Link>
              )}
            </article>
          );
        })}
      </div>

      <details className="mt-4 rounded-xl border border-slate-200 bg-white">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-800">
          Weitere Governance- und Betriebswerkzeuge
          <span className="ml-2 text-xs font-normal text-slate-500">
            {extraTools.length} Module mit bestehender Berechtigungsprüfung
          </span>
        </summary>
        <div className="grid gap-2 border-t border-slate-200 p-3 sm:grid-cols-2 xl:grid-cols-3">
          {extraTools.map((module) => {
            const lock = lockFor({ route: module.route, module });
            const locked = lock.locked;
            const title = navLockTitle(module.label, lock);
            return locked ? (
              <div
                key={module.id}
                className="flex min-h-12 cursor-not-allowed items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500"
                aria-disabled="true"
                title={title}
              >
                <span>{module.label}</span>
                <span className="font-mono text-[10px] uppercase">{module.status}</span>
              </div>
            ) : (
              <Link
                key={module.id}
                to={module.route}
                className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
                title={title}
              >
                <span>{module.label}</span>
                <span className="font-mono text-[10px] uppercase text-slate-500">{module.status}</span>
              </Link>
            );
          })}
        </div>
      </details>
    </section>
  );
}

function ProductCardContent({
  product,
  status,
  locked,
}: {
  product: DashboardProduct;
  status: string;
  locked: boolean;
}) {
  return (
    <>
      <span className="flex items-start justify-between gap-3">
        <span className="font-semibold text-slate-900">{product.name}</span>
        <span className="shrink-0 font-mono text-[10px] uppercase tracking-wide text-slate-500">
          {status}
        </span>
      </span>
      <span className="text-sm leading-5 text-slate-600">{product.description}</span>
      {locked && (
        <span className="mt-auto text-xs font-medium text-slate-500">
          {product.route ? 'Durch Berechtigung gesperrt' : 'Noch nicht verfügbar'}
        </span>
      )}
    </>
  );
}
