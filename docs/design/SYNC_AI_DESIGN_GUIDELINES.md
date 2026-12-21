# Sync.AI Design Guidelines — öffentlicher RealSync-Auftritt

**Stand:** 2026-12-21  
**Status:** Verifiziert (Owner-Freigabe) · Implementierung Preview-Branch  
**Referenz:** https://syncai.grok.me/  
**Ziel-Domain:** https://realsyncdynamicsai.de/ (Apex-Deploy gesondert freigeben)

## Entscheidung

Die Regel „kein Blau / Hard-Edge Obsidian-Titanium als alleinige öffentliche
Designsprache“ (Farbregel 26.11.2026) wird für den **neuen öffentlichen
RealSync-Auftritt** ersetzt. Verbindliche Referenz ist die bestehende Sync.AI-
Seite auf Grok Space — **ohne** iFrame und **ohne** Weiterleitung.

Die Governance-/App-Shell kann Hard-Edge-Tokens behalten, bis eine gemeinsame
Skin-Migration abgeschlossen ist (`AGENTS.md`).

## Visuelle Vorgaben

| Element | Vorgabe |
|---|---|
| Hintergrund | Weißer High-Gloss, subtile Reflexionen/Atmosphäre |
| Akzent | Security-Blau gezielt (CTAs, Markenlinien) — kein Purple-Default |
| Typografie | Große, moderne Display-/Textpaare; Metadaten dürfen Monospace bleiben |
| Motion | Cinematic, dezent; SYNC als animierter 3D-Markenassistent |
| Layout | Schlank, verständlich für KMU; keine überladenen Karten im Hero |
| Responsive | Desktop und Mobil gleichwertig |

## Produktstruktur auf der öffentlichen Fläche

Vier gleichwertige Linien behalten: KI-Bots/Voice · App Builder · Governance OS ·
Claude Code Optimizer. Sync.AI-Webseite (499 € + optional 49 € Betreuung) und
Voice Self-Service (49 € / 100 Min.) klar trennen.

## Nicht tun

- Grok Space per Redirect oder iFrame einbinden
- Preise außerhalb `shared/pricing.ts` erfinden
- Apex-/DNS-Änderungen ohne Owner-Freigabe
- Alte Landing-Dateien als Löschbeleg missbrauchen

## Umsetzungspfad

1. Preview-Branch: Skin/Routen hinter Feature-Flag oder Host-Switch  
2. Assets und Motion aus Referenz nachbauen  
3. Cloudflare Pages Preview abnehmen  
4. Produktionsdeploy nur mit ausdrücklicher Owner-Freigabe  
