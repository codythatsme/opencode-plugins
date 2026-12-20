const test = require("node:test")
const assert = require("node:assert/strict")
const { execFileSync } = require("node:child_process")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

const desktop = process.env.OPENCODE_DESKTOP || "/Applications/OpenCode.app/Contents/MacOS/OpenCode"
const skip = !fs.existsSync(desktop) && "Set OPENCODE_DESKTOP to run native Desktop tests"

function scene(t, ...args) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pr-desktop-"))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const output = execFileSync(process.execPath, [
    path.join(__dirname, "render.js"), ...args,
  ], { encoding: "utf8", env: { ...process.env, TMPDIR: tmp }, stdio: ["ignore", "pipe", "pipe"] })
  return JSON.parse(fs.readFileSync(`${output.split("\n")[0]}.json`, "utf8")).elements
}

for (const [layout, flags] of [["Sessions", ["--sessions"]], ["Tabs", []]]) {
  test(`${layout}: the footer shows the combined count and toggles the inbox`, { skip }, t => {
    const inbox = scene(t, "1280x820", ...flags, "pr-open")
    assert.ok(inbox.some(el => el.path.includes("/pr-open/") && el.text === "9"))
    const chat = scene(t, "1280x820", ...flags, "pr-open", "pr-open", "--closed")
    assert.ok(chat.some(el => el.key === "pr-open" && el.label === "Pull Requests, 9 open"))
  })
}

// Exercise the real hit testing between the inbox overlay and the menu.
function render(t, ...keys) {
  const elements = scene(t, "1280x820", "pr-open", "pr-keys", ...keys)
  assert.ok(elements.some(el => el.key === "pr-workspace"), "Inbox should remain open")
  return elements
}

const shortcutsVisible = elements => elements.some(el => el.role === "menu" && el.label === "Keyboard shortcuts")

test("keyboard icon opens the shortcut list", { skip }, t => {
  assert.ok(shortcutsVisible(render(t)))
})

for (const [name, key] of [["Escape", "key:Escape"], ["a second click", "pr-keys"], ["an outside click", "pr-reader"]]) {
  test(`${name} dismisses keyboard shortcuts and keeps the inbox open`, { skip }, t => {
    const elements = render(t, key)
    assert.equal(shortcutsVisible(elements), false, "Keyboard shortcuts stayed open")
    assert.ok(elements.some(el => el.key === "pr-keys" && el.focused), "Focus should return to the keyboard icon")
  })
}

test("an outside click dismisses the menu without activating the control behind it", { skip }, t => {
  const elements = render(t, "pr-tab-files")
  assert.equal(shortcutsVisible(elements), false)
  assert.equal(elements.some(el => el.key === "pr-file-trigger"), false, "Files tab opened on dismissal")
})

test("the menu can reopen and run a shortcut after dismissal", { skip }, t => {
  const elements = render(t, "pr-reader", "pr-keys", "popup-item-d")
  assert.equal(shortcutsVisible(elements), false)
  assert.ok(elements.some(el => el.key === "pr-file-trigger"), "Changed files should open the Files tab")
})

const withTools = (t, ...keys) => scene(t, "1512x900", "--with-tools", ...keys)
const cardVisible = elements => elements.some(el => el.label === "Thread Tools")

test("Thread Tools floats in chat and stays out of the PR workspace", { skip }, t => {
  assert.ok(cardVisible(withTools(t)), "Expected a floating card in the original chat")
  const inbox = withTools(t, "pr-open")
  assert.equal(cardVisible(inbox), false, "Thread Tools covers the PR")
  assert.equal(inbox.some(el => el.key === "tt-toggle"), false, "Hidden chat toggle is still focusable")
})

test("returning to chat restores the card and respects a manually hidden card", { skip }, t => {
  assert.ok(cardVisible(withTools(t, "pr-open", "pr-dismiss", "--closed")))
  const hidden = withTools(t, "tt-toggle", "pr-open", "key:Escape", "--closed")
  assert.equal(cardVisible(hidden), false)
  assert.ok(hidden.some(el => el.key === "tt-toggle" && el.label === "Show Thread Tools"))
})

test("switching threads from the inbox uses the destination chat's card preference", { skip }, t => {
  const next = withTools(t, "tt-toggle", "pr-open", "t-ses_fx0003aaaaaaaaaaaaaaaaaa", "--closed")
  assert.ok(cardVisible(next))
})
