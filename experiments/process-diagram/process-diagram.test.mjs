import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderProcessDiagram } from './process-diagram.mjs';

function runChecks(render,check){
 const base={title:"Kundenanfrage",steps:["Eingang","Prüfen","Angebot"]};
 const svg=render(base);
 const fails=(input)=>{try{render(input);return false}catch{return true}};
 check("three ordered labels and two connectors",svg.includes('>Eingang</text>')&&svg.indexOf('>Eingang</text>')<svg.indexOf('>Prüfen</text>')&&svg.indexOf('>Prüfen</text>')<svg.indexOf('>Angebot</text>')&&(svg.match(/<path d="M480 /g)||[]).length===2);
 check("fixed SVG root and accessible title",svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')&&svg.includes('role="img"')&&svg.includes('<title id="diagram-title">Kundenanfrage</title>')&&svg.endsWith("</svg>"));
 check("escapes hostile label and title",(()=>{const s=render({title:'A & B <C>',steps:['</text><script>','" onclick="x']});return s.includes('A &amp; B &lt;C&gt;')&&s.includes('&lt;/text&gt;&lt;script&gt;')&&s.includes('&quot; onclick=&quot;x')&&!s.includes('<script>')&&!s.includes('<foreignObject')})());
 check("rejects invalid counts and sparse array",[[],["A"],Array(9).fill("A"),new Array(2)].every(steps=>fails({...base,steps})));
 check("rejects invalid text and XML controls",[null,"","  ","x".repeat(37),"a\u0000b","\ud800"].every(label=>fails({...base,steps:["A",label]}))&&fails({...base,title:"x".repeat(43)}));
 check("rejects untrusted themes",["__proto__","constructor","url(https://example.test)",null,{}].every(theme=>fails({...base,theme})));
 check("deterministic and distinct palettes",svg===render(base)&&render({...base,theme:"dark"}).includes('fill="#0f172a"')&&svg!==render({...base,theme:"dark"}));
 check("bounds maximum height and connector count",(()=>{const s=render({...base,steps:Array(8).fill("A")});return s.includes('height="974"')&&(s.match(/<path d="M480 /g)||[]).length===7})());
 check("no network or active elements in normal output",!/<(?:script|image|use|foreignObject|a)\b|(?:href|src)=|url\s*\(|@import/i.test(svg.replace('http://www.w3.org/2000/svg','')));
}

runChecks(renderProcessDiagram, (name, passed) => test(name, () => assert.equal(passed, true)));
