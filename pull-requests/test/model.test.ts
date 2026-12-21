import test from "node:test"
import assert from "node:assert/strict"
import { filter, organizationName, readFilters, diffRows, range, status, labelChanges, canMerge, actionsJob, age } from "../gui/model.ts"
import { github } from "./demo.ts"

test("saved filters restore only the organization and known per-queue statuses", () => {
  assert.deepEqual(readFilters(), { organization: "", mine: "all", reviews: "all" })
  const saved = { organization: " @Octo-Org ", mine: "drafts", reviews: "approved", search: "temporary" }
  assert.deepEqual(readFilters(saved), { organization: "octo-org", mine: "drafts", reviews: "approved" })
  assert.deepEqual(readFilters({ organization: "abc", mine: "constructor" }), { organization: "abc", mine: "all", reviews: "all" })
  assert.equal(organizationName("   "), "")
  for (const bad of ["@", "org/repo", "org:example", "-org", "org-", "a".repeat(40), "org is:closed"]) {
    assert.equal(organizationName(bad), undefined)
  }
})
test("filters combine case-insensitive title, repo, author, number, label and branch words", async () => {
  const { mine } = await github().inbox()
  assert.equal(filter(mine, "Lumen @sam #482 offline frontend feat/", "all")[0].number, 482)
  assert.deepEqual(filter(mine, "core", "failed").map(pr => pr.number), [307])
  assert.deepEqual(filter(mine, "", "drafts").map(pr => pr.number), [479])
  assert.equal(filter(mine, "cancel", "approved").length, 0)
})
test("unified diff anchors follow both sides across hunks, rename paths, no-newline markers and binary files", () => {
  const filename = "new folder/ç.txt"
  const patch = "@@ -2,2 +5,3 @@\n same\n-old\n\\ No newline at end of file\n+new\n+next\n@@ -70 +80 @@\n-last\n+end"
  const thread = { comments: { totalCount: 0, nodes: [] }, path: filename, diffSide: "LEFT", line: 3 }
  const change = { additions: 0, deletions: 0, status: "modified" }
  const { rows, starts } = diffRows([{ ...change, filename, patch, previous_filename: "old" }, { ...change, filename: "photo" }],
    [thread, { ...thread, isOutdated: true }])
  assert.deepEqual(rows.filter(r => r.type === "line").map(r => [r.old, r.next]), [
    [2, 5], [3, null], [null, 6], [null, 7], [70, null], [null, 80],
  ])
  assert.ok(rows[3].type === "line")
  assert.deepEqual(rows[3].anchor, { path: filename, side: "LEFT", line: 3, hunk: 1 })
  assert.ok(rows[4].type === "thread")
  assert.equal(rows[4].thread, thread)
  assert.equal(rows.filter(r => r.type === "thread").length, 1)
  const second = rows[starts[1]]
  assert.ok(second.type === "file")
  assert.equal(second.file.filename, "photo")
  assert.equal(rows.at(-1)?.type, "notice")
})
test("multi-line targets stay on the same file, hunk and side", () => {
  const first = { path: "main.js", line: 7, hunk: 1, side: "RIGHT" } as const
  const last = { ...first, line: 2 }
  assert.deepEqual(range(first, last), { ...first, start: 2 })
  for (const difference of [{ path: "old" }, { side: "LEFT" }, { hunk: 2 }] as const) {
    assert.equal(range({ ...first, ...difference }, last), last)
  }
})
test("actions are limited to allowed repository operations and job URLs", async () => {
  const { mine: [pr] } = await github().inbox()
  assert.equal(canMerge(pr), true)
  assert.equal(canMerge({ ...pr, isDraft: true }), false)
  assert.equal(canMerge({ ...pr, mergeable: "CONFLICTING" }), false)
  assert.equal(canMerge({ ...pr, repository: { ...pr.repository, viewerPermission: "READ" } }), false)
  assert.deepEqual(labelChanges(pr, new Set(["0", "2"])), { add: ["2"], remove: ["1"] })
  assert.equal(actionsJob(pr, pr.checks[1]), "1")
  assert.equal(actionsJob(pr, { detailsUrl: "https://github.com/other/repo/actions/runs/4/job/7" }), undefined)
})
test("CI and time labels distinguish pending, missing and completed work", () => {
  assert.deepEqual(["PENDING", "NEUTRAL", "FAILURE", "CANCELLED", "SUCCESS", undefined].map(status),
    ["pending", "passed", "failed", "failed", "passed", "none"])
  assert.equal(age("2026-10-01T10:00:00Z", Date.parse("2026-10-01T10:25:00Z")), "25m")
})
