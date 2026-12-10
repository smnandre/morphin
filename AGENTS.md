# Morphin module

One runtime export: morph. Read README.md, docs/api.md and docs/testing.md. Framework policies belong in consumers, not this dependency-free engine.

- pnpm install --frozen-lockfile; pnpm build; pnpm test; pnpm test:types; pnpm typecheck; pnpm check; pnpm verify; pnpm size.
- pnpm test:browser uses managed Chromium, Firefox and WebKit against the built dist. The user-facing runtime contract is Baseline 2025. Install it through Playwright when needed.
- Commit dist with engine changes. Keep public types in sync. Source maps must not contain machine-specific paths.
- Preserve unique-key identity, duplicate semantics, templates, controls/focus, ownership and opaque regions. Test independent DOM/state/identity outcomes, not only speed.
- On engine changes, raise deterministic fuzz seeds and verify the shipped bundle in Chromium. Record all run start/end/durations using scripts/time-run.ts.
- Keep source, public contracts, tests and committed dist consistent when changing the engine. Verify that rebuilding does not leave dist differences.
- Performance claims require the same workloads, repeated A/B measurements and independent final-state checks.
- Keep GitHub private and package private:true; never copy node_modules, credentials, caches or browser traces into Git.
