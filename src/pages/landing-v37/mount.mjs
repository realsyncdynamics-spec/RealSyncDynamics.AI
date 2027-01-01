// Local, reviewed V37 UI logic, mounted only within the public landing route.
export function mountV37(surface) {
 const abort = new AbortController();
 const observers = []; const timers = [];
 const actualDocument = window.document;
 const document = {
  querySelector: (selector) => surface.querySelector(selector),
  querySelectorAll: (selector) => surface.querySelectorAll(selector),
  getElementById: (id) => [...surface.querySelectorAll('[id]')].find((element) => element.id === id) || null,
  createElement: (...args) => actualDocument.createElement(...args),
  addEventListener: (type, listener) => actualDocument.addEventListener(type, listener, {signal: abort.signal}),
  documentElement: surface,
 };
 const listenWindow = (type, listener) => window.addEventListener(type, listener, {signal: abort.signal});
 const setInterval = (...args) => {const id=window.setInterval(...args);timers.push(id);return id};
 const setTimeout = (...args) => {const id=window.setTimeout(...args);timers.push(id);return id};
 function MutationObserver(...args){const observer=new window.MutationObserver(...args);observers.push(observer);return observer}
 function IntersectionObserver(...args){const observer=new window.IntersectionObserver(...args);observers.push(observer);return observer}
 function ResizeObserver(...args){const observer=new window.ResizeObserver(...args);observers.push(observer);return observer}
"use strict";
// Die Aktion endet in der Zeitzone Europe/Berlin zum 01.02.2027.
const promotionEnd = Date.parse("2027-02-01T00:00:00+01:00");
const promotionPackage = "Thüringen-Neukundenaktion";
const promotionExpired = "Die Neukundenaktion ist abgelaufen. Bitte prüfe die aktuelle Leistung und bestätige deine Anfrage erneut.";
function syncPromotion() {
  const active = Date.now() < promotionEnd;
  const select = document.querySelector("#package");
  const wasPromo = select?.value === promotionPackage;
  const dialog = document.querySelector("#waReview");
  const staleReview = !active && dialog?.open && dialog.dataset.promotion === "true";
  if (!active && wasPromo) select.value = "Essential";
  document.querySelectorAll("[data-promo]").forEach(node => {
    node.hidden = !active;
    if (node.tagName === "OPTION" && node.disabled === active) node.disabled = !active;
  });
  document.querySelectorAll("[data-standard]").forEach(node => { node.hidden = active; });
  document.documentElement.classList.toggle("campaign-active", active);
  if (!active && wasPromo) select.dispatchEvent(new Event("change", { bubbles:true }));
  if (staleReview) {
    document.querySelector("#reviewText").textContent = "";
    delete dialog.dataset.promotion;
    dialog.close();
  }
  if (!active && (wasPromo || staleReview)) document.querySelector("#formStatus").textContent = promotionExpired;
  return active;
}
if (syncPromotion()) {
  // Auch nach Mitternacht in einem offen gebliebenen Tab aktualisieren.
  setInterval(syncPromotion, 30000);
  document.addEventListener("visibilitychange", syncPromotion);
}
// Die Auswahl kann zwischen zwei Timer-Aufrufen ablaufen. Vor jedem Handoff
// erneut prüfen und nie unbemerkt eine andere Leistung übergeben.
function allowSelectedOffer() {
  const selectedPromo = document.querySelector("#package").value === promotionPackage;
  const active = syncPromotion();
  return active || !selectedPromo;
}

const stories={"doener": ["Gastronomie", "Musterkarte", "GASTRONOMIE", "Frisch vom\nSpieß.", "Speisekarte ansehen", "Döner", "Dürüm", "Designstudie mit beispielhaften Angaben. Eine kurze Karte zeigt auf dem Handy, was im Fladenbrot steckt.", [["Döner", "Knuspriges Brot, Salat, Rotkraut und Knoblauchsoße."], ["Dürüm", "Im dünnen Fladen gerollt, mit gegrilltem Gemüse."], ["Pizza", "Mit Tomaten, Mozzarella und gerösteten Paprika."]]], "barber": ["NEUHAUS BARBER", "Behandlungen     Kontakt", "BEAUTY & WELLNESS", "Dein Bart.\nDein Schnitt.", "Behandlungen ansehen", "Haarschnitt", "Bartpflege", "Designstudie mit beispielhaften Angaben. Warme Ledertöne und eine klare Auswahl für den nächsten Besuch.", [["Haarschnitt", "Wir besprechen Länge und Übergang direkt am Spiegel."], ["Bartpflege", "Konturen, warme Kompresse und etwas Bartöl."], ["Kombi", "Haarschnitt und Bartpflege in einem Termin."]]], "wicklein": ["WICKLEIN", "Werkstattservice     Kontakt", "HANDWERK & KFZ", "Was braucht\ndein Auto?", "Service auswählen", "Inspektion", "Räderwechsel", "Was du zur Inspektion, zum Räderwechsel oder zur Fehlersuche mitbringen solltest.", [["Inspektion", "Bitte bring Fahrzeugschein und Serviceheft mit."], ["Räderwechsel", "Teile uns vorab mit, ob die Räder eingelagert sind."], ["Fehlersuche", "Welche Leuchte blinkt und wann tritt das Problem auf?"]]], "hotel": ["Am Rennsteig", "Zimmer     Kontakt", "HOTELLERIE", "Aufwachen\nam Waldrand.", "Zimmer ansehen", "Waldzimmer", "Familienzimmer", "Designstudie mit beispielhaften Angaben. Ein Blick auf die Unterkunft, die Zimmer und den ersten Wandertag.", [["Waldzimmer", "Ein Doppelbett am Fenster mit Aussicht auf die Fichten."], ["Familienzimmer", "Zwei verbundene Räume mit Platz für Wanderschuhe und Gepäck."], ["Frühstück", "Für Frühstarter packen wir auf Wunsch ein Frühstück für unterwegs."]]], "kinetikvet": ["KinetikVet", "Praxisbesuch     Kontakt", "TIERARZT & GESUNDHEIT", "Vier Pfoten.\nViel Zeit.", "Praxisbesuch ansehen", "Erstbesuch", "Ankunft", "Designstudie mit beispielhaften Angaben. Eine Tierarztseite mit Tipps für den ersten Besuch mit Hund oder Katze.", [["Erstbesuch", "Bitte bring den Impfpass und vorhandene Befunde mit."], ["Ankunft", "Für Katzen ist ein ruhiger Wartebereich vorgesehen."], ["Terminwunsch", "Nenne uns Tierart und Anlass bei der Anmeldung."]]], "praxislab": ["Praxislab", "Sprechzeiten     Kontakt", "TIERARZT & GESUNDHEIT", "Willkommen\nin der Praxis.", "Sprechzeiten ansehen", "Vormittags", "Nachmittags", "Designstudie mit beispielhaften Angaben. Anmeldung, Sprechzeiten und Zugang auf einen Blick.", [["Vormittags", "Montag bis Freitag von 8 bis 12 Uhr."], ["Nachmittags", "Dienstag und Donnerstag von 15 bis 17 Uhr nach Vereinbarung."], ["Zugang", "Der stufenlose Eingang liegt auf der Hofseite."]]], "kanzlei": ["VINTAGE LEGAL", "Erstgespräch     Kontakt", "BERATUNG & KANZLEI", "Ihr Anliegen.\nUnser Gespräch.", "Erstgespräch ansehen", "Anliegen", "Unterlagen", "Designstudie mit beispielhaften Angaben. Klassische Typografie führt Schritt für Schritt zum ersten Kanzleigespräch.", [["Anliegen", "Beschreiben Sie kurz, worum es geht."], ["Unterlagen", "Eine chronologische Übersicht hilft beim ersten Gespräch."], ["Ablauf", "Umfang und Kosten klären wir vor der Mandatserteilung."]]], "daretech": ["DareTech", "Entwicklung     Kontakt", "TECHNOLOGIE", "Ideen im\nPraxistest.", "Entwicklung ansehen", "Entwurf", "Prototyp", "Designstudie mit beispielhaften Angaben. Eine Produktseite zeigt den Weg vom ersten Entwurf zum Prototyp.", [["Entwurf", "Wir zeichnen den wichtigsten Arbeitsschritt gemeinsam auf."], ["Prototyp", "Eine klickbare Oberfläche macht die Idee testbar."], ["Praxistest", "Das Team erprobt typische Aufgaben und meldet Hürden zurück."]]], "pawstudio": ["PawStudio", "Kollektion     Kontakt", "EINZELHANDEL", "Gut am\nHals.", "Kollektion ansehen", "Leder", "Farben", "Designstudie mit beispielhaften Angaben. Eine Produktstudie für Hundezubehör mit Materialauswahl und Größenhilfe.", [["Leder", "Naturbraunes Glattleder mit matter Messingschließe."], ["Farben", "Die Kollektion kombiniert Cognac, Sand und Graphit."], ["Größenhilfe", "Vergleiche die Maße mit einem gut passenden Halsband."]]], "anthony": ["DJ ANTHONY", "Events     Kontakt", "MUSIK & EVENTS", "Bis zum\nMorgen.", "Events ansehen", "Clubnacht", "Hochzeit", "Designstudie mit beispielhaften Angaben. Licht, Clubatmosphäre und passende Musik für drei Arten von Veranstaltungen.", [["Clubnacht", "Ein Set zwischen House und treibendem Techno."], ["Hochzeit", "Vom ersten Tanz bis zur letzten Zugabe mit euren Lieblingssongs."], ["Firmenfeier", "Dezenter Empfang und ein tanzbarer Ausklang."]]], "craftseller": ["CraftSeller", "Keramik     Kontakt", "EINZELHANDEL", "Von Hand\ngeformt.", "Keramik ansehen", "Tassen", "Schalen", "Designstudie mit beispielhaften Angaben. Eine kleine Keramikkollektion zeigt Glasuren und handgefertigte Einzelstücke.", [["Tassen", "Breite Henkel und eine honigfarbene Glasur."], ["Schalen", "Steinzeug mit gesprenkeltem Rand in drei Größen."], ["Unikate", "Beim Brennen entstehen feine Unterschiede in Farbe und Oberfläche."]]],

 villa:["HAUS AM HANG","Architektur    /    Räume    /    Lage","01   —   THÜRINGER WALD","Wohnen mit\nWeitblick.","Haus entdecken","186 m² Wohnfläche","Vier Zimmer","Das Haus folgt dem Hang. Die Wohnräume öffnen sich über raumhohe Fenster zum Tal, die Schlafzimmer liegen geschützt am Waldrand.",[["Erdgeschoss","Offene Küche, Essplatz und Wohnbereich führen auf eine durchgehende Südterrasse."],["Obergeschoss","Drei ruhige Zimmer, ein Tageslichtbad und ein schmaler Balkon mit Blick in die Baumkronen."],["Materialien","Sichtbeton, geölte Eiche und große Glasflächen verbinden die beiden Ebenen."]]],
 motion:["ORBIT","Arbeiten     Studio     Kontakt","DESIGNSTUDIO   /   01","Form in\nBewegung.","Projekte ansehen","Motion Design","3D im Raum","Wie verändert Licht eine Oberfläche? Drei Studien aus dem Studio zeigen, wie aus Material und Bewegung eine Bildsprache entsteht.",[["01   Umlauf","Ein Messingband verdreht sich um seine eigene Achse. Die Kamera folgt den Reflexionen entlang der Kante."],["02   Nachbild","Ein kurzer Lichtimpuls legt die Konturen eines Produkts frei. Die Form bleibt für einen Augenblick im Dunkeln stehen."],["03   Resonanz","Eine Reihe feiner Metalllamellen übersetzt den Rhythmus einer Stimme in Bewegung."]]],
 restaurant:["Forno.","Küche     Karte     Besuch","PIZZERIA  •  HOLZOFEN","Ein Stück\nNeapel.","Zur Speisekarte","Frisch aus dem Ofen","Pizza & Antipasti","Dünner Boden, luftiger Rand und ein paar Sekunden im heißen Ofen. Unsere kleine Karte für einen Abend mit Freunden.",[["Margherita   ·   10 €","Tomaten, Fior di Latte, frisches Basilikum und Olivenöl."],["Diavola   ·   13 €","Scharfe Salami, Tomaten, Mozzarella und Chiliöl."],["Burrata   ·   9 €","Cremige Burrata mit Kirschtomaten, Rucola und warmem Pizzabrot."]]],
 auto:["AUTOHAUS MUSTER","Modelle     Service     Kontakt","MODELLSTUDIE    /    01","Kompakt.\nMarkant.","Modell entdecken","City Edition","Graphit Metallic"],
 hound:["GENTLEMAN & HOUND","","DIE KOLLEKTION","Stil für zwei.","Kollektion ansehen","Accessoires","Manufaktur"],
 ferdi:["FERDI TUNING","","ERFURT","Auf die Bühne.\nNicht ins Büro.","Zur Werkstatt","Service","Tuning"],
 siyah:["SIYAH","","BEAUTY STUDIO","Zuerst die Braue.","Termin wählen","Augenbrauen","Kosmetik"],
 hartmann:["HARTMANN","","VERSICHERUNGEN","Was wirklich\nzählt.","Beratung anfragen","Privat","Gewerbe"],
 platform:["RealSync Dynamics AI","","KI FÜR BETRIEBE","Ihre Website.\nIhr KI-Empfang.","Produkte entdecken","Voice","Webdesign"]
};
function showcase(p,phone=false,full=false){
 const [brand,nav,tag,heading,action,left,right]=stories[p.id];
 const frame=document.createElement("span");
 frame.className="showcase "+p.id+(phone?" compact":"");
 const img=new Image();
 img.loading=full?"eager":"lazy";
 img.src=p.image;
 img.alt="Webdesign für "+p.title;
 frame.append(img);
 if(!nav&&!phone){frame.classList.add("original");return frame}
 const make=(tag,cls,label,parent=frame)=>{
   const node=document.createElement(tag);node.className=cls;node.textContent=label;parent.append(node);return node
 };
 const top=make("span","mast","");
 make("span","brand",brand,top);
 if(!full)make("span","navline",phone?"☰":nav,top);
 else {const back=make("a","navline","Alle Beispiele ↗",top);back.href="/#portfolio"}
 const copy=make("span","lead-copy","");
 make("span","edition",tag,copy);
 make(full?"h1":"span","headline",heading,copy);
 const more=make(full?"a":"span","story-link",action+"  ↘",copy);
 if(full)more.href="#details";
 const base=make("span","base","");
 make("span","",left,base);make("span","",right,base);
 return frame
}

"use strict";
const projects = [
{id:"hound",title:"Gentleman & Hound",category:"Einzelhandel",kind:"Website-Beispiel",image:"/webdesign-v37/assets/lp-hound.jpg",href:"https://gentleman-hound.ai.studio/",description:"Ein markanter Vintage-Markenauftritt mit klassischer Typografie und hochwertiger Produktpräsentation. Ideal für individuelle Marken und Boutiquen."},
{id:"ferdi",title:"Ferdi Tuning Erfurt",category:"Handwerk & Kfz",kind:"Website-Vorlage",image:"/webdesign-v37/assets/lp-ferdi.jpg",href:"https://ferdituning.grok.me",description:"Ein ausdrucksstarker Werkstattauftritt mit klaren Leistungen, Arbeiten und einer direkten Terminanfrage."},
{id:"siyah",title:"SIYAH · Friseur",category:"Beauty & Wellness",kind:"Website-Vorlage",image:"/webdesign-v37/assets/lp-friseur.jpg",href:"https://beispielfriseur.grok.me",description:"Minimalistisches Design für Salons: Behandlungen, Öffnungszeiten und Kontakt für Terminwünsche."},
{id:"hartmann",title:"Hartmann · Versicherungsmakler",category:"Beratung & Kanzlei",kind:"Website-Vorlage",image:"/webdesign-v37/assets/lp-makler.jpg",href:"https://versicherungsmakler.grok.me",description:"Ein ruhiger, persönlicher Beratungsauftritt mit verständlichen Leistungen und einem klaren Weg zur Kontaktaufnahme."},
{id:"restaurant",title:"Forno · Pizzeria",category:"Gastronomie",kind:"Designstudie",image:"/webdesign-v37/assets/pizza.webp",href:"https://webdesign.realsyncdynamicsai.de/beispiele/forno/",description:"Forno zeigt die Pizza direkt aus dem Holzofen. Die aufklappbare Musterkarte stellt Zutaten und Preise vor."},
{id:"auto",title:"Interaktives 3D-Autohaus",category:"Handwerk & Kfz",kind:"Designstudie",image:"/webdesign-v37/assets/car.webp",href:"https://autohaus-muster-3d-studio.steinerdominik1982.chatgpt.site",description:"Fiktives Autohaus Muster mit eigenständiger Fahrzeugstudie und interaktivem Showroom. Die 3D-Demo benötigt einen WebGL-fähigen Browser und ist kein veröffentlichter Kundenauftrag."},
{id:"villa",title:"Haus am Hang",category:"Immobilien & 3D",kind:"Architekturstudie",image:"/webdesign-v37/assets/villa.webp",href:"https://webdesign.realsyncdynamicsai.de/beispiele/haus-am-hang/",description:"Eine Villa am Waldrand in der blauen Stunde. Entdecke die Räume, Materialien und den Blick ins Tal."},
{id:"motion",title:"Studio Orbit",category:"Marke & Motion",kind:"Designstudie",image:"/webdesign-v37/assets/orbit.webp",href:"https://webdesign.realsyncdynamicsai.de/beispiele/studio-orbit/",description:"Eine goldene Skulptur in Bewegung. Große Typografie und ruhige Flächen geben deiner Marke Raum."},
{id:"platform",title:"RealSync Dynamics AI",category:"KI & Plattform",kind:"Plattform-Beispiel",image:"/webdesign-v37/assets/lp-realsync.jpg",href:"/design/startseite-v3",description:"Ein Einstieg für erklärungsbedürftige Produkte. Besucher wählen ihr Anliegen und finden die passende Anwendung."}
];
projects.splice(4,0,...[
 {
  "id": "doener",
  "title": "Döner & Pizza · Beispiel",
  "category": "Gastronomie",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/doener.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/doener/",
  "description": "Eine kurze Karte zeigt auf dem Handy, was im Fladenbrot steckt."
 },
 {
  "id": "barber",
  "title": "Barbershop Neuhaus",
  "category": "Beauty & Wellness",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/barber.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/barber/",
  "description": "Warme Ledertöne und eine klare Auswahl für den nächsten Besuch."
 },
 {
  "id": "wicklein",
  "title": "Kfz-Service Wicklein",
  "category": "Handwerk & Kfz",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/wicklein-1536.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/wicklein/",
  "description": "Was du zur Inspektion, zum Räderwechsel oder zur Fehlersuche mitbringen solltest."
 },
 {
  "id": "hotel",
  "title": "Hotel am Rennsteig",
  "category": "Hotellerie",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/hotel.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/hotel/",
  "description": "Ein Blick auf die Unterkunft, die Zimmer und den ersten Wandertag."
 },
 {
  "id": "kinetikvet",
  "title": "KinetikVet",
  "category": "Tierarzt & Gesundheit",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/kinetikvet.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/kinetikvet/",
  "description": "Eine Tierarztseite mit Tipps für den ersten Besuch mit Hund oder Katze."
 },
 {
  "id": "praxislab",
  "title": "Praxislab",
  "category": "Tierarzt & Gesundheit",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/praxislab.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/praxislab/",
  "description": "Anmeldung, Sprechzeiten und Zugang auf einen Blick."
 },
 {
  "id": "kanzlei",
  "title": "Vintage Legal Collection",
  "category": "Beratung & Kanzlei",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/kanzlei.webp",
  "href": "https://realsyncdynamicsairecht.ai.studio/",
  "description": "Klassische Typografie führt Schritt für Schritt zum ersten Kanzleigespräch."
 },
 {
  "id": "daretech",
  "title": "DareTech",
  "category": "Technologie",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/daretech.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/daretech/",
  "description": "Eine Produktseite zeigt den Weg vom ersten Entwurf zum Prototyp."
 },
 {
  "id": "pawstudio",
  "title": "PawStudio AI",
  "category": "Einzelhandel",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/pawstudio.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/pawstudio/",
  "description": "Eine Produktstudie für Hundezubehör mit Materialauswahl und Größenhilfe."
 },
 {
  "id": "anthony",
  "title": "DJ Anthony",
  "category": "Musik & Events",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/anthony.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/anthony/",
  "description": "Licht, Clubatmosphäre und passende Musik für drei Arten von Veranstaltungen."
 },
 {
  "id": "craftseller",
  "title": "CraftSeller",
  "category": "Einzelhandel",
  "kind": "Freie Designstudie · KI-Motiv",
  "image": "/webdesign-v37/assets/craftseller.webp",
  "href": "https://webdesign.realsyncdynamicsai.de/beispiele/craftseller/",
  "description": "Eine kleine Keramikkollektion zeigt Glasuren und handgefertigte Einzelstücke."
 }
]);
const categories=["Alle",...new Set(projects.map(p=>p.category))];
const grid=document.querySelector("#portfolioGrid"), filters=document.querySelector("#filters"),template=document.querySelector("#template"),industry=document.querySelector("#industry"),form=document.querySelector("#inquiry"),preview=document.querySelector("#preview");
let selected=null,activeFilter="Alle";
function el(tag,cls,txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt)n.textContent=txt;return n}
function media(p){if(p.image){const img=el("img");img.src=p.image;img.alt="Designvorschau: "+p.title;img.loading="lazy";return img}const card=el("div","restaurant-preview");card.append(el("small","","SPEISEKARTE · MUSTER"),el("strong","","Frisch. Nah. Lecker."));[["Falafel Teller","8,50 €"],["Döner","6,50 €"],["Pizza Margherita","8,00 €"]].forEach(([name,price])=>{let row=el("div","menu-row");row.append(el("span","",name),el("span","",price));card.append(row)});card.append(el("div","","Bestellung per Anruf · Beispiel"));return card}
const studioOriginal = p => /^https:\/\/[a-z0-9-]+\.ai\.studio\//.test(p.href);
function openProject(p){
  if(studioOriginal(p)) window.open(p.href,"_blank","noopener,noreferrer");
  else showPreview(p);
}
function render(){grid.replaceChildren();let visible=projects.filter(p=>activeFilter==="Alle"||p.category===activeFilter);for(const p of visible){let article=el("article","project"),m=el("button","project-media");m.type="button";m.setAttribute("aria-label",p.title+" ansehen");m.onclick=()=>openProject(p);m.append(showcase(p));let body=el("div","project-body");body.append(el("p","tag",p.category),el("h3","",p.title),el("p","",p.description));let b;
if(studioOriginal(p)){
  b=el("a","project-link","Originalseite öffnen ↗");
  b.href=p.href;
  b.target="_blank";
  b.rel="noopener noreferrer";
  b.setAttribute("aria-label",p.title+" im neuen Tab öffnen");
}else{
  b=el("button","project-link","Vorschau ansehen");
  b.type="button";
  b.addEventListener("click",()=>showPreview(p));
}body.append(b);if(studioOriginal(p)){const local=el("button","project-link","Desktop- & Handyvorschau");local.type="button";local.addEventListener("click",()=>showPreview(p));body.append(local)}article.append(m,body);grid.append(article)}}
for(const c of categories){let b=el("button","filter",c);b.type="button";b.setAttribute("aria-pressed",String(c===activeFilter));b.addEventListener("click",()=>{activeFilter=c;for(const btn of filters.children)btn.setAttribute("aria-pressed",String(btn.textContent===c));render()});filters.append(b)}
for(const c of categories.slice(1))if(!Array.from(industry.options).some(o=>o.value===c))industry.add(new Option(c,c),industry.options.length-1);
for(const p of projects)template.append(el("option","",p.title));
render();
function showPreview(p){selected=p;document.querySelector("#directWA").href="https://wa.me/4917640132161?text="+encodeURIComponent("Hallo Dominik, ich möchte eine Website im Stil von "+p.title+". Können wir das besprechen?");document.querySelector("#previewTitle").textContent=p.title;document.querySelector("#previewTag").textContent=p.kind+" · "+p.category;document.querySelector("#previewDescription").textContent=p.description;drawLayout(p);const link=document.querySelector("#openDemo");link.textContent=studioOriginal(p)?"Originalseite öffnen ↗":"Beispielseite öffnen";link.hidden=!p.href;link.style.display=p.href?"inline-flex":"none";if(p.href)link.href=p.href;else link.removeAttribute("href");preview.showModal();preview.scrollTop=0}
document.querySelector("#closePreview").addEventListener("click",()=>preview.close());
document.querySelector("#chooseDesign").addEventListener("click",()=>{if(!selected)return;template.value=selected.title;industry.value=selected.category;if(["Webseitencheck","Essential"].includes(packageSelect.value)){packageSelect.value=document.querySelector("#package [data-promo]").disabled?"Essential":"Thüringen-Neukundenaktion";updateSummary()}preview.close();document.querySelector("#kontakt").scrollIntoView();document.querySelector("#business").focus({preventScroll:true})});

for(const a of document.querySelectorAll("[data-package]"))a.addEventListener("click",()=>document.querySelector("#package").value=a.dataset.package);
for(const b of document.querySelectorAll("[data-product]"))b.addEventListener("click",()=>{document.querySelector("#package").value=b.dataset.product;document.querySelector("#kontakt").scrollIntoView()});
function message(){const get=id=>document.getElementById(id).value;return ["Hallo Dominik, ich interessiere mich für Sync & AI.","Unternehmen: "+get("business"),"Branche: "+get("industry"),"Ort: "+(get("town")||"noch offen"),get("package")==="Webseitencheck"?"Website: "+get("siteAddress").trim():"Design: "+get("template"),"Leistung: "+get("package"),"Wunsch: "+(get("message")||"Ich möchte die Möglichkeiten besprechen.")].join("\n")}
const review=document.querySelector("#waReview"),go=document.querySelector("#reviewGo");
form.addEventListener("submit",e=>{
  e.preventDefault();
  if(!allowSelectedOffer() || !form.reportValidity())return;
  const msg=message();
  document.querySelector("#reviewText").textContent=msg;
  review.dataset.promotion=String(document.querySelector("#package").value===promotionPackage);
  review.showModal();
});
for(const id of ["reviewBack","reviewEdit"])document.getElementById(id).onclick=()=>review.close();
go.addEventListener("click",()=>{
  const reviewedPromo=review.dataset.promotion==="true";
  const active=syncPromotion();
  if(!review.open || (reviewedPromo && !active))return;
  const msg=document.querySelector("#reviewText").textContent;
  if(!msg)return;
  window.open("https://wa.me/4917640132161?text="+encodeURIComponent(msg),"_blank","noopener,noreferrer");
  review.close();
});
review.addEventListener("close",()=>{
  if(review.open)return;
  delete review.dataset.promotion;
  document.querySelector("#reviewText").textContent="";
});
document.querySelector("#emailButton").addEventListener("click",()=>{if(!allowSelectedOffer() || !form.reportValidity())return;location.href="mailto:support@realsyncdynamicsai.de?subject="+encodeURIComponent("Anfrage für eine Webseite – Sync & AI")+"&body="+encodeURIComponent(message());document.querySelector("#formStatus").textContent="Dein E-Mail-Programm kann die Nachricht jetzt zum Versand öffnen."});
document.querySelector("#whatsappButton").disabled=false;
document.querySelector("#emailButton").disabled=false;
const nav=document.querySelector("#nav"),menuToggle=document.querySelector("#menuToggle");menuToggle.addEventListener("click",()=>{const open=nav.classList.toggle("open");menuToggle.setAttribute("aria-expanded",String(open));menuToggle.setAttribute("aria-label",open?"Menü schließen":"Menü öffnen")});for(const a of nav.querySelectorAll("a"))a.addEventListener("click",()=>{nav.classList.remove("open");menuToggle.setAttribute("aria-expanded","false");menuToggle.setAttribute("aria-label","Menü öffnen")});
const featured=projects.filter(p=>["hound","ferdi","siyah","hartmann"].includes(p.id));
const featureThumbs=document.querySelector("#featureThumbs");
if(featureThumbs){
  const title=document.querySelector("#featureTitle"),desc=document.querySelector("#featureDescription"),tag=document.querySelector("#featureTag"),image=document.querySelector("#featureImage"),link=document.querySelector("#featureLink"),ask=document.querySelector("#featureAsk");
  function chooseFeature(p){document.querySelector("#featurePreview").onclick=()=>showPreview(p);title.textContent=p.title;desc.textContent=p.description;tag.textContent=p.kind+" · "+p.category;image.src=p.image;image.alt="Originalvorschau: "+p.title;link.href=p.href;link.setAttribute("aria-label",p.title+" öffnen");ask.href="https://wa.me/4917640132161?text="+encodeURIComponent("Hallo Dominik, ich interessiere mich für eine Webseite im Stil von "+p.title+".");for(const b of featureThumbs.querySelectorAll("button"))b.setAttribute("aria-pressed",String(b.dataset.id===p.id));}
  for(const p of featured){const b=el("button","feature-choice");b.type="button";b.dataset.id=p.id;b.append(media(p),el("span","",p.title));b.addEventListener("click",()=>chooseFeature(p));featureThumbs.append(b)}
  chooseFeature(featured[0]);
}
const heroFilm=document.querySelector("#heroFilm"), filmToggle=document.querySelector("#filmToggle");
if(heroFilm&&filmToggle){const update=()=>filmToggle.textContent=heroFilm.paused?"Film abspielen":"Film pausieren";filmToggle.addEventListener("click",()=>{if(heroFilm.paused)heroFilm.play().catch(update);else heroFilm.pause()});heroFilm.addEventListener("play",update);heroFilm.addEventListener("pause",update);if(matchMedia("(min-width: 921px)").matches&&!matchMedia("(prefers-reduced-motion: reduce)").matches&&!(navigator.connection&&navigator.connection.saveData))heroFilm.play().catch(update);update();}

// A short, transparent route from a customer's goal to the existing inquiry form.
const goalContent={
  website:{kicker:"WEB-DESIGN · AB 998 € netto (1.187,62 € brutto) EINMALIG",title:"Eine Webseite, die zu dir passt.",description:"Mit individuellen Leistungen, Design und direktem Kontakt. Starte mit einer einfachen Landingpage und erweitere sie später nach Bedarf.",package:"Essential",demo:"#portfolio",demoLabel:"Designbeispiele ansehen",note:"Optional: Betreuung inklusive Standard-Hosting ab 49 € netto (58,31 € brutto) monatlich. Domain nach Absprache."},
  voice:{kicker:"KI-TELEFONASSISTENT · PILOT AUF ANFRAGE",title:"Nimm Rückrufwünsche auf, auch wenn du arbeitest.",description:"Ein Telefonassistent kann definierte Anliegen aufnehmen. Höre zuerst die Branchen-Sprachdemos und besprich danach deinen Einsatzfall mit uns.",package:"KI-Telefonassistent",demo:"https://voice.realsyncdynamicsai.de/#demos",demoLabel:"Sprachdemos anhören",note:"Preis auf Anfrage. Live-Telefonie und Integrationen werden im Pilot abgestimmt."},
  motion:{kicker:"MOTION · FILM · 3D",title:"Zeige dein Angebot, statt es nur zu beschreiben.",description:"Ein individueller Werbefilm kann deine Produkte anschaulich vorstellen. Wir stimmen Format und Einsatz mit dir ab.",package:"Werbevideo",demo:"#filme",demoLabel:"Filmbeispiele ansehen",note:"Video, Motion und 3D werden separat kalkuliert."},
};
const packageSelect=document.querySelector("#package"),goalAsk=document.querySelector("#goalAsk"),goalDemo=document.querySelector("#goalDemo"),goalButtons=document.querySelectorAll(".goal-option");
const packagePrices={"Digitaler 3D-Zwilling":"Digitaler 3D-Zwilling · ab 1.690 € netto (2.011,10 € brutto)","Webseitencheck":"Persönlicher Webseitencheck · 0 €","Essential":"Essential · 998 € netto (1.187,62 € brutto) einmalig","Business":"Business · 1.998 € netto (2.377,62 € brutto) einmalig","Thüringen-Neukundenaktion":"Thüringen-Neukundenaktion · 499 € netto (593,81 € brutto) einmalig"};
const careNotes={"Webseitencheck":"Unverbindliche Anfrage. Die Prüfung beginnt nach Eingang deiner Nachricht.","Essential":"Optionale Betreuung ab 49 € netto (58,31 € brutto) / Monat.","Business":"Optionale Betreuung ab 79 € netto (94,01 € brutto) / Monat.","Thüringen-Neukundenaktion":"Für kleine Betriebe in Thüringen, Neukunden bis 31.01.2027. Optionale Betreuung ab 49 € netto (58,31 € brutto) / Monat."};
function updateSummary(){
  const p=packageSelect.value;
  const check=p==="Webseitencheck", address=document.querySelector("#siteAddress");
  document.querySelector("#checkFields").hidden=!check;
  address.disabled=!check;
  address.required=check;
  document.querySelector("#template").disabled=check;
  document.querySelector("label[for=template]").hidden=check;
  document.querySelector("#template").hidden=check;
  document.querySelector("#summaryPackage").textContent=packagePrices[p] || p+" · Preis auf Anfrage";
  document.querySelector("#summaryNote").textContent=careNotes[p] || "Wir klären Details und Umfang persönlich.";
}
if(goalAsk && packageSelect){
  const showGoal=key=>{
    const goal=key==="website" && !packageSelect.querySelector("[data-promo]").disabled ? {...goalContent.website,kicker:"NEUKUNDEN IN THÜRINGEN · 499 € netto (593,81 € brutto) EINMALIG",package:"Thüringen-Neukundenaktion"} : goalContent[key]; if(!goal)return;
    for(const button of goalButtons)button.setAttribute("aria-pressed",String(button.dataset.goal===key));
    document.querySelector("#goalKicker").textContent=goal.kicker;
    document.querySelector("#goalRecommendation").textContent=goal.title;
    document.querySelector("#goalDescription").textContent=goal.description;
    document.querySelector("#goalNote").textContent=goal.note;
    goalAsk.dataset.package=goal.package;
    goalDemo.href=goal.demo;goalDemo.textContent=goal.demoLabel;
    if(/^https:\/\//.test(goal.demo)){goalDemo.target="_blank";goalDemo.rel="noopener noreferrer"}else{goalDemo.removeAttribute("target");goalDemo.removeAttribute("rel")}
  };
  for(const button of goalButtons)button.addEventListener("click",()=>showGoal(button.dataset.goal));
  // Existing data-package handler sets the select value before this listener updates the price display.
  for(const link of document.querySelectorAll("[data-package]"))link.addEventListener("click",updateSummary);
  for(const button of document.querySelectorAll("[data-product]"))button.addEventListener("click",updateSummary);
  packageSelect.addEventListener("change",updateSummary);
  const refreshGoal=()=>showGoal([...goalButtons].find(b=>b.getAttribute("aria-pressed")==="true")?.dataset.goal||"website");
  new MutationObserver(refreshGoal).observe(packageSelect.querySelector("[data-promo]"),{attributes:true,attributeFilter:["disabled"]});
  if(!packageSelect.querySelector("[data-promo]").disabled && packageSelect.value==="Essential")packageSelect.value="Thüringen-Neukundenaktion";
  refreshGoal();
  updateSummary();
}
const mobileContact=document.querySelector("#mobileContact"),contactSection=document.querySelector("#kontakt");
if(mobileContact && contactSection && "IntersectionObserver" in window){
  const observer=new IntersectionObserver(entries=>{
    mobileContact.classList.toggle("contact-hidden",entries[0].isIntersecting);
  },{threshold:0});
  observer.observe(contactSection);
}

const address=document.querySelector("#siteAddress");
address.addEventListener("input",()=>{
  const value=address.value.trim();
  let valid=false;
  try {
    const u=new URL(/^https?:\/\//i.test(value)?value:"https://"+value);
    valid=u.hostname.includes(".") && !/[\s?#@\\]/.test(value) && !u.username && !u.password && !u.hostname.endsWith(".");
  }catch{}
  address.setCustomValidity(!address.value||valid?"":"Bitte eine Webadresse wie www.dein-betrieb.de ohne persönliche Parameter eingeben.");
});
function selectService(hash){
  const service=hash==="#webseitencheck"?"Webseitencheck":null;
  if(!service)return;
  packageSelect.value=service;
  updateSummary();
  form.scrollIntoView({block:"start"});
  document.querySelector("#business").focus({preventScroll:true});
}
listenWindow("hashchange",()=>selectService(location.hash));
document.querySelectorAll('a[href="#webseitencheck"]').forEach(a=>a.addEventListener("click",()=>selectService(a.hash)));
selectService(location.hash);

const devices=[...document.querySelectorAll(".devices button")];
function drawLayout(p){
 const area=document.getElementById("previewMedia");
 function resize(mobile){
   area.replaceChildren(showcase(p,mobile));
   devices.forEach((button,i)=>button.setAttribute("aria-pressed",String(i===Number(mobile))));
   document.querySelector(".devices span").textContent=mobile && !stories[p.id][1]?"Handy-Designstudie · kein Live-Screenshot":!mobile && !stories[p.id][1]?"Desktop-Originalvorschau":"Designstudie";
 }
 devices.forEach((button,i)=>button.onclick=()=>resize(i===1));
 document.querySelector(".devices").style.display="flex";
 resize(matchMedia("(max-width: 600px)").matches);
}
const requested=projects.find(p=>p.id===new URLSearchParams(location.search).get("design"));
if(requested && location.hash==="#kontakt"){
  template.value=requested.title;
  industry.value=requested.category;
  updateSummary();
}else if(requested)showPreview(requested);

(()=>{
const root=document.querySelector('.twin'),q=s=>root.querySelector(s),stage=q('.tw-stage'),house=q('.tw-house'),pins=[...root.querySelectorAll('.tw-pin')],tabs=[...root.querySelectorAll('.tw-modes button')],wa=q('.tw-actions a'),base=wa.href;
const glass='repeating-linear-gradient(90deg,#202731 0 3px,transparent 3px 28px),linear-gradient(130deg,#364652,#b59670,#34414a)',stone='linear-gradient(115deg,#c8bda8,#756b60)';
function box(x,y,z,w,h,d,material){
 for(const [a,b,t,paint] of [[w,h,`translateZ(${d/2}px)`,material],[w,h,`rotateY(180deg) translateZ(${d/2}px)`,material],[d,h,`rotateY(90deg) translateZ(${w/2}px)`,material],[d,h,`rotateY(-90deg) translateZ(${w/2}px)`,material],[w,d,`rotateX(90deg) translateZ(${h/2}px)`,'#80786b'],[w,d,`rotateX(-90deg) translateZ(${h/2}px)`,'#403930']]){
 const face=document.createElement('div');
 face.style.cssText=`width:${a}px;height:${b}px;left:${x-a/2}px;top:${y-b/2}px;transform:translateZ(${z}px) ${t};--surface:${paint}`;
 house.append(face);
 }
}
box(0,55,0,254,9,174,stone);
box(-12,27,-14,182,47,98,glass);
box(-76,27,36,49,47,4,stone);
box(4,0,-4,222,7,128,stone);
box(6,-26,-5,206,45,116,glass);
box(82,-26,55,50,45,4,stone);
box(4,-52,-4,222,7,128,stone);
for(const x of [-99,104])box(x,27,53,4,47,4,stone);
let pitch=22,yaw=-28,drag;
function draw(){
 const scale=Math.min(1,(stage.clientWidth-12)/310),r=yaw*Math.PI/180,p=pitch*Math.PI/180;
 house.style.transform=`scale(${scale}) rotateX(${-pitch}deg) rotateY(${yaw}deg)`;
 q('small').textContent='X '+Math.round(pitch)+'° · Y '+Math.round(yaw)+'°';
 [[0,-37,53],[0,50,72]].forEach(([x,y,z],i)=>{
 const offset=(y*Math.cos(p)+z*Math.cos(r)*Math.sin(p))*scale;
 pins[i].style.left=stage.clientWidth/2+z*Math.sin(r)*scale+'px';
 pins[i].style.top=145+(i?Math.max(20,offset):Math.min(-20,offset))+'px';
 });
}
function turn(x,y){yaw=(yaw+x)%360;pitch=Math.max(0,Math.min(50,pitch+y));draw()}
stage.onpointerdown=e=>{if(e.target.closest('button')||drag)return;drag=e;stage.setPointerCapture(e.pointerId)};
stage.onpointermove=e=>{if(drag?.pointerId!==e.pointerId)return;turn((e.clientX-drag.clientX)*.65,(drag.clientY-e.clientY)*.45);drag=e};
stage.onlostpointercapture=()=>drag=null;
stage.onkeydown=e=>{const step={ArrowLeft:[-10,0],ArrowRight:[10,0],ArrowUp:[0,5],ArrowDown:[0,-5]}[e.key];if(step){e.preventDefault();turn(...step)}};
function mode(i){
 stage.dataset.mode=i;
 tabs.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
 pins.forEach(b=>{b.hidden=i!==2;b.setAttribute('aria-pressed','false')});
 wa.href=base;
 q('.tw-info').textContent=['Struktur · Das Drahtmodell zeigt die beiden Geschosse und die Stützen.','Architektur · Drehe die Villa und betrachte den Dachüberstand.','Beispielvilla · Wähle einen Infopunkt am Modell.'][i];
}
tabs.forEach((b,i)=>b.onclick=()=>mode(i));
pins.forEach((b,i)=>b.onclick=()=>{
 pins.forEach(pin=>pin.setAttribute('aria-pressed',String(pin===b)));
 q('.tw-info').textContent=i?'Terrasse · Das Obergeschoss überdacht einen Teil des Sitzbereichs.':'Fassade · Bodentiefe Glasflächen wechseln sich mit geschlossenen Wandflächen ab.';
 wa.href=base+encodeURIComponent(' Besonders interessiert mich die Darstellung der '+(i?'Terrasse':'Fassade')+'.');
});
q('.tw-tools button').onclick=()=>{yaw=-28;pitch=22;mode(2);draw()};
new ResizeObserver(draw).observe(stage);mode(2);draw();
})();

 return () => { abort.abort(); for(const observer of observers) observer.disconnect(); for(const id of timers){window.clearTimeout(id);window.clearInterval(id)}; for(const video of surface.querySelectorAll('video'))video.pause(); };
}
