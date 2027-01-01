/**
 * RealSync Dynamics AI — Vendor-Agnostic Multi-Agent KI-Space Frontend
 * Connects Grok Code / Space (prepared adapter), Claude Code, OpenAI / Codex,
 * Gemini / Antigravity, Higgsfield, Grok Voice, Ollama Local & RealSync Governance OS.
 */

export class RealSyncSpaceHub {
  constructor({ store, showToast, voiceStudio = null }) {
    this.store = store;
    this.showToast = showToast;
    this.voiceStudio = voiceStudio;
    this.container = document.getElementById('space-hub-view');

    this.activeTab = 'agents'; // 'twin2027' | 'agents' | 'tasks' | 'code' | 'terminal' | 'connectors' | 'governance'
    this.overview = null;
    this.files = [];
    this.currentFile = null; // { path, content, sha256, lock }
    this.editorActor = 'developer_ui';
    this.twinAnalysisSummary = null;
    this.twinKnowledgeReply = null;
    try {
      this.twinRoadmapOptIns = JSON.parse(localStorage.getItem('rs_twin2027_optins') || '{}');
    } catch (_) {
      this.twinRoadmapOptIns = {};
    }
    this.terminalHistory = [
      'RealSync Governance Terminal bereit. Tippe "help" oder wähle einen Schnellbefehl.'
    ];
  }

  async refresh() {
    try {
      this.overview = await this.store.apiFetch('/api/hub/overview');
      if (this.activeTab === 'code') {
        const fres = await this.store.apiFetch('/api/hub/files');
        this.files = fres.files || [];
      }
      this.render();
    } catch (err) {
      this.showToast(err.message || 'KI-Space konnte nicht geladen werden.');
    }
  }

  setVisible(vis) {
    if (!this.container) return;
    this.container.classList.toggle('open', vis);
    if (vis) {
      this.refresh();
    }
  }

  render() {
    if (!this.container || !this.overview) return;
    const ov = this.overview;
    const pendingApprovals = (ov.approvals || []).filter((a) => a.status === 'pending').length;

    this.container.innerHTML = `
      <div class="space-shell">
        <div class="space-subnav">
          <div class="space-tabs">
            <button class="btn btn-sm" id="btn-hub-back-stage" title="Zurück zur großen Avatar-Vorschau">
              ← Avatar-Bühne
            </button>
            <button class="btn btn-sm ${this.activeTab === 'twin2027' ? 'btn-primary' : ''}" data-hub-tab="twin2027" title="RealSync AI — Dein digitaler Zwilling 2027: Handlungs-Cockpit &amp; Roadmap">
              🧬 Zwilling 2027
            </button>
            <button class="btn btn-sm ${this.activeTab === 'agents' ? 'btn-primary' : ''}" data-hub-tab="agents">
              🤖 Agenten &amp; Routing (${ov.agents.length})
            </button>
            <button class="btn btn-sm ${this.activeTab === 'tasks' ? 'btn-primary' : ''}" data-hub-tab="tasks">
              📋 Aufgaben &amp; Board (${ov.tasks.length})
            </button>
            <button class="btn btn-sm ${this.activeTab === 'code' ? 'btn-primary' : ''}" data-hub-tab="code">
              💻 Code-Editor, Sperren &amp; Live-Vorschau
            </button>
            <button class="btn btn-sm ${this.activeTab === 'terminal' ? 'btn-primary' : ''}" data-hub-tab="terminal">
              ⌨️ Terminal &amp; GitHub
            </button>
            <button class="btn btn-sm ${this.activeTab === 'connectors' ? 'btn-primary' : ''}" data-hub-tab="connectors">
              🔌 Plugins, MCP &amp; Abos
            </button>
            <button class="btn btn-sm ${this.activeTab === 'governance' ? 'btn-primary' : ''}" data-hub-tab="governance">
              🛡️ Governance, Freigaben (${pendingApprovals}) &amp; Kosten
            </button>
          </div>
          <div class="space-cost-pill">
            <span>Externe Kosten: <strong>${ov.usage.total_cost_eur.toFixed(2)} €</strong> / ${ov.usage.monthly_budget_eur.toFixed(2)} €</span>
            <span style="color:var(--success)">• Lokal gespart: <strong>${ov.usage.total_saved_eur.toFixed(2)} €</strong></span>
          </div>
        </div>

        <div id="space-tab-content" class="space-content"></div>
      </div>
    `;

    const backStageBtn = this.container.querySelector('#btn-hub-back-stage');
    if (backStageBtn) {
      backStageBtn.addEventListener('click', () => {
        this.store.mutate((s) => {
          s.appMode = 'avatar';
        }, 'Zurück zur Avatar-Bühne');
      });
    }

    this.container.querySelectorAll('[data-hub-tab]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        this.activeTab = btn.dataset.hubTab;
        if (this.activeTab === 'code') {
          const fres = await this.store.apiFetch('/api/hub/files');
          this.files = fres.files || [];
          if (!this.currentFile && this.files.length > 0) {
            await this.openWorkspaceFile('js/syncAssistant.js');
            return;
          }
        }
        this.render();
      });
    });

    const content = this.container.querySelector('#space-tab-content');
    if (this.activeTab === 'twin2027') this.renderTwin2027Tab(content, ov);
    else if (this.activeTab === 'agents') this.renderAgentsTab(content, ov);
    else if (this.activeTab === 'tasks') this.renderTasksTab(content, ov);
    else if (this.activeTab === 'code') this.renderCodeEditorTab(content, ov);
    else if (this.activeTab === 'terminal') this.renderTerminalAndGitTab(content, ov);
    else if (this.activeTab === 'connectors') this.renderConnectorsTab(content, ov);
    else if (this.activeTab === 'governance') this.renderGovernanceTab(content, ov);
  }

  // -------------------------------------------------------------------------
  // TAB 0: REALSYNC AI — DEIN DIGITALER ZWILLING 2027 (HANDLUNGS-COCKPIT & VISION)
  // -------------------------------------------------------------------------
  renderTwin2027Tab(el, ov) {
    const s = this.store.state;
    const scenesCount = (s.scenes || []).length;
    const mediaCount = (s.mediaLibrary || []).length;
    const verifiedAgents = (ov.agents || []).filter((a) => a.verified).length;
    const roadmapModules = [
      {
        id: 'presence',
        icon: '🌐',
        title: 'Digitale Präsenz',
        status: 'HEUTE AKTIV',
        live: true,
        action: 'open-live',
        btnLabel: '🌐 Live-Avatar öffnen',
        desc: 'Als persönlicher 3D- & Foto-Avatar auf Webseiten (live-avatar.js), Smartphones und Computern auftreten.'
      },
      {
        id: 'agents',
        icon: '🤖',
        title: 'KI-Agenten',
        status: 'HEUTE AKTIV',
        live: true,
        action: 'open-agents',
        btnLabel: '🤖 Agenten koordinieren',
        desc: 'Spezialisierte Agenten (Claude, Codex, Gemini, Ollama & vorbereiteter Grok Space) koordinieren und Aufgaben bearbeiten.'
      },
      {
        id: 'governance',
        icon: '🛡️',
        title: 'Governance OS',
        status: 'HEUTE AKTIV',
        live: true,
        action: 'open-gov',
        btnLabel: '🛡️ Freigaben & Risiken prüfen',
        desc: 'Datenschutz, Berechtigungen, Einwilligungsnachweise, KI-Risiken, Kostenlimits und ausgeführte Aktionen kontrollieren.'
      },
      {
        id: 'business',
        icon: '💼',
        title: 'Business-Assistent',
        status: 'COMING SOON · 2027',
        live: false,
        optin: 'business',
        desc: 'Kundenkommunikation, CRM, Kalender, E-Mails und Marketing mit kontrollierter Freigabe verbinden.'
      },
      {
        id: 'memory',
        icon: '🧠',
        title: 'Persönliches Gedächtnis',
        status: 'COMING SOON · 2027',
        live: false,
        optin: 'memory',
        desc: 'Explizit freigegebene Informationen, Gewohnheiten und Präferenzen mandantengetrennt berücksichtigen.'
      },
      {
        id: 'wearables',
        icon: '⌚',
        title: 'Smartwatch & Wearables',
        status: 'COMING SOON · 2027',
        live: false,
        optin: 'wearables',
        desc: 'Aktivität, Schlaf, Stressindikatoren und Vitaldaten auswerten — nur mit ausdrücklicher Einwilligung (DSGVO Art. 9) & Datensparsamkeit.'
      },
      {
        id: 'smarthome',
        icon: '🏠',
        title: 'Smart Home',
        status: 'COMING SOON · 2027',
        live: false,
        optin: 'smarthome',
        desc: 'Vernetzte Geräte per natürlicher Sprache und autorisierten Routinen steuern.'
      }
    ];

    el.innerHTML = `
      <div style="display:flex;flex-direction:column;gap:14px">
        <div class="section-box" style="background:linear-gradient(135deg,rgba(30,90,255,0.16),rgba(0,184,212,0.09));border-color:rgba(0,184,212,0.35)">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
            <div>
              <div style="font-size:11px;font-weight:700;letter-spacing:0.14em;color:#00d2eb;text-transform:uppercase">
                REALSYNC DYNAMICS AI · NEXT LEVEL 2027
              </div>
              <h3 style="margin:6px 0 4px;font-size:19px;font-weight:700">
                Dein digitaler Zwilling — Mehr als nur sprechen. Jetzt handeln.
              </h3>
              <p class="hint-text" style="margin:0;max-width:780px;font-size:12.5px">
                Nicht einfach ein Avatar, sondern eine digitale Erweiterung des Menschen: ein persönlicher KI-Assistent mit eigener visueller Identität, menschlicher Stimme, kuratiertem Wissen und kontrollierter Handlungsfähigkeit unter dem RealSync Governance OS.
              </p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <span style="padding:5px 10px;border-radius:999px;font-size:11px;font-weight:600;background:rgba(20,204,142,0.16);color:#14cc8e;border:1px solid rgba(20,204,142,0.4)">
                ✓ Studio V2.0 &amp; Live-Avatar aktiv (${verifiedAgents} Agenten bereit)
              </span>
              <span style="padding:5px 10px;border-radius:999px;font-size:11px;font-weight:600;background:rgba(0,184,212,0.15);color:#7be9ff;border:1px solid rgba(0,184,212,0.35)">
                COMING SOON · 2027 Ökosystem
              </span>
            </div>
          </div>
        </div>

        <div class="section-box">
          <div class="section-title">
            <span>Was dein digitaler Zwilling kann — 6 Handlungsfelder (heute im Studio ausführbar)</span>
            <span class="hint-text">Er spricht · Er versteht · Er plant · Er handelt</span>
          </div>
          <div class="grid-3" style="gap:10px">
            <div class="space-agent-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:8px">
              <div>
                <strong>📅 Planen und organisieren</strong>
                <p class="hint-text" style="margin:4px 0 0">Termine koordinieren, Projekte verwalten, Aufgaben priorisieren und Arbeitsabläufe im Team-Board organisieren.</p>
              </div>
              <button class="btn btn-sm btn-primary" data-twin-action="plan">+ Aufgabe im Board anlegen</button>
            </div>

            <div class="space-agent-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:8px">
              <div>
                <strong>🎙️ Kommunizieren und interagieren</strong>
                <p class="hint-text" style="margin:4px 0 0">Natürliche Gespräche mit menschlicher deutscher Stimme führen, Kunden betreuen und in Echtzeit reagieren.</p>
              </div>
              <button class="btn btn-sm btn-primary" data-twin-action="communicate">🔊 Zwilling live sprechen lassen</button>
            </div>

            <div class="space-agent-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:8px">
              <div>
                <strong>🎬 Kreative Inhalte erstellen</strong>
                <p class="hint-text" style="margin:4px 0 0">Texte, Bilder, Videos, Webseiten, Marketingkampagnen und Social-Media-Szenen direkt im Projekt generieren.</p>
              </div>
              <button class="btn btn-sm btn-primary" data-twin-action="create">+ Kampagnen-Szene ergänzen</button>
            </div>

            <div class="space-agent-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:8px">
              <div>
                <strong>📊 Daten analysieren</strong>
                <p class="hint-text" style="margin:4px 0 0">Projekt-, Medien- und Kostendaten auswerten, Zusammenhänge erkennen und fundierte Entscheidungen vorbereiten.</p>
              </div>
              <button class="btn btn-sm" data-twin-action="analyze">📊 Live-Projektdaten auswerten</button>
            </div>

            <div class="space-agent-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:8px">
              <div>
                <strong>📚 Recherchieren und Wissen aufbauen</strong>
                <p class="hint-text" style="margin:4px 0 0">Informationen ausschließlich aus freigegebenen Unternehmensquellen recherchieren und kontextbezogen bereitstellen.</p>
              </div>
              <button class="btn btn-sm" data-twin-action="research">🔍 Freigegebenes Wissen abrufen</button>
            </div>

            <div class="space-agent-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:8px">
              <div>
                <strong>⚡ Automatisieren und handeln</strong>
                <p class="hint-text" style="margin:4px 0 0">Wiederkehrende Aufgaben übernehmen und autorisierte Geschäftsprozesse über das Governance OS ausführen.</p>
              </div>
              <button class="btn btn-sm" data-twin-action="automate">🛡️ Autorisierten Workflow starten</button>
            </div>
          </div>

          ${
            this.twinAnalysisSummary
              ? `<div class="list-item-row" style="margin-top:10px;background:rgba(30,90,255,0.12);border-color:rgba(30,90,255,0.4)">
                  <span>📊 <strong>Live-Auswertung:</strong> ${this.twinAnalysisSummary}</span>
                </div>`
              : ''
          }
          ${
            this.twinKnowledgeReply
              ? `<div class="list-item-row" style="margin-top:8px;background:rgba(20,204,142,0.11);border-color:rgba(20,204,142,0.38)">
                  <span>📚 <strong>Kuratiertes Wissen:</strong> ${this.twinKnowledgeReply}</span>
                </div>`
              : ''
          }
        </div>

        <div class="section-box">
          <div class="section-title">
            <span>Die Zukunft geht noch weiter — Persönliche 3D-Zwillings-Umgebung &amp; Roadmap 2027</span>
            <span class="hint-text">Aktive Module (${scenesCount} Szenen · ${mediaCount} Medien) &amp; Vormerkung 2027</span>
          </div>
          <div class="grid-3" style="gap:10px">
            ${roadmapModules
              .map((m) => {
                const isReserved = !!this.twinRoadmapOptIns[m.optin];
                const badgeStyle = m.live
                  ? 'background:rgba(20,204,142,0.16);color:#14cc8e;border:1px solid rgba(20,204,142,0.4)'
                  : 'background:rgba(255,193,7,0.14);color:#ffd257;border:1px solid rgba(255,193,7,0.35)';
                return `
                  <div class="space-agent-card" style="display:flex;flex-direction:column;justify-content:space-between;gap:8px">
                    <div>
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;margin-bottom:4px">
                        <strong>${m.icon} ${m.title}</strong>
                        <span style="padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;${badgeStyle}">${m.status}</span>
                      </div>
                      <p class="hint-text" style="margin:0">${m.desc}</p>
                    </div>
                    ${
                      m.live
                        ? `<button class="btn btn-sm" data-twin-action="${m.action}">${m.btnLabel}</button>`
                        : `<button class="btn btn-sm ${isReserved ? 'btn-primary' : ''}" data-twin-optin="${m.optin}">
                            ${isReserved ? '✓ Für 2027 vorgemerkt (Opt-in aktiv)' : '🔔 Für 2027 vormerken (Opt-in)'}
                          </button>`
                    }
                  </div>
                `;
              })
              .join('')}
          </div>

          <div style="margin-top:12px;padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.1);font-size:11.5px;color:var(--text-muted);line-height:1.5">
            <strong>🔒 Datenschutz- &amp; Produkttransparenz (Governance OS):</strong>
            Gerade bei persönlichen Daten und künftigen Gesundheits-/Wearable-Daten sind ausdrückliche Einwilligung, Datensparsamkeit und mandantengetrennte Verarbeitung entscheidend.
            Die mit <em>„COMING SOON · 2027“</em> gekennzeichneten Erweiterungen stellen die Zukunftsvision von RealSync Dynamics AI dar und sind nicht als Bestätigung bereits verfügbarer Produktfunktionen zu verstehen.
          </div>
        </div>
      </div>
    `;

    el.querySelectorAll('[data-twin-optin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.twinOptin;
        this.twinRoadmapOptIns[key] = !this.twinRoadmapOptIns[key];
        try {
          localStorage.setItem('rs_twin2027_optins', JSON.stringify(this.twinRoadmapOptIns));
        } catch (_) {}
        this.showToast(
          this.twinRoadmapOptIns[key]
            ? `2027-Modul „${key}“ unverbindlich mit Opt-in-Schutz vorgemerkt.`
            : `Vormerkung für „${key}“ widerrufen.`
        );
        this.render();
      });
    });

    el.querySelectorAll('[data-twin-action]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const act = btn.dataset.twinAction;
        if (act === 'plan') {
          await this.store.apiFetch('/api/hub/tasks', {
            method: 'POST',
            body: JSON.stringify({
              title: 'Digitaler Zwilling: Kunden-Begrüßung & Termin-Workflow abstimmen',
              assigned_agent: 'realsync_governance',
              priority: 'P1'
            })
          });
          this.showToast('Aufgabe im Team- & Projekt-Board angelegt.');
          this.activeTab = 'tasks';
          await this.refresh();
        } else if (act === 'communicate') {
          const line =
            'Hallo! Ich bin dein digitaler Zwilling von RealSync Dynamics AI. Ich spreche, verstehe, plane und unterstütze dich kontrolliert im Alltag.';
          this.store.mutate((st) => {
            st.appMode = 'live';
          }, 'Digitaler Zwilling: Live-Gespräch');
          if (this.voiceStudio && typeof this.voiceStudio.speakScript === 'function') {
            await this.voiceStudio.speakScript(line);
          } else {
            this.showToast(line);
          }
        } else if (act === 'create') {
          this.store.addScene({
            title: 'Zwilling 2027 — Kampagne',
            script:
              'Dein digitaler Zwilling von RealSync Dynamics AI: Er spricht, er versteht, er plant und er handelt — sicher gesteuert über unser Governance OS.',
            durationSec: 11
          });
          this.store.mutate((st) => {
            st.appMode = 'video';
          }, 'Kampagnen-Szene ergänzt');
          this.showToast('Neue Kampagnen-Szene „Zwilling 2027“ zur Zeitleiste hinzugefügt.');
        } else if (act === 'analyze') {
          const st = this.store.state;
          const totalDur = (st.scenes || []).reduce((acc, x) => acc + (Number(x.durationSec) || 8), 0);
          this.twinAnalysisSummary = `${(st.scenes || []).length} Szenen (${totalDur} Sek. Gesamtlaufzeit), ${
            (ov.tasks || []).length
          } Board-Aufgaben, ${ov.usage.total_cost_eur.toFixed(2)} € externe API-Kosten bei ${ov.usage.total_saved_eur.toFixed(
            2
          )} € lokaler Einsparung.`;
          this.showToast('Projektdaten & Kosten-Telemetrie ausgewertet.');
          this.render();
        } else if (act === 'research') {
          const res = await this.store.apiFetch('/api/grok/voice/ask', {
            method: 'POST',
            body: JSON.stringify({ question: 'Was bietet die RealSync Plattform und das Governance OS?' })
          });
          this.twinKnowledgeReply = res.text || res.answer || 'Freigegebene Wissensbasis abgefragt.';
          this.showToast('Freigegebene Wissensbasis erfolgreich abgefragt.');
          this.render();
        } else if (act === 'automate') {
          await this.store.apiFetch('/api/hub/approvals', {
            method: 'POST',
            body: JSON.stringify({
              action_type: 'digital_twin_workflow',
              requested_by: 'realsync_governance',
              title: 'Digitaler Zwilling: Automatische Termin- & Rückruf-Vorbereitung aktivieren',
              estimated_cost_eur: 0.0
            })
          });
          this.showToast('Autorisierter Workflow-Antrag im Governance OS eingereicht.');
          this.activeTab = 'governance';
          await this.refresh();
        } else if (act === 'open-live') {
          this.store.mutate((st) => {
            st.appMode = 'live';
          }, 'Digitale Präsenz: Live-Avatar');
        } else if (act === 'open-agents') {
          this.activeTab = 'agents';
          this.render();
        } else if (act === 'open-gov') {
          this.activeTab = 'governance';
          this.render();
        }
      });
    });
  }

  // -------------------------------------------------------------------------
  // TAB 1: ZENTRALE AGENTENVERWALTUNG & ANBIETERUNABHÄNGIGES ROUTING
  // -------------------------------------------------------------------------
  renderAgentsTab(el, ov) {
    const agentOptionsHtml = ov.agents
      .map((a) => `<option value="${a.id}">${a.name}</option>`)
      .join('');

    el.innerHTML = `
      <div class="space-grid-2">
        <div class="section-box">
          <div class="section-title">
            <span>Zentrale KI-Systeme &amp; Verifizierter Verbindungsstatus</span>
            <button id="btn-hub-reprobe" class="btn btn-sm">↻ Status prüfen</button>
          </div>
          <p class="hint-text">
            Bestehende lokale Werkzeuge &amp; Abonnements werden bevorzugt. <strong>Grok Code / Space</strong> ist als austauschbarer Provider vorbereitet und wird erst nach echter Schnittstellen-Verifizierung als aktiv markiert.
          </p>
          <div class="space-agents-list">
            ${ov.agents
              .map((a) => {
                const badgeCol = a.verified
                  ? 'background:rgba(20,204,142,0.16);color:#14cc8e;border:1px solid rgba(20,204,142,0.4)'
                  : 'background:rgba(245,158,11,0.13);color:#fbbf24;border:1px solid rgba(245,158,11,0.35)';
                return `
                  <div class="space-agent-card">
                    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                      <strong>${a.name} <small style="color:var(--text-muted)">(${a.vendor})</small></strong>
                      <span style="font-size:10.5px;padding:2px 8px;border-radius:999px;${badgeCol}">
                        ${a.verified ? '✓ Verifiziert' : 'Vorbereitet'}
                      </span>
                    </div>
                    <div class="hint-text"><strong>Aufgabe:</strong> ${a.role}</div>
                    <div class="hint-text"><strong>Status:</strong> ${a.status_label} • <em>${a.auth_mode}</em></div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:14px">
          <div class="section-box">
            <div class="section-title">Anbieterunabhängiges Aufgaben-Routing (Primär &amp; Fallback)</div>
            <p class="hint-text">Weise jeder Disziplin den gewünschten Haupt-Agenten sowie einen ausfallsicheren / kostenfreien Fallback zu:</p>
            <div id="routing-rows" style="display:flex;flex-direction:column;gap:9px">
              ${ov.routing
                .map(
                  (r) => `
                <div class="list-item-row" style="flex-direction:column;align-items:stretch;gap:6px">
                  <strong>${r.label}</strong>
                  <div class="grid-2">
                    <label class="field-row">
                      <span class="hint-text">Primärer Anbieter</span>
                      <select class="select-input" data-route-prim="${r.task_type}">
                        ${ov.agents
                          .map((a) => `<option value="${a.id}" ${a.id === r.primary_agent ? 'selected' : ''}>${a.name}</option>`)
                          .join('')}
                      </select>
                    </label>
                    <label class="field-row">
                      <span class="hint-text">Fallback / Kostenschutz</span>
                      <select class="select-input" data-route-fall="${r.task_type}">
                        ${ov.agents
                          .map((a) => `<option value="${a.id}" ${a.id === r.fallback_agent ? 'selected' : ''}>${a.name}</option>`)
                          .join('')}
                      </select>
                    </label>
                  </div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>

          <div class="section-box">
            <div class="section-title">Adapter-Testkonsole (Echte Antworten, keine Simulation)</div>
            <div class="grid-2">
              <select id="sel-dispatch-agent" class="select-input">${agentOptionsHtml}</select>
              <button id="btn-dispatch-test" class="btn btn-primary btn-sm">Anfrage über Adapter testen</button>
            </div>
            <input id="inp-dispatch-prompt" class="text-input" value="Erstelle einen kurzen Begrüßungssatz für unsere Webseite." />
            <pre id="dispatch-output" class="space-pre">Wähle einen Provider und klicke auf „Anfrage über Adapter testen“.</pre>
          </div>
        </div>
      </div>
    `;

    el.querySelector('#btn-hub-reprobe').addEventListener('click', () => this.refresh());

    el.querySelectorAll('[data-route-prim]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const tt = sel.dataset.routePrim;
        const fallSel = el.querySelector(`[data-route-fall="${tt}"]`);
        await this.store.apiFetch('/api/hub/routing', {
          method: 'POST',
          body: JSON.stringify({
            task_type: tt,
            primary_agent: sel.value,
            fallback_agent: fallSel ? fallSel.value : 'ollama_local'
          })
        });
        this.showToast('Routing-Regel gespeichert.');
      });
    });

    el.querySelectorAll('[data-route-fall]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const tt = sel.dataset.routeFall;
        const primSel = el.querySelector(`[data-route-prim="${tt}"]`);
        await this.store.apiFetch('/api/hub/routing', {
          method: 'POST',
          body: JSON.stringify({
            task_type: tt,
            primary_agent: primSel ? primSel.value : 'grok_code_space',
            fallback_agent: sel.value
          })
        });
        this.showToast('Fallback-Anbieter gespeichert.');
      });
    });

    el.querySelector('#btn-dispatch-test').addEventListener('click', async () => {
      const agId = el.querySelector('#sel-dispatch-agent').value;
      const pr = el.querySelector('#inp-dispatch-prompt').value;
      const outEl = el.querySelector('#dispatch-output');
      outEl.textContent = 'Prüfe Provider-Schnittstelle…';
      const resp = await fetch('/api/hub/dispatch', {
        method: 'POST',
        headers: this.store.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ agent_id: agId, prompt: pr })
      });
      const data = await resp.json();
      if (resp.ok) {
        outEl.textContent = `[${data.agent_id} • ${data.model} • Kosten: 0,00 € • Gespart: ${data.saved_eur} €]\n${data.response}`;
      } else {
        outEl.textContent = `[Ehrlicher Schnittstellen-Status]\n${data.message || data.error}`;
      }
    });
  }

  // -------------------------------------------------------------------------
  // TAB 2: GEMEINSAME PROJEKT- UND AUFGABENVERWALTUNG
  // -------------------------------------------------------------------------
  renderTasksTab(el, ov) {
    const agentOpts = ov.agents.map((a) => `<option value="${a.id}">${a.name}</option>`).join('');
    const cols = [
      { key: 'open', label: '📌 Offen' },
      { key: 'in_progress', label: '⚙️ In Arbeit' },
      { key: 'awaiting_approval', label: '🛡️ Wartet auf Freigabe' },
      { key: 'done', label: '✅ Erledigt' }
    ];

    el.innerHTML = `
      <div class="section-box" style="margin-bottom:14px">
        <div class="section-title">Neue Entwicklungs- oder Medienaufgabe anlegen</div>
        <div class="space-task-form">
          <input id="inp-new-task-title" class="text-input" placeholder="Aufgabentitel (z.B. Grok Space Bugfix für Export-Modul)…" />
          <select id="sel-new-task-agent" class="select-input">${agentOpts}</select>
          <select id="sel-new-task-prio" class="select-input">
            <option value="P0">Priorität P0 (Sofort)</option>
            <option value="P1" selected>Priorität P1 (Hoch)</option>
            <option value="P2">Priorität P2 (Normal)</option>
          </select>
          <input id="inp-new-task-file" class="text-input" placeholder="Zieldatei (optional, z.B. js/app.js)" />
          <button id="btn-create-hub-task" class="btn btn-primary btn-sm">+ Aufgabe anlegen</button>
        </div>
      </div>

      <div class="space-kanban">
        ${cols
          .map((col) => {
            const items = ov.tasks.filter((t) => t.status === col.key);
            return `
              <div class="section-box">
                <div class="section-title"><span>${col.label}</span><span>${items.length}</span></div>
                <div style="display:flex;flex-direction:column;gap:8px">
                  ${
                    items.length === 0
                      ? '<span class="hint-text">Keine Aufgaben</span>'
                      : items
                          .map((t) => {
                            const agName = (ov.agents.find((a) => a.id === t.assigned_agent) || {}).name || t.assigned_agent;
                            return `
                              <div class="space-agent-card">
                                <div style="display:flex;justify-content:space-between;gap:6px">
                                  <strong>[${t.priority}] ${t.title}</strong>
                                  <button class="btn btn-sm btn-danger" data-del-task="${t.id}" style="padding:1px 6px">✕</button>
                                </div>
                                <div class="hint-text">Agent: <strong>${agName}</strong> ${t.target_file ? `• <code>${t.target_file}</code>` : ''}</div>
                                <select class="select-input" data-task-status="${t.id}" style="padding:4px 7px;font-size:11.5px">
                                  ${cols
                                    .map((c) => `<option value="${c.key}" ${c.key === t.status ? 'selected' : ''}>${c.label}</option>`)
                                    .join('')}
                                </select>
                              </div>
                            `;
                          })
                          .join('')
                  }
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

    el.querySelector('#btn-create-hub-task').addEventListener('click', async () => {
      const title = el.querySelector('#inp-new-task-title').value.trim();
      if (!title) {
        this.showToast('Bitte gib einen Aufgabentitel ein.');
        return;
      }
      await this.store.apiFetch('/api/hub/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title,
          assigned_agent: el.querySelector('#sel-new-task-agent').value,
          priority: el.querySelector('#sel-new-task-prio').value,
          target_file: el.querySelector('#inp-new-task-file').value.trim(),
          status: 'open'
        })
      });
      this.showToast('Aufgabe angelegt.');
      this.refresh();
    });

    el.querySelectorAll('[data-task-status]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const task = ov.tasks.find((t) => t.id === sel.dataset.taskStatus);
        if (!task) return;
        await this.store.apiFetch('/api/hub/tasks', {
          method: 'POST',
          body: JSON.stringify({ ...task, status: sel.value })
        });
        if (sel.value === 'awaiting_approval') {
          await this.store.apiFetch('/api/hub/approvals', {
            method: 'POST',
            body: JSON.stringify({
              action_type: 'task_signoff',
              requested_by: task.assigned_agent,
              title: `Aufgaben-Freigabe: ${task.title}`
            })
          });
        }
        this.refresh();
      });
    });

    el.querySelectorAll('[data-del-task]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await this.store.apiFetch(`/api/hub/tasks?id=${encodeURIComponent(btn.dataset.delTask)}`, {
          method: 'DELETE'
        });
        this.refresh();
      });
    });
  }

  // -------------------------------------------------------------------------
  // TAB 3: CODE-EDITOR, KONFLIKTSCHUTZ (DATEISPERREN + SHA-256) & LIVE-VORSCHAU
  // -------------------------------------------------------------------------
  async openWorkspaceFile(relPath) {
    try {
      const data = await this.store.apiFetch(`/api/hub/file?path=${encodeURIComponent(relPath)}`);
      this.currentFile = data;
      const fres = await this.store.apiFetch('/api/hub/files');
      this.files = fres.files || [];
      this.render();
    } catch (err) {
      this.showToast(err.message);
    }
  }

  renderCodeEditorTab(el, ov) {
    const cf = this.currentFile;
    const actorOpts = [
      { id: 'developer_ui', name: '👤 Entwickler (UI)' },
      ...ov.agents.map((a) => ({ id: a.id, name: `🤖 ${a.name}` }))
    ];

    el.innerHTML = `
      <div class="space-code-layout">
        <!-- Dateibaum mit Sperr-Anzeige -->
        <div class="section-box" style="overflow-y:auto">
          <div class="section-title">Projektdateien (${this.files.length})</div>
          <div style="display:flex;flex-direction:column;gap:4px">
            ${this.files
              .map((f) => {
                const isCur = cf && cf.path === f.path;
                const lockIcon = f.lock ? `🔒 ${f.lock.owner_agent}` : '🔓';
                return `
                  <button class="choice-card ${isCur ? 'active' : ''}" data-open-file="${f.path}" style="justify-content:space-between;padding:6px 8px">
                    <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${f.path}</span>
                    <small style="color:var(--text-muted)">${lockIcon}</small>
                  </button>
                `;
              })
              .join('')}
          </div>
        </div>

        <!-- Code-Editor mit SHA-256 Konfliktschutz & Agenten-Lock -->
        <div class="section-box" style="display:flex;flex-direction:column">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px">
            <div>
              <strong>${cf ? cf.path : 'Keine Datei gewählt'}</strong>
              <span class="hint-text">${cf ? `• SHA-256: ${cf.sha256.slice(0, 12)}…` : ''}</span>
              ${
                cf && cf.lock
                  ? `<span style="margin-left:8px;color:#fbbf24;font-size:11.5px">🔒 Gesperrt durch <strong>${cf.lock.owner_agent}</strong></span>`
                  : ''
              }
            </div>
            <div style="display:flex;gap:6px;align-items:center">
              <select id="sel-editor-actor" class="select-input" style="width:auto;padding:4px 8px;font-size:11.5px" title="Aktiver Bearbeiter / Agent">
                ${actorOpts
                  .map((a) => `<option value="${a.id}" ${a.id === this.editorActor ? 'selected' : ''}>${a.name}</option>`)
                  .join('')}
              </select>
              <button id="btn-toggle-file-lock" class="btn btn-sm">${cf && cf.lock ? '🔓 Entsperren' : '🔒 Datei sperren'}</button>
              <button id="btn-save-code-file" class="btn btn-primary btn-sm">💾 Speichern (Konfliktschutz)</button>
            </div>
          </div>
          <textarea id="code-editor-textarea" class="space-code-textarea" spellcheck="false">${
            cf ? cf.content.replace(/&/g, '&amp;').replace(/</g, '&lt;') : ''
          }</textarea>
        </div>

        <!-- Live-Vorschau direkt neben dem Code-Editor -->
        <div class="section-box" style="display:flex;flex-direction:column">
          <div class="section-title">
            <span>Live-Vorschau</span>
            <button id="btn-reload-preview" class="btn btn-sm">↻ Neu laden</button>
          </div>
          <iframe id="space-live-preview" src="/?preview=1" style="flex:1;width:100%;border:1px solid var(--border);border-radius:8px;background:#070b14"></iframe>
        </div>
      </div>
    `;

    el.querySelectorAll('[data-open-file]').forEach((b) => {
      b.addEventListener('click', () => this.openWorkspaceFile(b.dataset.openFile));
    });

    el.querySelector('#sel-editor-actor').addEventListener('change', (e) => {
      this.editorActor = e.target.value;
    });

    el.querySelector('#btn-toggle-file-lock').addEventListener('click', async () => {
      if (!this.currentFile) return;
      try {
        if (this.currentFile.lock) {
          await this.store.apiFetch(
            `/api/hub/locks?path=${encodeURIComponent(this.currentFile.path)}&owner_agent=${encodeURIComponent(this.editorActor)}`,
            { method: 'DELETE' }
          );
          this.showToast(`Sperre für ${this.currentFile.path} aufgehoben.`);
        } else {
          await this.store.apiFetch('/api/hub/locks', {
            method: 'POST',
            body: JSON.stringify({
              path: this.currentFile.path,
              owner_agent: this.editorActor,
              reason: 'Code-Editor Bearbeitung'
            })
          });
          this.showToast(`Datei ${this.currentFile.path} für ${this.editorActor} gesperrt.`);
        }
        await this.openWorkspaceFile(this.currentFile.path);
      } catch (err) {
        this.showToast(err.message);
      }
    });

    el.querySelector('#btn-save-code-file').addEventListener('click', async () => {
      if (!this.currentFile) return;
      const content = el.querySelector('#code-editor-textarea').value;
      try {
        const res = await this.store.apiFetch('/api/hub/file', {
          method: 'PUT',
          body: JSON.stringify({
            path: this.currentFile.path,
            content,
            base_sha256: this.currentFile.sha256,
            agent_id: this.editorActor
          })
        });
        this.currentFile.sha256 = res.sha256;
        this.currentFile.content = content;
        this.showToast(`Gespeichert (${res.path}) — neuer SHA-256: ${res.sha256.slice(0, 10)}…`);
        const iframe = el.querySelector('#space-live-preview');
        if (iframe) iframe.contentWindow.location.reload();
        this.render();
      } catch (err) {
        this.showToast(err.message, 5200);
      }
    });

    el.querySelector('#btn-reload-preview').addEventListener('click', () => {
      const iframe = el.querySelector('#space-live-preview');
      if (iframe) iframe.contentWindow.location.reload();
    });
  }

  // -------------------------------------------------------------------------
  // TAB 4: INTEGRIERTES TERMINAL & GITHUB-ANBINDUNG
  // -------------------------------------------------------------------------
  renderTerminalAndGitTab(el, ov) {
    const g = ov.git || {};
    el.innerHTML = `
      <div class="space-grid-2">
        <div class="section-box">
          <div class="section-title">
            <span>Git &amp; GitHub-Anbindung</span>
            <button id="btn-refresh-git" class="btn btn-sm">↻ Aktualisieren</button>
          </div>
          <div class="space-agent-card">
            <div><strong>Git installiert:</strong> ${g.git_installed ? '🟢 Ja' : '🔴 Nein'} • <strong>GitHub CLI (gh):</strong> ${
      g.gh_installed ? (g.gh_authenticated ? '🟢 Angemeldet' : '🟡 Installiert (nicht angemeldet)') : 'Nicht installiert'
    }</div>
            <div><strong>Status:</strong> ${g.message || ''}</div>
            ${g.is_repo ? `<div><strong>Aktiver Branch:</strong> <code>${g.branch}</code></div>` : ''}
            ${g.remotes ? `<pre class="space-pre">${g.remotes}</pre>` : ''}
          </div>
          ${
            !g.is_repo && g.git_installed
              ? `<button id="btn-git-init" class="btn btn-primary btn-sm">Git-Repository im Arbeitsbereich initialisieren</button>`
              : ''
          }
          <div class="section-title">Geänderte Dateien (${(g.status_lines || []).length})</div>
          <pre class="space-pre">${(g.status_lines || []).join('\n') || 'Keine ungespeicherten Git-Änderungen oder Repository noch nicht initialisiert.'}</pre>
          <button id="btn-req-git-push" class="btn btn-sm">🛡️ GitHub-Push über Governance OS zur Freigabe einreichen</button>
        </div>

        <div class="section-box" style="display:flex;flex-direction:column">
          <div class="section-title">Integriertes Workspace-Terminal (Governance-geschützt)</div>
          <div style="display:flex;flex-wrap:wrap;gap:5px">
            ${['help', 'files', 'check-syntax', 'git status', 'ollama list', 'gh auth status', 'python --version', 'node --version']
              .map((cmd) => `<button class="btn btn-sm" data-term-quick="${cmd}"><code>${cmd}</code></button>`)
              .join('')}
          </div>
          <pre id="space-terminal-log" class="space-terminal-box">${this.terminalHistory.join('\n\n')}</pre>
          <div style="display:flex;gap:6px">
            <input id="inp-terminal-cmd" class="text-input" placeholder="Befehl eingeben (z.B. check-syntax oder git status)…" />
            <button id="btn-run-terminal" class="btn btn-primary btn-sm">Ausführen</button>
          </div>
        </div>
      </div>
    `;

    el.querySelector('#btn-refresh-git').addEventListener('click', () => this.refresh());
    const initBtn = el.querySelector('#btn-git-init');
    if (initBtn) {
      initBtn.addEventListener('click', async () => {
        await this.store.apiFetch('/api/hub/git/init', { method: 'POST', body: '{}' });
        this.showToast('Lokales Git-Repository initialisiert.');
        this.refresh();
      });
    }

    el.querySelector('#btn-req-git-push').addEventListener('click', async () => {
      await this.store.apiFetch('/api/hub/approvals', {
        method: 'POST',
        body: JSON.stringify({
          action_type: 'github_push',
          requested_by: 'developer_ui',
          title: 'GitHub Repository Sync & Push freigeben',
          estimated_cost_eur: 0
        })
      });
      this.showToast('GitHub-Push zur Freigabe ins Governance OS eingestellt.');
      this.activeTab = 'governance';
      this.refresh();
    });

    const execCmd = async (cmd) => {
      if (!cmd.trim()) return;
      this.terminalHistory.push(`$ ${cmd}`);
      const resp = await fetch('/api/hub/terminal', {
        method: 'POST',
        headers: this.store.getAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ command: cmd })
      });
      const data = await resp.json();
      this.terminalHistory.push(data.output || data.error || '');
      if (this.terminalHistory.length > 24) this.terminalHistory = this.terminalHistory.slice(-24);
      this.render();
    };

    el.querySelectorAll('[data-term-quick]').forEach((b) => {
      b.addEventListener('click', () => execCmd(b.dataset.termQuick));
    });
    el.querySelector('#btn-run-terminal').addEventListener('click', () =>
      execCmd(el.querySelector('#inp-terminal-cmd').value)
    );
    el.querySelector('#inp-terminal-cmd').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') execCmd(e.target.value);
    });
  }

  // -------------------------------------------------------------------------
  // TAB 5: PLUGINS, CONNECTOREN, MCP & ABO-VORRANG
  // -------------------------------------------------------------------------
  renderConnectorsTab(el, ov) {
    el.innerHTML = `
      <div class="section-box">
        <div class="section-title">Plugins, MCP-Server, Lokale Abos &amp; Externe API-Connectoren</div>
        <p class="hint-text">
          Kostenoptimierte Rangfolge: <strong>1. Lokale Engines &amp; Ollama (0,00 €)</strong> → <strong>2. Bestehende CLI-Abonnements (Claude / GitHub / Antigravity)</strong> → <strong>3. Nutzungsbasierte APIs nur bei Bedarf &amp; Freigabe</strong>. Es werden niemals API-Schlüssel ins Frontend übertragen.
        </p>
        <div class="space-grid-2">
          ${ov.connectors
            .map(
              (c) => `
            <div class="space-agent-card">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <strong>${c.name}</strong>
                <label style="display:flex;align-items:center;gap:6px;font-size:12px">
                  <span>${c.enabled ? 'Aktiviert' : 'Inaktiv'}</span>
                  <input type="checkbox" data-conn-toggle="${c.id}" ${c.enabled ? 'checked' : ''} />
                </label>
              </div>
              <div class="hint-text"><strong>Typ:</strong> ${c.kind} • <strong>Abrechnung:</strong> ${c.billing_mode}</div>
              <div class="hint-text">${c.notes}</div>
              <div class="hint-text">Endpunkt / Befehl: <code>${c.endpoint_or_cmd}</code></div>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `;

    el.querySelectorAll('[data-conn-toggle]').forEach((chk) => {
      chk.addEventListener('change', async () => {
        await this.store.apiFetch('/api/hub/connectors', {
          method: 'PATCH',
          body: JSON.stringify({ id: chk.dataset.connToggle, enabled: chk.checked })
        });
        this.showToast('Connector-Einstellung gespeichert.');
        this.refresh();
      });
    });
  }

  // -------------------------------------------------------------------------
  // TAB 6: GOVERNANCE OS FREIGABEN, TOKEN- & KOSTENÜBERWACHUNG
  // -------------------------------------------------------------------------
  renderGovernanceTab(el, ov) {
    el.innerHTML = `
      <div class="space-grid-2">
        <div class="section-box">
          <div class="section-title">
            <span>Gemeinsame Freigabeprozesse (Human-in-the-Loop)</span>
            <button id="btn-test-approval-req" class="btn btn-sm">+ Test-Freigabe anlegen</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px">
            ${
              ov.approvals.length === 0
                ? '<span class="hint-text">Keine Freigabeanträge vorhanden.</span>'
                : ov.approvals
                    .map(
                      (ap) => `
                  <div class="space-agent-card">
                    <div style="display:flex;justify-content:space-between;gap:8px">
                      <strong>${ap.title}</strong>
                      <span class="hint-text">${ap.status.toUpperCase()}</span>
                    </div>
                    <div class="hint-text">Angefordert von: <strong>${ap.requested_by}</strong> • Geschätzte Kosten: ${ap.estimated_cost_eur.toFixed(2)} €</div>
                    ${
                      ap.status === 'pending'
                        ? `<div class="grid-2">
                            <button class="btn btn-sm btn-primary" data-decide-apr="${ap.id}" data-decision="approved">✓ Freigeben</button>
                            <button class="btn btn-sm btn-danger" data-decide-apr="${ap.id}" data-decision="rejected">✕ Ablehnen</button>
                          </div>`
                        : ''
                    }
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>

        <div class="section-box">
          <div class="section-title">Token- &amp; Kostenüberwachung + Aktive Dateisperren</div>
          <div class="grid-3">
            <div class="space-agent-card"><strong>${ov.usage.total_tokens}</strong><span class="hint-text">Verarbeitete Tokens</span></div>
            <div class="space-agent-card"><strong>${ov.usage.total_cost_eur.toFixed(2)} €</strong><span class="hint-text">Externe API-Kosten</span></div>
            <div class="space-agent-card"><strong style="color:var(--success)">${ov.usage.total_saved_eur.toFixed(2)} €</strong><span class="hint-text">Durch Lokal/Abo gespart</span></div>
          </div>
          <div class="section-title" style="margin-top:8px">Aktive Dateisperren (${ov.locks.length})</div>
          <div style="display:flex;flex-direction:column;gap:6px">
            ${
              ov.locks.length === 0
                ? '<span class="hint-text">Aktuell keine gesperrten Projektdateien.</span>'
                : ov.locks
                    .map(
                      (l) => `
                  <div class="list-item-row">
                    <span>🔒 <code>${l.rel_path}</code> — <strong>${l.owner_agent}</strong></span>
                    <button class="btn btn-sm btn-danger" data-force-unlock="${l.rel_path}">Freigeben</button>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    `;

    el.querySelector('#btn-test-approval-req').addEventListener('click', async () => {
      await this.store.apiFetch('/api/hub/approvals', {
        method: 'POST',
        body: JSON.stringify({
          action_type: 'paid_provider_call',
          requested_by: 'higgsfield',
          title: 'Externes Higgsfield Motion-Rendering (10s Clip)',
          estimated_cost_eur: 0.18
        })
      });
      this.refresh();
    });

    el.querySelectorAll('[data-decide-apr]').forEach((b) => {
      b.addEventListener('click', async () => {
        await this.store.apiFetch('/api/hub/approvals', {
          method: 'PATCH',
          body: JSON.stringify({ id: b.dataset.decideApr, status: b.dataset.decision })
        });
        this.showToast(`Freigabeantrag ${b.dataset.decision === 'approved' ? 'genehmigt' : 'abgelehnt'}.`);
        this.refresh();
      });
    });

    el.querySelectorAll('[data-force-unlock]').forEach((b) => {
      b.addEventListener('click', async () => {
        await this.store.apiFetch(
          `/api/hub/locks?path=${encodeURIComponent(b.dataset.forceUnlock)}&owner_agent=realsync_governance`,
          { method: 'DELETE' }
        );
        this.showToast('Dateisperre durch Governance OS aufgehoben.');
        this.refresh();
      });
    });
  }
}
