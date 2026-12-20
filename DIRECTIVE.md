# DIRECTIVE.md — clone-to-plugin plugin

## 1. Goal & User Story

Build on the published **Perfect Web Clone** plugin: after a web app has been cloned (measured harness), a dedicated persona transforms the clone into a **local OpenBot plugin** — a dashboard app tab serving the cloned app — so the agent can open it beside the chat. One flow: `clone-and-connect https://example.com` → measured clone → wrap → install → hand off. Clones stay **local-only** (never published); anything beyond the local install is an explicit user request.

## 2. Clarified Decisions & Scope

- The generator depends at runtime on the installed **perfect-web-clone** plugin (its `ob-plugin-perfect-web-clone-pwc` binary and `perfect-web-clone` skill) for Phase A. Without it, the persona fills the gap with user consent: one `ob-ask confirm` decision card offering to install Perfect Web Clone from the marketplace; on approval it installs (`ob-plugin install perfect-web-clone --yes`), re-verifies `cloneDependency:true`, and continues. On deny/expiry it reports and stops with no partial work. Scheduled/batch runs skip the card (report and stop). The connect tool itself works from any Vite `dist/`.
- Generated packages are **local installs** (`ob-plugin install --path`): author field `"local"` with the validator-required syntactic placeholder `repo` (`local/<slug>`, never used for publishing), dev version `0.1.0`, never published by the flow.
- **Theme contract:** a generated app is pinned to its captured theme by default (`color-scheme` forced with an inline final style layer) so a dark dashboard can never split the rendering (light text on captured light background). The persona discusses the theme with the user before scaffolding and offers: pin captured (default/recommended), pin with custom background/text colors, or follow the dashboard (`--theme auto`, strip captured color-scheme pins + force `light dark`) — auto only when the capture reports dark support. Scheduled/batch runs default to pin.
- Generated app = minimal compliant package: page server (`@open-bot/plugin-server`, `minApiVersion 1.1.0`, hermetic `selfTest`), `index.html` UI, bilingual guided tour (`first-open` + injected replay button), flat-file assets (hashed names flattened and rewritten; refs updated across html/js/css).
- **Out of Scope:** publishing generated apps, bundling multiple apps in one plugin, modifying clone content, serving the clone to the public internet, agent write-back into the app.

## 3. Chosen Shape & Surfaces

Smallest shape: **skill + persona + one tool** (no dashboard of its own, no cron, no MCP, no configs/vault, no extra permissions).
- `skills[]`: `clone-to-plugin` — two-phase procedure (Phase A clone via the perfect-web-clone skill to a terminal state; Phase B wrap+install via the connect tool; honest handoff).
- `personas[]`: "Clone Connector", `skills` allowlist `["clone-to-plugin", "perfect-web-clone", "plugin-creator", "processes", "desktop", "preview"]` (plugin-creator loads on demand to fix generated-package review blockers), two-sentence instruction (green clone first, local-only, user language). The skill defines the escalation: substantive plugin engineering beyond the wrapper template is handed to the Open-bot Plugin Creator persona in a visible thread.
- `files[]`: `{name: "connect", source: "tools/connect.ts", exec: true}` — Bun TypeScript tool installed as `ob-plugin-clone-to-plugin-connect` with subcommands `connect` (scaffold + validate only — installing a server-bearing local plugin requires a closed approved council, desktop policy `plugin_review_required`, so install/review is persona-driven) and `status` (installed? page running + bounded healthz probe? dependency present?); single-line JSON output; exit 1 on errors.
- No `dashboard` section of its own → **guided tour N/A for the generator itself** (recorded; generated packages DO ship the enforced bilingual tour).

## 4. Architecture & File Plan

Checkout files: `open-bot.plugin.json`, `tools/connect.ts`, `DIRECTIVE.md` (not in files[]), `README.md`, `CONFIG.md` (dependency + zero-config walkthrough), `smoke.test.ts`, repo-root `tsconfig.json` (kept out of files[]). Deleted vs scaffold: `server/`, scaffold `files[]`/`dashboard`, page-server tests.

Connect tool pipeline (deterministic, one call):
1. Validate inputs (slug `^[a-z][a-z0-9-]{0,47}$`, name ≤64, `--dist` has `index.html`); refuse an existing target dir.
2. Flatten the dist into the new checkout `~/plugins-create/<slug>/`: **every** non-root file gets a unique `kind-N.ext` flat name (`script-N.js`, `style-N.css`, `media-N.ext`; collision-safe counters), with references rewritten across html/js/css (longest variant first: `./rel`, `/rel`, `rel`, `./base`, `/base`, `base` — all forms land relative so nothing escapes the app frame). Minified dists are **refused** (lines over 2000 chars are unreviewable by the security read surface): the error instructs rebuilding the clone with `npm run build -- --minify false`. The tool also renames the page `<title>` to the app name, strips `crossorigin` attributes (meaningless in-frame), injects a themed (light/dark) help button, and emits a hermetic generated `smoke.test.ts` (checkout-only, not in `files[]`).
3. Inject tour hooks into `index.html`: `data-ob-tour="app.view"` on `<body>`, and a fixed-position bilingual help button `data-ob-tour="help.tour"` calling `window.openbot?.tours?.offer("<slug>-tour")` (feature-checked).
4. Emit `server.ts` (framework `ui.routes:["/"]` + hermetic `selfTest`), `tour.json` (id `<slug>-tour`, bilingual title/steps: welcome on `app.view`, replay on `help.tour`, `version: 1`), `manifest` JSON (files[] declares every emitted file; `dashboard.pages {entry:"server.ts", ui:"index.html"}`; one `kind:"app"` tab; `dashboard.tours` entry; author `"local"`).
5. The tool is fully hermetic (pure file work + JSON): success reports `{slug, tab, target, mode:"scaffolded"}`; any failure removes the created target (clean retry) and reports `error`/`detail`. Validation, review council, install and probing are persona steps: `ob-plugin validate <target>` (require `valid`), `ob-plugin council start <target> --from <session>` → finish → close (server-bearing local plugins need a closed approved council — desktop policy `plugin_review_required`), `ob-plugin install --path … --yes`, `ob-plugin restart <slug>`, `status --slug` (requires `page.running:true` and `page.healthz:200`).
6. `status --slug <id>`: three answers in one JSON line — installed? (config file present), page running? (`ob-plugin page` state + bounded owner-token `/healthz` probe when running), dependency present? (`Bun.which` on the pwc tool, boolean `cloneDependency`).

Files also kept in the checkout but not shipped: `skill-body.md` (source of truth for the inline skill, drift-asserted in smoke.test.ts). Generated checkouts additionally receive a `README.md` (not part of their `files[]`; repo/marketplace-facing only). On any install/validation/probe failure the tool removes the target it created (clean retry with the same slug) and carries a bounded `detail` tail of the failing output in the error JSON.

## 5. UX, States & Generated-Package Compliance

- Conversational flow; the persona narrates once at handoff (app name, where it lives, how to open it). States: missing perfect-web-clone dependency (plain report, stop), clone not green (stop, `failed_with_residuals` from Phase A), dist missing/invalid (tool JSON error, exit 1), target slug taken (error naming the fix), install/boot failure (JSON error + log path, no silent partial), success (installed app + tab id + how to open). Generated apps keep the clone's own visual identity (they are clones); the injected help button is minimal, neutral, and feature-checked. No request loops: generated server serves static UI only.
- Generated-package tour contract (enforced): bilingual `en`/`fr` title + step titles/descriptions, `page: "app:<tab>"`, stable `data-ob-tour` targets (`app.view`, `help.tour`) each matching exactly one visible element, replay button feature-checking `openbot.tours.offer`, `trigger: "first-open"`.

## 6. Guided Tour Plan

Generator itself: no `kind: "app"` tab → tour N/A (recorded, not an opt-out). Generated packages: shipped as above, validated by `ob-plugin validate`/`doctor` (`parseTour`) and live DOM checks in the stress test.

## 7. Verification & Live Landing Plan

- `bun test` (hermetic): manifest shape; files[] existence; skill/persona/tool cross-refs + skill-body drift assertion; secret-pattern scan (incl. manifest, ghp_/sk- shapes); connect.ts bad-input paths (bad slug, missing dist, existing target, minified dist) under a temp `HOME` with exit 1 + one JSON line; **full scaffold test** with a synthetic Vite-style dist: generated manifest parses, every files[] source exists, flat-name refs resolve relatively (no leading-slash or hashed refs remain), `<title>` renamed to the app name, no `crossorigin` left, injected `data-ob-tour` targets present, tour.json bilingual `version ≥ 1`, generated smoke.test.ts emitted (and NOT declared in files[]), `server.ts` contains the bare `@open-bot/plugin-server` import + `selfTest` + guarded `servePlugin`.
- `ob-sandbox` tsc + bun test; `ob-plugin validate`; `ob-plugin doctor`; then install + stress: real end-to-end from the existing measured example.com clone (`connect --slug example-com-app …`), persona-driven council + install + `restart` + `status` probe on the generated package, one browser landing check of the generated tab via the `ob-plugin dev` simulator (clean landing, zero console errors/loops), hostile inputs (bad slug, missing dist, second run into the same slug), and one persona one-shot cron run for full autonomy.

## 8. Privacy & Safety Constraints

- Zero secrets/PII in generator source; generated author is the literal `"local"`; clones contain the source site's own content (user-directed, local-only, never published by the flow — upstream content remains the site owner's).
- Minimal permissions: none. Writes confined to `~/plugins-create/<slug>/`; subprocesses limited to the documented `ob-plugin` CLI probes. Dependency missing → clean JSON/plain report, never a partial install.
- Attribution: lineage credited to perfect-web-clone-skill (MIT) in README.
