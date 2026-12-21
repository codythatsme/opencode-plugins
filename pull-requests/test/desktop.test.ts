import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { readTree, type DesktopElement } from "../../test/desktop.ts"

const desktop = process.env.OPENCODE_DESKTOP || "/Applications/OpenCode.app/Contents/MacOS/OpenCode"
const skip = !fs.existsSync(desktop) && "Set OPENCODE_DESKTOP to run native Desktop tests"

function scene(t: test.TestContext, ...args: string[]): DesktopElement[] {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pr-desktop-"))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))
  const output = execFileSync(process.execPath, [
    path.join(import.meta.dirname, "render.ts"), ...args,
  ], { encoding: "utf8", env: { ...process.env, TMPDIR: tmp }, stdio: ["ignore", "pipe", "pipe"] })
  return readTree(`${output.split("\n")[0]}.json`).elements
}

for (const [layout, flags] of [["Sessions", ["--sessions"]], ["Tabs", []]] as const) {
  test(`${layout}: the footer shows the combined count and toggles the inbox`, { skip }, t => {
    const inbox = scene(t, "1280x820", ...flags, "pr-open")
    assert.ok(inbox.some(el => el.path.includes("/pr-open/") && el.text === "9"))
    const chat = scene(t, "1280x820", ...flags, "pr-open", "pr-open", "--closed")
    assert.ok(chat.some(el => el.key === "pr-open" && el.label === "Pull Requests, 9 open"))
  })
}

const scoped = (org: string) => ["pr-open", "pr-filters", "popup-item-organization", `text:${org}`, "key:Enter"]
const items = (elements: DesktopElement[]) => elements.filter(el => el.key?.startsWith("pr-item-")).map(el => el.label)

test("the organization prompt stays over the inbox and cancelling preserves the saved choice", { skip }, t => {
  const edit = [...scoped("lumen"), "pr-org"]
  const prompt = scene(t, "1280x820", ...edit)
  assert.ok(prompt.some(el => el.role === "dialog" && el.label === "Filter by organization"))
  assert.ok(prompt.some(el => el.key === "pr-workspace" && el.inert))
  const cancelled = scene(t, "1280x820", ...edit, "key:Escape")
  assert.ok(cancelled.some(el => el.text === "org:lumen"))
  assert.equal(items(cancelled).length, 4)
})

test("organization follows both queues and the sidebar after reopening the inbox", { skip }, t => {
  const list = scene(t, "1280x820", ...scoped("Northwind"), "pr-open", "pr-open", "pr-queue-reviews")
  assert.ok(list.some(el => el.key === "pr-open" && el.label === "Pull Requests, 3 open"))
  assert.ok(list.some(el => el.text === "org:northwind"))
  assert.deepEqual(items(list), ["northwind/docs #89 Add examples for keyboard navigation"])
  assert.ok(!list.some(el => el.path.includes("/pr-reader/") && el.text?.includes("lumen/studio")))
})

test("status is saved per queue and clearing a search and status keeps the organization", { skip }, t => {
  const steps = [...scoped("lumen"), "pr-filters", "popup-item-approved",
    "pr-queue-reviews", "pr-filters", "popup-item-drafts", "pr-queue-mine"]
  const list = scene(t, "1280x820", ...steps)
  assert.deepEqual(items(list), ["lumen/studio #482 Restore offline edits when the connection returns"])
  const reset = scene(t, "1280x820", ...steps, "pr-search", "text:nomatch", "pr-reset")
  assert.equal(items(reset).length, 4)
  assert.ok(reset.some(el => el.key === "pr-org"))
  assert.ok(!reset.some(el => el.key === "pr-clear"))
})

test("an empty organization clears stale details and can be removed", { skip }, t => {
  const steps = scoped("empty-org")
  const empty = scene(t, "1280x820", ...steps)
  assert.equal(items(empty).length, 0)
  assert.ok(!empty.some(el => el.key === "pr-review"))
  assert.ok(empty.some(el => el.key === "pr-open" && el.label === "Pull Requests, 0 open"))
  const reset = scene(t, "1280x820", ...steps, "pr-clear-org")
  assert.ok(reset.some(el => el.key === "pr-open" && el.label === "Pull Requests, 9 open"))
  assert.ok(!reset.some(el => el.key === "pr-org"))
})

// Exercise the real hit testing between the inbox overlay and the menu.
function render(t: test.TestContext, ...keys: string[]) {
  const elements = scene(t, "1280x820", "pr-open", "pr-keys", ...keys)
  assert.ok(elements.some(el => el.key === "pr-workspace"), "Inbox should remain open")
  return elements
}

const shortcutsVisible = (elements: DesktopElement[]) => elements.some(el => el.role === "menu" && el.label === "Keyboard shortcuts")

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

const withTools = (t: test.TestContext, ...keys: string[]) => scene(t, "1512x900", "--with-tools", ...keys)
const cardVisible = (elements: DesktopElement[]) => elements.some(el => el.label === "Thread Tools")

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
  const destination = withTools(t).find(el => /^(sec-tab|t)-ses_fx0003/.test(el.key ?? ""))?.key
  assert.ok(destination, "Missing destination chat tab")
  const next = withTools(t, "tt-toggle", "pr-open", destination, "--closed")
  assert.ok(cardVisible(next))
})
