// Plugin smoke test — `bun test` from the plugin root (ob-plugin doctor runs
// it automatically when *.test.ts files exist). Keep it fast and hermetic.
import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

type Manifest = {
  id?: unknown
  version?: unknown
  compatibility?: { minApiVersion?: unknown }
  files?: { name: string; source: string; exec?: boolean }[]
  skills?: { name?: unknown; description?: unknown; body?: unknown }[]
  personas?: { name?: unknown; instruction?: unknown; skills?: unknown[] }[]
  dashboard?: unknown
  tools?: unknown[]
}

const root = import.meta.dir
const manifest = JSON.parse(
  readFileSync(new URL("./open-bot.plugin.json", import.meta.url), "utf8"),
) as Manifest

const toolFile = manifest.files?.find((f) => f.name === "connect")
const toolPath = toolFile ? join(root, toolFile.source) : ""
const skillBody = String(manifest.skills?.[0]?.body ?? "")
const personaInstruction = String(manifest.personas?.[0]?.instruction ?? "")
const readme = readFileSync(new URL("./README.md", import.meta.url), "utf8")
const config = readFileSync(new URL("./CONFIG.md", import.meta.url), "utf8")

function runTool(args: string[], home: string) {
  const result = spawnSync("bun", ["run", toolPath, ...args], {
    cwd: root,
    env: { ...process.env, HOME: home, BUN_INSTALL_CACHE_DIR: join(home, ".bun-cache") },
    timeout: 60_000,
  })
  return { status: result.status ?? 1, out: result.stdout?.toString() ?? "" }
}

function makeFakeDist(base: string) {
  const dist = join(base, "dist")
  mkdirSync(join(dist, "assets"), { recursive: true })
  writeFileSync(
    join(dist, "index.html"),
    `<!doctype html><html><head><link rel="stylesheet" href="./assets/index-B2x9.css"></head><body><div id="app"></div><script type="module" src="./assets/index-A1b2.js"></script></body></html>`,
  )
  writeFileSync(join(dist, "assets/index-A1b2.js"), `import"./chunk-C3d4.js";console.log("app")`)
  writeFileSync(join(dist, "assets/chunk-C3d4.js"), `console.log("chunk")`)
  writeFileSync(join(dist, "assets/index-B2x9.css"), `.a{background:url(logo-D5e6.png)}`)
  writeFileSync(join(dist, "assets/logo-D5e6.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]))
  return dist
}

function makeMinifiedDist(base: string) {
  const dist = join(base, "distmin")
  mkdirSync(dist, { recursive: true })
  const long = "var x=1;" + "y();".repeat(700)
  writeFileSync(join(dist, "index.html"), `<!doctype html><html><head><title>Old</title></head><body><script>{${JSON.stringify(long)}};</script></body></html>`)
  return dist
}

describe("plugin smoke", () => {
  test("manifest is well-formed", () => {
    expect(manifest.id).toBe("clone-to-plugin")
    expect(manifest.version).toBeString()
    expect(manifest.compatibility?.minApiVersion).toBe("1.1.0")
    expect(manifest.dashboard).toBeUndefined()
    expect(manifest.tools).toBeUndefined()
  })

  test("every declared files[] source exists on disk", () => {
    for (const file of manifest.files ?? []) {
      expect(existsSync(join(root, file.source)), `files[] source ${file.source} missing`).toBeTrue()
    }
    expect(toolFile?.exec).toBeTrue()
  })

  test("skill references the tool and the clone dependency, stays lean", () => {
    expect(manifest.skills?.[0]?.name).toBe("clone-to-plugin")
    expect(skillBody).toContain("ob-plugin-clone-to-plugin-connect")
    expect(skillBody).toContain("perfect-web-clone")
    expect(skillBody).toContain("plugin-creator")
    expect(skillBody).toContain("ob-ask confirm")
    expect(skillBody).toContain("ob-plugin install perfect-web-clone --yes")
    expect(skillBody).toContain("ready_for_user_review")
    expect(skillBody.split("\n").length).toBeLessThan(60)
  })

  test("persona scopes itself to the plugin skills", () => {
    expect(manifest.personas?.[0]?.name).toBeString()
    expect(personaInstruction.split(/[.!?]\s+(?=[A-Z])/).length).toBeLessThanOrEqual(2)
    expect(manifest.personas?.[0]?.skills).toContain("clone-to-plugin")
    expect(manifest.personas?.[0]?.skills).toContain("perfect-web-clone")
    expect(manifest.personas?.[0]?.skills).toContain("plugin-creator")
  })

  test("no secrets leak into any shipped payload or doc", () => {
    const tool = existsSync(toolPath) ? readFileSync(toolPath, "utf8") : ""
    const rawManifest = readFileSync(new URL("./open-bot.plugin.json", import.meta.url), "utf8")
    const patterns = /PASSWORD|BEGIN PRIVATE KEY|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|sk-[A-Za-z0-9]{20,}/
    for (const [label, text] of Object.entries({
      skill: skillBody,
      persona: personaInstruction,
      tool,
      readme,
      config,
      manifest: rawManifest,
    })) {
      expect(text, label).not.toMatch(patterns)
    }
  })

  test("inline skill body matches the checkout source of truth", () => {
    const source = readFileSync(new URL("./skill-body.md", import.meta.url), "utf8")
    expect(skillBody).toBe(source)
  })

  test("connect scaffolds a compliant package hermetically", () => {
    const home = mkdtempSync(join(tmpdir(), "c2p-home-"))
    try {
      expect(home.startsWith(tmpdir() + "/c2p-home-")).toBeTrue()
      const dist = makeFakeDist(home)
      const r = runTool(["connect", "--slug", "example-com-app", "--name", "Example", "--dist", dist], home)
      expect(r.status).toBe(0)
      const out = JSON.parse(r.out) as { ok: boolean; target: string; mode: string; theme: string }
      expect(out.ok).toBeTrue()
      expect(out.mode).toBe("scaffolded")
      expect(out.theme).toBe("pin")
      const genHtml = readFileSync(join(out.target, "index.html"), "utf8")
      expect(genHtml).toContain('color-scheme:light!important')
      expect(genHtml).not.toContain("crossorigin")

      const gen = join(home, "plugins-create/example-com-app")
      const genManifest = JSON.parse(readFileSync(join(gen, "open-bot.plugin.json"), "utf8")) as {
        files: { name: string }[]
        dashboard: { tabs: { kind: string; id: string }[]; tours: { trigger: string; source: string }[] }
      }
      expect(genManifest.dashboard.tabs[0]?.kind).toBe("app")
      expect(genManifest.dashboard.tours[0]?.trigger).toBe("first-open")
      const names = genManifest.files.map((f) => f.name)
      for (const expected of ["server.ts", "index.html", "tour.json", "style-1.css", "media-1.png"]) {
        expect(names).toContain(expected)
      }
      for (const f of genManifest.files) {
        expect(existsSync(join(gen, f.name)), `generated ${f.name} exists`).toBeTrue()
      }
      expect(names.filter((n) => /^script-\d+\.js$/.test(n)).length).toBe(2)

      const html = readFileSync(join(gen, "index.html"), "utf8")
      expect(html).toContain("<title>Example</title>")
      expect(html).not.toContain("crossorigin")
      expect(html).toContain('data-ob-tour="app.view"')
      expect(html).toContain('data-ob-tour="help.tour"')
      expect(html).not.toContain("index-A1b2")
      expect(existsSync(join(gen, "smoke.test.ts")), "generated smoke test emitted").toBeTrue()
      expect(names).not.toContain("smoke.test.ts")
      const scriptRef = html.match(/src="\.\/(script-\d+\.js)"/)?.[1] ?? ""
      expect(scriptRef).toMatch(/^script-\d+\.js$/)
      const js = readFileSync(join(gen, scriptRef), "utf8")
      const chunkRef = js.match(/"\.\/(script-\d+\.js)"/)?.[1] ?? ""
      expect(chunkRef).toMatch(/^script-\d+\.js$/)
      expect(existsSync(join(gen, chunkRef)), "rewritten chunk import resolves").toBeTrue()
      const css = readFileSync(join(gen, "style-1.css"), "utf8")
      expect(css).toContain("media-1.png")

      const tour = JSON.parse(readFileSync(join(gen, "tour.json"), "utf8")) as {
        version: number
        title: Record<string, string>
        steps: { target: string; title: Record<string, string>; description: Record<string, string> }[]
      }
      expect(tour.version).toBeGreaterThanOrEqual(1)
      expect(tour.title.en).toBeString()
      expect(tour.title.fr).toBeString()
      expect(tour.steps.map((s) => s.target)).toEqual(["app.view", "help.tour"])
      for (const s of tour.steps) {
        expect(s.title.en).toBeString()
        expect(s.title.fr).toBeString()
        expect(s.description.en).toBeString()
        expect(s.description.fr).toBeString()
      }

      const serverTs = readFileSync(join(gen, "server.ts"), "utf8")
      expect(serverTs).toContain(`from "@open-bot/plugin-server"`)
      expect(serverTs).toContain("selfTest")
      expect(serverTs).toContain("import.meta.main")
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })

  test("connect rejects bad input with one JSON error line", () => {
    const home = mkdtempSync(join(tmpdir(), "c2p-bad-"))
    try {
      expect(home.startsWith(tmpdir() + "/c2p-bad-")).toBeTrue()
      const badSlug = runTool(["connect", "--slug", "Bad_Slug", "--name", "X", "--dist", home], home)
      expect(badSlug.status).toBe(1)
      expect(badSlug.out).toContain('"ok":false')

      const noDist = runTool(["connect", "--slug", "ok-slug", "--name", "X", "--dist", join(home, "missing")], home)
      expect(noDist.status).toBe(1)
      expect(noDist.out).toContain("--dist directory not found")

      const dist = makeFakeDist(home)
      const first = runTool(["connect", "--slug", "dupe-app", "--name", "X", "--dist", dist], home)
      expect(first.status).toBe(0)
      const second = runTool(["connect", "--slug", "dupe-app", "--name", "X", "--dist", dist], home)
      expect(second.status).toBe(1)
      expect(second.out).toContain("already exists")

      const mini = runTool(["connect", "--slug", "mini-app", "--name", "X", "--dist", makeMinifiedDist(home)], home)
      expect(mini.status).toBe(1)
      expect(mini.out).toContain("minified")

      const auto = runTool(["connect", "--slug", "auto-app", "--name", "X", "--dist", dist, "--theme", "auto"], home)
      expect(auto.status).toBe(0)
      const autoHtml = readFileSync(join(join(home, "plugins-create/auto-app"), "index.html"), "utf8")
      expect(autoHtml).toContain("color-scheme:light dark!important")
      const autoCss = readFileSync(join(join(home, "plugins-create/auto-app"), "style-1.css"), "utf8")
      expect(autoCss).not.toContain("color-scheme:light")

      const badTheme = runTool(["connect", "--slug", "bad-theme-app", "--name", "X", "--dist", dist, "--theme", "rainbow"], home)
      expect(badTheme.status).toBe(1)
      expect(badTheme.out).toContain("--theme must be")
      const badColor = runTool(["connect", "--slug", "bad-color-app", "--name", "X", "--dist", dist, "--bg", "not-a-color"], home)
      expect(badColor.status).toBe(1)
      expect(badColor.out).toContain("--bg must be a CSS color")

      const st = runTool(["status", "--slug", "dupe-app"], home)
      expect(st.status).toBe(0)
      expect(st.out).toContain('"installed":false')
      expect(st.out).toContain('"page"')
      expect(st.out).toContain('"cloneDependency"')
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
