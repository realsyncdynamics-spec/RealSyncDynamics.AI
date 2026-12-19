import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

/** Lokale Hörprobe. Kein Provider, kein Zugriff auf Anrufdaten oder Rufnummern. */
export function VoiceBetaPreview({ text }: { text?: string }) {
  const [draft, setGreeting] = useState('Guten Tag, hier ist der KI-Assistent. Wie kann ich Ihnen helfen?');
  const greeting = text ?? draft;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [choice, setChoice] = useState('');
  const [message, setMessage] = useState('');
  const current = useRef<SpeechSynthesisUtterance | null>(null);
  const voice = voices.find(v => v.voiceURI === choice) ?? voices[0];

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) return;
    const load = () => setVoices(synth.getVoices().filter(v => v.localService && /^de(-|$)/i.test(v.lang)));
    load();
    synth.addEventListener('voiceschanged', load);
    return () => {
      synth.removeEventListener('voiceschanged', load);
      if (current.current) {
        current.current = null;
        synth.cancel();
      }
    };
  }, []);

  function listen() {
    if (!voice || !greeting.trim()) return;
    const synth = window.speechSynthesis;
    if (current.current) synth.cancel();
    const sample = new SpeechSynthesisUtterance(greeting.trim());
    sample.voice = voice;
    sample.lang = voice.lang;
    current.current = sample;
    const finish = (text: string) => {
      if (current.current !== sample) return;
      current.current = null;
      setMessage(text);
    };
    sample.onend = () => finish('Hörprobe beendet.');
    sample.onerror = () => finish('Wiedergabe fehlgeschlagen. Prüfe die installierten Stimmen.');
    setMessage('Hörprobe läuft …');
    try {
      synth.speak(sample);
    } catch { finish('Diese Stimme konnte nicht gestartet werden.'); }
  }

  return (
    <section className="space-y-4 border border-titanium-800 p-4 text-sm text-titanium-200" aria-label="Voice-Vorschau">
      <h2 className="font-semibold">Begrüßung ausprobieren</h2>
      <p>Die Vorschau nutzt eine lokale Gerätestimme. Sie ändert keinen Bot und aktiviert keine Telefonie.</p>
      {text === undefined && <label className="block">Begrüßung
        <textarea className="mt-1 block w-full bg-obsidian-900 p-3" rows={3} maxLength={500}
          value={greeting} onChange={event => setGreeting(event.target.value)} />
      </label>}
      {voice ? <label className="block">Deutsche Stimme
        <select className="mt-1 block w-full bg-obsidian-900 p-2" value={voice.voiceURI}
          onChange={event => setChoice(event.target.value)}>
          {voices.map(v => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
        </select>
      </label> : <p>Keine lokale deutsche Stimme verfügbar. Installiere eine deutsche Systemstimme für die Hörprobe.</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={!voice || !greeting.trim()} onClick={listen}
          className="bg-[#00B8D4] px-3 py-2 text-obsidian-950 disabled:opacity-50">Anhören</button>
        {text === undefined && <>
        <button type="button" disabled={!greeting.trim()} className="border px-3 py-2" onClick={async () => {
          try {
            await navigator.clipboard.writeText(greeting);
            setMessage('Kopiert. Im Bot-Builder unter „Begrüßung“ einfügen und speichern.');
          } catch { setMessage('Bitte den Text im Feld markieren und manuell kopieren.'); }
        }}>Text kopieren</button>
        <Link className="p-2 underline" to="/app/bots">Meine Bots öffnen</Link>
        </>}
      </div>
      <p role="status">{message}</p>
    </section>
  );
}
