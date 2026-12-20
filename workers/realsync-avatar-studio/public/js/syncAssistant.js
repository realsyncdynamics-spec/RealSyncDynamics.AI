/**
 * RealSync Dynamics AI — KI-Assistent SYNC
 * Controlled, validated natural-language German assistant executing real actions on project state.
 * Never executes arbitrary code; strictly invokes whitelisted, undoable Builder actions.
 */

export class SyncAssistant {
  constructor({ store, actions }) {
    this.store = store;
    this.actions = actions; // Validated action callbacks wired by app.js
    this.messages = [
      {
        role: 'assistant',
        text: 'Hallo! Ich bin SYNC, dein RealSync-Assistent. Sag mir einfach auf Deutsch, was ich anpassen soll – z. B. „Entferne den Hintergrund“, „Ändere das Video auf Hochformat“ oder „Erstelle einen Avatar für meine Handwerker-Webseite“.'
      }
    ];
  }

  /**
   * Parses natural German intent and runs validated actions with Undo & Cost transparency
   */
  async handleUserCommand(rawInput) {
    const text = (rawInput || '').trim();
    if (!text) return null;

    this.messages.push({ role: 'user', text });
    const q = text.toLowerCase();

    let reply = '';
    let highlightTool = '';
    const costEur = '0,00 € (lokale RealSync-Verarbeitung)';

    try {
      // 1. Undo / Rückgängig
      if (q.includes('rückgängig') || q.includes('zurück') || q === 'undo') {
        const undone = this.store.undo();
        reply = undone
          ? `Ich habe die letzte Änderung („${undone}“) rückgängig gemacht.`
          : 'Es gibt aktuell keinen weiteren Schritt zum Rückgängigmachen.';
      }
      // 2. Hintergrund entfernen
      else if (q.includes('hintergrund') && (q.includes('entfern') || q.includes('freistell') || q.includes('transparent'))) {
        highlightTool = 'image';
        await this.actions.removeBackground();
        reply = `Der Hintergrund wurde lokal per neuronaler Personen-Freistellung entfernt und auf transparent gesetzt. Kosten: ${costEur}.`;
      }
      // 3. Hochformat / 9:16 / Reels / TikTok
      else if (q.includes('hochformat') || q.includes('9:16') || q.includes('reel') || q.includes('tiktok')) {
        highlightTool = 'video';
        this.store.mutate((s) => {
          s.aspectRatio = '9:16';
        }, 'SYNC: Hochformat 9:16');
        reply = 'Das Ausgabeformat wurde auf 9:16 Hochformat (720×1280 / 1080×1920 für Reels & TikTok) umgestellt.';
      }
      // 4. Querformat / 16:9 / YouTube
      else if (q.includes('querformat') || q.includes('16:9') || q.includes('youtube')) {
        highlightTool = 'video';
        this.store.mutate((s) => {
          s.aspectRatio = '16:9';
        }, 'SYNC: Querformat 16:9');
        reply = 'Das Ausgabeformat wurde auf 16:9 Querformat umgestellt.';
      }
      // 5. Quadrat / 1:1 / Instagram 4:5
      else if (q.includes('quadrat') || q.includes('1:1')) {
        highlightTool = 'video';
        this.store.mutate((s) => (s.aspectRatio = '1:1'), 'SYNC: Format 1:1');
        reply = 'Das Format wurde auf 1:1 Quadrat geändert.';
      }
      // 6. Handwerker-Webseite / Branchenvorlagen
      else if (q.includes('handwerk')) {
        highlightTool = 'script';
        this.store.applyIndustryTemplate('tpl-handwerk');
        reply = 'Ich habe die Vorlage „Handwerksbetriebe“ geladen – inklusive Handwerker-Styling, Werkstatt-Hintergrund und Begrüßungsskript.';
      } else if (q.includes('gastro') || q.includes('restaurant')) {
        highlightTool = 'script';
        this.store.applyIndustryTemplate('tpl-gastro');
        reply = 'Die Branchenvorlage „Gastronomie“ (inkl. 9:16 Reel-Skript & Abend-Styling) ist jetzt aktiv.';
      } else if (q.includes('arzt') || q.includes('praxis') || q.includes('medizin')) {
        highlightTool = 'script';
        this.store.applyIndustryTemplate('tpl-arztpraxis');
        reply = 'Die Vorlage „Arztpraxen“ mit ruhiger Ansprache und Praxis-Hintergrund wurde eingerichtet.';
      } else if (q.includes('kanzlei') || q.includes('anwalt') || q.includes('rechtsanw')) {
        highlightTool = 'script';
        this.store.applyIndustryTemplate('tpl-kanzlei');
        reply = 'Die Kanzlei-Vorlage für Rechtsanwälte wurde geladen.';
      }
      // 7. Dunkelblauer Anzug / Kleidung ändern (unterstützt Foto-Avatar UND 3D-Avatar!)
      else if (q.includes('anzug') || q.includes('blazer') || q.includes('sakko') || q.includes('kleidung') || q.includes('outfit')) {
        highlightTool = 'styling';
        const isBlue = q.includes('blau') || q.includes('navy');
        const isBordeaux = q.includes('rot') || q.includes('bordeaux');
        const jacketHex = isBordeaux ? '#471525' : isBlue ? '#142d5e' : '#1e2430';
        const onPhoto = this.store.state.avatarRepresentation !== '3d-model' && !q.includes('3d');
        this.store.mutate((s) => {
          if (onPhoto) {
            s.imageAdjustments.photoSuitPreset = isBordeaux ? 'bordeaux' : isBlue ? 'navy' : 'anthracite';
            s.imageAdjustments.photoSuitHex = jacketHex;
            s.imageAdjustments.photoSuitStrength = 84;
          } else {
            s.avatarRepresentation = '3d-model';
            s.styling.outfitId = 'business-suit';
            s.styling.jacketHex = jacketHex;
            s.styling.shirtHex = '#f8fafc';
          }
        }, 'SYNC: Kleidungsfarbe angepasst');
        reply = onPhoto
          ? `Ich habe das Sakko direkt auf deinem Foto-Avatar auf ${isBordeaux ? 'Bordeaux' : isBlue ? 'Navy-Dunkelblau' : 'Anthrazit'} (${jacketHex}) umgefärbt – Hemd, Reversfalten und Hautton bleiben natürlich erhalten. Kosten: ${costEur}.`
          : `Ich habe deinem 3D-Avatar einen Business-Anzug (${jacketHex}) mit weißem Hemd angezogen. Kosten: ${costEur}.`;
      }
      // 7b. Bildfläche erweitern (Outpainting)
      else if (q.includes('erweiter') || q.includes('outpaint') || q.includes('breitbild')) {
        highlightTool = 'image';
        this.store.mutate((s) => {
          s.imageAdjustments.outpaintMode = 'wide-16-9';
          s.aspectRatio = '16:9';
        }, 'SYNC: Bildfläche auf 16:9 erweitert');
        reply = `Ich habe dein Porträtfoto per lokalem Smart-Outpainting seitlich weich auf 16:9 Breitbild erweitert. Kosten: ${costEur}.`;
      }
      // 8. Business-Avatar aus Foto erstellen
      else if (q.includes('business-avatar') || (q.includes('erstell') && q.includes('avatar'))) {
        highlightTool = 'avatar';
        this.store.mutate((s) => {
          s.avatarRepresentation = '2.5d-relief';
          s.studio.backgroundId = 'realsync-office';
          s.motion.preset = 'professional';
          s.motion.smile = 0.48;
          s.styling.glassesMode = 'off';
        }, 'SYNC: Business-Avatar eingerichtet');
        reply = 'Dein Business-Avatar im RealSync Executive Studio mit professioneller Mimik ist eingerichtet. Du kannst links unter „Dateien hochladen“ jederzeit dein eigenes Porträtfoto wählen.';
      }
      // 8b. Augen kleiner / Blick fokussieren / Förmlicher & seriöser Ausdruck
      else if (
        q.includes('auge') ||
        q.includes('förmlich') ||
        q.includes('seriös') ||
        q.includes('ernst') ||
        q.includes('souverän') ||
        q.includes('kiefer')
      ) {
        highlightTool = 'face';
        const wantsSmallerEyes = q.includes('klein') || q.includes('auge');
        const wantsSerious = q.includes('ernst') || q.includes('markant');
        this.store.mutate((s) => {
          if (!s.faceSculpt) s.faceSculpt = {};
          if (wantsSerious) {
            s.faceSculpt = {
              preset: 'serious',
              eyeSize: -34,
              eyeFocus: 58,
              eyeSpacing: -5,
              formalCompose: 86,
              browFocus: 44,
              jawSculpt: 28
            };
            s.motion.preset = 'professional';
            s.motion.smile = 0.16;
            s.motion.eyebrows = 0.06;
          } else {
            s.faceSculpt = {
              preset: 'formal',
              eyeSize: wantsSmallerEyes ? -32 : -28,
              eyeFocus: 52,
              eyeSpacing: -4,
              formalCompose: 74,
              browFocus: 36,
              jawSculpt: 24
            };
            s.motion.preset = 'professional';
            s.motion.smile = 0.28;
            s.motion.eyebrows = 0.10;
          }
        }, 'SYNC: Kleinere Augen & förmlicher Ausdruck');
        reply =
          'Ich habe die Augen verkleinert, den Oberlid-Fokus beruhigt und den Gesichtsausdruck förmlicher und souveräner eingestellt. Im Reiter „Gesicht & Augen“ unter Schritt 1 kannst du jeden Regler feinabstimmen.';
      }
      // 9. Freundlicher wirken / Lächeln
      else if (q.includes('freundlich') || q.includes('lächel') || q.includes('sympathisch')) {
        highlightTool = 'motion';
        this.store.mutate((s) => {
          s.motion.preset = 'friendly';
          s.motion.smile = 0.80;
          s.motion.eyebrows = 0.25;
          s.motion.nod = 0.28;
        }, 'SYNC: Freundlichere Mimik');
        reply = 'Ich habe das Lächeln auf 80 % erhöht und die Voreinstellung „Freundlich“ mit leichtem Nicken aktiviert.';
      }
      // 10. 30 Sekunden Werbevideo erstellen
      else if (q.includes('30 sekunden') || q.includes('werbevideo') || (q.includes('video') && q.includes('erstell'))) {
        highlightTool = 'video';
        this.store.mutate((s) => {
          s.appMode = 'video';
          s.scenes = [
            {
              id: 'scn_ad_1',
              title: '1. Aufmerksamkeit (0–10s)',
              duration: 10,
              transition: 'fade',
              script: 'Kennen Sie das? Kunden besuchen Ihre Webseite, haben eine kurze Frage – und springen ohne Kontaktaufnahme wieder ab.',
              avatarRepresentation: s.avatarRepresentation,
              backgroundId: s.studio.backgroundId,
              cameraPreset: 'closeup',
              audioUrl: '',
              subtitleText: 'Verlieren Sie keine Webseiten-Besucher mehr ohne Antwort.'
            },
            {
              id: 'scn_ad_2',
              title: '2. Ihre Lösung (10–20s)',
              duration: 10,
              transition: 'fade',
              script: 'Mit Ihrem persönlichen digitalen Avatar begrüßen Sie Besucher rund um die Uhr persönlich und beantworten die wichtigsten Fragen sofort.',
              avatarRepresentation: s.avatarRepresentation,
              backgroundId: s.studio.backgroundId,
              cameraPreset: 'upperbody',
              audioUrl: '',
              subtitleText: 'Persönliche Begrüßung & Beratung – 24 Stunden am Tag.'
            },
            {
              id: 'scn_ad_3',
              title: '3. Handlungsaufruf (20–30s)',
              duration: 10,
              transition: 'fade',
              script: 'Starten Sie jetzt Ihre unverbindliche Vorschau und setzen Sie Ihren digitalen Mitarbeiter direkt auf Ihrer Webseite ein!',
              avatarRepresentation: s.avatarRepresentation,
              backgroundId: s.studio.backgroundId,
              cameraPreset: 'moderation',
              audioUrl: '',
              subtitleText: 'Jetzt kostenfreie Vorschau starten!'
            }
          ];
          s.activeSceneIndex = 0;
        }, 'SYNC: 30s Werbevideo (3 Szenen)');
        this.actions.openTimeline();
        reply = 'Ich habe ein 30-Sekunden-Werbevideo mit 3 abgestimmten Szenen (je 10 s: Hook, Lösung, Handlungsaufruf) in der Zeitleiste angelegt. Klicke unten auf „▶ Wiedergabe“, um es direkt anzusehen!';
      }
      // 11. Firmenlogo einfügen
      else if (q.includes('logo')) {
        highlightTool = 'styling';
        this.actions.triggerLogoUploadOrDefault();
        reply = 'Ich habe eine verschiebbare Firmenlogo-Ebene oben rechts auf der Arbeitsfläche eingefügt. Du kannst dort auch dein eigenes PNG-Logo auswählen.';
      }
      // 12. Sonnenbrille an / aus
      else if (q.includes('brille')) {
        highlightTool = 'styling';
        const turnOff = q.includes('ohne') || q.includes('aus') || q.includes('ab');
        this.store.mutate((s) => {
          s.styling.glassesMode = turnOff ? 'off' : 'dark';
        }, 'SYNC: Brille umgeschaltet');
        reply = turnOff ? 'Die Brille wurde abgenommen.' : 'Die Sonnenbrille wurde aufgesetzt.';
      }
      // Fallback helpful guidance
      else {
        highlightTool = 'upload';
        reply =
          'Ich kann folgende Aktionen direkt für dich im Projekt ausführen:\n' +
          '• „Entferne den Hintergrund“\n' +
          '• „Erstelle ein 30 Sekunden langes Werbevideo“\n' +
          '• „Ändere das Video auf Hochformat“\n' +
          '• „Gib meinem Avatar einen dunkelblauen Anzug“\n' +
          '• „Lass meinen Avatar freundlicher wirken“\n' +
          '• „Füge mein Firmenlogo ein“\n' +
          '• „Erstelle einen Avatar für meine Handwerker-Webseite“';
      }
    } catch (err) {
      reply = `Aktion konnte nicht ausgeführt werden: ${err.message || err}`;
    }

    this.messages.push({ role: 'assistant', text: reply });
    if (highlightTool && this.actions.highlightTool) {
      this.actions.highlightTool(highlightTool);
    }
    return { reply, highlightTool };
  }
}
