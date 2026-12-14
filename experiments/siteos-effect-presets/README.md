# AP-OSS-05A — SiteOS static effect presets

Refs #2531. Original CSS fallback experiment, not a Shaders engine integration and not a customer feature. Upstream reviewed: https://github.com/shader-effects-inc/shaders/tree/2ec1d92664475defd215d264ad9a2b66e91e0853 (README, MIT LICENSE, root manifest). No upstream code or dependencies copied, installed or executed. Desktop app/Pro library terms are separate.

## Architecture
SiteOS remains the canonical renderer. The existing renderSite/renderPage pipeline generates deterministic HTML; anonymous preview uses static isolation. Do not relax CSP or sandbox, add arbitrary CSS/JS, or add a new builder. This experiment provides an allowlisted ID -> fixed CSS background/foreground mapping. Unknown IDs fall back to a solid dark background. All presets are motion-free and dependency-free. The foreground is white; actual contrast, responsive rendering and accessibility must be verified in the final layout. No external resources or user-supplied CSS.

## Verification
Eight pure-function checks executed in an isolated JavaScript evaluator during authoring; all passed. A standalone Node test file contains the same checks: node --test experiments/siteos-effect-presets/presets.test.mjs. Node test runner, repo CI, browser screenshot tests and integration tests not executed as part of this change.

## Next steps
Review open PR overlap before integrating. Map allowed preset IDs through existing SiteOS schema, validation, editor and deterministic render pipeline; preserve existing artifacts and hash semantics for sites without presets. Browser checks: contrast, keyboard focus, responsive layout, no outbound requests, reduced motion. WebGPU separately gated by approved pinned dependencies/SBOM, browser and device tests, disposal/VRAM limits, static fallback, no arbitrary shaders from untrusted input and an isolated execution boundary. No CSP change or production activation. No paid provisioning.
