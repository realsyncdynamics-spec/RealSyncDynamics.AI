# AP-OSS-06A — Offline process diagram experiment

Refs #2531. Original standalone SVG renderer, not the Diagram Design engine or a deployed SYNC Insights feature. Upstream README, MIT LICENSE, PRIVACY.md and repository tree reviewed at https://github.com/cathrynlavery/diagram-design/tree/8a6398c954b61fd98e0a7cfbd4f384ec10e1b7d6. Upstream describes 54 diagram types and HTML/SVG/PNG export; its templates load Google Fonts by default. No upstream code or dependencies installed or copied.

## Scope
One linear process layout, 2–8 steps, two fixed palettes, escaped XML text, bounded input, no arbitrary markup or CSS, no external resources and no scripts. Output is a standalone SVG; not an arbitrary SVG sanitizer. The namespace URI is an identifier, not a resource fetch. No user-provided href, src, style, event handlers or URLs in attributes. Do not mount untrusted SVG as inline HTML. Future delivery must use a reviewed download/preview boundary and authorization. Fixed IDs are intended for standalone output only. Text lengths are bounded but visual fitting for different glyphs/fonts and accessibility require browser tests.

## Verification
Nine pure-function checks executed in an isolated JavaScript evaluator during authoring; all passed. Equivalent Node test file supplied: node --test experiments/process-diagram/process-diagram.test.mjs. Node runner, actual XML parser, browser, PNG export and repository CI not executed as part of this change.

## Next steps
Review existing Insights/agent capabilities and all overlapping PRs. Integrate structured diagram schema with existing tenant authorization and artifact storage only after review. Evaluate pinned upstream dependencies, scripts, fonts and licenses separately. Use isolated rendering for PNG; no browser downloads or CDN calls in production. Add XML parser, accessibility, visual regression, hostile input, tenant isolation and export tests. No claims of availability or deployment before verification.
