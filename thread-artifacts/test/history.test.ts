import { test } from "node:test"
import assert from "node:assert/strict"
import { collect, documentPath } from "../gui/documents.ts"
import { history } from "../gui/history.ts"
import type { History, Services, SessionInfo } from "../gui/history.ts"
import type { Artifact, Message, Part, Metadata } from "../gui/documents.ts"

const session = { id: "ses_chat", directory: "/work/shop", serverId: "local" }
const message = (id: string, ...content: Part[]): Message => ({ type: "assistant", id, time: { created: 1, completed: 2 }, content })
const text = (text: string): Part => ({ type: "text", text })
const tool = (name: string, input: Record<string, unknown>, metadata?: Metadata, content?: { type: string; uri?: string; text?: string }[]): Part => ({
  type: "tool", name, state: { status: "completed", input, metadata, content },
})
const patch = (files: Metadata["files"]) => tool("patch", {}, { files })

function docs(...parts: Part[]) {
  const found = new Map<string, Artifact>()
  collect(message("msg_1", ...parts), session, found)
  return [...found.values()].map(d => d.path)
}

test("normalizes links, filenames with spaces, parent paths and fragments; keeps distinct directories", () => {
  assert.deepEqual(docs(text([
    "[Plan](<docs/plan v2.md>) [Plan again](file:///work/shop/docs/plan%20v2.md#details)",
    "[Design](mockups/../site/Index%20%28final%29.HTML?theme=light) and `site/Index (final).HTML`",
    "See `notes/plan v2.md:4:6`, costs.csv and <workspace://ses_chat/notes/checklist.md>.",
  ].join("\n"))), [
    "/work/shop/notes/checklist.md", "/work/shop/costs.csv", "/work/shop/notes/plan v2.md",
    "/work/shop/site/Index (final).HTML", "/work/shop/docs/plan v2.md",
  ])
})

test("skips network paths, foreign sessions, scripts, media, hidden reasoning and code examples", () => {
  const paths = [
    "//evil/share/f.md", "file://host/share/f.md", "file:////evil/share/f.md",
    "https://site/x.md", "workspace://ses_other/notes.md", "workspace://ses_chat/../other.md",
    "javascript:fake.html", "tmp%00/a.md", "bad%xy.html", "file.html.command", "photo.png", "video.mp4",
  ]
  assert.deepEqual(docs(text(paths.map(p => `[test](${p})`).join("\n")),
    { type: "reasoning", text: "secret.md" }, text("```markdown\n[example](foo.md)\n```\n~~~\nexample.md\n~~~")), [])
  assert.deepEqual(docs(tool("read", { path: "instructions.md" }, {}, [
    { type: "file", uri: "file:///work/shop/input.pdf" },
  ]), tool("shell", {}, {}, [text("file.md")]), {
    type: "tool", name: "write", state: { status: "error", input: { path: "bad.md" } },
  }), [])
})

test("extracts successful writes, patches, nested tools, local previews and file results", () => {
  assert.deepEqual(docs(tool("write", { path: "spec.md" }), tool("edit", { filePath: "spec.md" }),
    patch([{ file: "/work/shop/app/deck.html", status: "added" }]),
    tool("execute", {}, { toolCalls: [
      { tool: "browser.tabs.open", status: "completed", input: { path: "demo.htm" } },
      { tool: "write", status: "completed", input: { file_path: "report.docx" } },
      { tool: "write", status: "error", input: { path: "missing.md" } },
    ] }), tool("export", {}, {}, [{ type: "file", uri: "file:///work/shop/Invoice.pdf" }])), [
    "/work/shop/Invoice.pdf", "/work/shop/report.docx", "/work/shop/demo.htm",
    "/work/shop/app/deck.html", "/work/shop/spec.md",
  ])
})

test("keeps literal filenames from browser tools and decodes escaped links to the same file", () => {
  assert.deepEqual(docs(tool("browser.tabs.open", { path: "promo/50% off #2.html" }),
    text("[Preview](promo/50%25%20off%20%232.html)")), ["/work/shop/promo/50% off #2.html"])
})

test("normalizes local Windows paths and rejects shares, device paths and alternate streams", () => {
  const win = { directory: "C:\\My Project", id: session.id }
  const doc = documentPath("file:///C:/My%20Project/docs/Readme.md", win)
  assert.ok(doc)
  assert.equal(doc.path, "C:\\My Project\\docs\\Readme.md")
  assert.equal(doc.relative, "docs/Readme.md")
  assert.equal(documentPath("docs\\readme.MD", win)?.key, doc.key)
  for (const path of ["\\\\host\\a.md", "\\\\?\\C:\\a.md", "C:\\file:secret.md", "https://site/f.md"]) {
    assert.equal(documentPath(path, win), undefined)
  }
})

function services(pages: (Message | { id: string; type: "user"; text: string })[][], info: SessionInfo = {}): Services & { requests: string[]; stats: string[] } {
  const requests: string[] = []
  const stats: string[] = []
  return {
    requests, stats,
    Server: {
      async RequestAsync(method, path, body, options) {
        assert.equal(method, "GET")
        assert.equal(body, undefined)
        assert.equal(options.server, "local")
        assert.equal(options.headers["x-opencode-capabilities"], "experimental-media-uri")
        if (path === "/api/session/ses_chat") return { ok: true, json: { data: info } }
        const url = new URL(path, "http://localhost")
        assert.equal(url.pathname, "/api/session/ses_chat/message")
        const query = url.searchParams
        assert.equal(query.get("type"), info.revert ? null : "assistant")
        assert.equal(query.get("order"), requests.length ? null : "desc")
        assert.equal(query.get("cursor"), requests.length ? `+/${requests.length}=` : null)
        const data = pages[requests.length] || []
        requests.push(path)
        return { ok: true, json: { data, cursor: { next: data.length ? `+/${requests.length}=` : null } } }
      },
    },
    Workspace: {
      async StatAsync(path) {
        stats.push(path)
        return { exists: path !== "missing.md", isDir: path === "directory.html", size: 100 }
      },
    },
  }
}
async function load(services: Services, previous: History | null = null) {
  const result = await history(services, session, previous, () => true)
  assert.ok(result)
  return result
}

test("follows opaque cursors through older messages and checks each path once", async () => {
  const api = services([
    [message("latest", text("[report](report.html)"), patch([{ status: "deleted", file: "deleted.md" }]))],
    [message("old", text("report.html deleted.md missing.md directory.html older.md"))],
  ])
  const result = await load(api)
  assert.equal(api.requests.length, 3)
  assert.deepEqual(result.items.map(f => [f.relative, f.messageId]), [["report.html", "latest"], ["older.md", "old"]])
  assert.equal(api.stats.filter(path => path === "report.html").length, 1)
})

test("refresh stops at the last completed message and removes moved and deleted files", async () => {
  const previous = await load(services([[message("m1", text("a.md b.md c.md"))]]))
  const next = services([[message("m2", tool("patch", {
    patchText: "*** Begin Patch\n*** Update File: a.md\n*** Move to: new.md\n*** Delete File: b.md\n*** End Patch",
  })), message("m1", text("a.md b.md c.md"))]])
  const refreshed = await load(next, previous)
  assert.equal(next.requests.length, 1)
  assert.match(next.requests[0], /limit=4&/)
  assert.deepEqual(next.stats, ["new.md"])
  assert.deepEqual(refreshed.items.map(f => f.relative), ["new.md", "c.md"])
})

test("respects a staged undo, filters user prompts, and resolves shell outputs from the project subfolder", async () => {
  const step = message("before", tool("shell", {}, { exit: 0 }))
  step.snapshot = { files: ["site/out/index.html", "other/team.md", "site/app.js"] }
  const result = await load(services([
    [message("after", text("reverted.md")), { id: "u2", type: "user", text: "user.md" }],
    [step, { id: "u1", type: "user", text: "user.md" }],
  ], { revert: { messageID: "u2" }, subpath: "site" }))
  assert.deepEqual(result.items.map(d => d.relative), ["out/index.html"])
})

test("keeps external documents available for reveal and copy without reading them", async () => {
  const api = services([[message("m1", text("[Download](file:///tmp/Report%20final.pdf)"))]])
  const { items } = await load(api)
  assert.equal(items[0].relative, null)
  assert.equal(items[0].path, "/tmp/Report final.pdf")
  assert.deepEqual(api.stats, [])
})

test("stops on thread changes and reports server failures instead of clearing the last good result", async () => {
  const api = services([[message("m1", text("test.md"))]])
  let current = true
  const get = api.Server.RequestAsync
  api.Server.RequestAsync = async (...args) => {
    const result = await get(...args)
    if (api.requests.length) current = false
    return result
  }
  assert.equal(await history(api, session, null, () => current), undefined)
  assert.equal(api.requests.length, 1)
  assert.deepEqual(api.stats, [])
  api.Server.RequestAsync = async () => ({ ok: false })
  await assert.rejects(load(api), /thread history/)
})
