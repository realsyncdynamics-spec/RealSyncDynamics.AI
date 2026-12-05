import '../styles/light-v3.css';
export function ToolsHub() {
  const s: React.CSSProperties = {
    background: 'var(--rt-bg)', color: 'var(--rt-fg-0)', minHeight: '100vh',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
  };

  const tools = [
    {
      icon: '🤖',
      title: 'Claude Code Optimizer',
      subtitle: 'Website scannen → Fehler beheben → überwachen',
      desc: 'Geführter Flow: URL eingeben, Fehlerliste erhalten und Schritt für Schritt optimieren. Jede Aktion führt zur nächsten, erklärten Seite.',
      href: '/claude-code-optimizer',
      badge: 'Geführt · Free-Scan',
      badgeColor: 'var(--rt-teal-bg)',
      textColor: 'var(--rt-teal-fg)',
      popular: true,
    },
    {
      icon: '📄',
      title: 'DSGVO-Dokumente generieren',
      subtitle: '5 PDFs in 60 Sekunden — DSE / AVV / VVT / TOM / DSFA',
      desc: 'Stammdaten einmal eingeben, fünf Pflicht-Dokumente als PDF herunterladen. Automatisch befüllt, mit Watermark + Methodik-Versionierung.',
      href: '/dokumente-bundle',
      badge: 'Bundle · Free',
      badgeColor: 'var(--rt-warn-bg)',
      textColor: 'var(--rt-warn-fg)',
      popular: true,
    },
    {
      icon: '🍪',
      title: 'Cookie-Scanner',
      subtitle: 'Welche Cookies setzt Ihre Website vor Consent?',
      desc: 'URL eingeben → Set-Cookie-Header + Tracker-Scripts in 15s analysiert. Kein E-Mail-Gate, kein Account.',
      href: '/cookie-scanner',
      badge: 'TDDDG § 25',
      badgeColor: 'var(--rt-warn-bg)',
      textColor: 'var(--rt-warn-fg)',
      popular: true,
    },
    {
      icon: '📝',
      title: 'AVV-Generator',
      subtitle: 'Auftragsverarbeitungsvertrag nach Art. 28 DSGVO',
      desc: 'AVV-Verträge nach Art. 28 DSGVO in 3 Schritten — mit allen Pflichtklauseln, TOMs und Anlagen.',
      href: '/avv-generator',
      badge: 'Art. 28 DSGVO',
      badgeColor: 'var(--rt-info-bg)',
      textColor: 'var(--rt-info-fg)',
      popular: true,
    },
    {
      icon: '📋',
      title: 'Verarbeitungsverzeichnis',
      subtitle: 'VVT nach Art. 30 DSGVO',
      desc: 'Alle Verarbeitungstätigkeiten strukturiert und auditfähig dokumentieren.',
      href: '/vvt-wizard',
      badge: 'Art. 30 DSGVO',
      badgeColor: 'var(--rt-info-bg)',
      textColor: 'var(--rt-info-fg)',
      popular: false,
    },
    {
      icon: '🤖',
      title: 'AI Act Klassifikator',
      subtitle: 'Risikoklassifizierung nach EU AI Act Annex III',
      desc: '12 Fragen — sofort sehen welche Risikokategorie Ihr KI-System hat und was das rechtlich bedeutet.',
      href: '/ai-act-klassifikator',
      badge: 'EU AI Act',
      badgeColor: 'var(--rt-err-bg)',
      textColor: 'var(--rt-err-fg)',
      popular: true,
    },
    {
      icon: '⏱️',
      title: '72h Datenpanne Timer',
      subtitle: 'Meldepflicht-Assistent nach Art. 33/34 DSGVO',
      desc: 'Datenpanne erkannt? Starten Sie den 72h-Countdown. Checkliste und Dokumentationshilfe inklusive.',
      href: '/datenpanne-meldung',
      badge: 'Art. 33/34 DSGVO',
      badgeColor: 'var(--rt-err-bg)',
      textColor: 'var(--rt-err-fg)',
      popular: false,
    },
    {
      icon: '🛡️',
      title: 'TOM-Generator',
      subtitle: 'Technisch-organisatorische Maßnahmen nach Art. 32',
      desc: '36 TOMs strukturiert dokumentieren. PDF-Export für Audits und Zertifizierungen.',
      href: '/tom-generator',
      badge: 'Art. 32 DSGVO',
      badgeColor: 'var(--rt-info-bg)',
      textColor: 'var(--rt-info-fg)',
      popular: false,
    },
    {
      icon: '📄',
      title: 'Datenschutzerklärung-Generator',
      subtitle: 'DSGVO-konforme DSE in 3 Schritten',
      desc: 'Individuelle Datenschutzerklärung für Ihre Website — kostenlos, ohne Anmeldung, sofort einsetzbar.',
      href: '/datenschutz-generator',
      badge: 'Art. 13/14 DSGVO',
      badgeColor: 'var(--rt-info-bg)',
      textColor: 'var(--rt-info-fg)',
      popular: true,
    },
    {
      icon: '🔍',
      title: 'DSFA-Assistent',
      subtitle: 'Datenschutz-Folgenabschätzung nach Art. 35 DSGVO',
      desc: 'Strukturierte DSFA für Hochrisiko-Verarbeitungen. Mit Risikoanalyse, Schutzmaßnahmen und PDF-Report.',
      href: '/dsfa-wizard',
      badge: 'Art. 35 DSGVO',
      badgeColor: 'var(--rt-warn-bg)',
      textColor: 'var(--rt-warn-fg)',
      popular: false,
    },
    {
      icon: '⚖️',
      title: 'DSGVO-Bußgeld-Simulator',
      subtitle: 'Bußgeldrahmen-Simulation nach Art. 83 DSGVO',
      desc: 'Educational Tool — Bandbreiten-Simulation auf Basis Verstoßtyp, Umsatz, Schwere. Keine Vorhersage, keine Rechtsberatung.',
      href: '/bussgeld-rechner',
      badge: 'Art. 83 DSGVO',
      badgeColor: 'var(--rt-err-bg)',
      textColor: 'var(--rt-err-fg)',
      popular: true,
    },
  ];

  return (
    <div className="rs-tool" style={s}>
      {/* Hero */}
      <div style={{ background: 'linear-gradient(135deg, var(--rt-bg) 0%, var(--rt-bg) 100%)', borderBottom: '1px solid var(--rt-line)', padding: '64px 24px 48px' }}>
        <div style={{ maxWidth: 1000, margin: '0 auto', textAlign: 'center' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: 'var(--rt-surface)', border: '1px solid var(--rt-line-strong)', borderRadius: 20, padding: '6px 16px', marginBottom: 24 }}>
            <span style={{ width: 6, height: 6, background: '#16a34a', borderRadius: '50%', display: 'inline-block' }} />
            <span style={{ color: 'var(--rt-fg-2)', fontSize: 13 }}>8 kostenlose Tools — kein Account erforderlich</span>
          </div>
          <h1 style={{ fontSize: 42, fontWeight: 800, margin: '0 0 16px', lineHeight: 1.2 }}>
            DSGVO-Compliance<br />
            <span style={{ color: 'var(--rt-accent)' }}>selbst erledigen</span>
          </h1>
          <p style={{ color: 'var(--rt-fg-3)', fontSize: 18, maxWidth: 600, margin: '0 auto 32px', lineHeight: 1.6 }}>
            Professionelle Compliance-Dokumente ohne Anwalt. Alle Tools kostenlos, auf Deutsch, sofort einsetzbar.
          </p>
          <div style={{ display: 'flex', justifyContent: 'center', gap: 16, flexWrap: 'wrap' as const }}>
            {['DSGVO 2018', 'EU AI Act 2024', 'Keine Anmeldung', 'Kostenlos', 'Deutsch', 'PDF-Export'].map(tag => (
              <span key={tag} style={{ background: 'var(--rt-surface-2)', color: 'var(--rt-fg-2)', borderRadius: 6, padding: '4px 12px', fontSize: 13 }}>{tag}</span>
            ))}
          </div>
        </div>
      </div>

      {/* Tools Grid */}
      <div style={{ maxWidth: 1000, margin: '0 auto', padding: '48px 24px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 20 }}>
          {tools.map(tool => (
            <a key={tool.href} href={tool.href} style={{ textDecoration: 'none', display: 'block' }}>
              <div style={{
                background: 'var(--rt-surface)', border: '1px solid var(--rt-line)', borderRadius: 12, padding: 22,
                cursor: 'pointer', transition: 'border-color 0.2s', position: 'relative',
                height: '100%', boxSizing: 'border-box' as const
              }}
                onMouseEnter={e => (e.currentTarget.style.borderColor = 'var(--rt-accent)')}
                onMouseLeave={e => (e.currentTarget.style.borderColor = 'var(--rt-line)')}
              >
                {tool.popular && (
                  <div style={{ position: 'absolute', top: 12, right: 12, background: 'var(--rt-accent)', color: '#fff', borderRadius: 6, padding: '2px 8px', fontSize: 11, fontWeight: 700 }}>
                    BELIEBT
                  </div>
                )}
                <div style={{ fontSize: 34, marginBottom: 10 }}>{tool.icon}</div>
                <h2 style={{ fontSize: 17, fontWeight: 700, margin: '0 0 4px', color: 'var(--rt-fg-0)' }}>{tool.title}</h2>
                <p style={{ color: 'var(--rt-fg-3)', fontSize: 12, margin: '0 0 10px' }}>{tool.subtitle}</p>
                <span style={{ display: 'inline-block', background: tool.badgeColor, color: tool.textColor, borderRadius: 6, padding: '3px 10px', fontSize: 11, marginBottom: 10 }}>
                  {tool.badge}
                </span>
                <p style={{ color: 'var(--rt-fg-2)', fontSize: 13, lineHeight: 1.5, margin: 0 }}>{tool.desc}</p>
                <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', gap: 6, color: 'var(--rt-accent)', fontSize: 13, fontWeight: 600 }}>
                  <span>Tool öffnen →</span>
                </div>
              </div>
            </a>
          ))}
        </div>

        {/* CTA Section */}
        <div style={{ background: 'var(--rt-surface)', border: '1px solid var(--rt-line)', borderRadius: 12, padding: 40, marginTop: 48, textAlign: 'center' }}>
          <h2 style={{ fontSize: 26, fontWeight: 700, marginBottom: 12 }}>Compliance automatisch überwacht</h2>
          <p style={{ color: 'var(--rt-fg-3)', fontSize: 16, maxWidth: 560, margin: '0 auto 28px', lineHeight: 1.6 }}>
            Mit RealSync Dynamics AI erhalten Sie automatische Audit-Reports für Ihr Unternehmen; kontinuierliches DSGVO-Monitoring mit Re-Scans und Drift-Warnungen ist Coming Soon.
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' as const }}>
            <a href="/audit" style={{ background: 'var(--rt-accent)', color: '#fff', borderRadius: 8, padding: '12px 24px', fontSize: 15, fontWeight: 600, textDecoration: 'none' }}>
              🔍 Kostenloser Website-Audit
            </a>
            <a href="/pricing" style={{ background: 'var(--rt-surface-2)', color: 'var(--rt-fg-0)', borderRadius: 8, padding: '12px 24px', fontSize: 15, fontWeight: 600, textDecoration: 'none' }}>
              Preise ansehen
            </a>
          </div>
        </div>
      </div>
    </div>
  );
      }
