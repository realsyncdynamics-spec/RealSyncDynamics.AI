import { useEffect, useRef, useState } from 'react';
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function SalesMedia() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [title, setTitle] = useState('Dein Auftritt. Deine Region.'),
    [line, setLine] = useState('Jetzt Termin vereinbaren'),
    [photo, setPhoto] = useState<ImageBitmap>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const recorder = useRef<MediaRecorder | null>(null);
  useEffect(
    () => () => {
      photo?.close();
    },
    [photo],
  );
  useEffect(
    () => () => {
      const r = recorder.current;
      if (r) {
        r.onstop = null;
        r.stream.getTracks().forEach((t) => t.stop());
      }
    },
    [],
  );
  function draw(t: number) {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#182437';
    ctx.fillRect(0, 0, 1080, 1350);
    if (photo) {
      const z =
        Math.max(1080 / photo.width, 1350 / photo.height) * (1 + t * 0.09);
      ctx.drawImage(
        photo,
        (1080 - photo.width * z) / 2,
        (1350 - photo.height * z) / 2,
        photo.width * z,
        photo.height * z,
      );
    }
    const g = ctx.createLinearGradient(0, 220, 0, 1350);
    g.addColorStop(0, '#0b112000');
    g.addColorStop(1, '#080e1bf5');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1080, 1350);
    ctx.fillStyle = '#f6cc85';
    ctx.fillRect(70, 965 - 50 * t, 130 + 200 * t, 8);
    ctx.font = 'bold 80px sans-serif';
    ctx.fillStyle = 'white';
    ctx.fillText(title, 70, 1090 - 50 * t, 940);
    ctx.font = '42px sans-serif';
    ctx.fillText(line, 70, 1190 - 50 * t, 940);
  }
  useEffect(() => {
    draw(0);
  }, [title, line, photo]);
  function clip() {
    let stream: MediaStream | undefined;
    try {
      if (!canvas.current || !MediaRecorder.isTypeSupported('video/webm'))
        throw Error();
      stream = canvas.current.captureStream(25);
      const r = new MediaRecorder(stream, { mimeType: 'video/webm' }),
        chunks: Blob[] = [];
      recorder.current = r;
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        r.stream.getTracks().forEach((t) => t.stop());
        setBusy(false);
        if (chunks.some((c) => c.size))
          download(new Blob(chunks, { type: 'video/webm' }), 'Kampagne.webm');
        else setError('Aufnahme fehlgeschlagen');
      };
      r.start();
      setBusy(true);
      setError('');
      const start = performance.now();
      function frame() {
        if (!canvas.current || r.state === 'inactive') return;
        const t = Math.min(1, (performance.now() - start) / 6000);
        draw(t);
        if (t < 1) requestAnimationFrame(frame);
        else r.stop();
      }
      frame();
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      setBusy(false);
      setError('WebM-Aufnahme in diesem Browser nicht verfügbar.');
    }
  }
  return (
    <div className="sa-grid">
      <canvas
        ref={canvas}
        width="1080"
        height="1350"
        style={{ width: '100%', maxWidth: 340 }}
      />
      <fieldset disabled={busy}>
        <h3>Social-Motiv · 4:5</h3>
        <p>Foto, Text und Kamerafahrt. Die Verarbeitung läuft im Browser.</p>
        <label>
          Foto bis 10 MB
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                if (
                  f.size > 10000000 ||
                  !['image/jpeg', 'image/webp', 'image/png'].includes(f.type)
                )
                  throw Error();
                setPhoto(await createImageBitmap(f));
                setError('');
              } catch {
                setError('Bitte ein kleineres PNG, JPEG oder WebP wählen.');
              }
            }}
          />
        </label>
        <label>
          Titel
          <input
            value={title}
            maxLength={54}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <label>
          Aufruf
          <input
            value={line}
            maxLength={75}
            onChange={(e) => setLine(e.target.value)}
          />
        </label>
        <button
          onClick={() =>
            canvas.current?.toBlob((b) => b && download(b, 'Kampagne.png'))
          }
        >
          PNG speichern
        </button>
        {typeof MediaRecorder !== 'undefined' &&
          MediaRecorder.isTypeSupported?.('video/webm') &&
          typeof HTMLCanvasElement.prototype.captureStream === 'function' && (
            <button onClick={clip}>
              {busy ? 'Aufnahme läuft …' : '6 Sekunden WebM'}
            </button>
          )}
        <p role="status">{error}</p>
      </fieldset>
    </div>
  );
}
