// Original static CSS fallback experiment. No WebGPU, network or DOM.
const PRESETS = Object.freeze({
  "aurora": "radial-gradient(ellipse at 18% 20%, #164e63 0%, transparent 58%), radial-gradient(ellipse at 85% 72%, #312e81 0%, transparent 58%), #0f172a",
  "horizon": "linear-gradient(135deg, #0f172a 0%, #1e3a8a 48%, #164e63 100%)",
  "spotlight": "radial-gradient(ellipse at 50% 20%, #334155 0%, #0f172a 72%)"
});

export function resolveEffectPreset(id) {
  if(typeof id!=='string'||!Object.hasOwn(PRESETS,id)) return {id:'none',background:'#0f172a',foreground:'#ffffff',motion:'none'};
  return {id,background:PRESETS[id],foreground:'#ffffff',motion:'none'};
}
