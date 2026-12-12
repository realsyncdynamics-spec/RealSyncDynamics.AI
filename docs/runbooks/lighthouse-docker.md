# Lighthouse lokal im Container

Voraussetzung: Docker Engine oder Docker Desktop, optional Docker Compose v2.
Das Image baut die SPA mit `SKIP_PRERENDER=1` und startet Vite Preview selbst.
Node 20 wie im Repo-Build (Debian Bookworm), Chromium und LHCI 0.14.0 sind im Image enthalten.
Die genaue Chromium- und Node-Patchversion kommt vom jeweiligen Image-Build;
für Vergleiche dasselbe gebaute Image auf demselben Host verwenden.

Der einfache Aufruf funktioniert aus jedem Arbeitsverzeichnis. Das Skript
prüft Docker, baut das Image und übergibt die UID/GID für beschreibbare Reports:

```bash
./run-lhci-docker.sh
./run-lhci-docker.sh mobile
./run-lhci-docker.sh all
```

`all` baut einmal und misst Desktop vor Mobile, ohne gleichzeitige Last durch
zwei Messungen. Bei einer fehlgeschlagenen Messung stoppt das Skript.

```bash
mkdir -p .lighthouseci
docker build -f Dockerfile.lighthouse -t realsync-lhci:local .
docker run --rm --init --shm-size=1g \
  --user "$(id -u):$(id -g)" \
  --mount "type=bind,source=$(pwd)/.lighthouseci,target=/app/.lighthouseci" \
  realsync-lhci:local desktop
```

Alternativ mit Compose:

```bash
mkdir -p .lighthouseci
LHCI_UID="$(id -u)" LHCI_GID="$(id -g)" \
  docker compose -f docker-compose.lighthouse.yml run --rm --build lighthouse
LHCI_UID="$(id -u)" LHCI_GID="$(id -g)" \
  docker compose -f docker-compose.lighthouse.yml --profile mobile \
  run --rm --build lighthouse-mobile
```

Die separate Datei `docker-compose.lighthouse-mobile.yml` ist alternativ als
Override nutzbar: `docker compose -f docker-compose.lighthouse.yml -f
docker-compose.lighthouse-mobile.yml run --rm --build lighthouse`. Dabei ebenfalls
`LHCI_UID` und `LHCI_GID` wie oben setzen.

Vite und Chromium laufen im selben Container; eine Portfreigabe am Host ist
nicht erforderlich. Der Container endet nach der Messung. Fehler beim Build,
Serverstart, der Messung oder blockierenden Assertions liefern einen Fehlercode.
Der Server wird auch beim Abbruch beendet.

Je Lauf entstehen HTML-/JSON-Reports, `manifest.json`, `preview-server.log`
und die LHCI-Rohdaten unter `.lighthouseci/desktop/run-*/` beziehungsweise
`.lighthouseci/mobile/run-*/`. Die Ausgabe erfolgt
lokal über das LHCI-Dateisystemziel, ohne öffentlichen Report-Upload.
Vorherige Läufe bleiben erhalten; `.lighthouseci/` wird nicht eingecheckt.

Gemessen werden `/`, `/pricing`, `/audit` und `/ki-bots`, jeweils zweimal.
LCP ≤ 2.500 ms und CLS ≤ 0,1 sind in beiden Profilen blockierende Assertions.
Weitere Grenzwerte stehen je Profil in der zugehörigen Konfiguration. Die Desktop-CI
verwendet dieselbe `lighthouserc.json` und erfasst damit ebenfalls `/ki-bots`.
`lighthouserc-mobile.json` verwendet dieselben Messziele,
mit mobilem Viewport (412 × 823, DPR 1,75) und simulierter mobiler Drosselung.
Die Desktop-Voreinstellung wird dort nicht übernommen. Es handelt sich um
Labormessungen, nicht um Felddaten oder einen INP-Nachweis.

Der Workflow `Lighthouse Docker` baut und prüft das Image auf zwei getrennten
Runnern (Desktop und Mobile). Beide Jobs laufen auch für Draft-PRs und behalten
ihren Fehlerstatus. HTML, JSON und Rohdaten werden jeweils als eigenes Artefakt
gesichert, auch nach fehlgeschlagenen Messungen. Der vorhandene Desktop-Workflow
bleibt unverändert bestehen. Die vollständigen HTML-/JSON- und Rohreports werden
vom separaten Docker-Workflow hochgeladen.

Container-Messungen können von Messungen direkt auf dem Host abweichen. Für
einen Vorher-nachher-Vergleich dieselbe Umgebung und Konfiguration verwenden.

Die Docker-spezifische Ignore-Datei hält lokale Umgebungsdateien, Schlüssel,
Abhängigkeiten und alte Reports aus dem Build-Kontext heraus. Es werden keine
lokalen Zugangsdaten oder Umgebungsdateien an den Container übergeben.

Prüfungen ohne Docker:

```bash
bash -n scripts/lighthouse/run-container.sh
bash -n run-lhci-docker.sh
node --test scripts/lighthouse/*.test.mjs
```
