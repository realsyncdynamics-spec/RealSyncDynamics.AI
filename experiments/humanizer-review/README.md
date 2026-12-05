# AP-OSS-04A — Humanizer review experiment

Refs #2531. Independent original helper, conceptually inspired by https://github.com/blader/humanizer/tree/a32f24407364c74c812b43c15926d638bee1e072 (MIT, upstream version 4.0.0; LICENSE and opening SKILL.md sections reviewed). No upstream text, package, model or external service imported. No runtime binding, no customer product availability, no new permissions.

## Scope
prepareRewrite validates bounded input and separates a fixed instruction from serialized untrusted source/style data. A future adapter must maintain distinct message roles, honor tenant policy and treat all input as untrusted. Serialization is not a prompt-injection security boundary. reviewRewrite checks explicitly supplied protected substrings; missing ones block acceptance, otherwise human review remains required. It does not prove semantic equivalence, prevent new claims, detect all sensitive data, or validate model adherence. Do not use for detector evasion or authorship misrepresentation.

## Verification
Run `node --test experiments/humanizer-review/humanizer.test.mjs`. Seven isolated tests passed on Node 22.16.0 in a scratch directory with no dependencies installed. No full repository tests, provider calls, semantic evaluation or production verification performed.

## Follow-up gates
Before any product binding: conflict review across open PRs, approved provider and tenant policy, data minimization, budget/kill switch, output validation and German-language human evaluation (numbers, dates, quotes, uncertainty, hallucinations and hostile input); explicit user review before export or publishing. Keep the existing skill registry/runtime and entitlement sources; do not activate a second registry. No external storage, no automatic sending, no deployment.
