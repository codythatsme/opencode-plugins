const { test } = require("node:test")
const assert = require("node:assert/strict")
const { catalog, search, literal } = require("../gui/catalog.js")

const data = [
  { id: "review-code", name: "Read diff", description: "Inspect\n   a patch", content: "Private instructions" },
  { id: "review", name: "Review", autoinvoke: false },
  { id: "mcp:deploy", name: "Ship", description: "Review changes before deploying." },
  { id: "code-review", name: "Code review" },
  { id: "broken" },
  null,
]

test("fetches the active project and keeps only picker metadata", async () => {
  const items = await catalog({
    async RequestAsync(...args) {
      assert.deepEqual(args, ["GET", "/api/skill?location%5Bdirectory%5D=%2Fpath%20%26%20test%2F%23a"])
      return { ok: true, json: { data } }
    },
  }, "/path & test/#a")
  assert.deepEqual(items[4], { id: "review-code", name: "Read diff", description: "Inspect a patch" })
  assert.equal(items[3].id, "review")
  assert.equal(items.length, 5)
})

test("ranks exact IDs, prefixes and word matches above descriptions", async () => {
  const items = await catalog({ RequestAsync: async () => ({ ok: true, json: { data } }) }, "")
  const ids = text => search(items, text).map(item => item.id)
  assert.deepEqual(ids("$review"), ["review", "review-code", "code-review", "mcp:deploy"])
  assert.deepEqual(ids("$Read DIFF"), ["review-code"])
  assert.deepEqual(ids("$mcp:dep"), ["mcp:deploy"])
  assert.deepEqual(ids("code rev"), ["code-review", "review-code"])
  assert.deepEqual(ids("$missing"), [])
  assert.deepEqual(ids("$"), ["broken", "code-review", "mcp:deploy", "review", "review-code"])
})

test("distinguishes an empty catalog from an unavailable server", async () => {
  for (const response of [{ ok: false }, { ok: true, json: {} }]) {
    await assert.rejects(catalog({ RequestAsync: async () => response }, ""), /unavailable/)
  }
  assert.deepEqual(await catalog({ RequestAsync: async () => ({ ok: true, json: { data: [] } }) }, ""), [])
})

test("recognizes currency and shell syntax without swallowing skill queries", () => {
  for (const text of ["$1", "$123.45", "$ ", "$HOME", "${path}", "$(", "$$", "$?"]) {
    assert.equal(literal(text), true, text)
  }
  for (const text of ["$", "$P", "$pdf", "$git-release", "$mcp:deploy", "$code rev"]) {
    assert.equal(literal(text), false, text)
  }
})
