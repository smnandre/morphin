# Morphin module

One runtime export: morph. Read README.md and docs/API.md. Framework policies belong in consumers, not this dependency-free engine.

- pnpm install --frozen-lockfile; pnpm build; pnpm test; pnpm test:types; pnpm check; pnpm verify; pnpm size.
- pnpm test:browser uses managed Chromium, Firefox and WebKit against the built dist. The user-facing runtime contract is Baseline 2025. Install it through Playwright when needed.
- Commit dist with engine changes. Keep public types in sync. Source maps must not contain machine-specific paths.
- Preserve unique-key identity, duplicate semantics, templates, controls/focus, ownership and opaque regions. Test independent DOM/state/identity outcomes, not only speed.
- On engine changes, raise deterministic fuzz seeds and verify the shipped bundle in Chromium. Record all run start/end/durations using scripts/time-run.mjs.
- The current provenance manifest freezes this extraction. Update it explicitly with intentional runtime evolution; do not change hashes just to hide a drift.
- Do not claim a speedup from this packaging task. Performance comparisons require the same workloads, A/B repetition and final-state checks.
- Keep GitHub private and package private:true; never copy node_modules, credentials, caches or browser traces into Git.
