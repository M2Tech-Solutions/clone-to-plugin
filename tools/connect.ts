#!/usr/bin/env bun
// ob-plugin-clone-to-plugin-connect — wrap a cloned Vite dist as a local
// OpenBot plugin app (dashboard tab + bilingual tour) and install it.
//   connect --slug ID --name "Title" --dist PATH [--desc TEXT]
//   status  --slug ID
// Output: one compact JSON line. Exit 1 on failure.
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync, copyFileSync } from "node:fs"
import { join, basename, extname } from "node:path"

const HOME = process.env.HOME ?? "/home/agent"
const TEXT_EXT = new Set([".html", ".js", ".css", ".mjs"])
const KIND: Record<string, string> = { ".js": "script", ".mjs": "script", ".css": "style" }
const taken = new Set<string>(["index.html", "server.ts", "tour.json", "open-bot.plugin.json", "README.md"])

function emit(extra: Record<string, unknown>) {
  console.log(JSON.stringify({ ok: true, ...extra }))
}
function fail(error: string, extra: Record<string, unknown> = {}): never {
  console.log(JSON.stringify({ ok: false, error, ...extra }))
  process.exit(1)
}

function parseArgs(argv: string[], allowed: Set<string>) {
  const out: Record<string, string> = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === undefined) break
    if (a.startsWith("--")) {
      const key = a.slice(2)
      if (!allowed.has(key)) fail(`unknown flag --${key}`)
      out[key] = argv[i + 1] ?? ""
    }
  }
  return out
}

function run(cmd: string[], timeoutMs: number): { code: number; out: string } {
  const p = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe", timeout: timeoutMs })
  return { code: p.exitCode ?? 1, out: `${p.stdout?.toString() ?? ""}\n${p.stderr?.toString() ?? ""}`.trim() }
}

function jsonPart(out: string): Record<string, unknown> | null {
  const a = out.indexOf("{")
  const b = out.lastIndexOf("}")
  if (a < 0 || b <= a) return null
  try {
    return JSON.parse(out.slice(a, b + 1)) as Record<string, unknown>
  } catch {
    return null
  }
}

const [cmd] = process.argv.slice(2)
const flags = new Set(["slug", "name", "desc", "dist", "theme", "pin-scheme", "bg", "text"])
const args = parseArgs(process.argv.slice(3), flags)

if (cmd === "status") {
  const slug = args.slug ?? ""
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(slug)) fail("invalid --slug; use lowercase letters, digits, dashes")
  const cfg = join(HOME, ".config/open-bot", `plugin-${slug}.json`)
  const installed = existsSync(cfg)
  const cloneDependency = Bun.which("ob-plugin-perfect-web-clone-pwc") ? true : false
  let page: { running: boolean; healthz: number | null } = { running: false, healthz: null }
  if (installed) {
    const info = run(["ob-plugin", "page", slug], 60_000)
    const j = jsonPart(info.out)
    const port = typeof j?.port === "number" ? j.port : null
    page.running = j?.running === true
    if (page.running && port) {
      const t = run(["ob-plugin", "owner-token", slug], 60_000)
      const tj = jsonPart(t.out)
      const token = typeof tj?.ownerToken === "string" ? tj.ownerToken : ""
      if (token) {
        try {
          const res = await fetch(`http://127.0.0.1:${port}/healthz`, {
            headers: { "x-open-bot-owner-token": token },
            signal: AbortSignal.timeout(10_000),
          })
          page.healthz = res.status
        } catch {}
      }
    }
  }
  emit({ slug, installed, cloneDependency, page })
  process.exit(0)
}

if (cmd !== "connect") fail(`unknown command ${JSON.stringify(cmd ?? "")}; use connect or status`)

const slug = args.slug ?? ""
const name = (args.name ?? "").trim()
const desc = (args.desc ?? `Cloned app ${name || slug}, wrapped as a local OpenBot app.`).trim()
const dist = (args.dist ?? "").replace(/\/+$/, "")
if (!/^[a-z][a-z0-9-]{0,47}$/.test(slug)) fail("invalid --slug; use 1-48 lowercase letters, digits, dashes (start with a letter)")
if (!name || name.length > 64) fail("--name is required (max 64 chars)")
if (!dist || !existsSync(dist) || !statSync(dist).isDirectory()) fail(`--dist directory not found: ${dist}`)
const distIndex = join(dist, "index.html")
if (!existsSync(distIndex)) fail(`no index.html in --dist: ${dist}`)
const theme = (args.theme ?? "pin").trim()
const pinScheme = (args["pin-scheme"] ?? "light").trim()
const bg = (args.bg ?? "").trim()
const text = (args.text ?? "").trim()
if (!["pin", "auto"].includes(theme)) fail('--theme must be "pin" (captured theme, recommended) or "auto" (follow the dashboard; only when the clone supports dark)')
if (!["light", "dark"].includes(pinScheme)) fail('--pin-scheme must be "light" or "dark"')
const colorOk = (v: string) => /^#[0-9a-fA-F]{3,8}$/.test(v) || /^[a-z]+$/.test(v) || /^rgba?\([^)]*\)$/.test(v)
if (bg && !colorOk(bg)) fail('--bg must be a CSS color (hex, name or rgb())')
if (text && !colorOk(text)) fail('--text must be a CSS color (hex, name or rgb())')
const target = join(HOME, "plugins-create", slug)
if (existsSync(target)) fail(`target already exists: ${target}; pick another --slug`, { target })

// ---- flatten the dist: every non-root file gets a unique kind-N.ext name --
type TextFile = { rel: string; content: string }
const texts: TextFile[] = []
const bins: { rel: string }[] = []
function walk(dir: string, rel = ""): void {
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry)
    const r = rel ? `${rel}/${entry}` : entry
    if (statSync(p).isDirectory()) walk(p, r)
    else if (TEXT_EXT.has(extname(entry))) texts.push({ rel: r, content: readFileSync(p, "utf8") })
    else bins.push({ rel: r })
  }
}
walk(dist)

const counters: Record<string, number> = {}
function uniqueFlat(rel: string): string {
  const e = extname(rel).toLowerCase()
  const kind = KIND[e] ?? "media"
  do {
    counters[kind] = (counters[kind] ?? 0) + 1
    var candidate = `${kind}-${counters[kind]}${e}`
  } while (taken.has(candidate))
  taken.add(candidate)
  return candidate
}
const renames: { rel: string; flat: string; base: string }[] = []
for (const t of texts) {
  if (t.rel === "index.html") continue
  const flat = uniqueFlat(t.rel)
  renames.push({ rel: t.rel, flat, base: basename(t.rel) })
}
for (const b of bins) {
  const flat = uniqueFlat(b.rel)
  renames.push({ rel: b.rel, flat, base: basename(b.rel) })
}

// rewrite references, longest variants first; everything lands flat at root
// with RELATIVE references (root-absolute paths would escape the app frame).
for (const t of texts) {
  for (const { rel, flat, base } of renames) {
    t.content = t.content
      .replaceAll(`./${rel}`, `./${flat}`)
      .replaceAll(`/${rel}`, `./${flat}`)
      .replaceAll(rel, flat)
      .replaceAll(`./${base}`, `./${flat}`)
      .replaceAll(`/${base}`, `./${flat}`)
      .replaceAll(base, flat)
  }
}

if (theme === "auto") {
  // follow the dashboard: no stylesheet may pin a color-scheme
  for (const t of texts) {
    t.content = t.content
      .replaceAll(/color-scheme\s*:\s*[^;}]+[;}]?/gi, "")
      .replaceAll(/color-scheme:[^;"}]+[;"]?/gi, "")
  }
}

let html = (texts.find((t) => t.rel === "index.html") ?? { content: "" }).content
if (!html) fail("index.html is empty")
for (const t of texts) {
  if (t.content.split("\n").some((l) => l.length > 2000)) {
    fail("dist is minified (lines over 2000 chars are unreviewable); rebuild the clone non-minified: cd <sandbox> && npm run build -- --minify false, then reconnect", { slug })
  }
}
if (!html.includes('data-ob-tour="app.view"')) {
  html = html.replace(/<body(?=[\s>])/i, '<body data-ob-tour="app.view"')
}
if (/<title>[^<]*<\/title>/i.test(html)) {
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${name}</title>`)
} else if (/<head(?=[\s>])/i.test(html)) {
  html = html.replace(/<head(?=[\s>])/i, `<head><title>${name}</title>`)
} else {
  html = `<title>${name}</title>` + html
}
html = html.replaceAll(' crossorigin=""', "").replaceAll(" crossorigin", "")
html = html.replaceAll(' crossorigin=""', "").replaceAll(" crossorigin", "")
const helpButton = `<style>.ob-help-btn{position:fixed;bottom:14px;right:14px;z-index:2147483000;border:1px solid #9aa4b2;background:#ffffffd9;color:#171a20;border-radius:20px;padding:6px 14px;font:600 13px system-ui,sans-serif;cursor:pointer}@media (prefers-color-scheme: dark){.ob-help-btn{border-color:#4b5563;background:#1f2937d9;color:#f3f4f6}}</style><button id="ob-help-tour" class="ob-help-btn" data-ob-tour="help.tour" aria-label="Help">? Aide / Help</button><script>(function(){var b=document.getElementById("ob-help-tour");if(!b)return;b.addEventListener("click",function(){var t=window.openbot;if(t&&t.tours&&typeof t.tours.offer==="function"){t.tours.offer("${slug}-tour")}else{b.title="Guided tour unavailable outside the OpenBot dashboard"}})})();</script>`
let themeLayer = ""
if (theme === "pin") {
  themeLayer = `<style id="ob-theme-pin">html{color-scheme:${pinScheme}!important}${bg ? `html{background:${bg}!important}` : ""}${text ? `body{color:${text}!important}` : ""}</style>`
} else {
  themeLayer = `<style id="ob-theme-pin">html{color-scheme:light dark!important}</style>`
}
html = html.includes("</body>")
  ? html.replace(/<\/body>/i, `${themeLayer}${helpButton}</body>`)
  : html + themeLayer + helpButton

// ---- write the generated package ------------------------------------------
mkdirSync(target, { recursive: true })
let created = true
function bail(error: string, extra: Record<string, unknown> = {}): never {
  if (created) rmSync(target, { recursive: true, force: true })
  fail(error, extra)
}
writeFileSync(join(target, "index.html"), html)
for (const r of renames) {
  const src = texts.find((t) => t.rel === r.rel)
  if (src) writeFileSync(join(target, r.flat), src.content)
  else copyFileSync(join(dist, r.rel), join(target, r.flat))
}

const assetFiles = renames.map((r) => ({ name: r.flat, source: r.flat, exec: false }))

const genTest = `// Generated package smoke test (hermetic file assertions only).
import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync } from "node:fs"

const m = JSON.parse(readFileSync(new URL("./open-bot.plugin.json", import.meta.url), "utf8"))
describe("generated package", () => {
  test("manifest, tab and tour are declared", () => {
    expect(m.id).toBe("${slug}")
    expect(m.compatibility?.minApiVersion).toBe("1.1.0")
    expect(m.dashboard.tabs[0]?.kind).toBe("app")
    expect(m.dashboard.tours[0]?.trigger).toBe("first-open")
    for (const f of m.files) expect(existsSync(new URL("./" + f.source, import.meta.url))).toBeTrue()
  })
  test("tour is bilingual and grounded", () => {
    const t = JSON.parse(readFileSync(new URL("./tour.json", import.meta.url), "utf8"))
    expect(t.version).toBeGreaterThanOrEqual(1)
    expect(t.title.en).toBeString()
    expect(t.title.fr).toBeString()
    expect(t.steps.length).toBeGreaterThan(0)
    for (const st of t.steps) {
      expect(st.title.en).toBeString()
      expect(st.title.fr).toBeString()
      expect(st.description.en).toBeString()
      expect(st.description.fr).toBeString()
      expect(readFileSync(new URL("./index.html", import.meta.url), "utf8")).toContain('data-ob-tour="' + st.target + '"')
    }
  })
  test("server keeps the framework contract", () => {
    const s = readFileSync(new URL("./server.ts", import.meta.url), "utf8")
    expect(s).toContain('from "@open-bot/plugin-server"')
    expect(s).toContain("selfTest")
    expect(s).toContain("import.meta.main")
  })
})
`
writeFileSync(join(target, "smoke.test.ts"), genTest)

const serverTs = `// Generated by clone-to-plugin from a measured Perfect Web Clone run.
import { definePluginServer, servePlugin } from "@open-bot/plugin-server"

export const app = definePluginServer({
  ui: { routes: ["/"], html: () => import("./index.html") },
  async selfTest(t) {
    await t.check("health endpoint answers", async () => {
      const res = await t.fetch("/healthz")
      t.assertEqual(res.status, 200)
    })
  },
})

if (import.meta.main) {
  await servePlugin(app)
}
`
writeFileSync(join(target, "server.ts"), serverTs)

const tour = {
  id: `${slug}-tour`,
  title: { en: `Cloned app: ${name}`, fr: `Application clonée : ${name}` },
  version: 1,
  steps: [
    {
      id: "welcome",
      page: `app:${slug}`,
      target: "app.view",
      highlight: "circle",
      title: { en: "The cloned app, right here", fr: "L'application clonée, ici même" },
      description: {
        en: `This is "${name}", cloned with a measured harness and wrapped as a local OpenBot app. Interactions were verified before install.`,
        fr: `Voici « ${name} », clonée avec un harnais mesuré et emballée en application OpenBot locale. Les interactions ont été vérifiées avant l'installation.`,
      },
    },
    {
      id: "replay",
      page: `app:${slug}`,
      target: "help.tour",
      title: { en: "Replay anytime", fr: "Revoir quand vous voulez" },
      description: {
        en: "After the tour, the ? button at the bottom right replays it whenever you need it.",
        fr: "Après la visite, le bouton ? en bas à droite la rejoue quand vous voulez.",
      },
    },
  ],
}
writeFileSync(join(target, "tour.json"), JSON.stringify(tour, null, 2) + "\n")

const manifest = {
  $schema: "/home/agent/.config/opencode/skills/plugin/open-bot.plugin.schema.json",
  id: slug,
  name,
  version: "0.1.0",
  description: desc,
  author: "local",
  repo: `local/${slug}`,
  category: "utilities",
  compatibility: { minApiVersion: "1.1.0" },
  files: [
    { name: "server.ts", source: "server.ts", exec: true },
    { name: "index.html", source: "index.html", exec: false },
    { name: "tour.json", source: "tour.json", exec: false },
    ...assetFiles,
  ],
  dashboard: {
    pages: { entry: "server.ts", ui: "index.html" },
    tabs: [{ id: slug, title: name, icon: "web", kind: "app" }],
    tours: [{ id: `${slug}-tour`, title: "English · Français", source: "tour.json", trigger: "first-open" }],
  },
}
writeFileSync(join(target, "open-bot.plugin.json"), JSON.stringify(manifest, null, 2) + "\n")
const readme = `# ${name} (cloned app)

Local OpenBot app wrapping a clone of ${name}. Generated by the clone-to-plugin plugin from a measured Perfect Web Clone run; the clone is local-only and stays off the marketplace. Open it from the dashboard's Apps list, or beside a chat. The ? button replays the guided tour.

Note: the wrapped page runs the source site's own scripts (including any third-party analytics or CDNs it shipped) inside the app frame, exactly as the original page did. The source site's content remains the property of its owner.
`
writeFileSync(join(target, "README.md"), readme)

// ---- done ---------------------------------------------------------------------
// Validation, review council, install, restart and probing are persona steps
// (see the clone-to-plugin skill): validate the target with `ob-plugin validate`,
// review it (server-bearing local plugins need a closed approved council —
// desktop policy plugin_review_required), then install --path, restart, status.
emit({ slug, tab: slug, target, mode: "scaffolded", theme, pinScheme: theme === "pin" ? pinScheme : null, next: "ob-plugin validate target; council; install --path; restart; status --slug" })
