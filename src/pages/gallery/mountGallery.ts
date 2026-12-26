import { galleryPreset, galleryPresets, type GalleryPreset } from '../../../packages/siteos-core/src/render/gallery.ts';

const layers = [
  ['Szene', 'Raum, Material und Kamera für Ihre Branche.'],
  ['Licht', 'Schatten, Reflexe und Atmosphäre wie im Fotostudio.'],
  ['Inhalt', 'Ihre Texte, Angebote und Kontaktwege.'],
  ['Motion', 'Bewegung passend zum Motiv und zu Ihren Geräteeinstellungen.'],
] as const;

// Only editorial constants enter this markup. URL input is resolved against the catalog.
function motif(p: GalleryPreset) {
  return `<span class="rg-motif" data-art="${p.id}" style="--art:url('/gallery/${p.id}.webp');--font:${p.serif ? 'Georgia,serif' : 'system-ui,sans-serif'}">
    <small>${p.name} · ${p.industry}</small><strong>${p.headline}</strong></span>`;
}

export function mountGallery(root: HTMLElement) {
  const current = () => galleryPreset(new URLSearchParams(location.search).get('vorlage')) ?? galleryPresets[6];
  let selected = current();
  root.innerHTML = `
    <header class="rg-nav"><a href="/landingpage-builder">← Landingpage Builder</a><h1>3D-Vorlagen</h1></header>
    <main>
      <div class="rg-intro rg-wrap"><h2>Landingpages, die man anfassen möchte.</h2><p>Probieren Sie die Motive aus und gestalten Sie Ihre eigene Seite im Builder.</p><a href="#vorlagen">Vorlagen ansehen ↓</a></div>
      <section class="rg-stage" aria-label="Räumliche Vorlagenauswahl">
        ${galleryPresets.map(p => `<button type="button" class="rg-slide" data-pick="${p.id}" aria-label="${p.name} auswählen">${motif(p)}</button>`).join('')}
      </section>
      <nav class="rg-band" aria-label="Vorlagen">${galleryPresets.map(p => `<button data-pick="${p.id}">${p.name}</button>`).join('')}</nav>
      <div class="rg-wrap">
        <div class="rg-choice"><span aria-live="polite" data-title></span><a data-start>Mit dieser Vorlage starten →</a></div>
        <section id="vorlagen" aria-labelledby="rg-showroom"><h2 id="rg-showroom">${galleryPresets.length} Welten. Eine davon wird Ihre.</h2>
          <div class="rg-filter" role="group" aria-label="Nach Branche filtern"><button data-filter="alle" aria-pressed="true">Alle</button>
          ${galleryPresets.map(p => `<button data-filter="${p.id}" aria-pressed="false">${p.industry}</button>`).join('')}</div>
        </section>
        <section class="rg-grid" aria-label="Branchenvorlagen">
          ${[...galleryPresets.slice(6).reverse(), ...galleryPresets.slice(0,6)].map(p=>`<button data-detail="${p.id}" class="rg-card"><span class="rg-frame">${motif(p)}</span><span class="rg-info"><small>${p.industry}</small><b>${p.name}</b><span>${p.description}</span></span></button>`).join('')}
        </section>
        <section class="rg-layers"><div><small>So entsteht Ihre Seite</small><h2>Vier Ebenen. Ein Erlebnis.</h2><p>Entdecken Sie am Werkstattmotiv, wie sich die Ebenen ergänzen.</p>
          ${layers.map(([name,desc],i)=>`<button data-layer="${i}"><small>0${i+1}</small><span><b>${name}</b>${desc}</span></button>`).join('')}
        </div><div class="rg-stack" aria-hidden="true">${layers.map(([name],i)=>`<div data-sheet="${i}" style="--i:${i}"><span>${name}</span></div>`).join('')}</div></section>
        <section class="rg-benefits" aria-label="Bedienung">${[['Mobil zuerst','Die Motive lassen sich auch auf dem Smartphone auswählen.'],['Vorlage ausprobieren','Wechseln Sie zwischen den Motiven direkt auf der Bühne.'],['Bewegung steuern','Die Bühne reagiert auf Ihre Auswahl.'],['Selbst pflegbar','Im Builder bearbeiten Sie die Beschreibung für Ihren Betrieb.']].map(([title,desc])=>`<div><b>${title}</b><p>${desc}</p></div>`).join('')}</section>
      </div>
    </main>
    <footer class="rg-nav"><span>RealSync Dynamics &amp; AI</span><a href="/impressum">Impressum</a><a href="/datenschutz">Datenschutz</a></footer>
    <dialog aria-labelledby="rg-detail-name"><div data-detail-body></div><form method="dialog"><button>Schließen</button></form></dialog>`;

  const dialog = root.querySelector('dialog')!;
  const href = (p: GalleryPreset) => '/build?kind=landing&vorlage=' + p.id;
  const stage = root.querySelector<HTMLElement>('.rg-stage')!;
  const slides = Array.from(stage.querySelectorAll<HTMLButtonElement>('.rg-slide'));
  const order = ['praxis-lumen','aurum','ignite','kinetik','paragraf','torque','salon-nuance','atelier','terroir','rennwerk'];
  function draw() {
    const center = order.indexOf(selected.id);
    for (const slide of slides) {
      const half = Math.floor(order.length / 2);
      const offset = (order.indexOf(slide.dataset.pick!) - center + order.length + half) % order.length - half;
      slide.hidden = Math.abs(offset) > 2;
      slide.style.setProperty('--pos', String(offset));
      slide.style.setProperty('--depth', String(Math.abs(offset)));
      slide.style.zIndex = String(4 - Math.abs(offset));
      slide.setAttribute('aria-pressed', String(offset === 0));
    }
    for (const button of root.querySelectorAll<HTMLElement>('.rg-band button')) {
      button.setAttribute('aria-pressed', String(button.dataset.pick === selected.id));
    }
    root.querySelector('[data-title]')!.textContent = selected.name + ' · ' + selected.industry;
    root.querySelector('a[data-start]')!.setAttribute('href', href(selected));
  }
  function select(p: GalleryPreset) {
    selected = p;
    const url = new URL(location.href);
    url.searchParams.set('vorlage', p.id);
    history.replaceState(history.state, '', url);
    draw();
  }
  function detail() {
    root.querySelector('[data-detail-body]')!.innerHTML = motif(selected) +
      `<h2 id="rg-detail-name">${selected.name}</h2><p>${selected.description}</p><a href="${href(selected)}">Mit dieser Vorlage starten →</a>`;
    dialog.showModal();
  }
  function setLayer(index: string) {
    for (const button of root.querySelectorAll<HTMLElement>('[data-layer]')) button.setAttribute('aria-pressed', String(button.dataset.layer === index));
    for (const sheet of root.querySelectorAll<HTMLElement>('[data-sheet]')) sheet.classList.toggle('rg-active', sheet.dataset.sheet === index);
  }
  function click(event: MouseEvent) {
    const button = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!button) return;
    if (button.dataset.filter) {
      for (const card of root.querySelectorAll<HTMLButtonElement>('.rg-card')) {
        card.hidden = button.dataset.filter !== 'alle' && card.dataset.detail !== button.dataset.filter;
      }
      for (const filter of root.querySelectorAll<HTMLButtonElement>('[data-filter]')) {
        filter.setAttribute('aria-pressed', String(filter === button));
      }
    }
    if (button.dataset.layer) setLayer(button.dataset.layer);
    const p = galleryPreset(button.dataset.pick ?? button.dataset.detail ?? null);
    if (!p) return;
    const open = !!button.dataset.detail || (p === selected && button.classList.contains('rg-slide'));
    select(p);
    if (open) detail();
  }
  root.addEventListener('click', click);
  draw();
  setLayer('0');
  return () => { root.removeEventListener('click', click); root.replaceChildren(); };
}
