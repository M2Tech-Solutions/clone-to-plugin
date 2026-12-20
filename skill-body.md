# Clone to Plugin

Turn a cloned web app into a local OpenBot plugin app the agent can open beside the chat. Depends on the installed perfect-web-clone plugin (its skill and `ob-plugin-perfect-web-clone-pwc` tool) for the clone phase.

Trigger: the user asks to convert a clone into an OpenBot plugin or app, or asks for clone + connect in one flow.

Contract: clones stay local — never published to the marketplace, never served publicly. Wrapping happens only after a measured clone reaches a green terminal state; never wrap a broken clone. Reply in the user's language.

## Phase A — clone

Check the dependency first: `ob-plugin-clone-to-plugin-connect status --slug <any-valid-slug>` reports `cloneDependency`.

If it is `false`: ask the user with a decision card — `ob-ask confirm --session <your session id> --title "Installer Perfect Web Clone ?" --message "Pour cloner la page avec le harnais mesuré, le plugin Perfect Web Clone doit être installé (gratuit, aucune configuration). L'installer maintenant depuis le marketplace ?" --recommended 1` — then wait for the decision. On approval: `ob-plugin install perfect-web-clone --yes`, re-run the status check, require `cloneDependency:true`, and continue below. On deny/expiry: report plainly that the clone flow needs Perfect Web Clone and stop — no partial work. In scheduled/batch runs (no decision cards allowed): skip the ask, report the missing dependency, and stop.

Otherwise load the perfect-web-clone skill and run the full flow for the target URL to a terminal state (`ready_for_user_review` or `failed_with_residuals`). On failure: report the residuals and stop. Keep the sandbox path — Phase B needs `<sandbox>/dist`.

## Phase B — connect

0. **Theme discussion (mandatory, before any scaffolding).** The dashboard theme can differ from the captured page; an unpinned clone renders split-brain (text follows the dashboard, captured background stays). Present the choices and recommend one:
   - **Pin the captured theme (default, recommended)** — the app always renders exactly like the captured page. Safe for every clone. Ask: keep the captured colors as-is, or adjust background/text (`--bg`, `--text`)?
   - **Follow the dashboard theme (`--theme auto`)** — only when the capture summary reports dark support (`theme_support:"both"` or `has_dark_mode:true` in `~/.pwc/sources/<source_id>/`). Offer it explicitly when supported, with the caveat that colors hard-coded by the source page stay as captured.
   Let the user choose (and any custom colors), then pass the choice to `connect`. In their absence (e.g. batch or scheduled runs), use the default pin with the captured scheme (`--pin-scheme <capture current_theme>`).
1. Pick a slug from the domain: `<domain-slug>-app` (lowercase letters, digits, dashes, max 48 chars, starts with a letter). Name: the page title (max 64 chars).
2. Scaffold: `ob-plugin-clone-to-plugin-connect connect --slug <slug> --name "<title>" --dist <sandbox>/dist --theme <pin|auto> [--pin-scheme light|dark] [--bg COLOR] [--text COLOR]`. Require `ok:true` and `mode:"scaffolded"`. On the minified-bundle error, rebuild the clone readable: `cd <sandbox> && npm run build -- --minify false`, then rerun `connect`. On other `ok:false`: read `error`/`detail`, fix the cause (slug taken → pick another), retry once; still red → report plainly and stop.
3. Validate: `ob-plugin validate <target>` — require the final line to start with `valid`. On rejection read the listed issue, fix the generated files, and rerun `connect` with a fresh slug.
4. Review the generated package (desktop policy: a server-bearing local plugin installs only after a closed approved council): `ob-plugin council start <target> --from <your session id>` — the reviewers see a static clone package plus a tiny server, so this is quick. When they finish, `ob-plugin council finish <target>` (all must approve) then `ob-thread council close <review-name>`. On blockers: load the `plugin-creator` skill and fix the generated package at template level (wrapper HTML, tour, manifest — then rerun `connect` with a fresh slug and restart the review). If the demanded work is substantive plugin engineering beyond this wrapper template, hand the generated package to the **Open-bot Plugin Creator** persona in a visible thread and report the handoff — do not improvise plugin engineering here.
5. Install: `ob-plugin install --path <target> --yes`, then `ob-plugin restart <slug>`, then `ob-plugin-clone-to-plugin-connect status --slug <slug>` — require `installed:true`, `page.running:true`, `page.healthz:200`. On failure read the JSON fields and retry once after fixing.
6. Stop the raw clone's preview server once the app is installed (ob-process stop).
7. Hand off: the app is installed locally, shows under the dashboard's Apps, and opens beside a chat from its tab; the ? button replays the guided tour; the clone is local-only. Report in the user's language.

## Tool map

wrap + install: `ob-plugin-clone-to-plugin-connect connect --slug <id> --name "<title>" --dist <path>` · check: `ob-plugin-clone-to-plugin-connect status --slug <id>`
