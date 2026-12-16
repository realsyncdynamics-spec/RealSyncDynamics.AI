import { useEffect, useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Save, Trash2, Bot as BotIcon } from 'lucide-react';
import { AuthGate } from '../kodee/connections/AuthGate';
import { useTenant } from '../../core/access/TenantProvider';
import { Button } from '../../enterprise-os/components/Button';
import { Card, CardHeader, CardBody } from '../../enterprise-os/components/Card';
import { getBot, updateBot, deleteBot } from './api';
import type { Bot, BotChannel, BotVertical, RestaurantBotConfig, RestaurantMenuItem } from './types';
import { getSupabaseUrl } from '../../lib/supabaseUrl';
import { VoiceSetupPanel } from './VoiceSetupPanel';
import { appendContextSection, BUSINESS_CONTEXT_SECTIONS } from './voiceSetupModel';
import '../../styles/workspace-layout.css';

/** /app/bots/:botId — Bot-Builder: Persona, Kanal, Fähigkeiten, Integration. */
export function BotBuilderView() {
  return <AuthGate>{() => <ScopedBotBuilder />}</AuthGate>;
}

const FUNCTIONS_BASE = (() => {
  const url = (getSupabaseUrl()) ?? '';
  return url ? `${url.replace(/\/$/, '')}/functions/v1` : 'https://<projekt>.supabase.co/functions/v1';
})();

const CHANNELS: BotChannel[] = ['chat', 'voice', 'telegram', 'whatsapp'];

function ScopedBotBuilder() {
  const { botId } = useParams<{ botId: string }>();
  const { activeTenantId, loading } = useTenant();
  if (loading || !activeTenantId || !botId) return <section className="sync-workspace"><p role="status">{loading ? 'Arbeitsbereich wird geladen …' : 'Arbeitsbereich oder Bot fehlt.'}</p><Link to="/app/bots">Zur Bot-Übersicht</Link></section>;
  return <BotBuilderInner key={activeTenantId + ':' + botId} activeTenantId={activeTenantId} botId={botId} />;
}

function BotBuilderInner({ activeTenantId, botId }: { activeTenantId: string; botId: string }) {
  const navigate = useNavigate();

  const [bot, setBot] = useState<Bot | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(null); setBot(null);
    getBot(activeTenantId, botId)
      .then((b) => {
        if (cancelled) return;
        if (!b || b.tenant_id !== activeTenantId || b.id !== botId) setError('Bot nicht gefunden.');
        else setBot(b);
      })
      .catch(() => { if (!cancelled) setError('Bot konnte nicht geladen werden.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [activeTenantId, botId]);

  function patch<K extends keyof Bot>(key: K, value: Bot[K]) {
    setSavedAt(null);
    setBot((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function setVertical(vertical: BotVertical) {
    setSavedAt(null);
    setBot((prev) => prev ? {
      ...prev,
      config: {
        ...prev.config,
        vertical,
        ...(vertical === 'restaurant' ? { restaurant: prev.config.restaurant ?? {} } : {}),
      },
    } : prev);
  }

  function patchRestaurant<K extends keyof RestaurantBotConfig>(key: K, value: RestaurantBotConfig[K]) {
    setSavedAt(null);
    setBot((prev) => prev ? {
      ...prev,
      config: {
        ...prev.config,
        vertical: 'restaurant',
        restaurant: {
          ...(prev.config.restaurant ?? {}),
          [key]: value,
        },
      },
    } : prev);
  }

  function optionalNumber(value: string): number | undefined {
    if (!value.trim()) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  function addRestaurantMenuItem() {
    const item: RestaurantMenuItem = {
      id: crypto.randomUUID(),
      name: '',
      price: 0,
      available: true,
    };
    patchRestaurant('menu', [...(bot?.config.restaurant?.menu ?? []), item]);
  }

  function patchRestaurantMenuItem(id: string, patchValue: Partial<RestaurantMenuItem>) {
    patchRestaurant(
      'menu',
      (bot?.config.restaurant?.menu ?? []).map((item) =>
        item.id === id ? { ...item, ...patchValue } : item,
      ),
    );
  }

  function removeRestaurantMenuItem(id: string) {
    patchRestaurant(
      'menu',
      (bot?.config.restaurant?.menu ?? []).filter((item) => item.id !== id),
    );
  }

  async function handleSave() {
    if (!bot || bot.tenant_id !== activeTenantId || bot.id !== botId || saving) return;
    if (!bot.name.trim()) { setError('Bitte einen Bot-Namen eintragen.'); return; }
    setSaving(true); setError(null); setSavedAt(null);
    try {
      const updated = await updateBot(activeTenantId, bot.id, {
        name: bot.name,
        description: bot.description,
        channel: bot.channel,
        persona: bot.persona,
        greeting: bot.greeting,
        capabilities: bot.capabilities,
        config: bot.config,
        enabled: bot.enabled,
      });
      if (updated.tenant_id !== activeTenantId || updated.id !== botId) throw new Error('Speicherung nicht bestätigt.');
      setBot(updated);
      setSavedAt(Date.now());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!bot || bot.tenant_id !== activeTenantId || bot.id !== botId || saving) return;
    if (!confirm(`Bot „${bot.name}" wirklich löschen? Konversationen bleiben erhalten.`)) return;
    try {
      await deleteBot(activeTenantId, bot.id);
      navigate('/app/bots');
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const input = 'w-full border border-titanium-700 bg-obsidian-900 px-3 py-2 text-sm text-titanium-100 placeholder:text-titanium-600 focus:border-[#edcc91] focus:outline-none';
  const label = 'mb-1.5 block font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-titanium-500';

  return (
    <div className="min-h-screen bg-obsidian-950 text-titanium-100">
      <header className="flex h-14 items-center justify-between border-b border-titanium-900 bg-obsidian-900 px-4">
        <div className="flex items-center gap-3">
          <Link to="/app/bots" className="p-1.5 text-titanium-400 hover:bg-obsidian-800 hover:text-titanium-200">
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center bg-[#302a20] border border-[#8e7753]">
              <BotIcon className="h-4 w-4 text-white" />
            </div>
            <h1 className="font-display text-sm font-semibold tracking-tight text-titanium-50">
              {bot?.name ?? 'Bot'}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {savedAt && <span className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">gespeichert</span>}
          <Button onClick={handleSave} disabled={saving || !bot}><Save className="h-3.5 w-3.5" /> {saving ? 'Speichere…' : 'Speichern'}</Button>
        </div>
      </header>

      <div className="sync-workspace mx-auto max-w-3xl px-4 py-6 space-y-5 sm:px-6">
        {error && (
          <div className="border border-risk-critical/40 bg-risk-critical/5 px-4 py-3 text-xs text-risk-critical">{error}</div>
        )}
        {loading || !bot ? (
          <p className="font-mono text-xs text-titanium-500">{loading ? 'Lade Bot…' : 'Kein Bot verfügbar.'}</p>
        ) : (
          <fieldset disabled={saving} className="min-w-0 space-y-5 border-0 p-0" aria-label="Bot-Konfiguration">
            <Card>
              <CardHeader title="Grunddaten" eyebrow="Konfiguration" />
              <CardBody className="space-y-4">
                <div>
                  <label className={label}>Name</label>
                  <input className={input} value={bot.name} onChange={(e) => patch('name', e.target.value)} />
                </div>
                <div>
                  <label className={label}>Beschreibung (intern)</label>
                  <input className={input} value={bot.description ?? ''} onChange={(e) => patch('description', e.target.value || null)} />
                </div>
                <div>
                  <label className={label}>Kanal</label>
                  <select className={input} value={bot.channel} onChange={(e) => patch('channel', e.target.value as BotChannel)}>
                    {CHANNELS.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-sm text-titanium-200">
                  <input type="checkbox" checked={bot.enabled} onChange={(e) => patch('enabled', e.target.checked)} />
                  Bot aktiv (liefert Antworten aus)
                </label>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Branchenprofil"
                eyebrow="Vertical"
                subtitle="Erweitert denselben RealSync-Bot — keine separate App und kein zweites Bot-System."
              />
              <CardBody className="space-y-4">
                <div>
                  <label className={label}>Branche</label>
                  <select
                    className={input}
                    value={bot.config.vertical ?? 'general'}
                    onChange={(e) => setVertical(e.target.value as BotVertical)}
                  >
                    <option value="general">Allgemein</option>
                    <option value="restaurant">Restaurant / Pizza-Service</option>
                  </select>
                </div>

                {(bot.config.vertical ?? 'general') === 'restaurant' && (
                  <div className="space-y-4 border-t border-titanium-800 pt-4">
                    <div>
                      <label className={label}>Restaurantname</label>
                      <input
                        className={input}
                        value={bot.config.restaurant?.business_name ?? ''}
                        onChange={(e) => patchRestaurant('business_name', e.target.value || undefined)}
                        placeholder="z.B. Pizzeria Bella Napoli"
                      />
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className={label}>Bestellmodus</label>
                        <select
                          className={input}
                          value={bot.config.restaurant?.order_mode ?? 'both'}
                          onChange={(e) => patchRestaurant('order_mode', e.target.value as RestaurantBotConfig['order_mode'])}
                        >
                          <option value="both">Lieferung &amp; Abholung</option>
                          <option value="delivery">Nur Lieferung</option>
                          <option value="pickup">Nur Abholung</option>
                        </select>
                      </div>
                      <div>
                        <label className={label}>Währung</label>
                        <input
                          className={input}
                          value={bot.config.restaurant?.currency ?? 'EUR'}
                          maxLength={3}
                          onChange={(e) => patchRestaurant('currency', e.target.value.toUpperCase().slice(0, 3) || undefined)}
                        />
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-3">
                      <div>
                        <label className={label}>Mindestbestellwert</label>
                        <input
                          className={input}
                          type="number"
                          min="0"
                          step="0.01"
                          value={bot.config.restaurant?.minimum_order ?? ''}
                          onChange={(e) => patchRestaurant('minimum_order', optionalNumber(e.target.value))}
                          placeholder="z.B. 15"
                        />
                      </div>
                      <div>
                        <label className={label}>Liefergebühr</label>
                        <input
                          className={input}
                          type="number"
                          min="0"
                          step="0.01"
                          value={bot.config.restaurant?.delivery_fee ?? ''}
                          onChange={(e) => patchRestaurant('delivery_fee', optionalNumber(e.target.value))}
                          placeholder="z.B. 2.50"
                        />
                      </div>
                      <div>
                        <label className={label}>Lieferzeit Richtwert</label>
                        <input
                          className={input}
                          type="number"
                          min="1"
                          step="1"
                          value={bot.config.restaurant?.estimated_delivery_minutes ?? ''}
                          onChange={(e) => patchRestaurant('estimated_delivery_minutes', optionalNumber(e.target.value))}
                          placeholder="Minuten"
                        />
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-titanium-800 pt-4">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className={label}>Speisekarte</p>
                          <p className="text-xs text-titanium-500">
                            Diese Einträge sind die serverseitige Preis- und Verfügbarkeitsquelle für den Restaurant-Bot.
                          </p>
                        </div>
                        <Button type="button" variant="secondary" size="sm" onClick={addRestaurantMenuItem}>
                          Menüeintrag hinzufügen
                        </Button>
                      </div>

                      {(bot.config.restaurant?.menu ?? []).length === 0 ? (
                        <div className="border border-titanium-800 px-3 py-3 text-xs text-titanium-500">
                          Noch keine Produkte hinterlegt. Ohne Menü nimmt der Restaurant-Bot keine verbindliche Bestellung an.
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {(bot.config.restaurant?.menu ?? []).map((item) => (
                            <div key={item.id} className="grid gap-2 border border-titanium-800 p-3 sm:grid-cols-[1fr_8rem_auto_auto] sm:items-end">
                              <div>
                                <label className={label}>Produkt</label>
                                <input
                                  className={input}
                                  value={item.name}
                                  onChange={(e) => patchRestaurantMenuItem(item.id, { name: e.target.value })}
                                  placeholder="z.B. Pizza Salami groß"
                                />
                              </div>
                              <div>
                                <label className={label}>Preis</label>
                                <input
                                  className={input}
                                  type="number"
                                  min="0"
                                  step="0.01"
                                  value={item.price}
                                  onChange={(e) => patchRestaurantMenuItem(item.id, { price: optionalNumber(e.target.value) ?? 0 })}
                                />
                              </div>
                              <label className="flex items-center gap-2 pb-2 text-xs text-titanium-300">
                                <input
                                  type="checkbox"
                                  checked={item.available !== false}
                                  onChange={(e) => patchRestaurantMenuItem(item.id, { available: e.target.checked })}
                                />
                                verfügbar
                              </label>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => removeRestaurantMenuItem(item.id)}
                              >
                                Entfernen
                              </Button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="border border-security-500/25 bg-security-500/5 px-3 py-2 text-xs text-titanium-400">
                      Preise, Verfügbarkeit, Liefergebühr und Mindestbestellwert werden bei Restaurant-Bestellungen
                      aus dieser gespeicherten Bot-Konfiguration auf dem Server aufgelöst. Vom Aufrufer mitgesendete
                      Preisfelder werden nicht als Preisautorität akzeptiert.
                    </div>
                  </div>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Persona &amp; Begrüßung" eyebrow="Verhalten" subtitle="Persona fließt als zusätzlicher Kontext in jede Antwort ein." />
              <CardBody className="space-y-4">
                <div>
                  <label className={label} htmlFor="bot-business-context">Persona / Unternehmens-Kontext</label>
                  <div className="sync-actions">
                    {BUSINESS_CONTEXT_SECTIONS.map(section => <button key={section.title} type="button" className="sync-button" disabled={saving} title={section.text} onClick={() => {
                      patch('persona', appendContextSection(bot.persona, section.title));
                      setSavedAt(null);
                    }}>{section.title} ergänzen</button>)}
                  </div>
                  <p className="text-xs">Diese Angaben werden als Gesprächskontext gespeichert. Sie ersetzen keine verbindliche Öffnungszeiten-, Buchungs- oder Eskalationslogik.</p>
                  <textarea id="bot-business-context"
                    className={`${input} min-h-[120px] resize-y font-sans`}
                    value={bot.persona ?? ''}
                    onChange={(e) => { patch('persona', e.target.value || null); setSavedAt(null); }}
                    placeholder="z.B. Du bist der Empfangs-Bot der Zahnarztpraxis Dr. Müller. Öffnungszeiten Mo–Fr 8–18 Uhr. Antworte freundlich und siezen."
                  />
                </div>
                <div>
                  <label className={label} htmlFor="bot-greeting">Begrüßung (erste Nachricht / Voice-Greeting)</label>
                  <input id="bot-greeting" className={input} value={bot.greeting ?? ''} onChange={(e) => patch('greeting', e.target.value || null)} placeholder="Hallo! Wie kann ich Ihnen helfen?" />
                </div>
              </CardBody>
            </Card>

            <Card>
              <CardHeader title="Fähigkeiten" eyebrow="Aktionen" />
              <CardBody className="space-y-3">
                <label className="flex items-center gap-2 text-sm text-titanium-200">
                  <input
                    type="checkbox"
                    checked={!!bot.capabilities?.appointments}
                    onChange={(e) => patch('capabilities', { ...bot.capabilities, appointments: e.target.checked })}
                  />
                  Terminbuchung (appointment-book)
                </label>
                <label className="flex items-center gap-2 text-sm text-titanium-200">
                  <input
                    type="checkbox"
                    checked={!!bot.capabilities?.orders}
                    onChange={(e) => patch('capabilities', { ...bot.capabilities, orders: e.target.checked })}
                  />
                  Bestellannahme (order-intake)
                </label>
              </CardBody>
            </Card>

            {bot.channel === 'voice' && <VoiceSetupPanel key={bot.id} tenantId={activeTenantId} botId={bot.id} />}

            <Card>
              <CardHeader title="Integration" eyebrow="Endpoints" subtitle="Identifiziere den Bot über tenant_id + bot_id." />
              <CardBody className="space-y-3">
                <CodeBlock label="Chat-Endpoint" value={`POST ${FUNCTIONS_BASE}/bot-chat`} />
                <CodeBlock label="tenant_id" value={bot.tenant_id} />
                <CodeBlock label="bot_id" value={bot.id} />
                {bot.channel === 'voice' && (
                  <>
                    <CodeBlock label="Voice-Webhook (Twilio)" value={`${FUNCTIONS_BASE}/bot-voice-webhook`} />
                    <p className="text-xs text-titanium-500">
                      Anrufe werden über die angerufene Rufnummer diesem Bot zugeordnet und per Twilio-Signatur geprüft.
                      Die Rufnummer wird serverseitig freigeschaltet.
                    </p>
                  </>
                )}
                <CodeBlock
                  label="Beispiel-Request"
                  value={`curl -X POST ${FUNCTIONS_BASE}/bot-chat \\\n  -H 'content-type: application/json' \\\n  -d '{"tenant_id":"${bot.tenant_id}","bot_id":"${bot.id}","message":"Hallo"}'`}
                />
              </CardBody>
            </Card>

            <div className="flex justify-end pt-2">
              <Button variant="danger" onClick={handleDelete}><Trash2 className="h-3.5 w-3.5" /> Bot löschen</Button>
            </div>
          </fieldset>
        )}
      </div>
    </div>
  );
}

function CodeBlock({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="mb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-titanium-500">{label}</p>
      <pre className="overflow-x-auto whitespace-pre-wrap break-all border border-titanium-800 bg-obsidian-900 px-3 py-2 font-mono text-[11px] text-titanium-300">{value}</pre>
    </div>
  );
}
