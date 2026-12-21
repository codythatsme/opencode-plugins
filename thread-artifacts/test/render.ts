// Exercise the native pill and menu in Desktop's isolated offline session scene.
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"

const folder = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "artifacts-"))
const gui = path.join(folder, "gui")
fs.cpSync(path.join(import.meta.dirname, "../gui"), gui, { recursive: true })
const file = path.join(gui, "init.ts")
const fixture = `
  const files = ["exports/traffic.csv", "docs/Research notes.md", "reports/Accessibility audit.pdf",
    "design/Checkout flow.html", "docs/Launch checklist.md", "prototypes/Storefront.html"]
  const Server = {
    IsLocal: () => true,
    OnEvent: name => ctx.GetService("Server").OnEvent(name),
    Connected: ctx.GetService("Server").Connected,
    async RequestAsync(method, url) {
      const data = url.includes("/message?") ? [{
        type: "assistant", id: "msg_1", time: { created: 1, completed: 2 },
        content: [{ type: "tool", name: "patch", state: {
          status: "completed", input: {}, metadata: { files: files.slice(0, -1).map(file => ({ file, status: "added" })) },
        }}, { type: "text", text: "View [the storefront](prototypes/Storefront.html)." }],
      }] : {}
      return { ok: true, json: { data, cursor: {} } }
    },
  }
  const Workspace = {
    async StatAsync(path) { return { exists: true, size: [3481, 17200, 1540000, 63480, 7240, 115200][files.indexOf(path)] } },
  }
`
fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/  const Server = .*?\n  const Workspace = .*\n/, fixture))
const [size = "1280x800", ...steps] = process.argv.slice(2)
function render(name: string, keys: string[]) {
  const dest = path.join(folder, name)
  const script = path.join(folder, `${name}-steps.json`)
  fs.writeFileSync(script, JSON.stringify({ events: keys.map((key, i) => ({
    t: 0.9 + i * 0.5, ...(key.startsWith("right:") ? { type: "secondary-click", key: key.slice(6) } : { type: "tap", key }),
  })) }))
  console.log(dest)
  execFileSync(process.env.OPENCODE_DESKTOP || "/Applications/OpenCode.app/Contents/MacOS/OpenCode", [
    "--plugin-dir", gui, "--scene", "session", "--theme", process.env.THEME || "dark", "--scale", process.env.SCALE || "1",
    "--size", size, "--script", script, "--at", String(1.2 + keys.length * 0.5), "--settle",
    "--snap", `${dest}.png`, "--tree", `${dest}.json`,
  ], {
    cwd: folder, stdio: "inherit",
    env: { ...process.env, HOME: folder, RUNE_DIRS_ROOT: folder, HARNESS_OPEN_EXTERNAL_LOG: `${dest}-opens.jsonl`,
      XDG_CONFIG_HOME: `${folder}/config`,
      XDG_STATE_HOME: `${folder}/state`, XDG_DATA_HOME: `${folder}/data`, XDG_CACHE_HOME: `${folder}/cache` },
  })
  const tree = JSON.parse(fs.readFileSync(`${dest}.json`, "utf8"))
  if (tree.warnings?.length) console.warn(tree.warnings)
  return JSON.stringify(tree)
}

const scene = render("composer", [])
const pill = scene.match(/plugin-pill-[^"]*thread-artifacts\.files/)?.[0]
if (!pill) throw new Error("Artifacts pill did not appear")
const tree = render("menu", [pill, ...steps])
if (!steps.length && !tree.includes("Storefront.html")) throw new Error("Artifacts menu did not open")
if (/ta-(find|refresh|retry)"/.test(tree)) throw new Error("Expected only the file list")
if (/^(?:ta-more-|right:)/.test(steps.at(-1) ?? "") && !tree.includes("popup-item-copy")) throw new Error("File actions did not open")
if (steps.at(-1) === "popup-item-copy" && !tree.includes("Path copied")) throw new Error("Copy action failed")
