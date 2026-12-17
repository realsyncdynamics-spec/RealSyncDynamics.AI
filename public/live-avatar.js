/**
 * RealSyncDynamics Live-Avatar Website SDK v2.0
 *
 * Cookiefreies, Shadow-DOM-isoliertes Live-Avatar-Widget mit natürlicher
 * menschlicher Studio-Stimme und EU-AI-Act-Kennzeichnung (Art. 50).
 *
 * Einbindung auf jeder Webseite:
 *   <script src="https://realsyncdynamicsai.de/live-avatar.js"
 *           data-project="prj_11e5d69be48e"
 *           data-tenant="realsync_main"
 *           async></script>
 *
 * @license Apache-2.0
 */
(function () {
  'use strict';

  if (window.__REALSYNC_LIVE_AVATAR_MOUNTED__) return;
  window.__REALSYNC_LIVE_AVATAR_MOUNTED__ = true;

  var scriptEl =
    document.currentScript ||
    document.querySelector('script[src*="live-avatar.js"]');
  var scriptSrc =
    scriptEl && scriptEl.src
      ? scriptEl.src
      : 'https://realsyncdynamicsai.de/live-avatar.js';
  var baseOrigin = new URL(scriptSrc, window.location.href).origin;
  var projectId = (scriptEl && scriptEl.getAttribute('data-project')) || 'prj_default';
  var tenantId = (scriptEl && scriptEl.getAttribute('data-tenant')) || 'realsync_main';
  var posSide =
    scriptEl && scriptEl.getAttribute('data-position') === 'left' ? 'left' : 'right';

  function mountWidget() {
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', mountWidget, { once: true });
      return;
    }

    var host = document.createElement('div');
    host.id = 'realsync-live-avatar-host';
    document.body.appendChild(host);
    var root = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;

    var style = document.createElement('style');
    style.textContent = [
      ':host { all: initial; font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }',
      '.rs-wrap { position: fixed; bottom: 20px; ' + posSide + ': 20px; z-index: 2147483000; display: flex; flex-direction: column; align-items: ' + (posSide === 'left' ? 'flex-start' : 'flex-end') + '; gap: 12px; }',
      '.rs-launcher { display: flex; align-items: center; gap: 11px; background: #0d1322; color: #f2f5fa; border: 1.5px solid #2d4068; border-radius: 999px; padding: 7px 16px 7px 8px; cursor: pointer; box-shadow: 0 16px 38px rgba(0,0,0,0.48); transition: transform 160ms, border-color 160ms; }',
      '.rs-launcher:hover { transform: translateY(-2px); border-color: #00b8d4; }',
      '.rs-av-ring { position: relative; width: 46px; height: 46px; border-radius: 50%; overflow: hidden; border: 2px solid #1e5aff; flex-shrink: 0; background: #070b14; }',
      '.rs-av-ring.speaking { border-color: #14cc8e; box-shadow: 0 0 0 4px rgba(20,204,142,0.24); }',
      '.rs-av-ring img { width: 100%; height: 100%; object-fit: cover; object-position: center 18%; display: block; }',
      '.rs-dot { width: 9px; height: 9px; background: #14cc8e; border-radius: 50%; display: inline-block; margin-right: 5px; }',
      '.rs-panel { width: min(370px, calc(100vw - 32px)); background: #0d1322; color: #f2f5fa; border: 1px solid #2d4068; border-radius: 16px; box-shadow: 0 24px 60px rgba(0,0,0,0.62); overflow: hidden; display: none; flex-direction: column; }',
      '.rs-panel.open { display: flex; }',
      '.rs-head { display: flex; align-items: center; gap: 12px; padding: 14px 16px; background: linear-gradient(135deg, #111a30, #0b1120); border-bottom: 1px solid #1e2a45; }',
      '.rs-head-av { width: 58px; height: 58px; border-radius: 50%; object-fit: cover; object-position: center 18%; border: 2px solid #00b8d4; flex-shrink: 0; transition: transform 120ms; }',
      '.rs-head-av.speaking { transform: scale(1.05); border-color: #14cc8e; box-shadow: 0 0 18px rgba(20,204,142,0.4); }',
      '.rs-badge { font-size: 10px; color: #94a3b8; background: rgba(255,255,255,0.06); padding: 2px 7px; border-radius: 999px; display: inline-block; margin-top: 3px; }',
      '.rs-close { margin-left: auto; background: transparent; border: none; color: #94a3b8; font-size: 18px; cursor: pointer; padding: 4px 8px; }',
      '.rs-tabs { display: grid; grid-template-columns: 1fr 1fr; border-bottom: 1px solid #1e2a45; background: #0a0f1c; }',
      '.rs-tab { background: transparent; border: none; color: #94a3b8; padding: 9px; font-size: 12px; font-weight: 600; cursor: pointer; border-bottom: 2px solid transparent; }',
      '.rs-tab.active { color: #ffffff; border-bottom-color: #1e5aff; }',
      '.rs-body { padding: 14px; display: flex; flex-direction: column; gap: 10px; max-height: 330px; overflow-y: auto; font-size: 12.5px; line-height: 1.48; }',
      '.rs-msg { padding: 9px 12px; border-radius: 10px; background: #131c31; border: 1px solid #1e2a45; }',
      '.rs-msg.user { background: #1e5aff; border-color: #1e5aff; color: #fff; align-self: flex-end; }',
      '.rs-link { display: inline-block; margin-top: 6px; color: #4fd4e8; font-weight: 600; text-decoration: none; font-size: 11.5px; }',
      '.rs-link:hover { text-decoration: underline; }',
      '.rs-chips { display: flex; flex-wrap: wrap; gap: 6px; }',
      '.rs-chip { background: #131c31; border: 1px solid #2d4068; color: #cbd5e1; border-radius: 999px; padding: 5px 10px; font-size: 11px; cursor: pointer; text-align: left; }',
      '.rs-chip:hover { border-color: #00b8d4; color: #fff; }',
      '.rs-row { display: flex; gap: 6px; padding: 10px 14px 14px; border-top: 1px solid #1e2a45; background: #0a0f1c; }',
      '.rs-inp { flex: 1; background: #131c31; border: 1px solid #2d4068; border-radius: 8px; padding: 8px 10px; color: #fff; font-size: 12.5px; outline: none; }',
      '.rs-btn { background: #1e5aff; color: #fff; border: none; border-radius: 8px; padding: 8px 13px; font-size: 12px; font-weight: 600; cursor: pointer; white-space: nowrap; text-decoration: none; text-align: center; }',
      '.rs-btn-sec { background: #131c31; color: #e2e8f0; border: 1px solid #2d4068; }',
      '.rs-lead { padding: 16px; display: none; flex-direction: column; gap: 10px; font-size: 12.5px; line-height: 1.5; }',
      '.rs-lead.active { display: flex; }'
    ].join('\n');
    root.appendChild(style);

    var defaultAvatar = baseOrigin + '/live-avatar/founder-avatar.jpg';
    var wrap = document.createElement('div');
    wrap.className = 'rs-wrap';
    wrap.innerHTML = [
      '<div class="rs-panel" id="rs-panel" role="dialog" aria-label="Digitaler Mitarbeiter">',
      '  <div class="rs-head">',
      '    <img class="rs-head-av" id="rs-head-av" src="' + defaultAvatar + '" alt="Avatar" />',
      '    <div style="min-width:0">',
      '      <div id="rs-title" style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">RealSync Dynamics AI</div>',
      '      <div style="font-size:11px;color:#14cc8e">● Natürliche Stimme aktiv</div>',
      '      <span class="rs-badge">KI-Assistent · Art. 50 EU AI Act</span>',
      '    </div>',
      '    <button class="rs-close" id="rs-close" title="Schließen" aria-label="Schließen">✕</button>',
      '  </div>',
      '  <div class="rs-tabs">',
      '    <button class="rs-tab active" id="tab-chat">💬 Frage &amp; Stimme</button>',
      '    <button class="rs-tab" id="tab-lead">📅 Termin / Anfrage</button>',
      '  </div>',
      '  <div id="view-chat">',
      '    <div class="rs-body" id="rs-log"></div>',
      '    <div style="padding:0 14px 8px;display:flex;gap:6px">',
      '      <button class="rs-btn rs-btn-sec" id="rs-speak-greet" style="width:100%">🔊 Begrüßung mit Stimme anhören</button>',
      '    </div>',
      '    <div class="rs-row">',
      '      <input class="rs-inp" id="rs-q" type="text" placeholder="Ihre Frage eingeben…" />',
      '      <button class="rs-btn" id="rs-send">Fragen</button>',
      '    </div>',
      '  </div>',
      '  <div class="rs-lead" id="view-lead">',
      '    <div style="color:#cbd5e1">Senden Sie uns Ihren Termin- oder Rückrufwunsch direkt über unser geschütztes Kontaktformular:</div>',
      '    <a class="rs-btn" id="rs-contact-cta" href="' + baseOrigin + '/contact-sales" target="_blank" rel="noopener noreferrer">📅 Zum Kontakt- &amp; Terminformular ↗</a>',
      '    <div style="font-size:11px;color:#94a3b8">Cookiefreies Widget ohne Tracking (§ 25 TDDDG) · Bereitgestellt über RealSyncDynamics.AI</div>',
      '  </div>',
      '</div>',
      '<button class="rs-launcher" id="rs-launcher" aria-label="Digitalen Mitarbeiter öffnen">',
      '  <span class="rs-av-ring" id="rs-ring"><img id="rs-launch-av" src="' + defaultAvatar + '" alt="Avatar" /></span>',
      '  <span style="text-align:left">',
      '    <strong id="rs-launch-title" style="display:block;font-size:12.5px">Digitaler Mitarbeiter</strong>',
      '    <span style="font-size:11px;color:#b5c1d8"><span class="rs-dot"></span>Frage stellen &amp; anhören</span>',
      '  </span>',
      '</button>'
    ].join('\n');
    root.appendChild(wrap);

    var cfg = {
      greeting: 'Hallo und herzlich willkommen! Ich bin Ihr digitaler Mitarbeiter von RealSync Dynamics AI. Wie darf ich Ihnen heute weiterhelfen?',
      greeting_audio_url: baseOrigin + '/live-avatar/greeting.wav',
      contact_url: baseOrigin + '/contact-sales',
      quick_questions: []
    };
    var activeAudio = null;

    var q = function (sel) { return root.querySelector(sel); };
    var setSpeaking = function (on) {
      q('#rs-ring').classList.toggle('speaking', !!on);
      q('#rs-head-av').classList.toggle('speaking', !!on);
    };

    var playAudioUrl = function (audioUrl) {
      if (activeAudio) {
        activeAudio.pause();
        activeAudio = null;
      }
      if (!audioUrl) return;
      activeAudio = new Audio(audioUrl);
      setSpeaking(true);
      activeAudio.onended = function () { setSpeaking(false); };
      activeAudio.onerror = function () { setSpeaking(false); };
      activeAudio.play().catch(function () { setSpeaking(false); });
    };

    var appendMsg = function (text, isUser, linkObj) {
      var d = document.createElement('div');
      d.className = 'rs-msg' + (isUser ? ' user' : '');
      var span = document.createElement('div');
      span.textContent = text;
      d.appendChild(span);
      if (linkObj && linkObj.href) {
        var a = document.createElement('a');
        a.className = 'rs-link';
        a.href = linkObj.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = (linkObj.label || 'Mehr erfahren') + ' ↗';
        d.appendChild(a);
      }
      q('#rs-log').appendChild(d);
      q('#rs-log').scrollTop = q('#rs-log').scrollHeight;
    };

    var configEndpoint =
      baseOrigin +
      '/api/live-avatar?action=config&project=' +
      encodeURIComponent(projectId) +
      '&tenant=' +
      encodeURIComponent(tenantId);

    fetch(configEndpoint, { method: 'GET', credentials: 'omit' })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); })
      .then(function (data) {
        cfg = data;
        if (data.title) {
          q('#rs-title').textContent = data.title;
        }
        if (data.avatar_url) {
          q('#rs-head-av').src = data.avatar_url;
          q('#rs-launch-av').src = data.avatar_url;
        }
        if (data.contact_url) {
          q('#rs-contact-cta').href = data.contact_url;
        }
        appendMsg(data.greeting || cfg.greeting, false);
        if (data.quick_questions && data.quick_questions.length) {
          var chips = document.createElement('div');
          chips.className = 'rs-chips';
          data.quick_questions.forEach(function (qq) {
            var b = document.createElement('button');
            b.className = 'rs-chip';
            b.textContent = qq;
            b.onclick = function () { askQuestion(qq); };
            chips.appendChild(b);
          });
          q('#rs-log').appendChild(chips);
        }
      })
      .catch(function () {
        appendMsg(cfg.greeting, false);
      });

    var askQuestion = function (text) {
      var clean = (text || '').trim();
      if (!clean) return;
      appendMsg(clean, true);
      q('#rs-q').value = '';
      var askUrl =
        baseOrigin +
        '/api/live-avatar?action=ask&project=' +
        encodeURIComponent(projectId) +
        '&tenant=' +
        encodeURIComponent(tenantId) +
        '&q=' +
        encodeURIComponent(clean);
      fetch(askUrl, { method: 'GET', credentials: 'omit' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          appendMsg(d.answer || 'Gerne helfe ich Ihnen weiter.', false, d.link);
          if (d.audio_url) playAudioUrl(d.audio_url);
        })
        .catch(function () {
          appendMsg('Bitte nutzen Sie für Ihre Anfrage direkt unser Kontaktformular.', false, {
            href: cfg.contact_url,
            label: 'Kontaktformular öffnen'
          });
        });
    };

    q('#rs-launcher').onclick = function () { q('#rs-panel').classList.toggle('open'); };
    q('#rs-close').onclick = function () {
      q('#rs-panel').classList.remove('open');
      if (activeAudio) activeAudio.pause();
      setSpeaking(false);
    };
    q('#rs-speak-greet').onclick = function () {
      playAudioUrl(cfg.greeting_audio_url || (baseOrigin + '/live-avatar/greeting.wav'));
    };
    q('#rs-send').onclick = function () { askQuestion(q('#rs-q').value); };
    q('#rs-q').onkeydown = function (e) { if (e.key === 'Enter') askQuestion(q('#rs-q').value); };

    q('#tab-chat').onclick = function () {
      q('#tab-chat').classList.add('active');
      q('#tab-lead').classList.remove('active');
      q('#view-chat').style.display = 'block';
      q('#view-lead').classList.remove('active');
    };
    q('#tab-lead').onclick = function () {
      q('#tab-lead').classList.add('active');
      q('#tab-chat').classList.remove('active');
      q('#view-chat').style.display = 'none';
      q('#view-lead').classList.add('active');
      playAudioUrl(baseOrigin + '/live-avatar/contact.wav');
    };
  }

  mountWidget();
})();
