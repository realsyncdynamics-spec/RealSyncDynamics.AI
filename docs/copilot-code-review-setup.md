# Copilot Code Review – Setup für RealSyncDynamics.AI

## 1. Custom Instructions
Die Datei `.github/copilot-instructions.md` ist bereits angelegt.  
Copilot liest sie automatisch bei Reviews.

## 2. Automatische Reviews per Ruleset aktivieren

1. Gehe zu **Repository → Settings → Rules → Rulesets**
2. **New ruleset → New branch ruleset**
3. Name: `Copilot Auto Review on main`
4. Enforcement: **Active**
5. Target branches: Include default branch (`main`)
6. Branch rules:
   - ☑ Automatically request Copilot code review
   - ☑ Review new pushes (optional)
   - □ Review draft pull requests (optional, empfohlen aus)
7. Speichern

## 3. Review Effort & Severity

Repository → Settings → Copilot → Code review:
- Review effort: **Balanced** (oder Adaptive)
- Filter comments by severity: **Show medium and high** (empfohlen)

## 4. Voraussetzungen
- Mindestens ein Copilot Business oder Enterprise Seat im Account/Org
- Copilot Code Review Feature in den Org-/Enterprise-Policies aktiviert

## 5. Test
Erstelle einen kleinen PR gegen `main` – Copilot sollte automatisch als Reviewer erscheinen und einen Kommentar mit Summary + Findings hinterlassen.
