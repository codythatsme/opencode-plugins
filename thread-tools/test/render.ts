// Render with OpenCode's offline scene. Only the disposable copy substitutes local data.
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import os from "node:os"

const folder = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "thread-render-"))
const gui = path.join(folder, "gui")
fs.cpSync(path.join(import.meta.dirname, "../gui"), gui, { recursive: true })
const file = path.join(gui, "init.ts")
const demo = `
  state = {session: current(), info: {
    branch: "feat/offline-sync", files: [{status: ".M", path: "src/offline/actions.ts"}, {status: "??", path: "test/sync.test.ts"}],
    root: "/projects/lumen", repo: "lumen/app", upstream: "origin/feat/offline-sync",
    remote: "origin", remoteBranch: "feat/offline-sync",
    added: 71, removed: 2, untracked: 1, ahead: 2, behind: 0, hasRemote: true
  }, prs: [{url: "https://github.com/lumen/app/pull/124", title: "Sync edits after reconnecting",
     state: "Open", number: 124, checks: {label: "6 passed", rows: [], color: "status-success"} }]}
`
let source = fs.readFileSync(file, "utf8")
  .replace("Server.IsLocal()", "true")
  .replaceAll("Server.CanWrite()", "true")
if (process.env.LOCAL_FIXTURE) {
  const cwd = path.join(folder, "sample")
  fs.mkdirSync(cwd)
  execFileSync("git", ["init", "-b", "fixture/test"], { cwd })
  execFileSync("git", ["config", "user.name", "Thread Tools Test"], { cwd })
  execFileSync("git", ["config", "user.email", "thread-tools@example.com"], { cwd })
  fs.writeFileSync(path.join(cwd, "file.txt"), "local test")
  source = source.replace("repository(Process, session.directory)", `repository(Process, ${JSON.stringify(cwd)})`)
} else {
  source = source.replace("async function refresh(force: boolean) {", `async function refresh(force: boolean) { ${demo} changed.Fire(); return;`)
    .replace("const script = scripts.primary(session)", 'const script = {name:"Dev server",command:"npm run dev"}')
}
fs.writeFileSync(file, source)

const args = process.argv.slice(2)
const [size = "1520x840", name = "card", ...keys] = args
const script = path.join(folder, "steps.json")
fs.writeFileSync(script, JSON.stringify({ events: keys.map((key, i) => ({
  t: 0.4 * (i + 1), ...key.startsWith("text:") ? { type: "type", text: key.slice(5), every: 0.02 } :
    key.startsWith("key:") ? { type: "key", name: key.slice(4) } : { type: "tap", key },
})) }))
const dest = path.join(folder, name)
console.log(dest)
execFileSync(process.env.OPENCODE_DESKTOP || "/Applications/OpenCode.app/Contents/MacOS/OpenCode", [
  "--plugin-dir", gui, "--scene", "session", "--scale", "1", "--theme", process.env.THEME || "dark",
  "--size", size, "--script", script, "--at", String(0.8 + keys.length * 0.4), "--settle",
  ...(process.env.LOCAL_FIXTURE ? ["--realtime"] : []),
  "--snap", `${dest}.png`, "--tree", `${dest}.json`,
], {
  cwd: folder, stdio: "inherit",
  env: { ...process.env, HOME: folder, RUNE_DIRS_ROOT: folder, XDG_CONFIG_HOME: `${folder}/config`, XDG_STATE_HOME: `${folder}/state`,
    XDG_DATA_HOME: `${folder}/data`, XDG_CACHE_HOME: `${folder}/cache` },
})
