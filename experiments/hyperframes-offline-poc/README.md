# AP-OSS-02A — HyperFrames offline fixture

Refs #2531. Internal experiment only; not a published feature. No package installation, cloud render, account login, external assets, or product integration. Existing promotion factory (#2464) changes four different files under experiments/promo-factory; MOTION (#2428) changes .claude/agents/motion.md. Other open PRs still need full overlap review.

## Upstream review
- https://github.com/heygen-com/hyperframes/tree/c21c0bd0b4f30317bfa830018013e4d319fc5c5f
- LICENSE Apache-2.0; CLI source version 0.10.15, Node >=22.19.0, FFmpeg, headless Chrome. Root uses Bun 1.4.4 and bun.lock. Reviewed README, LICENSE and root/CLI manifests.
- Root trustedDependencies include esbuild, ffmpeg-static, lefthook, puppeteer. Installation hooks and browser downloads require review. No unpinned npx, skills installer, cloud sharing or auth. Published package provenance/integrity and complete SBOM/CVE/license/NOTICE review remain pending. No third-party code or assets copied into this fixture.

## Fixture
1920x1080, three contiguous five-second text scenes, total 15 seconds, no audio, external assets, scripts or user data. Placeholder wordmark and illustrative colors, not final brand approval. Composition attributes follow upstream README; actual compatibility is unverified. Four static checks executed during authoring: scene count, timing, absence of scripts/URLs/src/href, and internal prototype labeling — all passed. These checks do not prove browser playback or MP4 output.

## Render gate
After supply-chain approval, stage a pinned and verified renderer, browser and FFmpeg in an isolated disposable worker. Run as non-root with network denied during render, readonly input, bounded writable output, no secrets or tenant production data. Initial proposed limits: 2 vCPU, 4 GiB RAM, 120 s wall time, 100 MiB output, one job, 15 s 1080p 30fps. Enforce at worker infrastructure, not via prompt; adjust only after measurement. Never accept arbitrary customer HTML/JS until a separately reviewed isolation model exists. No paid provisioning.

With reviewed CLI installed in the isolated environment, check its local help then run its lint and render commands against this directory. The upstream README describes hyperframes render; exact flags/output location must be validated against installed version. Inspect resulting MP4 with ffprobe (duration 15s within one frame, 1920x1080, 30fps if configured), sample frames at 2s/7s/12s for correct titles, test cancellation/timeout and denied outbound access. Record exit codes, actual resource use, artifact SHA256, tool versions and logs. No render performed in this PR. No CI or runtime success claim until observed.

## Future integration
SYNC Ads -> existing tenant authorization / entitlement / ACP policy -> bounded job queue -> isolated renderer -> tenant-scoped artifact -> evidence -> user review. Do not expose renderer as available before health, authorization, cross-tenant negatives, cancellation, limits, and output verification pass. No changes to existing app, infrastructure, pricing, policies or deployment. 
