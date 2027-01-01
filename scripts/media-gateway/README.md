# RealSync Media Gateway – P1 Inhouse-Medienpilot (offline)

Kein neuer API-Endpunkt, kein Kundenprodukt, keine Cloud-Anbindung und keine Serverinstallation. 
Dieses ausführbare Pilot-Werkzeug nimmt ein autorisiertes lokales MP4 und eine SRT entgegen,
prüft Größe/Dauer/Untertitel, erzeugt drei Formate mit eingebetteter zuschaltbarer deutscher
Untertitelspur und protokolliert Herkunft, Prüfsummen, Formate und Bearbeitungsdauer.
Audio wird nur aus der vorliegenden Datei übernommen. Das Bild bleibt vollständig erhalten
(Pillar-/Letterbox statt Zuschnitt). Ergebnisse bleiben `review_required`; Veröffentlichung
und externe Generierung sind nicht implementiert.

## Ausführung

Linux mit Python >= 3.11 und vorhandenem FFmpeg/FFprobe mit H.264/AAC/mov_text. Keine Pakete
installieren, keine Kundenmedien, keine API-Keys. Als unprivilegierter Bediener in einem
privaten lokalen Arbeitsverzeichnis (keine vertraulichen Dateinamen oder Inhalte ins Repo):

```bash
python3 -m unittest discover -s scripts/media-gateway -p 'test_*.py' -v
mkdir -p "$HOME/media-pilot"
python3 scripts/media-gateway/pilot.py --video /pfad/preview.mp4 \
  --subtitles /pfad/preview.srt --output-dir "$HOME/media-pilot/job-001"
```

Der neue Ausgabeordner enthält `preview-9x16.mp4`, `preview-16x9.mp4`, `preview-1x1.mp4`
und `manifest.json`. Kein Überschreiben. Der Lock gilt für dasselbe private Elternverzeichnis;
ein künftiger Worker muss die globale Parallelität zusätzlich steuern. Ein Thread je
FFmpeg-Codec, Timeout pro Export, beschränkte Ein-/Ausgabe, kein URL-/Netzwerkprotokoll.
Die Prozessgrenzen sind **kein** Ersatz für eine Container-Sandbox, Host-CPU/RAM-Limits, 
Storage-Quotas oder aktuelle Lastmessung. Bei Fehlern werden Pilot-Ausgaben verworfen.
Bei einem harten Prozessabbruch darf ein Restordner nicht als fertig gelten.

## Vor dem VPS-Pilot (P0)

Read-only-Inventur durch einen autorisierten Operator: UTC/Zeit, Uptime, RAM, Swap,
Dateisystem inkl. Inodes, Docker-Projekte, Container/Ressourcen, Ports, Backupstatus
und 7-/30-Tage-Auslastung. Beispiel:
`date -u; uptime; free -h; df -h /; df -ih /; docker compose ls; docker ps; docker stats --no-stream; docker system df; ss -lnt`.
Keine Secrets, .env, Kundendaten oder vollständige Docker-Inspektion exportieren. 
Kein Worker solange die aktuelle Kapazität nicht verifiziert ist. Startziel nach Freigabe:
ein Auftrag gleichzeitig, reservierte CPU/RAM-Grenzen, private temporäre Ablage, keine Ports,
kein Zugriff auf Docker-Socket, Abbruch/Timeout, keine automatischen Retries.

## Anschluss an die vorhandene RealSync-Architektur (explizit noch nicht implementiert)

- `supabase/functions/ai-gateway/handler.ts`: vorhandene Auth-, Entitlement-, Policy-, 
  Quota- und Evidence-Kette. Bildpfad `generate_image` bleibt unverändert; dessen 
  Aufruf-/Token-Quota ist kein USD-Medienbudget.
- `supabase/functions/_shared/cost-cap.ts` und 
  `supabase/migrations/20261030001500_cost_ledger_atomic_reserve.sql`:
  `cost_check_and_reserve` akzeptiert ausschließlich `llm_input`/`llm_output`. 
  Diese Werte dürfen für Video/Bilder nicht zweckentfremdet werden. Auch fünfminütige
  LLM-Reservierungen passen nicht ungeprüft zu asynchronen Medienaufträgen.
- Medienkosten brauchen eine separat freigegebene Erweiterung des kanonischen Ledgers
  (validierte USD-Schätzung, atomare Reservierung, Zeitgrenze, Idempotenz, Settlement/
  Reconciliation, eindeutige Provider-ID, kein Retry bei unklarem Status). Keine zweite
  Budgettabelle oder Preise erfinden. Bis dahin: externe Generierung dauerhaft aus.
- Vor externem Provider: vertragliche Nutzung, Auftragsverarbeitung, Rechte,
  Verarbeitung/Retention prüfen und bestätigten Maximalbetrag mit expliziter Freigabe
  festhalten. Worker-Jobbindung, sichere Mandantenablage, Provenienz und frisch gelesener
  Kill-Switch müssen im bestehenden Gateway nachgewiesen sein. Keine Key-Durchreichung.
- Creative Studio bleibt im bestehenden Dashboard, kein zweites CRM. Die früheren
  Entwürfe #2269/#2271 sind geschlossen und nicht gemergt; kein neuer Edge-Endpunkt.
  Vor UI-Arbeit eigenständiger Hot-File-Abgleich und Abnahme.
- Nächste Schritte: isolierter VPS-Test erst nach P0 und Freigabe, dann Gate-/Ledger-Vertrag
  samt Negativ-, Parallel-, Replay- und Abbruchtests. Separater Draft für DB-/Security-
  Änderungen, keine Migration/kein Merge/Deploy durch dieses Paket.

`external_provider_cost_usd=0` bezeichnet ausschließlich nicht aufgerufene externe
Generatoren. Server-, Speicher- und Betriebsaufwand sind nicht gemessen und werden
nicht als kostenlos dargestellt.
