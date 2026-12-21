import test from "node:test"
import assert from "node:assert/strict"
import { github, ghError } from "../gui/github.ts"

const pr = {
  id: "PR_123", viewer: "sam", repo: "org/repo", repository: { nameWithOwner: "org/repo" },
  number: 42, changedFiles: 1, headRefOid: "abc123", baseRefName: "main", isDraft: false,
  url: "https://github.com/org/repo/pull/42", state: "OPEN",
  commits: { nodes: [] }, author: { login: "sam" }, labels: { nodes: [] },
}
const viewer = { login: pr.viewer }
const verified = { data: { viewer, node: pr } }
function harness(...responses: unknown[]) {
  const calls: { args: string[]; input: { query: string; variables: Record<string, unknown> } }[] = []
  const gh = github({ async RunAsync(spec) {
    assert.equal(spec.program, "gh")
    assert.equal(spec.env.GH_PROMPT_DISABLED, "1")
    const input = spec.stdin && JSON.parse(spec.stdin)
    calls.push({ args: spec.args, input })
    assert.ok(responses.length, "unexpected process invocation")
    const response = responses.shift()
    return { ok: true, stdout: JSON.stringify(response) }
  } })
  return { gh, calls }
}
const page = (nodes: unknown[], endCursor: string | null = null) => ({ nodes, issueCount: nodes.length, pageInfo: { endCursor, hasNextPage: !!endCursor } })

test("inbox keeps drafts, follows each queue's cursor independently and deduplicates moving results", async () => {
  const draft = { ...pr, isDraft: true, id: "PR_99", number: 99, url: "https://github.com/org/repo/pull/99" }
  const { gh, calls } = harness(
    { data: { viewer, mine: page([pr, null], "abc"), reviews: page([]) } },
    { data: { viewer, mine: page([pr, draft]) } })
  const list = await gh.inbox()
  assert.equal(list.mine.length, 2)
  assert.equal(list.mine[1].isDraft, true)
  assert.equal(list.reviews.length, 0)
  const { mineQuery, reviewsQuery } = calls[0].input.variables
  assert.equal(mineQuery, "is:pr is:open author:@me sort:updated-desc")
  assert.equal(reviewsQuery, "is:pr is:open review-requested:@me sort:updated-desc")
  assert.deepEqual(calls[1].input.variables, { mine: "abc", mineQuery })
  assert.doesNotMatch(calls[1].input.query, /reviews:/)
})
test("organization scopes both badge counts and all pages of both queues by exact repository owner", async () => {
  const other = { ...pr, id: "other", repository: { nameWithOwner: "org-extra/repo" }, url: "https://github.com/org-extra/repo/pull/42" }
  const { gh, calls } = harness(
    { data: { viewer, mine: { issueCount: 9 }, reviews: { issueCount: 2 } } },
    { data: { viewer, mine: page([pr, other]), reviews: page([], "next") } },
    { data: { viewer, reviews: page([pr]) } })
  assert.deepEqual((await gh.inbox(true, "org")).counts, { mine: 9, reviews: 2 })
  assert.doesNotMatch(calls[0].input.query, /nodes|body|avatarUrl/)
  const list = await gh.inbox(false, " @Org ")
  assert.deepEqual(list.mine.map(item => item.repo), ["org/repo"])
  assert.deepEqual(list.reviews.map(item => item.repo), ["org/repo"])
  const { mineQuery, reviewsQuery } = calls[0].input.variables
  assert.equal(mineQuery, "is:pr is:open author:@me sort:updated-desc org:org")
  assert.equal(reviewsQuery, "is:pr is:open review-requested:@me sort:updated-desc org:org")
  assert.deepEqual(calls[1].input.variables, calls[0].input.variables)
  assert.deepEqual(calls[2].input.variables, { reviews: "next", reviewsQuery })
  await assert.rejects(gh.inbox(false, "org author:someone"), /Invalid GitHub organization/)
  assert.equal(calls.length, 3)
})
test("GitHub supplies small avatars for the viewer, PR authors, reviewers and discussion, including deleted authors", async () => {
  const user = { ...viewer, avatarUrl: "https://avatars.githubusercontent.com/u/1?s=64" }
  const node = { ...pr, author: { login: "ana", avatarUrl: "https://avatars.githubusercontent.com/u/2?s=64" } }
  const { gh, calls } = harness(
    { data: { viewer: user, mine: page([{ ...pr, author: null }]), reviews: page([node]) } },
    { data: { viewer, node } })
  const list = await gh.inbox()
  assert.equal(list.viewerAvatarUrl, user.avatarUrl)
  assert.equal(list.mine[0].login, "ghost")
  assert.equal(list.mine[0].avatarUrl, undefined)
  assert.equal(list.reviews[0].avatarUrl, node.author.avatarUrl)
  assert.equal((await gh.details(pr)).avatarUrl, node.author.avatarUrl)
  assert.match(calls[0].input.query, /viewer \{ login avatarUrl\(size: 64\)/)
  const query = calls[1].input.query
  assert.equal(query.match(/author \{ login avatarUrl\(size: 64\)/g)?.length, 4)
  assert.match(query, /on User \{ login avatarUrl/)
  assert.match(query, /on Team \{ name avatarUrl/)
})
test("rejects unexpected URLs and incomplete API replies", async () => {
  const { gh } = harness({ data: { viewer, mine: page([{ ...pr, url: "file:///tmp" }]), reviews: page([]) } })
  await assert.rejects(gh.inbox(), /Unexpected pull request/)
  await assert.rejects(github({ RunAsync: () => ({ ok: true, stdout: "{" }) }).inbox(), /incomplete/)
})
test("details include additional pages of check runs", async () => {
  const withChecks = (contexts: unknown) => ({ ...pr, commits: { nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS", contexts } } }] } })
  const { gh, calls } = harness({ data: { viewer, node: withChecks(page([{ name: "unit" }], "cursor")) } },
    { data: { node: withChecks(page([{ name: "lint" }])) } })
  const item = await gh.details(pr)
  assert.equal(item.ci, "SUCCESS")
  assert.deepEqual(item.checks.map(c => c.name), ["unit", "lint"])
  assert.equal(calls[1].input.variables.cursor, "cursor")
})
test("stale account, branch, draft, PR state, head commit or URL blocks all writes", async () => {
  for (const change of [{ headRefOid: "other" }, { state: "CLOSED" }, { baseRefName: "beta" }, { isDraft: true },
    { url: "https://github.com/org/repo/pull/43" }, { id: "other" }, { login: "another-user" }]) {
    const { gh, calls } = harness({ data: { viewer: change.login ? change : viewer, node: { ...pr, ...change } } })
    await assert.rejects(gh.write(pr, { kind: "merge", method: "squash" }), /changed/)
    assert.equal(calls.length, 1)
    assert.match(calls[0].input.query, /^query Verify/)
  }
})
test("files are verified before a diff can be displayed", async () => {
  const { gh, calls } = harness([{ filename: "file" }], { data: { viewer, node: { ...pr, headRefOid: "new" } } })
  await assert.rejects(gh.files(pr), /changed/)
  assert.equal(calls[0].args[5], "repos/org/repo/pulls/42/files?per_page=50&page=1")
})
test("merge uses the reviewed SHA and a single explicit strategy, never deletes a branch", async () => {
  for (const method of ["squash", "rebase", "merge"] as const) {
    const { gh, calls } = harness(verified, { merged: true })
    await gh.write(pr, { kind: "merge", method })
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[1].args, ["api", "--hostname", "github.com", "--method", "PUT", "repos/org/repo/pulls/42/merge", "--input", "-"])
    assert.deepEqual(calls[1].input, { sha: "abc123", merge_method: method })
  }
  await assert.rejects(harness(verified, { merged: false }).gh.write(pr, { kind: "merge", method: "merge" }), /declined/)
})
test("comment, inline ranges, replies and reviews use JSON stdin and the right GitHub resource", async () => {
  const body = 'hello `text`\n--help "quoted" @team'
  const anchor = { path: "name with spaces/你好.js", line: 14, side: "LEFT", start: 8 } as const
  const prefix = "repos/org/repo/"
  for (const [action, resource, expected] of [
    [{ kind: "comment" }, "issues/42/comments", { body }],
    [{ kind: "inline", anchor }, "pulls/42/comments", { body, commit_id: "abc123", path: anchor.path, side: "LEFT", line: 14, start_line: 8, start_side: "LEFT" }],
    [{ kind: "reply", replyTo: "3456765432" }, "pulls/42/comments/3456765432/replies", { body }],
    [{ kind: "review", event: "REQUEST_CHANGES" }, "pulls/42/reviews", { body, event: "REQUEST_CHANGES", commit_id: "abc123" }],
  ] as const) {
    const { gh, calls } = harness(verified, {})
    await gh.write(pr, { ...action, body })
    assert.deepEqual(calls[1].args, ["api", "--hostname", "github.com", "--method", "POST", prefix + resource, "--input", "-"])
    assert.deepEqual(calls[1].input, expected)
  }
})
test("approval accepts an empty summary, prevents self-approval and requires feedback for changes", async () => {
  await harness(verified, {}).gh.write(pr, { kind: "review", event: "APPROVE", body: "" })
  await assert.rejects(harness(verified).gh.write({ ...pr, viewerDidAuthor: true }, { kind: "review", event: "APPROVE" }), /Invalid/)
  await assert.rejects(harness(verified).gh.write(pr, { kind: "review", event: "REQUEST_CHANGES", body: " " }), /comment/)
})
test("label edits only send deltas, close and draft have separate actions", async () => {
  const { gh, calls } = harness(verified, { data: {} }, verified, { data: {} }, verified, {})
  await gh.write(pr, { kind: "labels", add: ["L_1"], remove: ["L_2"] })
  assert.deepEqual(calls[1].input.variables, { id: pr.id, add: ["L_1"], remove: ["L_2"] })
  assert.match(calls[1].input.query, /addLabelsToLabelable.*[\s\S]*removeLabelsFromLabelable/)
  await gh.write(pr, { kind: "draft" })
  assert.match(calls[3].input.query, /convertPullRequestToDraft/)
  await gh.write(pr, { kind: "close" })
  assert.equal(calls[5].args[4], "PATCH")
  assert.deepEqual(calls[5].input, { state: "closed" })
  const draft = { ...pr, isDraft: true }
  const ready = harness({ data: { viewer, node: draft } }, { data: {} })
  await ready.gh.write(draft, { kind: "draft" })
  assert.match(ready.calls[1].input.query, /markPullRequestReadyForReview/)
})
test("missing gh, expired auth and timeout errors give recovery instructions", () => {
  assert.match(ghError({ error: "ENOENT" }), /Install GitHub CLI/)
  assert.match(ghError({ stderr: "HTTP 401" }), /gh auth login/)
  assert.match(ghError({ timedOut: true }), /timed out/)
})
