(()=>{
if(window.self!==window.top)return;
const host=document.createElement('div');
document.body.append(host);
const root=host.attachShadow({mode:'open'});
root.innerHTML=`
<style>
:host{position:fixed;right:clamp(12px,2vw,28px);bottom:calc(16px + var(--bar,0px));z-index:42;font:15px/1.45 Arial,sans-serif;color:#181915;text-align:left}
*{box-sizing:border-box}[hidden]{display:none!important}
button,input{font:inherit;color:inherit}button,a{cursor:pointer;touch-action:manipulation}
button{border:0;background:transparent;min-height:40px;padding:8px 11px;border-radius:22px;font-weight:bold}
button:hover,a:hover{filter:brightness(.91);text-decoration:underline}
:focus-visible{outline:3px solid #d78030;outline-offset:1px}
#launch,section{box-shadow:0 10px 38px #19120738,0 2px 6px #0002;border:1px solid #d7bc91}
#launch{background:#191a16;color:white;display:flex;align-items:center;gap:9px;padding:12px 18px;border-radius:34px}
svg{display:block;width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
#launch svg{color:#efc38a}
section{background:#f6f4ee;width:min(398px,calc(100vw - 28px));height:min(610px,calc(100dvh - 38px - var(--bar,0px)));border-radius:23px;overflow:hidden;display:flex;flex-direction:column}
header,form,footer{display:flex;align-items:center;gap:7px;flex-shrink:0}
header{background:#191a16;color:white;padding:13px 12px}
b{color:#edc188;font-size:18px}header div{flex:1}
small{display:block;font-size:12px}
#close{font-size:24px;padding:0 10px}
#log{flex:1;overflow:auto;overscroll-behavior:contain;padding:16px;min-height:50px}
p{padding:12px 14px;background:white;border-radius:16px 16px 16px 4px;margin:0 15px 10px 0;white-space:pre-line;overflow-wrap:anywhere}
.me{background:#282a24;color:white;margin:14px 0 10px auto;width:fit-content;max-width:90%;border-radius:16px 16px 4px 16px}
#log button,#log a{display:inline-block;color:#543918;border:1px solid #c9ab7f;background:#fffaf0;margin:3px 4px 2px 0;font-size:14px;text-decoration:none;padding:9px 12px;border-radius:22px;font-weight:bold}
form{padding:10px 12px 6px;border-top:1px solid #dedacd}
input{flex:1;min-width:0;border:1px solid #cdc8bb;padding:11px 13px;border-radius:22px;font-size:16px}
form button{padding:10px;background:#e8bc83}
#mic{background:#e5e1d6}#mic[aria-pressed=true]{background:#952f24;color:white}
footer{padding:0 13px 8px;justify-content:space-between;font-size:13px}
footer a{color:inherit}footer button{padding:5px}
#status{font-size:13px;padding:0 15px}#status:empty{display:none}
@media(max-height:520px){:host(:has(section:not([hidden]))){bottom:6px}section{height:calc(100dvh - 12px)}header{padding:4px 10px}footer{padding-bottom:0}}
button,#launch,section,input,p,.me,#log a,#log button{border-radius:0}header,#launch,.me{background:#121212;color:white}b,#launch svg{color:#fff}form button{background:#ddd}
</style>
<button id="launch" aria-expanded="false" aria-controls="chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 18l-2 4 7-3h6a6 6 0 006-6V9a6 6 0 00-6-6H8a6 6 0 00-6 6v4q0 3 3 5M8 9h8M8 13h5"/></svg>SYNC fragen</button>
<section hidden id="chat" role="dialog" aria-label="SYNC Kundenchat">
<header><div><b>SYNC</b> · Kundenchat<small>Automatischer Assistent von Sync &amp; AI</small></div><button id="reset" aria-label="Verlauf löschen und neu starten">Neu</button><button id="close" aria-label="Chat schließen">×</button></header>
<div id="log" role="log" aria-live="polite" tabindex="0"></div>
<form><input maxlength="500" placeholder="Deine Frage …" aria-label="Deine Frage" autocomplete="off" required>
<button id="mic" type="button" aria-label="Spracheingabe starten" aria-pressed="false" title="Spracheingabe"><svg viewBox="0 0 24 24"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v4M9 22h6"/></svg></button>
<button aria-label="Senden"><svg viewBox="0 0 24 24"><path d="M12 21V3M4 11l8-8 8 8"/></svg></button></form>
<div role="status" id="status"></div>
<footer><button id="sound" aria-pressed="false">Ton aus</button><button id="contact">Support</button><a href="https://realsyncdynamicsai.de/legal/privacy" target="_blank" rel="noopener">Datenschutz</a></footer>
</section>`;
const $=s=>root.querySelector(s), log=$('#log'), input=$('input'), mic=$('#mic'), sound=$('#sound'), status=$('#status');
const bar=document.querySelector('.mobile-contact');
if(bar){const resize=()=>host.style.setProperty('--bar',bar.offsetHeight+'px');resize();new ResizeObserver(resize).observe(bar)}
const contact=['Bei individuellen Fragen erreichst du das Team unter support@realsyncdynamicsai.de. Der Chatverlauf wird nicht mitgesendet.',{'E-Mail':'mailto:support@realsyncdynamicsai.de'}];
let topic='';
function reply(raw){
 const q=raw.toLowerCase();
 if(/datenschutz|gespeichert|daten/.test(q))return ['Textfragen verarbeitet dieser Chat im Browser. Bei Sprachfunktionen können externe Dienste beteiligt sein. Bitte keine sensiblen Daten eingeben.',{'Datenschutz':'/legal/privacy'}];
 if(/kontakt|hilfe|support|dominik|konto|rechnung/.test(q))return contact;
 if(/governance|prüfpfad|nachweis/.test(q))return ['Governance hilft, Entscheidungen und Freigaben nachvollziehbar zu machen. Ein Prüfpfad zeigt, welche Schritte zu einem Ergebnis führten. Für konkrete Fragen zu deinem Workspace schreib bitte dem Support.',contact[1]];
 if(/voice|telefon|anruf|sprachassistent/.test(q)){topic='voice';return ['Ein Telefonassistent kann zum Beispiel Rückrufwünsche erfassen. Welche Funktionen für deinen Betrieb möglich sind, hängt vom Projekt ab.',{'SYNC Voice ↗':'https://voice.realsyncdynamicsai.de/'}]}
 if(/video|film|3d/.test(q))return ['Ein Film zeigt Abläufe und Menschen. Ein interaktives 3D-Modell lässt Besucher ein Produkt aus verschiedenen Blickwinkeln betrachten.',{'Projekte ansehen':'https://webdesign.realsyncdynamicsai.de/#erweitern'}];
 if(/webseite|website|landingpage|webdesign|homepage|betreuung/.test(q)){topic='web';return ['Eine Landingpage verbindet dein Angebot mit einem direkten Kontaktweg. Für mehrere Leistungsbereiche eignet sich eine Website mit Unterseiten. Preise und Umfang findest du beim Webdesign-Angebot.',{'Webdesign ansehen':'https://webdesign.realsyncdynamicsai.de/#angebot'}]}
 if(/preis|kosten|kostet|teuer/.test(q))return topic==='web'?reply('website'):topic==='voice'?reply('voice'):['Welches Angebot meinst du? Schreib zum Beispiel „Website“ oder „Telefonassistent“.'];
 if(/hallo|was macht|was bietet|leistungen|was kannst/.test(q))return ['Ich helfe bei Fragen zu Governance, Websites, Sprachassistenten, Werbefilmen und 3D. Was interessiert dich?'];
 return ['Dazu habe ich keine gesicherte Auskunft. Der Support kann dir persönlich weiterhelfen.',contact[1]]
}
const web='https://realsyncdynamicsai.de';
const mittel=location.hostname.startsWith('landingpagemittelstand.');
function message(text,links,user=false){
 const p=document.createElement('p');p.textContent=text;if(user)p.className='me';log.append(p);
 for(const [label,url] of Object.entries(links||{})){
 const link=document.createElement('a');link.textContent=label;link.href=url.startsWith('/')?web+url:url;link.target='_blank';link.rel='noopener noreferrer';log.append(link)}
 log.scrollTop=log.scrollHeight;
}
const synth=window.speechSynthesis, Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
let audio=false,approved=false,rec=null,last='',spoken=null;
function silence(){if(spoken){spoken=null;synth.cancel()}}
function speak(){
 silence();if(!audio||!last)return;
 const u=new SpeechSynthesisUtterance(last.replaceAll('€',' Euro ').replace('Sync & AI','Sync und A I'));
 u.lang='de-DE';u.rate=.98;
 const voices=synth.getVoices().filter(v=>/^de[-_]/i.test(v.lang));
 const v=voices.find(v=>/natural|premium|neural/i.test(v.name))||voices.find(v=>/de-DE/i.test(v.lang));
 if(v)u.voice=v;
 spoken=u;u.onerror=()=>{if(spoken===u)status.textContent='Vorlesen ist gerade nicht verfügbar.'};u.onend=()=>{if(spoken===u)spoken=null};synth.speak(u)
}
function stop(){if(rec){const r=rec;rec=null;r.abort()}mic.setAttribute('aria-pressed','false');mic.setAttribute('aria-label','Spracheingabe starten');status.textContent='';silence()}
function ask(q){
 q=q.trim();if(!q)return;stop();message(q,null,true);input.value='';
 const [answer,links]=reply(q);last=answer;message(answer,links);speak()
}
function start(){
 stop();log.replaceChildren();topic='';input.value='';
 last='Hallo, ich bin SYNC. Was möchtest du über unsere Angebote wissen? Du kannst schreiben oder das Mikrofon nutzen.';
 message(last);
 for(const label of ['Was kostet eine Website?','Was ist Governance?','KI-Telefonassistent','Werbefilm oder 3D?']){
 const btn=document.createElement('button');btn.textContent=label;btn.onclick=()=>ask(label);log.append(btn)}
 log.scrollTop=0
}
function allow(){return approved||(approved=confirm('Für Spracheingabe und Vorlesen können Browser oder Betriebssystem Audio bzw. Antworttexte an externe Sprachdienste senden. Bitte keine sensiblen Daten nennen. Sprachfunktionen für diesen Besuch erlauben?'))}
function setAudio(on){audio=on;sound.textContent=on?'Ton an':'Ton aus';sound.setAttribute('aria-pressed',String(on));if(!on)silence()}
sound.disabled=!synth;if(!synth)sound.textContent='Kein Ton';
sound.onclick=()=>{if(audio)setAudio(false);else if(allow()){stop();setAudio(true);speak()}};
mic.onclick=()=>{
 if(!Rec){status.textContent='Keine Spracherkennung in diesem Browser. Bitte tippe deine Frage ein.';return}
 if(rec){stop();return}
 if(!allow())return;stop();if(synth&&sound.dataset.used!=='yes')setAudio(true);
 try{
 const r=rec=new Rec();r.lang='de-DE';r.continuous=false;r.interimResults=false;
 mic.setAttribute('aria-pressed','true');mic.setAttribute('aria-label','Aufnahme beenden');status.textContent='Ich höre zu … Zum Abbrechen erneut tippen.';
 r.onresult=e=>{if(rec===r)ask(e.results[0][0].transcript.slice(0,500))};
 r.onerror=e=>{if(rec===r){stop();status.textContent=e.error==='not-allowed'?'Mikrofon gesperrt. Bitte gib es im Browser frei oder tippe deine Frage.':'Sprache nicht erkannt. Versuch es erneut oder tippe deine Frage.'}};
 r.onend=()=>{if(rec===r){rec=null;stop()}};r.start()
 }catch{stop();status.textContent='Spracheingabe nicht verfügbar. Bitte tippe deine Frage.'}
};
sound.addEventListener('click',()=>sound.dataset.used='yes');
$('form').onsubmit=e=>{e.preventDefault();ask(input.value)};
$('#contact').onclick=()=>ask('Dominik kontaktieren');
$('#reset').onclick=start;
function open(on){$('#chat').hidden=!on;$('#launch').hidden=on;$('#launch').setAttribute('aria-expanded',String(on));if(!on)stop();(on?$('#close'):$('#launch')).focus({preventScroll:true})}
$('#launch').onclick=()=>open(true);$('#close').onclick=()=>open(false);
root.addEventListener('keydown',e=>{if(e.key==='Escape')open(false)});
document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()});
start();
})();
