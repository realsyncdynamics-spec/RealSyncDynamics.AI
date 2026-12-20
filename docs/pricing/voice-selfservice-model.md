# Self-Service: Minutenpakete und Avatar

Stand: 20.12.2026, Europe/Berlin. Ergänzung des bestehenden Entwurfs #2701.

Die verbindliche Einstiegsentscheidung und die sechs Minutenstufen stehen in
`shared/pricing.ts` unter `VOICE_STANDALONE_OFFERS`. Ein monatliches Paket und
das einmalige `VOICE_STANDALONE_TOPUP` sind getrennte Angebote. Geldbeträge
werden ausschließlich aus dieser Quelle angezeigt. Der vorliegende Folgecommit
ändert keine vorhandenen Paketpreise oder Kontingente.

`VOICE_STANDALONE_AVATAR` beschreibt eine optionale Erweiterung. `priceEur` und
`billing` bleiben `null`, bis die Entscheidung vorliegt. Null bedeutet unbekannt,
nicht kostenlos. Der Avatar und das Zusatzguthaben bleiben außerhalb des
Abo-Lookups und sind nicht buchbar. Die bestehende Route `/phonebot/start`
zeigt den Avatar als Vorschau ohne Kauf- oder Aktivierungsschaltfläche.

## Gemeinsame Bot-Basis

Das vorgegebene Zielmodell nutzt `public.bots` für Telefon,
Website-Live-Avatar, Webchat, WhatsApp, E-Mail und interne Prozesse.
Minutenpakete, Zusatzguthaben und Avatar sollen über die vorhandenen
Mandanten-/Bot-Zuordnungen laufen. Dieser Entwurf legt keine zweite Bot-Tabelle,
keinen parallelen Checkout und keinen neuen Telefonieanbieter an.

Der Code bildet dieses Ziel noch nicht vollständig ab:
`src/features/bots/types.ts` kennt derzeit `chat`, `voice`, `telegram` und
`whatsapp`; `Bot.channel` ist ein einzelner Kanal. Daraus folgt keine Freigabe
aller sechs gewünschten Dienste. Der tatsächliche Produktstatus bleibt aus
`src/product/implementation-status.ts` abzuleiten; Telefonie ist dort noch
`coming-soon`. Avatar-, E-Mail- und Prozess-Anbindung sowie gemeinsame
Kanalzuordnungen müssen vor einer entsprechenden Produktzusage geprüft werden.
Kanal-Enums und Datenbankschema werden in diesem Preisentwurf nicht geändert.

## Vor der Aktivierung offen

- Bestehenden Freigabepfad aus `supabase/functions/stripe-checkout/VOICE-AGENT.md`
  abschließen: neue additive Minutenberechtigungen, Stripe-Testmodus,
  idempotente Zahlung/Verlängerung, Erschöpfung und Erstattung.
- Zusatzguthaben: Verbrauchsreihenfolge, Gültigkeit und Monatswechsel entscheiden
  und atomar im bestehenden Verbrauchspfad nachweisen.
- Avatar: Preis, Abrechnung und serverseitige Berechtigung je Bot entscheiden;
  keinen Browser-Schalter als bezahlte Berechtigung behandeln.
- Alle gewünschten Kanäle gegen vorhandene Implementierungen und Mandantentrennung
  abgleichen. Textnachrichten nicht ungeprüft als Gesprächsminuten abrechnen.
- VVA-Onboarding und Vertriebsoberflächen auf dieselbe Preisquelle abstimmen.

Die Entwicklung ist autorisiert. Produktionsmerge, Deploy, Migration und
Stripe-Live-Aktivierung sind hier nicht ausgeführt.
