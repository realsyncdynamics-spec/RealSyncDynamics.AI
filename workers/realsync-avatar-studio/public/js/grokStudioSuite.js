/**
 * RealSync Dynamics AI — Grok Builder Suite (Webseiten, Builder Videos, Bilder & Voice)
 * Ported directly from RealSyncDynamics.AI (UnifiedEinklangWorkspace, UnifiedCentralStage,
 * UnifiedMediaAndFlowPreviews, siteos-core, company-voice/grok-relay & answer)
 * and realsync-voice-studio (consent.ts & clone workflow).
 */

const ACCENT_MAP = {
  gold: '#E4CFA2',
  monochrome: '#FFFFFF',
  cream: '#E8DDC8'
};

const ACCENT_LABELS = {
  gold: 'Champagner-Gold (#E4CFA2)',
  monochrome: 'Monochrom-Weiß (#FFFFFF)',
  cream: 'Warm-Cream (#E8DDC8)'
};

function hexToRgba(hex, alpha = 0.16) {
  const clean = (hex || '#E4CFA2').replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const s = String(reader.result || '');
      resolve(s.includes(',') ? s.split(',')[1] : s);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function sha256HexBrowser(bytesOrText) {
  const data =
    typeof bytesOrText === 'string' ? new TextEncoder().encode(bytesOrText) : bytesOrText;
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class RealSyncGrokSuite {
  constructor({ store, voiceStudio, showToast, onApplyBgDataUrl, onSwitchToAvatarMode }) {
    this.store = store;
    this.voiceStudio = voiceStudio;
    this.showToast = showToast;
    this.onApplyBgDataUrl = onApplyBgDataUrl;
    this.onSwitchToAvatarMode = onSwitchToAvatarMode;

    this.container = document.getElementById('grok-suite-view');
    this.visible = false;
    this.activeModule = 'website'; // 'website' | 'video' | 'image' | 'voice'
    this.accentKey = 'gold';

    // 1. Website (SiteOS) state
    this.siteResult = null;
    this.activeSitePagePath = '/';
    this.siteViewPane = 'preview'; // 'preview' | 'code'
    this.siteDevice = 'desktop'; // 'desktop' | 'mobile'
    this.savedSites = [];

    // 2. Builder Video (4-Scene Orbital Showreel) state
    this.videoPlaying = true;
    this.videoTime = 0;
    this.videoRaf = 0;
    this.videoLastTs = 0;
    this.videoScenes = [
      { title: '01 · Mein RealSync Auftritt', caption: 'Schluss mit getrennten Einzelwerkzeugen im Tagesgeschäft.' },
      { title: '02 · Ein System. Alles im Einklang.', caption: 'Webseiten, Avatare, Medien und Workflows auf einer Ebene.' },
      { title: '03 · Persönlicher 3D-Avatar & Empfang', caption: 'Freigaben und Prüfpfad laufen im Governance OS automatisch mit.' },
      { title: '04 · realsyncdynamicsai.de · Jetzt starten', caption: 'Direkt im eigenen Workspace umsetzen und veröffentlichen.' }
    ];

    // 3. Image & CreatorSeal state
    this.imagePrompt =
      'Minimalistisches Marken-Key-Visual im dunklen Obsidian-Stil mit konzentrischen Licht-Orbits und warmem Gold-Akzent';
    this.imageRatio = '16:9';
    this.imageVariant = 0;
    this.generatedCloudImage = null;
    this.lastSealHash = '';

    // 4. Voice & Consent Clone state
    this.voiceStatus = null;
    this.lastVoiceAnswer = null;
    this.activeFactQuestion = '';
    this.voiceMonitorText = '';
    this.voiceEqualizerTimer = 0;
    this.consentAudioBlob = null;
    this.sampleAudioBlob = null;
    this.sampleAudioUrl = '';

    // Listen for navigation & avatar greeting clicks inside sandboxed SiteOS website preview
    window.addEventListener('message', (ev) => {
      const iframe = document.getElementById('siteos-sandbox-iframe');
      if (!iframe || ev.source !== iframe.contentWindow) return;
      if (ev.origin !== window.location.origin && ev.origin !== 'null') return;
      if (!this.visible || this.activeModule !== 'website' || !ev.data || typeof ev.data !== 'object') return;
      if (ev.data.type === 'siteos-nav' && typeof ev.data.path === 'string') {
        const knownPaths = Array.isArray(this.siteResult?.pages)
          ? this.siteResult.pages.map((p) => p.path)
          : [];
        if (knownPaths.length > 0 && !knownPaths.includes(ev.data.path)) return;
        this.activeSitePagePath = ev.data.path;
        this.siteViewPane = 'preview';
        this.render();
      } else if (ev.data.type === 'siteos-avatar-greet') {
        const sc = this.store.state.scenes[0];
        const greet =
          (sc && sc.script) ||
          'Hallo und herzlich willkommen! Ich bin Ihr digitaler Mitarbeiter auf dieser Webseite.';
        this.showToast('🔊 Website-Avatar spricht Begrüßung…');
        this.voiceStudio.speakScript(greet, this.store.state.voice);
      }
    });
  }

  setVisible(vis) {
    this.visible = vis;
    if (!this.container) return;
    this.container.classList.toggle('open', vis);
    if (vis) {
      this.render();
      if (this.activeModule === 'website' && !this.siteResult) {
        this.buildWebsite(
          'Hochwertige Landingpage für einen Fachbetrieb für Wärmepumpen in Thüringen. Dunkel, klar, mit Leistungen, Referenzen und Anfrageformular.'
        );
      } else if (this.activeModule === 'voice') {
        this.refreshVoiceStatus();
      }
    } else {
      this.stopVideoLoop();
    }
  }

  stopVideoLoop() {
    if (this.videoRaf) {
      cancelAnimationFrame(this.videoRaf);
      this.videoRaf = 0;
    }
    if (this.voiceEqualizerTimer) {
      clearInterval(this.voiceEqualizerTimer);
      this.voiceEqualizerTimer = 0;
    }
  }

  render() {
    if (!this.container) return;
    this.stopVideoLoop();
    const accent = ACCENT_MAP[this.accentKey] || ACCENT_MAP.gold;

    this.container.innerHTML = `
      <div class="space-shell grok-accented" style="--grok-accent:${accent};--grok-accent-soft:${hexToRgba(accent, 0.16)}">
        <div class="space-subnav" style="border-bottom-color:${hexToRgba(accent, 0.32)}">
          <div class="space-tabs">
            <button class="btn btn-sm" id="btn-grok-back-stage" title="Zurück zur großen Avatar-Vorschau">
              ← Avatar-Bühne
            </button>
            <button class="btn btn-sm ${this.activeModule === 'website' ? 'btn-primary' : ''}" data-grok-mod="website" title="Komplette mehrseitige Kunden-Webseite inklusive Impressum, Datenschutz und Live-Avatar erstellen">
              🌐 Webseiten-Baukasten
            </button>
            <button class="btn btn-sm ${this.activeModule === 'video' ? 'btn-primary' : ''}" data-grok-mod="video" title="4-teiligen Marken- &amp; Werbe-Clip gestalten und in deine Avatar-Zeitleiste übernehmen">
              🎬 Werbe- &amp; Marken-Clips
            </button>
            <button class="btn btn-sm ${this.activeModule === 'image' ? 'btn-primary' : ''}" data-grok-mod="image" title="Hochwertige Hintergrund- und Kampagnenmotive gestalten und mit Echtheitssiegel versehen">
              🖼️ Kampagnenbilder &amp; Siegel
            </button>
            <button class="btn btn-sm ${this.activeModule === 'voice' ? 'btn-primary' : ''}" data-grok-mod="voice" title="Sprachassistent testen und eigenen Stimmklon mit dokumentierter Einwilligung anlegen">
              🎙️ Sprachassistent &amp; Stimmklon
            </button>
          </div>

          <div style="display:flex;align-items:center;gap:6px">
            <span class="hint-text">Stil-Akzent:</span>
            <button class="btn btn-sm ${this.accentKey === 'gold' ? 'btn-primary' : ''}" data-grok-acc="gold" title="Warmer Champagner-Gold Akzent (#E4CFA2)">Gold</button>
            <button class="btn btn-sm ${this.accentKey === 'monochrome' ? 'btn-primary' : ''}" data-grok-acc="monochrome" title="Klarer Monochrom-Weiß Akzent (#FFFFFF)">Monochrom</button>
            <button class="btn btn-sm ${this.accentKey === 'cream' ? 'btn-primary' : ''}" data-grok-acc="cream" title="Edler Warm-Cream Akzent (#E8DDC8)">Cream</button>
          </div>
        </div>

        <div id="grok-mod-body" class="space-content"></div>
      </div>
    `;

    const backBtn = this.container.querySelector('#btn-grok-back-stage');
    if (backBtn) {
      backBtn.addEventListener('click', () => {
        if (this.onSwitchToAvatarMode) this.onSwitchToAvatarMode('avatar');
      });
    }

    this.container.querySelectorAll('[data-grok-mod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeModule = btn.dataset.grokMod;
        this.render();
        if (this.activeModule === 'voice') this.refreshVoiceStatus();
      });
    });

    this.container.querySelectorAll('[data-grok-acc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.accentKey = btn.dataset.grokAcc;
        const nextHex = ACCENT_MAP[this.accentKey] || '#E4CFA2';
        this.showToast(`Stil-Akzent aktiviert: ${ACCENT_LABELS[this.accentKey]}`);
        if (this.activeModule === 'website' && this.siteResult) {
          this.refineWebsite(`Nimm ${nextHex} als Akzentfarbe.`);
          return;
        }
        this.render();
      });
    });

    const body = this.container.querySelector('#grok-mod-body');
    if (this.activeModule === 'website') this.renderWebsiteBuilder(body, accent);
    else if (this.activeModule === 'video') this.renderVideoBuilder(body, accent);
    else if (this.activeModule === 'image') this.renderImageBuilder(body, accent);
    else if (this.activeModule === 'voice') this.renderVoiceStudio(body, accent);
  }

  // =========================================================================
  // 1. GROK WEBSEITEN BUILDER (SITEOS-CORE PIPELINE)
  // =========================================================================
  async buildWebsite(promptText) {
    try {
      const [built, listRes] = await Promise.all([
        this.store.apiFetch('/api/grok/websites/build', {
          method: 'POST',
          body: JSON.stringify({
            prompt: promptText,
            project_name: this.store.state.projectName,
            embed_avatar: true
          })
        }),
        this.store.apiFetch('/api/grok/websites/list')
      ]);
      this.siteResult = built;
      this.savedSites = listRes.items || [];
      this.activeSitePagePath = '/';
      if (this.visible && this.activeModule === 'website') this.render();
    } catch (err) {
      this.showToast(err.message);
    }
  }

  async refineWebsite(instruction) {
    if (!this.siteResult) return;
    try {
      const updated = await this.store.apiFetch('/api/grok/websites/refine', {
        method: 'POST',
        body: JSON.stringify({ id: this.siteResult.id, instruction })
      });
      this.siteResult = updated;
      this.showToast(`v${updated.version}: ${(updated.changes || []).join(' · ')}`);
      this.render();
    } catch (err) {
      this.showToast(err.message);
    }
  }

  renderWebsiteBuilder(el, accent) {
    const sr = this.siteResult;
    const pages = sr ? sr.pages : [];
    const activePage = pages.find((p) => p.path === this.activeSitePagePath) || pages[0] || null;
    const scores = sr ? sr.scores : null;

    el.innerHTML = `
      <div class="space-code-layout" style="grid-template-columns: 330px 1fr">
        <!-- Left Grok Prompt & Refinements Column -->
        <div class="section-box" style="overflow-y:auto">
          <div class="section-title">Webseiten-Baukasten (inkl. Live-Avatar)</div>
          <textarea id="inp-siteos-prompt" class="textarea-input" placeholder="Beschreibe kurz deinen Betrieb und was auf der Webseite stehen soll…">${
            sr ? sr.blueprint.prompt : 'Hochwertige Landingpage für einen Fachbetrieb für Wärmepumpen in Thüringen mit Leistungen, Referenzen und Anfrageformular.'
          }</textarea>
          <button id="btn-siteos-build" class="btn btn-primary btn-sm" title="Erstellt aus deiner Beschreibung sofort eine mehrseitige Webseite mit Kontaktformular">🌐 Webseite jetzt erstellen</button>

          <div class="section-title" style="margin-top:6px">Branchen-Schnellstart</div>
          <div style="display:flex;flex-direction:column;gap:5px">
            <button class="choice-card" data-site-starter="Hochwertige Landingpage für einen Fachbetrieb für Wärmepumpen in Thüringen. Dunkel, klar, mit Leistungen, Referenzen und Anfrageformular.">🛠️ Handwerk &amp; Wärmepumpen</button>
            <button class="choice-card" data-site-starter="Landingpage für eine Steuerkanzlei in Leipzig mit digitalem Mandanten-Erstkontakt, Leistungsübersicht und Rückrufformular.">⚖️ Steuer- &amp; Rechtskanzlei</button>
            <button class="choice-card" data-site-starter="Unternehmenswebsite für eine Zahnarztpraxis mit Leistungsspektrum, Teamvorstellung und Online-Terminwunsch.">🩺 Arzt- &amp; Zahnarztpraxis</button>
            <button class="choice-card" data-site-starter="Hochwertige Website für ein Architekturbüro in Weimar. Dunkel, minimalistisch, Projekte, Team und Kontakt.">🏛️ Architekturbüro</button>
          </div>

          ${
            sr
              ? `
            <div class="section-title" style="margin-top:8px">Live-Verfeinerung (v${sr.version})</div>
            <div style="display:flex;gap:5px">
              <input id="inp-siteos-refine" class="text-input" placeholder="z.B. Nimm #e4cfa2 als Akzentfarbe…" />
              <button id="btn-siteos-refine" class="btn btn-primary btn-sm">Anwenden</button>
            </div>
            <div class="grid-2">
              <button class="btn btn-sm" data-site-ref="Mach das Farbschema dunkel." title="Auf edles dunkles Design umschalten">Dunkles Design</button>
              <button class="btn btn-sm" data-site-ref="Mach das Farbschema hell." title="Auf freundliches helles Design umschalten">Helles Design</button>
              <button class="btn btn-sm" data-site-ref="Nimm #e4cfa2 als Akzentfarbe." title="Warme Gold-Akzentfarbe setzen">Gold-Akzent</button>
              <button class="btn btn-sm" data-site-ref="Füge eine Referenzseite hinzu." title="Zusätzliche Seite für Kundenprojekte ergänzen">+ Referenzen</button>
              <button class="btn btn-sm" data-site-ref="Die Ecken bitte eckig." title="Kantige, moderne Rahmenform wählen">Klare Kanten</button>
              <button class="btn btn-sm" data-site-ref="Mach den Hero größer." title="Startbereich oben großzügiger darstellen">Großer Kopfbereich</button>
            </div>

            <div class="space-agent-card" style="margin-top:8px;border-color:${hexToRgba(accent, 0.42)}">
              <strong style="color:${accent}">8-Dimensionen Governance-Prüfung</strong>
              <div class="hint-text">Qualität: <strong>${scores.health}/100</strong> • Compliance: <strong>${scores.compliance}/100</strong></div>
              <div class="hint-text">DSGVO ${scores.dimensions.DSGVO}% • AI Act ${scores.dimensions.EU_AI_Act}% • TDDDG ${scores.dimensions.TDDDG_ZeroTracker}% • WCAG ${scores.dimensions.WCAG_Barrierefreiheit}%</div>
              <div class="hint-text" style="word-break:break-all">SHA-256: <code>${sr.blueprint_sha256.slice(0, 24)}…</code></div>
            </div>
            ${
              this.savedSites && this.savedSites.length > 1
                ? `<div class="section-title" style="margin-top:8px">Gespeicherte Entwürfe (${this.savedSites.length})</div>
                   <div style="display:flex;flex-direction:column;gap:4px">
                     ${this.savedSites
                       .slice(0, 5)
                       .map(
                         (st) =>
                           `<button class="btn btn-sm ${sr && st.id === sr.id ? 'btn-primary' : ''}" data-load-site="${st.id}" style="justify-content:space-between">
                             <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${st.name}</span>
                             <small>v${st.version}</small>
                           </button>`
                       )
                       .join('')}
                   </div>`
                : ''
            }
          `
              : ''
          }
        </div>

        <!-- Right Live Sandboxed Browser / Code Preview -->
        <div class="section-box" style="display:flex;flex-direction:column;overflow:hidden">
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:8px">
            <div style="display:flex;flex-wrap:wrap;gap:5px">
              ${pages
                .map(
                  (p) =>
                    `<button class="btn btn-sm ${p.path === (activePage && activePage.path) ? 'btn-primary' : ''}" data-site-page="${p.path}">${p.title}</button>`
                )
                .join('')}
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              <button class="btn btn-sm ${this.siteDevice === 'desktop' ? 'btn-primary' : ''}" id="btn-site-desk">🖥️ Desktop</button>
              <button class="btn btn-sm ${this.siteDevice === 'mobile' ? 'btn-primary' : ''}" id="btn-site-mob">📱 Mobil</button>
              <button class="btn btn-sm ${this.siteViewPane === 'code' ? 'btn-primary' : ''}" id="btn-site-code">&lt;/&gt; HTML</button>
              <button class="btn btn-sm" id="btn-site-open-tab" title="Aktuelle Seite in einem neuen Browser-Tab öffnen">↗ Vorschau-Tab</button>
              <button class="btn btn-sm" id="btn-site-download">⬇ HTML speichern</button>
            </div>
          </div>

          <div style="flex:1;display:flex;justify-content:center;align-items:stretch;overflow:hidden;margin-top:8px;background:#05070e;border-radius:10px;padding:${
            this.siteDevice === 'mobile' ? '10px' : '0'
          }">
            ${
              this.siteViewPane === 'code'
                ? `<textarea class="space-code-textarea" readonly style="margin:0">${
                    activePage ? activePage.html.replace(/&/g, '&amp;').replace(/</g, '&lt;') : ''
                  }</textarea>`
                : `<iframe id="siteos-sandbox-iframe" sandbox="allow-scripts" style="border:1px solid var(--border);border-radius:8px;background:#fff;height:100%;width:${
                    this.siteDevice === 'mobile' ? '390px' : '100%'
                  }"></iframe>`
            }
          </div>
        </div>
      </div>
    `;

    const iframe = el.querySelector('#siteos-sandbox-iframe');
    if (iframe && activePage) {
      iframe.srcdoc = activePage.html;
    }

    el.querySelector('#btn-siteos-build').addEventListener('click', () => {
      this.buildWebsite(el.querySelector('#inp-siteos-prompt').value);
    });
    el.querySelectorAll('[data-site-starter]').forEach((b) => {
      b.addEventListener('click', () => this.buildWebsite(b.dataset.siteStarter));
    });
    el.querySelectorAll('[data-site-ref]').forEach((b) => {
      b.addEventListener('click', () => this.refineWebsite(b.dataset.siteRef));
    });
    const refBtn = el.querySelector('#btn-siteos-refine');
    if (refBtn) {
      refBtn.addEventListener('click', () =>
        this.refineWebsite(el.querySelector('#inp-siteos-refine').value)
      );
    }
    el.querySelectorAll('[data-site-page]').forEach((b) => {
      b.addEventListener('click', () => {
        this.activeSitePagePath = b.dataset.sitePage;
        this.render();
      });
    });
    el.querySelector('#btn-site-desk').addEventListener('click', () => {
      this.siteDevice = 'desktop';
      this.siteViewPane = 'preview';
      this.render();
    });
    el.querySelector('#btn-site-mob').addEventListener('click', () => {
      this.siteDevice = 'mobile';
      this.siteViewPane = 'preview';
      this.render();
    });
    el.querySelector('#btn-site-code').addEventListener('click', () => {
      this.siteViewPane = this.siteViewPane === 'code' ? 'preview' : 'code';
      this.render();
    });
    el.querySelectorAll('[data-load-site]').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const loaded = await this.store.apiFetch('/api/grok/websites/load', {
            method: 'POST',
            body: JSON.stringify({ id: b.dataset.loadSite })
          });
          this.siteResult = loaded;
          this.activeSitePagePath = '/';
          this.render();
          this.showToast(`Entwurf „${loaded.blueprint.name}“ (v${loaded.version}) geladen.`);
        } catch (err) {
          this.showToast(err.message);
        }
      });
    });
    const openTabBtn = el.querySelector('#btn-site-open-tab');
    if (openTabBtn) {
      openTabBtn.addEventListener('click', () => {
        if (!activePage) return;
        const blob = new Blob([activePage.html], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
      });
    }
    el.querySelector('#btn-site-download').addEventListener('click', () => {
      if (!activePage || !sr) return;
      const blob = new Blob([activePage.html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sr.blueprint.slug}-${activePage.path === '/' ? 'index' : activePage.path.slice(1)}.html`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      this.showToast('Geprüfte HTML-Seite heruntergeladen.');
    });
  }

  // =========================================================================
  // 2. GROK BUILDER VIDEOS (4-SCENE ORBITAL SHOWREEL + AVATAR TIMELINE SYNC)
  // =========================================================================
  renderVideoBuilder(el, accent) {
    el.innerHTML = `
      <div class="space-grid-2">
        <div class="section-box">
          <div class="section-title">Grok Orbital Motion-Bühne (4-Szenen-Taktung • 60 FPS)</div>
          <canvas id="grok-orbital-video-canvas" width="768" height="432" style="width:100%;border-radius:10px;border:1px solid var(--border)"></canvas>

          <div style="display:flex;align-items:center;gap:10px;margin-top:4px">
            <button id="btn-grok-vid-play" class="btn btn-primary btn-sm">${this.videoPlaying ? '⏸ Pause' : '▶ Abspielen'}</button>
            <span id="grok-vid-time" class="field-val">00:00 / 00:20</span>
            <div id="grok-vid-scrub" style="flex:1;height:8px;background:var(--bg-surface);border-radius:999px;cursor:pointer;overflow:hidden">
              <div id="grok-vid-scrub-fill" style="height:100%;width:0%;background:${accent}"></div>
            </div>
          </div>

          <div class="grid-2" style="grid-template-columns:repeat(4,1fr)">
            <button class="btn btn-sm" data-gvid-jump="0.5">01 Einstieg</button>
            <button class="btn btn-sm" data-gvid-jump="5.5">02 KI-Ebene</button>
            <button class="btn btn-sm" data-gvid-jump="11.5">03 Ablauf</button>
            <button class="btn btn-sm" data-gvid-jump="16.5">04 CTA</button>
          </div>

          <!-- 28-Bar Waveform Takt Indicator from UnifiedMediaAndFlowPreviews -->
          <div id="grok-wave-bars" style="display:flex;align-items:flex-end;gap:3px;height:30px;padding:4px 0">
            ${Array.from({ length: 28 }, (_, i) => {
              const h = 24 + Math.round(Math.abs(Math.sin(i * 0.85)) * 72);
              return `<i data-wbar="${i}" style="flex:1;height:${h}%;background:#fff;opacity:0.25;border-radius:2px;display:block"></i>`;
            }).join('')}
          </div>
        </div>

        <div class="section-box">
          <div class="section-title">4-Szenen-Storyboard bearbeiten &amp; mit 3D-Avatar koppeln</div>
          <div style="display:flex;flex-direction:column;gap:8px">
            ${this.videoScenes
              .map(
                (sc, idx) => `
              <div class="space-agent-card">
                <input class="text-input" data-gvid-title="${idx}" value="${sc.title.replace(/"/g, '&quot;')}" />
                <input class="text-input" data-gvid-cap="${idx}" value="${sc.caption.replace(/"/g, '&quot;')}" />
              </div>
            `
              )
              .join('')}
          </div>
          <div class="grid-2" style="margin-top:6px">
            <button id="btn-handoff-avatar-video" class="btn btn-primary btn-sm">
              🎬 Mit meinem 3D-Avatar in Zeitleiste übernehmen
            </button>
            <button id="btn-export-orbital-webm" class="btn btn-sm">
              ⬇ Orbital-Showreel (.webm) exportieren
            </button>
          </div>
        </div>
      </div>
    `;

    const canvas = el.querySelector('#grok-orbital-video-canvas');
    const ctx = canvas.getContext('2d');
    const timeEl = el.querySelector('#grok-vid-time');
    const fillEl = el.querySelector('#grok-vid-scrub-fill');
    const wbars = el.querySelectorAll('[data-wbar]');

    const drawOrbitalFrame = (tSec) => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const bg = ctx.createRadialGradient(w / 2, h / 2, 10, w / 2, h / 2, w * 0.65);
      bg.addColorStop(0, '#141519');
      bg.addColorStop(1, '#050506');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const cx = w / 2;
      const cy = h * 0.42;
      for (let i = 0; i < 3; i++) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(-0.28 + i * 0.36 + tSec * 0.19 * (i % 2 === 0 ? 1 : -1));
        ctx.beginPath();
        ctx.ellipse(0, 0, 128 + i * 32, 30 + i * 8, 0, 0, Math.PI * 2);
        ctx.strokeStyle = i === 0 ? accent : 'rgba(255,255,255,0.28)';
        ctx.globalAlpha = i === 0 ? 0.85 : 0.36;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(cx, cy, 13 + Math.sin(tSec * 4) * 2.5, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();

      const scIdx = tSec < 5 ? 0 : tSec < 11 ? 1 : tSec < 16 ? 2 : 3;
      const sc = this.videoScenes[scIdx] || this.videoScenes[0];

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '600 22px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sc.title, cx, h * 0.77);

      ctx.fillStyle = 'rgba(255,255,255,0.68)';
      ctx.font = '400 14px Inter, system-ui, sans-serif';
      ctx.fillText(sc.caption, cx, h * 0.86);
    };

    this.videoLastTs = performance.now();
    const tick = (now) => {
      const dt = (now - this.videoLastTs) / 1000;
      this.videoLastTs = now;
      if (this.videoPlaying) {
        this.videoTime = (this.videoTime + dt) % 20;
      }
      drawOrbitalFrame(this.videoTime);
      timeEl.textContent = `00:${String(Math.floor(this.videoTime)).padStart(2, '0')} / 00:20`;
      fillEl.style.width = `${(this.videoTime / 20) * 100}%`;
      wbars.forEach((wb, i) => {
        const passed = (i / 28) * 20 <= this.videoTime;
        wb.style.opacity = passed ? '0.95' : '0.25';
        wb.style.background = passed ? accent : '#ffffff';
      });
      this.videoRaf = requestAnimationFrame(tick);
    };
    this.videoRaf = requestAnimationFrame(tick);

    el.querySelector('#btn-grok-vid-play').addEventListener('click', (e) => {
      this.videoPlaying = !this.videoPlaying;
      e.currentTarget.textContent = this.videoPlaying ? '⏸ Pause' : '▶ Abspielen';
    });

    el.querySelector('#grok-vid-scrub').addEventListener('click', (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      this.videoTime = Math.max(0, Math.min(19.9, ((e.clientX - r.left) / r.width) * 20));
    });

    el.querySelectorAll('[data-gvid-jump]').forEach((b) => {
      b.addEventListener('click', () => {
        this.videoTime = parseFloat(b.dataset.gvidJump);
      });
    });

    el.querySelectorAll('[data-gvid-title]').forEach((inp) => {
      inp.addEventListener('input', () => {
        this.videoScenes[parseInt(inp.dataset.gvidTitle, 10)].title = inp.value;
      });
    });
    el.querySelectorAll('[data-gvid-cap]').forEach((inp) => {
      inp.addEventListener('input', () => {
        this.videoScenes[parseInt(inp.dataset.gvidCap, 10)].caption = inp.value;
      });
    });

    // Handoff 4 Grok Storyboard scenes directly into the 3D/2.5D Avatar Video Studio!
    el.querySelector('#btn-handoff-avatar-video').addEventListener('click', () => {
      const durations = [5, 6, 5, 4];
      this.store.mutate((s) => {
        s.appMode = 'video';
        s.scenes = this.videoScenes.map((sc, i) => ({
          id: `scn_grok_${Date.now()}_${i}`,
          title: sc.title,
          duration: durations[i],
          transition: 'fade',
          script: sc.caption,
          avatarRepresentation: s.avatarRepresentation,
          backgroundId: s.studio.backgroundId,
          cameraPreset: i === 0 ? 'closeup' : i === 3 ? 'moderation' : 'upperbody',
          audioUrl: '',
          subtitleText: sc.caption
        }));
        s.activeSceneIndex = 0;
      }, 'Grok 4-Szenen-Storyboard übernommen');
      if (this.onSwitchToAvatarMode) this.onSwitchToAvatarMode('video');
      this.showToast('Alle 4 Grok-Szenen wurden in die Avatar-Video-Zeitleiste übernommen!');
    });

    el.querySelector('#btn-export-orbital-webm').addEventListener('click', async () => {
      this.videoTime = 0;
      this.videoPlaying = true;
      const stream = canvas.captureStream(30);
      const chunks = [];
      const rec = new MediaRecorder(stream, { mimeType: 'video/webm' });
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.start();
      this.showToast('Rendere Orbital-Showreel (4 s Vorschau-Clip)…');
      await new Promise((r) => setTimeout(r, 4000));
      await new Promise((res) => {
        rec.onstop = res;
        rec.stop();
      });
      const blob = new Blob(chunks, { type: 'video/webm' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `RealSync-Grok-Orbital-Showreel-${Date.now()}.webm`;
      a.click();
      this.showToast(`Orbital-Showreel exportiert (${(blob.size / 1024).toFixed(1)} KB).`);
    });
  }

  // =========================================================================
  // 3. GROK BILDER & CREATORSEAL (OBSIDIAN VISUALS + AI GATEWAY + SHA-256)
  // =========================================================================
  renderObsidianVisualToCanvas(targetCanvas, accent) {
    const ratioDims = { '16:9': [1024, 576], '4:3': [1024, 768], '4:5': [864, 1080], '1:1': [800, 800] };
    const [w, h] = ratioDims[this.imageRatio] || [1024, 576];
    targetCanvas.width = w;
    targetCanvas.height = h;
    const ctx = targetCanvas.getContext('2d');

    ctx.fillStyle = '#050506';
    ctx.fillRect(0, 0, w, h);

    if (this.generatedCloudImage) {
      ctx.drawImage(this.generatedCloudImage, 0, 0, w, h);
      return;
    }

    const cx = w * 0.5;
    const cy = h * 0.46;
    const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, Math.min(w, h) * 0.46);
    glow.addColorStop(0, accent);
    glow.addColorStop(0.28, hexToRgba(accent, 0.18));
    glow.addColorStop(1, 'rgba(5, 5, 6, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    // 3 Variants ported from UnifiedMediaAndFlowPreviews.tsx
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-19 + this.imageVariant * 14) * (Math.PI / 180));
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(0, 0, w * (0.31 - this.imageVariant * 0.03), h * (0.11 + this.imageVariant * 0.03), 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((23 - this.imageVariant * 11) * (Math.PI / 180));
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = 0.38;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.22, h * 0.075, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Horizon light beam + center core
    const beam = ctx.createLinearGradient(w * 0.15, cy, w * 0.85, cy);
    beam.addColorStop(0, 'rgba(255,255,255,0)');
    beam.addColorStop(0.5, accent);
    beam.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = beam;
    ctx.fillRect(w * 0.15, cy - 1, w * 0.7, 2.5);

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(w * 0.026)}px Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText((this.store.state.projectName || 'REALSYNC').toUpperCase(), cx, h * 0.82);

    ctx.fillStyle = 'rgba(255,255,255,0.56)';
    ctx.font = `500 ${Math.round(w * 0.014)}px "JetBrains Mono", monospace`;
    ctx.fillText(`REALSYNC VISUAL STUDIO · MOTIV 0${this.imageVariant + 1}`, cx, h * 0.875);
  }

  renderImageBuilder(el, accent) {
    const accentPromptDesc =
      this.accentKey === 'gold'
        ? 'warmer Champagner-Gold-Akzent (#e4cfa2)'
        : this.accentKey === 'cream'
          ? 'edler Warm-Cream-Akzent (#e8ddc8)'
          : 'klarer monochromer Weiß-Kontrast (#ffffff)';
    const masterPrompt = `${this.imagePrompt} — Stil: dunkler Obsidian-Hintergrund (#050506), präzise Lichtführung, ${accentPromptDesc}, Seitenverhältnis ${this.imageRatio}, Negativ-Filter: text, letters, watermark, logo, signature.`;

    el.innerHTML = `
      <div class="space-grid-2">
        <div class="section-box">
          <div class="section-title">
            <span>Obsidian Visual &amp; Kampagnen-Vorschau (${this.imageRatio})</span>
            <div style="display:flex;gap:4px">
              ${['16:9', '4:3', '4:5', '1:1']
                .map((r) => `<button class="btn btn-sm ${this.imageRatio === r ? 'btn-primary' : ''}" data-gimg-ratio="${r}">${r}</button>`)
                .join('')}
            </div>
          </div>
          <canvas id="grok-image-canvas" style="width:100%;max-height:380px;object-fit:contain;border-radius:10px;border:1px solid var(--border);background:#050506"></canvas>

          <div class="grid-3">
            ${['Orbital Key-Visual', 'Editorial Monolith', 'Kampagnen-Fokus']
              .map(
                (lbl, idx) =>
                  `<button class="choice-card ${this.imageVariant === idx ? 'active' : ''}" data-gimg-var="${idx}"><strong>0${idx + 1}</strong> <span>${lbl}</span></button>`
              )
              .join('')}
          </div>
        </div>

        <div class="section-box">
          <div class="section-title">Bild-Prompt, AI-Gateway &amp; CreatorSeal (SHA-256)</div>
          <textarea id="inp-grok-img-prompt" class="textarea-input">${this.imagePrompt}</textarea>
          <div class="grid-2">
            <button id="btn-grok-cloud-img" class="btn btn-primary btn-sm">⚡ Über AI-Gateway generieren</button>
            <button id="btn-copy-master-prompt" class="btn btn-sm">📋 Master-Prompt kopieren</button>
          </div>
          <div class="space-agent-card">
            <strong>Strukturierter Master-Prompt (inkl. Negativ-Schutz):</strong>
            <span class="hint-text">${masterPrompt}</span>
          </div>

          <div class="grid-3">
            <button id="btn-gimg-as-bg" class="btn btn-primary btn-sm">🌄 Als Avatar-Hintergrund</button>
            <button id="btn-gimg-seal" class="btn btn-sm">🛡️ CreatorSeal SHA-256</button>
            <button id="btn-gimg-dl" class="btn btn-sm">⬇ PNG speichern</button>
          </div>
          ${
            this.lastSealHash
              ? `<div class="space-agent-card"><strong>✓ CreatorSeal registriert:</strong><code style="word-break:break-all;font-size:11px">${this.lastSealHash}</code></div>`
              : ''
          }
        </div>
      </div>
    `;

    const canvas = el.querySelector('#grok-image-canvas');
    this.renderObsidianVisualToCanvas(canvas, accent);

    el.querySelectorAll('[data-gimg-ratio]').forEach((b) => {
      b.addEventListener('click', () => {
        this.imageRatio = b.dataset.gimgRatio;
        this.render();
      });
    });
    el.querySelectorAll('[data-gimg-var]').forEach((b) => {
      b.addEventListener('click', () => {
        this.generatedCloudImage = null;
        this.imageVariant = parseInt(b.dataset.gimgVar, 10);
        this.render();
      });
    });
    el.querySelector('#inp-grok-img-prompt').addEventListener('change', (e) => {
      this.imagePrompt = e.target.value;
    });

    el.querySelector('#btn-copy-master-prompt').addEventListener('click', () => {
      navigator.clipboard?.writeText(masterPrompt).catch(() => {});
      this.showToast('Strukturierter Bild-Masterprompt kopiert.');
    });

    el.querySelector('#btn-grok-cloud-img').addEventListener('click', async () => {
      this.imagePrompt = el.querySelector('#inp-grok-img-prompt').value;
      const res = await this.store.apiFetch('/api/grok/images/generate', {
        method: 'POST',
        body: JSON.stringify({ prompt: this.imagePrompt, ratio: this.imageRatio })
      });
      if (res.ok && res.data_url) {
        const im = new Image();
        im.onload = () => {
          this.generatedCloudImage = im;
          this.lastSealHash = res.sha256;
          this.render();
        };
        im.src = res.data_url;
        this.showToast(`Cloud-Bild über ${res.provider} (${res.model}) erzeugt.`);
      } else {
        this.render();
        this.showToast(res.message || 'Lokale Obsidian-Synthese aktiv.');
      }
    });

    el.querySelector('#btn-gimg-seal').addEventListener('click', async () => {
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      const buf = await blob.arrayBuffer();
      const digest = await sha256HexBrowser(buf);
      await this.store.apiFetch('/api/grok/provenance/seal', {
        method: 'POST',
        body: JSON.stringify({
          asset_ref: this.store.state.projectName || 'obsidian-visual',
          sha256: digest,
          kind: 'grok_visual'
        })
      });
      this.lastSealHash = digest;
      this.showToast('SHA-256 Herkunftsnachweis im CreatorSeal-Register gespeichert.');
      this.render();
    });

    el.querySelector('#btn-gimg-as-bg').addEventListener('click', () => {
      const dataUrl = canvas.toDataURL('image/png');
      if (this.onApplyBgDataUrl) this.onApplyBgDataUrl(dataUrl);
      this.showToast('Key-Visual direkt als Avatar-Hintergrund übernommen!');
    });

    el.querySelector('#btn-gimg-dl').addEventListener('click', () => {
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `RealSync-KeyVisual-${this.imageRatio.replace(':', 'x')}.png`;
        a.click();
      }, 'image/png');
    });
  }

  // =========================================================================
  // 4. GROK VOICE REALTIME, KURATIERTE FAKTEN & EINWILLIGUNGS-STIMMKLON
  // =========================================================================
  async refreshVoiceStatus() {
    try {
      this.voiceStatus = await this.store.apiFetch('/api/grok/voice/status');
      if (this.visible && this.activeModule === 'voice') this.render();
    } catch (err) {
      this.showToast(err.message);
    }
  }

  renderVoiceStudio(el, accent) {
    const vs = this.voiceStatus;
    if (!vs) {
      el.innerHTML = '<div class="section-box"><span class="hint-text">Lade Grok Voice &amp; Einwilligungs-Status…</span></div>';
      return;
    }

    const avatarThumb = this.store.state.customPortraitUrl || './assets/founder-3d-front-clean.jpg';
    const isSpeakingNow = !!this.voiceStudio.speaking;
    const statusLine =
      this.voiceMonitorText ||
      (this.lastVoiceAnswer ? this.lastVoiceAnswer.text : vs.greeting);

    el.innerHTML = `
      <div class="space-grid-2">
        <!-- Left: Grok Realtime Relay, Live Speaking Avatar Monitor & Curated Company Facts Voice Bot -->
        <div class="section-box" style="border-color:${hexToRgba(accent, 0.36)}">
          <div class="section-title">
            <span style="color:${accent}">Grok Voice Assistent &amp; Kuratierte Unternehmensfakten</span>
            <span class="field-val" style="color:${accent}">Akzent: ${this.accentKey.toUpperCase()}</span>
          </div>

          <!-- Live Speaking Avatar Mini-Monitor so "mit Avatar sprechen" is immediately visible right here! -->
          <div id="grok-voice-monitor" class="voice-mini-monitor ${isSpeakingNow ? 'speaking' : ''}" style="border-color:${hexToRgba(accent, 0.45)}">
            <div class="voice-mini-av-wrap" id="grok-voice-av-ring" style="border-color:${accent}">
              <img src="${avatarThumb}" alt="Sprechender Avatar" class="voice-mini-av-img" />
              <span class="voice-mini-mouth" id="grok-voice-mouth"></span>
            </div>
            <div style="flex:1;min-width:0;display:flex;flex-direction:column;gap:5px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
                <strong id="grok-voice-live-badge" style="font-size:12px;color:${isSpeakingNow ? '#14cc8e' : accent}">
                  ${isSpeakingNow ? '🔊 Avatar spricht live (44,1 kHz Studio-Stimme)…' : '🟢 Avatar bereit zur Sprachausgabe'}
                </strong>
                <div style="display:flex;gap:5px">
                  <button id="btn-grok-stop-voice" class="btn btn-sm" title="Aktuelle Sprachausgabe stoppen">⏹ Stopp</button>
                  <button id="btn-grok-stage-speak" class="btn btn-sm" title="Zur großen 3D-/Foto-Avatar-Bühne wechseln und dort mit voller Lippenbewegung sprechen">🎭 Große Bühne</button>
                </div>
              </div>
              <div class="hint-text" id="grok-voice-caption" style="color:var(--text-sec)">${statusLine}</div>
              <div id="grok-voice-eq" style="display:flex;align-items:flex-end;gap:3px;height:18px">
                ${Array.from({ length: 18 }, (_, i) => `<i data-veq="${i}" style="flex:1;height:22%;background:${accent};opacity:0.35;border-radius:2px;display:block;transition:height 70ms"></i>`).join('')}
              </div>
            </div>
          </div>

          <div class="space-agent-card" style="border-color:${hexToRgba(accent, 0.25)}">
            <div><strong>Grok Realtime Protokoll:</strong> <code>${vs.realtime.endpoint}</code> (${vs.realtime.model} · Stimme <code>${vs.realtime.voice}</code> · ${vs.realtime.sample_rate} Hz PCM16 · Limit ${vs.realtime.max_session_sec}s)</div>
            <div class="hint-text">${vs.realtime.status_note}</div>
          </div>

          <button id="btn-grok-play-greeting" class="btn btn-primary btn-sm">
            🔊 Pflicht-Begrüßung (Art. 50 EU AI Act) mit Avatar sprechen
          </button>

          <div class="section-title" style="margin-top:6px">Kundenfrage an freigegebene Wissensbasis testen</div>
          <div style="display:flex;gap:6px">
            <input id="inp-company-voice-q" class="text-input" value="${(this.activeFactQuestion || '').replace(/"/g, '&quot;')}" placeholder="z.B. Wer ist der Gründer und wo sitzt RealSync?" />
            <button id="btn-company-voice-ask" class="btn btn-primary btn-sm">Fragen &amp; Sprechen</button>
          </div>
          <div class="grid-2">
            <button class="btn btn-sm ${this.activeFactQuestion === 'Wer ist der Gründer von RealSync?' ? 'active' : ''}" data-vfact-q="Wer ist der Gründer von RealSync?">👤 Gründer &amp; Rechtsform</button>
            <button class="btn btn-sm ${this.activeFactQuestion === 'Wo sitzt RealSync Dynamics AI?' ? 'active' : ''}" data-vfact-q="Wo sitzt RealSync Dynamics AI?">📍 Standort Thüringen</button>
            <button class="btn btn-sm ${this.activeFactQuestion === 'Was bietet die RealSync Plattform?' ? 'active' : ''}" data-vfact-q="Was bietet die RealSync Plattform?">🛡️ Plattform &amp; Governance</button>
            <button class="btn btn-sm ${this.activeFactQuestion === 'Bietet ihr Webdesign und Landingpages an?' ? 'active' : ''}" data-vfact-q="Bietet ihr Webdesign und Landingpages an?">🌐 SYNC Pages &amp; Webdesign</button>
          </div>

          ${
            this.lastVoiceAnswer
              ? `<div class="space-agent-card" style="border-color:${accent}">
                  <strong style="color:${accent}">${this.lastVoiceAnswer.covered ? '✓ Aus bestätigten Fakten beantwortet' : 'ℹ️ Außerhalb bestätigter Fakten (Kein Raten)'}</strong>
                  <div>${this.lastVoiceAnswer.text}</div>
                  <small class="hint-text">Quellen: ${(this.lastVoiceAnswer.usedFactIds || []).join(', ')}</small>
                </div>`
              : ''
          }
        </div>

        <!-- Right: realsync-voice-studio DSGVO Spoken-Consent Voice Clone Workflow -->
        <div class="section-box" style="border-color:${hexToRgba(accent, 0.36)}">
          <div class="section-title">
            <span style="color:${accent}">Autorisierter Stimmklon mit gesprochener Einwilligung (${vs.consent_version})</span>
          </div>
          <p class="hint-text">
            Übernommen aus <code>realsync-voice-studio</code>: <em>„Erst den Nachweis sichern, dann klonen – so gibt es nie einen Klon ohne Einwilligung.“</em>
          </p>
          <div class="grid-2">
            <input id="inp-vcl-name" class="text-input" placeholder="Vollständiger Name *" value="Dominik Steiner" />
            <input id="inp-vcl-email" class="text-input" placeholder="E-Mail-Adresse *" value="realsyncdynamics@gmail.com" />
          </div>
          <input id="inp-vcl-purpose" class="text-input" placeholder="Verwendungszweck *" value="Digitaler Unternehmens-Avatar & Kundenbegrüßung" />

          <div class="space-agent-card" style="border-color:${hexToRgba(accent, 0.35)}">
            <strong>Pflichtsatz für die gesprochene Einwilligung:</strong>
            <em id="vcl-spoken-sentence">„Ich, Dominik Steiner, bin damit einverstanden, dass ${vs.controller} einen digitalen Klon meiner Stimme erstellt.“</em>
          </div>

          <input id="inp-vcl-consent-file" type="file" accept="audio/*,.wav,.mp3,.ogg,.m4a" hidden />
          <input id="inp-vcl-sample-file" type="file" accept="audio/*,.wav,.mp3,.ogg,.m4a" hidden />

          <div class="grid-2">
            <div class="space-agent-card" style="gap:6px">
              <strong>1. Einwilligung (${this.consentAudioBlob ? `${(this.consentAudioBlob.size / 1024).toFixed(1)} KB ✓` : 'Ausstehend'})</strong>
              <div style="display:flex;gap:4px;flex-wrap:wrap">
                <button id="btn-rec-consent-wav" class="btn btn-sm ${this.consentAudioBlob ? '' : 'btn-primary'}" style="flex:1">
                  ${this.consentAudioBlob ? '🎙️ Neu' : '🎙️ Aufnehmen'}
                </button>
                <button id="btn-upload-consent-wav" class="btn btn-sm" title="Vorhandene Einwilligungs-Audiodatei (WAV/MP3/M4A/OGG) auswählen">📂 Datei</button>
                ${this.consentAudioBlob ? '<button id="btn-play-consent-wav" class="btn btn-sm" title="Einwilligungs-Aufnahme anhören">▶</button>' : ''}
              </div>
            </div>

            <div class="space-agent-card" style="gap:6px">
              <strong>2. Sprachprobe (${this.sampleAudioBlob ? `${(this.sampleAudioBlob.size / 1024).toFixed(1)} KB ✓` : 'Ausstehend'})</strong>
              <div style="display:flex;gap:4px;flex-wrap:wrap">
                <button id="btn-rec-sample-wav" class="btn btn-sm ${this.sampleAudioBlob ? '' : 'btn-primary'}" style="flex:1">
                  ${this.sampleAudioBlob ? '🎙️ Neu' : '🎙️ Aufnehmen'}
                </button>
                <button id="btn-upload-sample-wav" class="btn btn-sm" title="Vorhandene Sprachprobe (WAV/MP3/M4A/OGG) auswählen">📂 Datei</button>
                ${this.sampleAudioBlob ? '<button id="btn-play-sample-wav" class="btn btn-sm" title="Sprachprobe anhören">▶</button>' : ''}
              </div>
            </div>
          </div>

          <label style="display:flex;gap:8px;font-size:11.5px;align-items:flex-start">
            <input id="chk-vcl-confirm" type="checkbox" />
            <span>Ich willige ausdrücklich in die Erstellung des Stimmklons gemäß Einwilligungstext (${vs.consent_version}) ein (jederzeit widerrufbar).</span>
          </label>

          <button id="btn-submit-voice-clone" class="btn btn-primary btn-sm">
            🛡️ Einwilligungs-Audio per SHA-256 sichern &amp; Stimmklon anfordern
          </button>

          <div class="section-title" style="margin-top:6px">Gespeicherte Stimmklon-Nachweise (${vs.clone_consents.length})</div>
          <div style="display:flex;flex-direction:column;gap:5px">
            ${
              vs.clone_consents.length === 0
                ? '<span class="hint-text">Noch keine Stimmklon-Einwilligungen erfasst.</span>'
                : vs.clone_consents
                    .map(
                      (c) => `<div class="list-item-row" style="gap:6px;flex-wrap:wrap">
                        <span style="flex:1;min-width:140px"><strong>${c.speaker_name}</strong> • ${c.purpose.slice(0, 26)}…<br/><small class="hint-text">SHA: ${c.consent_audio_sha256.slice(0, 12)}…</small></span>
                        <div style="display:flex;gap:4px">
                          <button class="btn btn-sm btn-primary" data-use-clone="${c.id}" data-clone-speaker="${c.speaker_name.replace(/"/g, '&quot;')}" title="Freigegebenes Stimmprofil im Avatar-Projekt aktivieren">✓ Nutzen</button>
                          <button class="btn btn-sm btn-danger" data-revoke-clone="${c.id}" title="Einwilligung gemäß DSGVO jederzeit widerrufen">🗑️ Widerrufen</button>
                        </div>
                      </div>`
                    )
                    .join('')
            }
          </div>
        </div>
      </div>
    `;

    // Real-time audio equalizer & mini-avatar mouth sync while speaking!
    const monitorEl = el.querySelector('#grok-voice-monitor');
    const badgeEl = el.querySelector('#grok-voice-live-badge');
    const mouthEl = el.querySelector('#grok-voice-mouth');
    const eqBars = el.querySelectorAll('[data-veq]');

    this.voiceEqualizerTimer = setInterval(() => {
      const spk = !!this.voiceStudio.speaking;
      if (monitorEl) monitorEl.classList.toggle('speaking', spk);
      if (badgeEl) {
        badgeEl.textContent = spk
          ? '🔊 Avatar spricht live (44,1 kHz Studio-Stimme)…'
          : '🟢 Avatar bereit zur Sprachausgabe';
        badgeEl.style.color = spk ? '#14cc8e' : accent;
      }
      if (spk && this.voiceStudio.analyser && this.voiceStudio.freqData) {
        this.voiceStudio.analyser.getByteFrequencyData(this.voiceStudio.freqData);
        let avg = 0;
        eqBars.forEach((bar, idx) => {
          const val = this.voiceStudio.freqData[2 + idx * 2] || 0;
          avg += val;
          const pct = Math.max(18, Math.min(100, Math.round((val / 255) * 100)));
          bar.style.height = `${pct}%`;
          bar.style.opacity = '0.95';
        });
        if (mouthEl) {
          const openPx = Math.max(2, Math.min(11, Math.round((avg / Math.max(1, eqBars.length) / 255) * 18)));
          mouthEl.style.height = `${openPx}px`;
          mouthEl.style.opacity = openPx > 3 ? '0.88' : '0.25';
        }
      } else {
        eqBars.forEach((bar) => {
          bar.style.height = '22%';
          bar.style.opacity = '0.32';
        });
        if (mouthEl) {
          mouthEl.style.height = '2px';
          mouthEl.style.opacity = '0.0';
        }
      }
    }, 65);

    const speakWithMonitor = async (textToSpeak) => {
      this.voiceMonitorText = textToSpeak;
      const cap = el.querySelector('#grok-voice-caption');
      if (cap) cap.textContent = textToSpeak;
      if (badgeEl) {
        badgeEl.textContent = '⏳ Erzeuge natürliche 44,1 kHz Stimme…';
        badgeEl.style.color = '#fbbf24';
      }
      await this.voiceStudio.speakScript(textToSpeak, this.store.state.voice);
    };

    el.querySelector('#btn-grok-stop-voice').addEventListener('click', () => {
      this.voiceStudio.stopAllSpeech();
      this.showToast('Sprachausgabe gestoppt.');
    });

    el.querySelector('#btn-grok-stage-speak').addEventListener('click', () => {
      const txt = this.voiceMonitorText || (this.lastVoiceAnswer ? this.lastVoiceAnswer.text : vs.greeting);
      this.store.mutate((s) => {
        s.appMode = 'avatar';
        const sc = s.scenes[s.activeSceneIndex] || s.scenes[0];
        if (sc) {
          sc.script = txt;
          sc.subtitleText = txt.slice(0, 180);
        }
      }, 'Sprachassistent-Antwort auf Bühne übernommen');
      if (this.onSwitchToAvatarMode) this.onSwitchToAvatarMode('avatar');
      this.voiceStudio.speakScript(txt, this.store.state.voice);
    });

    el.querySelector('#btn-grok-play-greeting').addEventListener('click', () => {
      speakWithMonitor(vs.greeting);
    });

    const askQuestion = async (q) => {
      const cleanQ = (q || '').trim();
      if (!cleanQ) {
        this.showToast('Bitte gib zuerst eine Kundenfrage ein oder wähle ein Thema.');
        return;
      }
      this.activeFactQuestion = cleanQ;
      const ans = await this.store.apiFetch('/api/grok/voice/ask', {
        method: 'POST',
        body: JSON.stringify({ question: cleanQ })
      });
      this.lastVoiceAnswer = ans;
      this.voiceMonitorText = ans.text;
      this.render();
      speakWithMonitor(ans.text);
    };

    el.querySelector('#btn-company-voice-ask').addEventListener('click', () =>
      askQuestion(el.querySelector('#inp-company-voice-q').value)
    );
    el.querySelector('#inp-company-voice-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') askQuestion(e.target.value);
    });
    el.querySelectorAll('[data-vfact-q]').forEach((b) => {
      b.addEventListener('click', () => askQuestion(b.dataset.vfactQ));
    });

    el.querySelector('#inp-vcl-name').addEventListener('input', (e) => {
      const n = e.target.value.trim() || 'Name';
      el.querySelector('#vcl-spoken-sentence').textContent =
        `„Ich, ${n}, bin damit einverstanden, dass ${vs.controller} einen digitalen Klon meiner Stimme erstellt.“`;
    });

    const recordClipSlot = async (btnEl, slotKey, fileInputId) => {
      if (this.voiceStudio.recordingVoice) {
        const wav = this.voiceStudio.stopVoiceRecording();
        if (wav) {
          this[slotKey] = wav;
          if (slotKey === 'sampleAudioBlob') {
            if (this.sampleAudioUrl) URL.revokeObjectURL(this.sampleAudioUrl);
            this.sampleAudioUrl = URL.createObjectURL(wav);
          }
          this.showToast('Aufnahme als PCM-WAV gespeichert.');
          this.render();
        }
        return;
      }
      try {
        await this.voiceStudio.startVoiceRecording();
        btnEl.textContent = '⏹ Stoppen';
        this.showToast('Mikrofonaufnahme läuft – klicke auf „⏹ Stoppen“, sobald du fertig gesprochen hast.');
      } catch (_e) {
        this.showToast('Kein Live-Mikrofon erkannt – wähle deine aufgenommene Audiodatei per Dialog aus.');
        const finp = el.querySelector(`#${fileInputId}`);
        if (finp) finp.click();
      }
    };

    el.querySelector('#btn-rec-consent-wav').addEventListener('click', (e) =>
      recordClipSlot(e.currentTarget, 'consentAudioBlob', 'inp-vcl-consent-file')
    );
    el.querySelector('#btn-rec-sample-wav').addEventListener('click', (e) =>
      recordClipSlot(e.currentTarget, 'sampleAudioBlob', 'inp-vcl-sample-file')
    );

    const bindAudioFileSlot = (btnId, inpId, slotKey, label) => {
      const btn = el.querySelector(`#${btnId}`);
      const inp = el.querySelector(`#${inpId}`);
      if (!btn || !inp) return;
      btn.addEventListener('click', () => {
        inp.value = '';
        inp.click();
      });
      inp.addEventListener('change', () => {
        const f = inp.files && inp.files[0];
        if (!f) return;
        if (f.size < 512) {
          this.showToast('Die gewählte Audiodatei ist leer oder zu kurz.');
          return;
        }
        this[slotKey] = f;
        if (slotKey === 'sampleAudioBlob') {
          if (this.sampleAudioUrl) URL.revokeObjectURL(this.sampleAudioUrl);
          this.sampleAudioUrl = URL.createObjectURL(f);
        }
        this.showToast(`${label} geladen: ${f.name} (${(f.size / 1024).toFixed(1)} KB).`);
        this.render();
      });
    };
    bindAudioFileSlot('btn-upload-consent-wav', 'inp-vcl-consent-file', 'consentAudioBlob', 'Einwilligungs-Audio');
    bindAudioFileSlot('btn-upload-sample-wav', 'inp-vcl-sample-file', 'sampleAudioBlob', 'Sprachprobe');

    const playBlobPreview = (blob) => {
      if (!blob) return;
      const u = URL.createObjectURL(blob);
      this.voiceStudio.playAudioUrl(u, 0.95).finally(() => setTimeout(() => URL.revokeObjectURL(u), 3000));
    };
    el.querySelector('#btn-play-consent-wav')?.addEventListener('click', () => playBlobPreview(this.consentAudioBlob));
    el.querySelector('#btn-play-sample-wav')?.addEventListener('click', () => playBlobPreview(this.sampleAudioBlob));

    el.querySelector('#btn-submit-voice-clone').addEventListener('click', async () => {
      try {
        if (!this.consentAudioBlob || !this.sampleAudioBlob) {
          this.showToast('Bitte nimm zuerst 1. die gesprochene Einwilligung und 2. eine Sprachprobe auf (oder wähle eine Audiodatei).');
          return;
        }
        if (!el.querySelector('#chk-vcl-confirm').checked) {
          this.showToast('Bitte bestätige zuerst das Einwilligungs-Häkchen vor dem Speichern.');
          return;
        }
        const [cB64, sB64] = await Promise.all([
          blobToBase64(this.consentAudioBlob),
          blobToBase64(this.sampleAudioBlob)
        ]);
        const res = await this.store.apiFetch('/api/grok/voice/register-clone-consent', {
          method: 'POST',
          body: JSON.stringify({
            speaker_name: el.querySelector('#inp-vcl-name').value.trim(),
            speaker_email: el.querySelector('#inp-vcl-email').value.trim(),
            purpose: el.querySelector('#inp-vcl-purpose').value.trim(),
            provider: 'elevenlabs',
            consent_confirmed: true,
            consent_audio_b64: cB64,
            sample_audio_b64: sB64
          })
        });
        this.store.state.voice.consentGranted = true;
        this.showToast(res.note || 'Einwilligungsnachweis per SHA-256 revisionssicher gespeichert.');
        await this.refreshVoiceStatus();
      } catch (err) {
        this.showToast(err.message);
      }
    });

    el.querySelectorAll('[data-use-clone]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const spkName = btn.dataset.cloneSpeaker || 'Autorisierte Stimme';
        this.store.mutate((s) => {
          s.voice.consentGranted = true;
          s.voice.neuralVoiceId = 'dominik-studio-hd';
          s.voice.voiceURI = 'dominik-studio-hd';
          if (this.sampleAudioUrl) {
            s.voice.uploadedVoiceUrl = this.sampleAudioUrl;
            s.voice.uploadedVoiceName = `Stimmprobe: ${spkName}`;
          }
          s.appMode = 'avatar';
        }, `Autorisierte Stimme aktiviert: ${spkName}`);
        if (this.onSwitchToAvatarMode) this.onSwitchToAvatarMode('avatar');
        this.showToast(`Autorisiertes Stimmprofil „${spkName}“ im Avatar Studio aktiviert.`);
      });
    });

    el.querySelectorAll('[data-revoke-clone]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        try {
          await this.store.apiFetch('/api/grok/voice/revoke-clone-consent', {
            method: 'POST',
            body: JSON.stringify({ id: btn.dataset.revokeClone })
          });
          this.showToast('Stimmklon-Einwilligung gemäß DSGVO widerrufen und protokolliert.');
          await this.refreshVoiceStatus();
        } catch (err) {
          this.showToast(err.message);
        }
      });
    });
  }
}
