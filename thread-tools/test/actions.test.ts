import { test } from "node:test"
import assert from "node:assert/strict"
import { setupActions, normalizeAction, projectKey } from "../gui/actions.ts"
import { watchCreation } from "../gui/events.ts"
import type { Listener } from "../gui/events.ts"
import type { Scripts } from "../gui/actions.ts"
import type { Form } from "../gui/types.ts"

test("project scripts require a name, a single command line and an optional web URL", () => {
  const input = { name: " Dev ", command: "npm run dev", previewUrl: "http://localhost:5173" }
  assert.deepEqual(normalizeAction(input), {
    name: "Dev", command: "npm run dev", previewUrl: "http://localhost:5173",
  })
  assert.throws(() => normalizeAction({ ...input, name: " " }), /name and a command/)
  assert.throws(() => normalizeAction({ ...input, command: "" }), /name and a command/)
  assert.throws(() => normalizeAction({ ...input, command: "echo one\necho two" }), /single command/)
  assert.throws(() => normalizeAction({ ...input, previewUrl: "file:///temp" }), /http/)
})

test("projects share scripts across worktrees; plain folders remain separate", () => {
  const a = { directory: "/first", projectId: "project-A" }
  const b = { directory: "/second", projectId: "project-A" }
  assert.equal(projectKey(a), projectKey(b))
  assert.notEqual(projectKey({ ...a, projectId: "global" }), projectKey({ ...b, projectId: "global" }))
})

test("a saved action has a shortcut and runs only on request in a fresh terminal", async () => {
  let data: Scripts = {}
  let saved!: Form, command!: CommandSpec, onChange: () => void
  const session = { directory: "/demo", id: "session1", serverId: "local" }
  const log: unknown[][] = []
  const ctx = { AddCommand(spec: CommandSpec) { command = spec; return { Withdraw() {}, Refresh() {} } } }
  const actions = setupActions(ctx, {
    Store: { Value: () => ({
      Changed: { Connect: listener => { onChange = listener } },
      Get: () => data, Set: value => { data = value; onChange() },
    }) },
    System: { RandomId: () => "script-id" }, current: () => session,
    safe: fn => async () => { await fn() }, guard: s => assert.equal(s, session), changed: { Fire() {} },
    form: spec => { saved = spec },
    Dialog: { ConfirmAsync: async () => false }, Toast: { Info: () => assert.fail("Unexpected toast") },
    Menu: { OpenAsync: async () => null }, Commands: { Keybind: () => "" },
    Terminal: {
      Available: () => true,
      OpenAsync: async (...args) => { log.push(args); return { id: "new", placement: "bottom" } },
      Attach: id => ({ Write: text => log.push([id, text]) }),
    },
    Browser: { OpenAsync: async (...args) => { log.push(args); return {} } },
  })
  actions.edit(session)
  saved.save({ name: "Preview", command: "npm start", previewUrl: "http://localhost:3000" }, [])
  assert.deepEqual(log, [])
  assert.equal(actions.primary(session).name, "Preview")
  assert.ok(typeof command.enabled === "function")
  assert.equal(command.enabled(), true)
  await command.run()
  assert.deepEqual(log, [
    [session.id, true], ["new", "npm start\r"],
    [{ url: "http://localhost:3000", sessionId: session.id, background: true }],
  ])
})

test("PR creation events stay scoped to the calling session and exclude mentions, failed and dry runs", () => {
  const handlers: Record<string, Listener> = {}
  const linked: string[][] = []
  watchCreation({
    IsLocal: () => true,
    OnEvent: type => ({ Connect: fn => { handlers[type] = fn } }),
  }, (...args) => linked.push(args))
  const url = "https://github.com/demo/sample/pull/52"
  function emit(sessionID: string, command: string, result = "success", text = url) {
    const data = { sessionID, assistantMessageID: "a", id: "call" }
    handlers["session.tool.called"]({ data: { ...data, input: { command } } })
    handlers[`session.tool.${result}`]({ data: { data: { ...data, content: [{ type: "text", text }] } } })
  }
  emit("ignore", "echo gh pr create")
  emit("ignore", "gh pr create --dry-run")
  emit("ignore", "gh pr create", "failed")
  emit("ignore", "gh pr create", "success", `Already exists: ${url}`)
  emit("target", "gh pr create --fill")
  assert.deepEqual(linked, [["target", url]])
})
