// Mini-App-Vorlagen (MA-04) — Spiegel der Auswertung für die ausgelieferte Seite.
//
// Die veröffentlichte Seite rechnet im Browser des Besuchers, ohne Netz,
// ohne Cookies, ohne Bibliothek. `MINI_APP_EVAL_JS` definiert die Funktion
// `rsdMiniEval(template, inputs)`, die dieselben Regeln wie
// `parseMiniAppInputs`/`evaluateMiniApp` umsetzt (Eingaben × 100, intern
// zehn Nachkommastellen in BigInt, Geldschritte je Schritt auf Cent,
// kaufmännische Rundung, fail-closed). Ein Test vergleicht beide Fassungen
// für alle Vorlagen und eine Reihe von Eingaben.
//
// Die Vorlage selbst wird vor dem Ausliefern serverseitig geprüft
// (`validateMiniAppTemplate`); der Spiegel prüft sie deshalb nicht erneut.
// BigInt-Literale (`100n`) werden bewusst vermieden: Ohne BigInt-Unterstützung
// soll das Skript nicht schon beim Parsen scheitern, sondern still nichts tun.

import { MINI_APP_LIMITS } from './engine.ts';

export const MINI_APP_EVAL_JS = [
  'function rsdMiniEval(t,raw){',
  'if(typeof BigInt!=="function")return{ok:false,errors:[{at:"template",message:"Rechner wird von diesem Browser nicht unterstützt."}]};',
  'var B=BigInt,S=B(100),K=B(100000000),IS=S*K,Z=B(0),ONE=B(1),TWO=B(2);',
  `var VMAX=B(${MINI_APP_LIMITS.valueMax})*IS;`,
  'function toS(v){var x;if(typeof v==="number"){if(!isFinite(v))return null;x=String(v);}else if(typeof v==="string"){x=v.trim().replace(/\\s/g,"").replace(",",".");}else return null;',
  'var m=/^(-?)(\\d{1,10})(?:\\.(\\d{1,2}))?$/.exec(x);if(!m)return null;var f=(m[3]||"");while(f.length<2)f+="0";var a=B(m[2])*S+B(f);return m[1]==="-"?-a:a;}',
  'function dr(a,b){var n=(a<Z)!==(b<Z);var x=a<Z?-a:a,y=b<Z?-b:b;var q=(x*TWO+y)/(y*TWO);return n?-q:q;}',
  'function g(v){if(v>VMAX||v<-VMAX)throw"overflow";return v;}',
  'function grp(d){return d.replace(/\\B(?=(\\d{3})+(?!\\d))/g,".");}',
  'function fs(v,dec){var neg=v<Z;if(neg)v=-v;if(dec===0){var w=dr(v,S);return(neg&&w!==Z?"-":"")+grp(w.toString());}var r=Number(v%S);return(neg?"-":"")+grp((v/S).toString())+","+(r<10?"0":"")+r;}',
  'function fv(v,f,u){if(f==="currency")return fs(v,2)+" \\u20ac";if(f==="percent")return fs(v,2)+" %";var x=v%S===Z?fs(v,0):fs(v,2);return u?x+" "+u:x;}',
  'function ev(e,inp,st){if("const"in e)return g(toS(e.const)*K);if("field"in e)return inp[e.field]!==undefined?inp[e.field]:Z;if("ref"in e)return st[e.ref]!==undefined?st[e.ref]:Z;',
  'var a=e.args.map(function(x){return ev(x,inp,st);}),i,r;',
  'switch(e.op){',
  'case"add":r=Z;for(i=0;i<a.length;i++)r=r+a[i];return g(r);',
  'case"sub":r=a[0];for(i=1;i<a.length;i++)r=r-a[i];return g(r);',
  'case"mul":r=a[0];for(i=1;i<a.length;i++)r=g(dr(r*a[i],IS));return g(r);',
  'case"div":if(a[1]===Z)throw"division_by_zero";return g(dr(a[0]*IS,a[1]));',
  'case"percent":return g(dr(a[0]*a[1],IS*S));',
  'case"min":r=a[0];for(i=1;i<a.length;i++)if(a[i]<r)r=a[i];return r;',
  'case"max":r=a[0];for(i=1;i<a.length;i++)if(a[i]>r)r=a[i];return r;',
  'case"ceilTo":if(a[1]<=Z)throw"division_by_zero";var q=a[0]/a[1],rest=a[0]%a[1];return g((rest>Z?q+ONE:q)*a[1]);',
  '}throw"overflow";}',
  'var errs=[],inp={},k,fld,given,input,src=raw||{};',
  'for(k=0;k<t.fields.length;k++){fld=t.fields[k];given=Object.prototype.hasOwnProperty.call(src,fld.id)?src[fld.id]:undefined;',
  'var empty=given===undefined||given===null||(typeof given==="string"&&given.trim()==="");input=empty?fld["default"]:given;',
  'if(input===undefined){if(fld.required)errs.push({at:fld.id,message:fld.label+": Angabe fehlt"});else inp[fld.id]=Z;continue;}',
  'if(fld.kind==="select"){var opt=null,o;for(o=0;o<(fld.options||[]).length;o++)if(fld.options[o].value===String(input))opt=fld.options[o];',
  'if(!opt){errs.push({at:fld.id,message:fld.label+": Auswahl ungültig"});continue;}inp[fld.id]=toS(opt.amount)*K;continue;}',
  'var sv=toS(input);if(sv===null){errs.push({at:fld.id,message:fld.label+": keine gültige Zahl (höchstens zwei Nachkommastellen)"});continue;}',
  `var mn=toS(fld.min===undefined?0:fld.min),mx=toS(fld.max===undefined?${MINI_APP_LIMITS.valueMax}:fld.max);`,
  'if(sv<mn||sv>mx){errs.push({at:fld.id,message:fld.label+": Wert außerhalb "+fs(mn,2)+" – "+fs(mx,2)});continue;}inp[fld.id]=sv*K;}',
  'if(errs.length)return{ok:false,errors:errs};',
  'var st={},byId={},s;',
  'for(k=0;k<t.steps.length;k++){s=t.steps[k];byId[s.id]=s;try{var v=ev(s.expr,inp,st);st[s.id]=s.format==="currency"?dr(v,K)*K:v;}catch(x){',
  'return{ok:false,errors:[{at:s.id,message:s.label+(x==="division_by_zero"?": Division durch 0":": Wert zu groß")}]};}}',
  'function ln(id){var p=byId[id];return{id:id,label:p.label,formatted:fv(dr(st[id],K),p.format,p.unit)};}',
  'return{ok:true,primary:ln(t.result.primary),lines:t.result.lines.map(ln),notice:t.notice};}',
].join('\n');
