import type { Check, Details } from "../gui/types.ts"

// Synthetic GitHub responses for the offline Desktop scene. Never shipped in gui/.
function github() {
  const viewer = "samrivera"
  const people = ["ariel", "kaiden", "mika"]
  const labels = ["enhancement", "frontend", "bug", "documentation", "performance"].map((name, i) =>
    ({ id: String(i), name, color: ["52c4a2", "9e8ce3", "ec6976", "62a2db", "f5bf6c"][i] }))
  const time = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString()
  type Row = [string, number, string, string, string | null, string | null, number]
  const data: Row[] = [
    ["lumen/studio", 482, "Restore offline edits when the connection returns", "feat/offline-sync", "SUCCESS", "APPROVED", 3],
    ["lumen/core", 307, "Avoid retrying requests after cancellation", "fix/cancel-request", "FAILURE", "CHANGES_REQUESTED", 26],
    ["lumen/studio", 479, "Add a compact layout to the file navigator", "ui/file-tree", "PENDING", null, 65],
    ["northwind/docs", 92, "Document the new workspace settings", "docs/settings", "SUCCESS", null, 185],
    ["lumen/core", 305, "Cache results for repeated symbol lookups", "perf/search", "SUCCESS", "REVIEW_REQUIRED", 325],
    ["northwind/design", 156, "Adjust focus rings in high contrast mode", "ui/contrast", "SUCCESS", "APPROVED", 1445],
    ["lumen/studio", 448, "Make recent workspaces searchable", "feat/recent-search", "PENDING", "REVIEW_REQUIRED", 3222],
    ["lumen/core", 298, "Reduce memory use while indexing", "feat/indexer", null, null, 6000],
    ["northwind/docs", 89, "Add examples for keyboard navigation", "docs/keyboard", "SUCCESS", null, 7200],
  ]
  const files = [
    { filename: "src/sync/reconnect.ts", additions: 12, deletions: 2, status: "modified",
      patch: "@@ -8,5 +8,9 @@ export async function reconnect() {\n   await client.connect()\n-  queue.clear()\n-  return client.refresh()\n+  const pending = await queue.read()\n+  for (const edit of pending) {\n+    await client.apply(edit)\n+    await queue.remove(edit.id)\n+  }\n+  return client.refresh({ keepSelection: true })\n }\n " },
    { filename: "src/sync/queue.ts", additions: 8, deletions: 0, status: "added",
      patch: "@@ -0,0 +1,8 @@\n+export const queue = {\n+  async read() {\n+    return db.pending.toArray()\n+  },\n+  async remove(id: string) {\n+    return db.pending.delete(id)\n+  },\n+}" },
    { filename: "src/status/connection.ts", additions: 6, deletions: 0, status: "modified",
      patch: "@@ -1,2 +1,4 @@\n import { client } from '../client'\n+import { queue } from '../sync/queue'\n+export const pending = queue.read()\n export const connected = client.connected" },
    { filename: "test/sync.test.ts", additions: 35, deletions: 7, status: "modified",
      patch: "@@ -14,1 +14,4 @@\n+  await client.disconnect()\n+  await editor.type('hello')\n+  await reconnect()\n   expect(client.connected).toBe(true)" },
  ]
  function make([repo, number, title, headRefName, ci, reviewDecision, minutes]: Row, i: number, mine: boolean): Details {
    const login = mine ? viewer : people[i]
    const thread = { path: files[0].filename, diffSide: "RIGHT", line: 11, viewerCanReply: true,
      comments: { totalCount: 1, nodes: [{ databaseId: 42, createdAt: time(54), author: { login: "ariel" },
        body: "Can we cover the case where the connection drops again halfway through the queue?" }] } }
    return {
      id: `${repo}-${number}`, state: "OPEN", repo, number, title, headRefName, baseRefName: "main",
      url: `https://github.com/${repo}/pull/${number}`, headRefOid: "ec7af42ba92cad4", ci,
      viewer, login, viewerDidAuthor: mine, viewerCanUpdate: true, viewerCanClose: true, viewerCanLabel: true,
      isDraft: i === 2 || i === 7, mergeable: "MERGEABLE", mergeStateStatus: "CLEAN",
      repository: { viewerPermission: "WRITE", squashMergeAllowed: true, mergeCommitAllowed: true, rebaseMergeAllowed: true },
      reviewDecision, additions: 61, deletions: 9, changedFiles: files.length, commits: { totalCount: 3 },
      createdAt: time(280), updatedAt: time(minutes), labels: labels.slice(0, 2),
      body: "Edits made offline now stay in a local queue until the workspace reconnects. Each edit is removed only after the server acknowledges it.\n\n### What changed\n\n- Replay pending edits in the order they were created.\n- Keep the cursor and current selection in place during sync.\n- Show the number of unsynced edits in the status bar.\n\n### Testing\n\nCovered reconnects and interrupted syncs in `sync.test.ts`. Verified manually with two windows editing the same workspace.",
      comments: { totalCount: 1, nodes: [{ createdAt: time(32), author: { login: viewer },
        body: "Added a regression test for a second disconnect. The remaining edits now replay on the next connection." }] },
      reviews: { totalCount: 1, nodes: [{ submittedAt: time(10), state: "APPROVED", author: { login: "ariel" },
        body: "Tested the offline flow locally. Looks good!" }] },
      reviewThreads: { totalCount: 1, nodes: [thread] }, reviewRequests: { nodes: [{ requestedReviewer: { login: "kaiden" } }] },
      checks: ["Unit tests", "Type check", "Lint", "Build · macOS", "Build · Linux", "Preview deployment"].map((name, j) => ({
        name, id: `check-${j}`, status: "COMPLETED", conclusion: j === 0 ? ci : "SUCCESS", detailsUrl: `https://github.com/${repo}/actions/runs/34/job/${j}`,
      })),
    }
  }
  const mine = data.slice(0, 6).map((d, i) => make(d, i, true))
  const reviews = data.slice(6).map((d, i) => make(d, i, false))
  return {
    async inbox(_countsOnly = false, organization = "") {
      const matches = (pr: Details) => !organization || pr.repo.startsWith(`${organization}/`)
      const queues = { mine: mine.filter(matches), reviews: reviews.filter(matches) }
      return { viewer, counts: { mine: queues.mine.length, reviews: queues.reviews.length }, ...queues }
    },
    async details(pr: Details) { return pr },
    async labels() { return labels },
    async files() { return files },
    async steps(check: Check) { return ["Checkout", "Install dependencies", "Run tests"].map((name, i) =>
      ({ name, number: i + 1, conclusion: i === 2 ? check.conclusion : "SUCCESS" })) },
    async failedLog() { return "Timed out waiting for the test runner." },
    async write() { throw new Error("Offline preview: no changes were sent to GitHub.") },
  }
}
export { github }
