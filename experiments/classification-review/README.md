# AP-OSS-07A — Classification result review gate

Refs #2531. Original standalone experiment, no Laya model imported, installed or invoked. Upstream README, Apache-2.0 LICENSE, pyproject and tree reviewed at https://github.com/NandhaKishorM/laya/tree/a105ae3e720666d8b75907ce2e77576344829718 (source version 0.5.12). Python >=3.10; torch, transformers, safetensors, huggingface_hub, numpy, vegaml and cryptography are dependencies. Default Vega engine/reader and classic checkpoints require separate pinned artifact, license and supply-chain review.

## Contract
Accept only structured provider decision data at the future trusted server-side adapter boundary. Validate choice, route, abstain, unbound and prediction_set against five fixed categories. Never trust raw client input as a provider result. Unknown, malformed, ambiguous, abstained, out-of-distribution or other decisions go to review. Even a valid singleton auto route returns only a suggestion requiring human review, never a business action. Conservatively route unbound to review although upstream does not use it as an independent routing gate by default; measure resulting review load. Do not rely on provider confidence or claimed benchmark performance. No permissions, external calls, records, tenant data, automatic dispatch, payments, bookings, or product changes.

## Verification
Ten pure-function checks executed in an isolated JS evaluator during authoring; all passed. Equivalent Node test file: node --test experiments/classification-review/review.test.mjs. Node runner, actual Laya inference, model accuracy, German holdout and full CI not executed in this change.

## Next gates
Check existing Receptionist/Workflow adapters and open PR overlap. Inventory and pin approved model weights, reader and package revisions, hashes, licenses, SBOM, notices, vulnerabilities and resource requirements. Evaluate locally without customer data, network denied during inference, using a separate German holdout with ambiguous, mixed-intent, out-of-domain and adversarial examples. Measure per-category precision/recall, coverage, abstention and review workload; choose acceptance thresholds before evaluation. No autonomous high-impact decisions. Bind only through existing tenant authorization, consent, entitlement, budget, kill-switch and audit controls. No production activation, paid provisioning or protection changes.
