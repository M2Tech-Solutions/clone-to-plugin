# Clone to Plugin (OpenBot plugin)

Clone a web app, then turn the clone into a **local OpenBot plugin** — one flow. Built on the Perfect Web Clone plugin: the measured harness clones the page (capture with integrity checks, section rebuild, scored gates, honest repair), then the **Clone Connector** persona wraps the result as a dashboard app with a bilingual guided tour, installs it locally, and verifies it boots and lands cleanly. You get an app you can open beside any chat, connected to your agent — in minutes.

Clones stay **local**: the generated app is installed on this desktop only and is never published. The wrapped page runs the source site's own scripts (including any analytics or CDNs it shipped) inside the app frame, exactly as the original page did. Content you clone remains the property of its source site.

## How to use

1. Install this plugin **and** the Perfect Web Clone plugin (this one uses its measured harness).
2. Ask: `clone https://example.com et transforme-la en plugin` — or run the two steps separately: clone first, then "transforme-la en app".
3. First run only: the harness sets up its private Python environment (5–10 minutes).
4. The generated app appears under the dashboard's **Apps**, opens beside any chat, and its `?` button replays the guided tour (English · Français).

No configuration, no API keys.

## What it installs

- One skill (`clone-to-plugin`): the clone → wrap → install procedure.
- One persona (**Clone Connector**): owns the whole flow end to end.
- One tool (`ob-plugin-clone-to-plugin-connect`): flattens the cloned build (hashed assets renamed deterministically), injects the guided-tour hooks, generates a compliant package (page server on `@open-bot/plugin-server`, bilingual tour, app tab), validates, installs locally, and probes health + landing.

## Attribution

Lineage: [perfect-web-clone-skill](https://github.com/ericshang98/perfect-web-clone-skill) and [Perfect-Web-Clone](https://github.com/ericshang98/Perfect-Web-Clone) by ericshang98 (MIT), adapted by the Perfect Web Clone OpenBot plugin. This plugin adds the wrap-into-OpenBot step.
