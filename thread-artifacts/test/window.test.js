const { test } = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const vm = require("node:vm")
const { history } = require("../gui/history.js")

// Run the real window entry with a small host. File launches and clipboard writes
// stay in the test, including when the user switches chats while a menu is open.
function windowFixture() {
  const jobs = []
  const calls = []
  let query = ""
  let pill
  let session = { id: "ses_a", directory: "/project", serverId: "local" }
  let docs = ["output/site.html", "notes/Plan.md", "/tmp/Outside.md"]
  let revision = 1
  let route
  const events = {}
  const signal = { Connect() {}, Fire() {}, Version: () => 1 }
  const services = {
    App: { Platform: "macos" },
    Server: {
      IsLocal: () => session.serverId === "local",
      OnEvent: type => ({ Connect(fn) { events[type] = fn } }),
      Connected: signal,
      async RequestAsync(_method, url) {
        if (!url.includes("/message?")) return { ok: true, json: { data: {} } }
        return { ok: true, json: { data: [{
          type: "assistant", id: `msg_${revision}`, time: { completed: 1 },
          content: docs.map(path => ({ type: "tool", name: "write", state: { input: { path }, status: "completed" } })),
        }] } }
      },
    },
    Sessions: { Routed: () => session, RoutedChanged: { Connect(fn) { route = fn } } },
    System: {
      OpenPath(file) { calls.push(["open", file]); return true },
      CopyText(file) { calls.push(["copy", file]) },
      Reveal(file) { calls.push(["reveal", file]) },
    },
    Popover: { Close() {} },
    Workspace: {
      StatAsync: async () => ({ exists: true, size: 1024 }),
      OpenFile(id, path) { calls.push(["preview", id, path]) },
    },
    Toast: { Success() {}, Error(message) { calls.push(["error", message]) } },
    Timeline: { ScrollToMessage(id, message) { calls.push(["jump", id, message]) } },
    Menu: { OpenAsync: async () => null },
  }
  const ctx = {
    GetService: name => services[name],
    CreateSignal: () => signal,
    CreateEditor: () => ({ ...signal, Changed: signal, Text: () => query, SetText: text => { query = text } }),
    AddComposerPill(spec) { pill = spec },
    AddCommand() {}, Disposing: signal,
  }
  const ui = new Proxy({}, { get: (_, name) => (props, children) => ({ ...props, children, name }) })
  const modules = { "@opencode/plugin": { defineWindow: setup => setup(ctx) }, "@opencode/ui": ui, "./history.js": { history } }
  for (const file of ["menu.js", "init.js"]) {
    const module = {}
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../gui", file), "utf8"), {
      module, require: name => modules[name],
      task: { defer: fn => jobs.push(fn), delay: (_, fn) => jobs.push(fn) },
    })
    modules[`./${file}`] = module.exports
  }
  return {
    services, calls,
    async flush() { while (jobs.length) await jobs.shift()() },
    label() { return pill.show({ sessionId: session.id })?.label },
    list(text = "") {
      query = text
      return pill.renderMenu({ Memo: (_key, _version, build) => build() }, { sessionId: session.id })
        .children.find(node => node.name === "virtualList")
    },
    move(id, files, serverId = "local") {
      session = { ...session, id, serverId }
      docs = files
      route()
    },
    update(id, files) {
      docs = files
      revision++
      events["session.step.ended"]({ data: { sessionID: id } })
    },
  }
}

test("click opens the right file in the default app; right click and the overflow button offer the same menu", async () => {
  const w = windowFixture()
  await w.flush()
  assert.equal(w.label(), "Artifacts · 3")
  assert.equal(w.list("MD").count, 2)
  assert.equal(w.list("Markdown").count, 2)
  assert.equal(w.list("missing"), undefined)
  const row = w.list("notes").renderRow(0)
  row.children[0].onPress()
  const actions = ["copy", "preview", "reveal", "jump"]
  w.services.Menu.OpenAsync = async spec => {
    assert.equal(spec.anchorKey, row.children[1].key)
    assert.deepEqual(Array.from(spec.items, item => item.id).filter(Boolean), ["open", "preview", "reveal", "copy", "jump"])
    return actions.shift()
  }
  await row.onContextMenu()
  for (let i = 0; i < 3; i++) await row.children[1].onPress()
  w.list("Outside").renderRow(0).children[0].onPress()
  assert.deepEqual(w.calls, [
    ["open", "/project/notes/Plan.md"], ["copy", "/project/notes/Plan.md"], ["preview", "ses_a", "notes/Plan.md"],
    ["reveal", "/project/notes/Plan.md"], ["jump", "ses_a", "msg_1"], ["reveal", "/tmp/Outside.md"],
  ])
})

test("a late menu result cannot act on the next thread; remote and empty threads have no pill", async () => {
  const w = windowFixture()
  await w.flush()
  const row = w.list("html").renderRow(0)
  w.services.Menu.OpenAsync = async () => "copy"
  const pending = row.onContextMenu()
  w.move("ses_b", [])
  row.children[0].onPress()
  await pending
  await w.flush()
  assert.equal(w.label(), undefined)
  assert.deepEqual(w.calls, [])
  w.update("ses_a", ["other.md"])
  await w.flush()
  assert.equal(w.label(), undefined)
  w.update("ses_b", ["new.html"])
  await w.flush()
  assert.equal(w.label(), "Artifacts · 1")
  w.move("ses_c", ["remote.html"], "ssh")
  await w.flush()
  assert.equal(w.label(), undefined)
})
