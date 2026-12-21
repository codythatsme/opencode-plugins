import { test } from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import vm from "node:vm"
import { history } from "../gui/history.ts"
import ts from "typescript"

type Listener = (event: { data: { sessionID: string } }) => void
type Job = () => void | Promise<void>
interface List {
  name: string
  count: number
  rowKey(i: number): string
  onVisibleRows(): void
  renderRow(i: number): { children: { key: string; onPress(): void }[]; onContextMenu(): Promise<void> }
}
interface Pill {
  show(props: { sessionId: string }): { label: string } | null
  renderMenu(view: { Memo(key: string, version: string, build: () => List): List }, props: { sessionId: string }): List
}

// Run the real window entry with a small host. File launches and clipboard writes
// stay in the test, including when the user switches chats while a menu is open.
function windowFixture() {
  const jobs: Job[] = []
  const calls: string[][] = []
  let pill: Pill
  let session = { id: "ses_a", directory: "/project", serverId: "local" }
  let docs = ["output/site.html", "notes/Plan.md", "/tmp/Outside.md"]
  let revision = 1
  let route: () => void
  const events: Record<string, Listener> = {}
  const signal = { Connect() {}, Fire() {}, Version: () => 1 }
  const services = {
    App: { Platform: "macos" },
    Server: {
      IsLocal: () => session.serverId === "local",
      OnEvent: (type: string) => ({ Connect(fn: Listener) { events[type] = fn } }),
      Connected: signal,
      async RequestAsync(_method: string, url: string) {
        if (!url.includes("/message?")) return { ok: true, json: { data: {} } }
        return { ok: true, json: { data: [{
          type: "assistant", id: `msg_${revision}`, time: { completed: 1 },
          content: docs.map(path => ({ type: "tool", name: "write", state: { input: { path }, status: "completed" } })),
        }] } }
      },
    },
    Sessions: { Routed: () => session, RoutedChanged: { Connect(fn: () => void) { route = fn } } },
    System: {
      Now: () => 10000,
      OpenPath(file: string) { calls.push(["open", file]); return true },
      CopyText(file: string) { calls.push(["copy", file]) },
      Reveal(file: string) { calls.push(["reveal", file]) },
    },
    Popover: { Close() {} },
    Workspace: {
      StatAsync: async (_path: string) => ({ exists: true, size: 1024 }),
      OpenFile(id: string, path: string) { calls.push(["preview", id, path]) },
    },
    Toast: { Success() {}, Error(message: string) { calls.push(["error", message]) } },
    Timeline: { ScrollToMessage(id: string, message: string) { calls.push(["jump", id, message]) } },
    Menu: { async OpenAsync(_spec: { anchorKey: string; items: { id?: string }[] }): Promise<string | null | undefined> { return null } },
  }
  const ctx = {
    GetService: (name: keyof typeof services) => services[name],
    CreateSignal: () => signal,
    AddComposerPill(spec: Pill) { pill = spec },
    AddCommand() {}, Disposing: signal,
  }
  const ui = new Proxy({}, { get: (_, name) => name === "__esModule" ? false : (props: object, children: unknown[]) => ({ ...props, children, name }) })
  const modules: Record<string, unknown> = { "@opencode/plugin": { defineWindow: (setup: (context: typeof ctx) => void) => setup(ctx) }, "@opencode/ui": ui, "./history.ts": { history } }
  for (const file of ["menu.ts", "init.ts"]) {
    const module = { exports: {} }
    const source = fs.readFileSync(path.join(import.meta.dirname, "../gui", file), "utf8")
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2021, esModuleInterop: true },
    })
    vm.runInNewContext(outputText, {
      module, exports: module.exports, require: (name: string) => modules[name],
      task: { defer: (fn: Job) => jobs.push(fn), delay: (_: number, fn: Job) => jobs.push(fn) },
    })
    modules[`./${file}`] = module.exports
  }
  return {
    services, calls,
    async flush() { while (jobs.length) await jobs.shift()!() },
    label() { return pill.show({ sessionId: session.id })?.label },
    menu() {
      return pill.renderMenu({ Memo: (_key, _version, build) => build() }, { sessionId: session.id })
    },
    move(id: string, files: string[], serverId = "local") {
      session = { ...session, id, serverId }
      docs = files
      route()
    },
    update(id: string, files: string[]) {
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
  const list = w.menu()
  assert.equal(list.name, "virtualList")
  assert.equal(list.count, 3)
  const row = list.renderRow(1)
  row.children[0].onPress()
  const actions = ["copy", "preview", "reveal", "jump"]
  w.services.Menu.OpenAsync = async spec => {
    assert.equal(spec.anchorKey, row.children[1].key)
    assert.deepEqual(Array.from(spec.items, item => item.id).filter(Boolean), ["open", "preview", "reveal", "copy", "jump"])
    return actions.shift()
  }
  await row.onContextMenu()
  for (let i = 0; i < 3; i++) await row.children[1].onPress()
  list.renderRow(0).children[0].onPress()
  assert.deepEqual(w.calls, [
    ["open", "/project/notes/Plan.md"], ["copy", "/project/notes/Plan.md"], ["preview", "ses_a", "notes/Plan.md"],
    ["reveal", "/project/notes/Plan.md"], ["jump", "ses_a", "msg_1"], ["reveal", "/tmp/Outside.md"],
  ])
})

test("a late menu result cannot act on the next thread; remote and empty threads have no pill", async () => {
  const w = windowFixture()
  await w.flush()
  const row = w.menu().renderRow(2)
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

test("opening a stale list rechecks files once, keeping existing rows usable until it finishes", async () => {
  const w = windowFixture()
  await w.flush()
  const list = w.menu()
  const stats: string[] = []
  w.services.Workspace.StatAsync = async path => {
    stats.push(path)
    return { exists: path !== "notes/Plan.md", size: 3072 }
  }
  list.onVisibleRows()
  await w.flush()
  assert.deepEqual(stats, [])
  w.services.System.Now = () => 15000
  list.onVisibleRows()
  list.onVisibleRows()
  assert.equal(w.menu().count, 3)
  await w.flush()
  assert.equal(w.label(), "Artifacts · 2")
  assert.equal(w.menu().rowKey(1), "/project/output/site.html")
  w.menu().onVisibleRows()
  await w.flush()
  assert.deepEqual(stats, ["notes/Plan.md", "output/site.html"])
})
