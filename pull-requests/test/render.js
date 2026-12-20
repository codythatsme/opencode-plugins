// Render a disposable copy with a synthetic GitHub adapter, isolated from the user's profile.
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { execFileSync } = require("node:child_process")
const assert = require("node:assert/strict")

const folder = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "pr-render-"))
const plugins = path.join(folder, "plugins")
const gui = path.join(plugins, "pull-requests")
fs.cpSync(path.join(__dirname, "../gui"), gui, { recursive: true })
fs.copyFileSync(path.join(__dirname, "demo.js"), path.join(gui, "github.js"))
const init = path.join(gui, "init.js")
fs.writeFileSync(init, fs.readFileSync(init, "utf8").replaceAll("System.Now()", "Date.now()"))
const [size = "1280x820", ...keys] = process.argv.slice(2)
const scene = keys[0] === "--sessions" ? "new-navigation-busy" : "layout-side-tabs"
if (keys[0] === "--sessions") keys.shift()
if (keys[0] === "--with-tools") {
  keys.shift()
  const tools = path.join(plugins, "thread-tools")
  fs.cpSync(path.join(__dirname, "../../thread-tools/gui"), tools, { recursive: true })
  // Desktop's offline scene simulates a remote server. Show the local card
  // without ever calling Git or gh on the fixture's session directory.
  const entry = path.join(tools, "init.js")
  fs.writeFileSync(entry, fs.readFileSync(entry, "utf8").replace("Server.IsLocal()", "true"))
  fs.writeFileSync(path.join(tools, "repository.js"), `
    exports.repository = () => ({ async inspect() { return null }, async pullRequest() {} })
  `)
}
const closed = keys.at(-1) === "--closed"
if (closed) keys.pop()
const script = path.join(folder, "steps.json")
fs.writeFileSync(script, JSON.stringify({ events: keys.map((key, i) => ({
  t: 0.6 + i * 0.6, ...key.startsWith("text:") ? { type: "type", text: key.slice(5), every: 0.02 } :
    key.startsWith("sidebar:") ? { type: "drag", key: "sidebar-resize", dx: Number(key.slice(8)), dy: 0, dur: 0.3 } :
    key.startsWith("key:") ? { type: "key", name: key.slice(4) } : { type: "tap", key },
})) }))
const dest = path.join(folder, "preview")
console.log(dest)
execFileSync(process.env.OPENCODE_DESKTOP || "/Applications/OpenCode.app/Contents/MacOS/OpenCode", [
  "--plugin-dir", plugins, "--scene", scene, "--scale", process.env.SCALE || "1", "--theme", process.env.THEME || "dark",
  "--size", size, "--script", script, "--at", String(1 + keys.length * 0.6), "--settle",
  "--snap", `${dest}.png`, "--tree", `${dest}.json`,
], {
  cwd: folder, stdio: "inherit", timeout: 30000, killSignal: "SIGKILL",
  env: { ...process.env, HOME: folder, RUNE_DIRS_ROOT: folder, XDG_CONFIG_HOME: `${folder}/config`,
    XDG_STATE_HOME: `${folder}/state`, XDG_DATA_HOME: `${folder}/data`, XDG_CACHE_HOME: `${folder}/cache`,
    HARNESS_OPEN_EXTERNAL_LOG: `${dest}-opens.jsonl` },
})
const { elements, warnings } = JSON.parse(fs.readFileSync(`${dest}.json`, "utf8"))
const find = key => elements.find(el => el.key === key)
const rect = key => find(key).rect
// Ignore host chrome outside the plugin (e.g. Desktop's collapsed-sidebar unread dot).
assert.deepEqual(warnings.filter(w => /pull-requests|pr-|thread-tools|tt-/.test(w)), [])
assert.equal(elements.filter(el => el.key === "pr-open").length, 1, "Expected one sidebar button")
const launcher = find("pr-open")
const list = rect("sidebar-list")
assert.ok(launcher.path.includes("/plugin-sidebar-footer/"), "Button must be in the sidebar footer")
assert.ok(list[1] + list[3] <= launcher.rect[1], "Button must be below threads")
if (closed || !keys.includes("pr-open")) {
  assert.ok(!find("pr-workspace"), "Expected to return to Desktop")
} else {
  assert.ok(find("pr-search") || find("pr-reader"), "Missing inbox")
  assert.deepEqual(rect("pr-workspace"), rect("panel"), "Inbox must fit the chat area")
  assert.equal(find("pr-open").inert, false, "Sidebar must stay interactive")
}
