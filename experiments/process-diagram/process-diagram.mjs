// Original, dependency-free SVG experiment. Inputs are JSON data, not markup.
const PALETTES = Object.freeze({
  "light": {
    "background": "#f8fafc",
    "box": "#ffffff",
    "stroke": "#334155",
    "text": "#0f172a",
    "accent": "#2563eb"
  },
  "dark": {
    "background": "#0f172a",
    "box": "#1e293b",
    "stroke": "#64748b",
    "text": "#f8fafc",
    "accent": "#93c5fd"
  }
});

function safeText(value,max) {
  if(typeof value!=="string"||!value.trim()||Array.from(value).length>max) throw new TypeError("Invalid diagram text");
  for(const char of value) {
    const cp=char.codePointAt(0);
    if(cp<32||(cp>=127&&cp<=159)||(cp>=0xd800&&cp<=0xdfff)||cp===0xfffe||cp===0xffff) throw new TypeError("Invalid XML text");
  }
  return value.trim().replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&apos;");
}

export function renderProcessDiagram(input) {
  if(!input||typeof input!=="object"||Array.isArray(input)) throw new TypeError("Invalid diagram");
  const {title,steps,theme="light"}=input;
  if(typeof theme!=="string"||!Object.hasOwn(PALETTES,theme)) throw new TypeError("Invalid theme");
  if(!Array.isArray(steps)||steps.length<2||steps.length>8) throw new RangeError("Expected 2–8 steps");
  const heading=safeText(title,42),labels=Array.from(steps,step=>safeText(step,36)),p=PALETTES[theme];
  const width=960,height=110+labels.length*108;
  const parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="diagram-title diagram-desc">`,`<title id="diagram-title">${heading}</title>`,`<desc id="diagram-desc">Linearer Prozess mit ${labels.length} Schritten</desc>`,`<rect width="${width}" height="${height}" fill="${p.background}"/>`,`<text x="480" y="52" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="bold" fill="${p.text}">${heading}</text>`];
  labels.forEach((label,i)=>{
    const y=86+i*108;
    parts.push(`<rect x="100" y="${y}" width="760" height="72" rx="8" fill="${p.box}" stroke="${p.stroke}" stroke-width="2"/>`,`<text x="132" y="${y+45}" font-family="sans-serif" font-size="20" font-weight="bold" fill="${p.accent}">${i+1}.</text>`,`<text x="500" y="${y+45}" text-anchor="middle" font-family="sans-serif" font-size="20" fill="${p.text}">${label}</text>`);
    if(i<labels.length-1)parts.push(`<path d="M480 ${y+72} V${y+99}" stroke="${p.accent}" stroke-width="3" fill="none"/>`,`<path d="M471 ${y+94} L480 ${y+104} L489 ${y+94}" stroke="${p.accent}" stroke-width="3" fill="none"/>`);
  });
  return parts.join("\n")+"\n</svg>";
}
