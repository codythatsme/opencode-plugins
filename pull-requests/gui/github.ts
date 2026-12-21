import { organizationName } from "./model.ts"
import type { Actor, ChangedFile, Check, Details, Inbox, Label, Mutation, Queue, Step, Summary, Target } from "./types.ts"

type Invocation = ProcessSpec & { args: string[]; env: Record<string, string> }
type Result = Pick<ProcessOutput, "ok" | "stdout"> & Partial<ProcessOutput>
interface Runner { RunAsync(spec: Invocation): Result | Promise<Result> }
interface Page<T> {
  nodes: T[]
  pageInfo: { hasNextPage: boolean; endCursor: string | null }
}
interface Viewer { viewer: Actor }
type Verification = Viewer & { node: Omit<Target, "repo" | "viewer" | "number"> & { state: string } }
type RawSummary = Omit<Summary, "viewer" | keyof Actor | "ci" | "repo" | "labels"> & {
  repository: { nameWithOwner: string }
  author: Actor | null
  labels: { nodes: Label[] }
  commits: { nodes: { commit: { statusCheckRollup?: { state: string; contexts?: Page<Check> } } }[] }
}
type RawDetails = RawSummary & Omit<Details, keyof Summary | "checks"> & { comments: Details["comments"] }
type Search = Viewer & Record<Queue, Partial<Page<RawSummary | null>> & { issueCount: number }>

// GitHub CLI owns authentication. All user content travels as JSON on stdin.
const ENV = { GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_PAGER: "cat", GH_HOST: "github.com" }
const SEARCH = {
  mine: "is:pr is:open author:@me sort:updated-desc",
  reviews: "is:pr is:open review-requested:@me sort:updated-desc",
}
const ACTOR = "login avatarUrl(size: 64)"
const FIELDS = `
  id number title state url updatedAt createdAt isDraft author { ${ACTOR} }
  repository { nameWithOwner } headRefName baseRefName headRefOid
  reviewDecision additions deletions changedFiles comments(last: 40) { totalCount }
  labels(first: 100) { nodes { id name color } }
  commits(last: 1) { totalCount nodes { commit { statusCheckRollup { state } } } }
`
const CHECKS = `contexts(first: 100, after: $cursor) {
  pageInfo { hasNextPage endCursor }
  nodes {
    ... on CheckRun { id name detailsUrl status conclusion startedAt completedAt }
    ... on StatusContext { context targetUrl state description }
  }
}`
const DETAILS = `query Details($id: ID!, $cursor: String) {
  viewer { login }
  node(id: $id) { ... on PullRequest {
    ${FIELDS}
    body mergeable mergeStateStatus viewerDidAuthor viewerCanClose viewerCanLabel viewerCanUpdate
    repository { mergeCommitAllowed squashMergeAllowed rebaseMergeAllowed viewerPermission }
    reviewRequests(first: 40) { nodes { requestedReviewer {
      ... on User { ${ACTOR} } ... on Team { name avatarUrl(size: 64) }
    } } }
    comments(last: 40) { nodes { body createdAt author { ${ACTOR} } } }
    reviews(last: 40) { totalCount nodes { body state submittedAt author { ${ACTOR} } } }
    reviewThreads(last: 50) { totalCount nodes {
      path line diffSide isOutdated isResolved viewerCanReply
      comments(first: 20) { totalCount nodes { databaseId: fullDatabaseId body createdAt author { ${ACTOR} } } }
    } }
    commits(last: 1) { nodes { commit { statusCheckRollup { ${CHECKS} } } } }
  } }
}`

function normalize<T extends RawSummary>(node: T, viewer: string) {
  if (!node?.id || !node.repository || !Number.isSafeInteger(node.number) || node.number < 1) {
    throw new Error("GitHub could not find this pull request. Refresh the list.")
  }
  const repo = node.repository.nameWithOwner
  if (!/^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/.test(repo) || /\/\.{1,2}$/.test(repo) ||
      node.url !== `https://github.com/${repo}/pull/${node.number}`) {
    throw new Error("Unexpected pull request URL from GitHub.")
  }
  const rollup = node.commits.nodes[0]?.commit.statusCheckRollup
  return {
    ...node, repo, viewer, ci: rollup?.state, contexts: rollup?.contexts,
    labels: node.labels.nodes, login: node.author?.login || "ghost", avatarUrl: node.author?.avatarUrl,
  }
}

function ghError(result: Partial<ProcessOutput>) {
  if (result.error) return "Could not start gh. Install GitHub CLI and make sure it’s on PATH."
  if (result.timedOut) return "GitHub CLI timed out. Refresh to check the latest state before retrying."
  const text = (result.stderr || result.stdout || "GitHub CLI failed.").trim()
  if (/gh auth login|not logged|authentication required|bad credentials|HTTP 401|requires authentication/i.test(text)) {
    return "Sign in to GitHub in a terminal with gh auth login, then refresh."
  }
  if (/rate limit exceeded/i.test(text)) return "GitHub rate limit reached. Check gh auth status and try again later."
  return text.replace(/https?:\/\/[^/ @]+@/gi, "https://").slice(0, 480)
}

function checkTarget(pr: Target, data: Verification) {
  const now = data.node
  if (data.viewer.login !== pr.viewer || now?.id !== pr.id || now.url !== pr.url ||
      now.headRefOid !== pr.headRefOid || now.baseRefName !== pr.baseRefName ||
      now.state !== "OPEN" || now.isDraft !== pr.isDraft) {
    throw new Error("The active account or pull request changed. Refresh and review it again.")
  }
}

function github(process: Runner) {
  async function run(args: string[], input?: unknown) {
    const result = await process.RunAsync({
      program: "gh", args, env: ENV, timeout: 40, encoding: "utf8",
      stdin: input === undefined ? undefined : JSON.stringify(input),
    })
    if (!result.ok) throw new Error(ghError(result))
    return result.stdout
  }
  async function api<T = unknown>(path: string, method = "GET", input?: unknown): Promise<T> {
    const args = ["api", "--hostname", "github.com", "--method", method, path]
    if (input !== undefined) args.push("--input", "-")
    const text = await run(args, input)
    try { return JSON.parse(text) }
    catch { throw new Error("The reply from GitHub was incomplete. Refresh or open the PR on GitHub.") }
  }
  async function graphql<T = unknown>(query: string, variables = {}): Promise<T> {
    const result = await api<{ data: T; errors?: { message: string }[] }>("graphql", "POST", { query, variables })
    if (result.errors?.length) throw new Error(result.errors[0].message)
    return result.data
  }
  async function inbox(countsOnly = false, organization = "") {
    const org = organizationName(organization)
    if (org === undefined) throw new Error("Invalid GitHub organization name.")
    const result: Inbox = { mine: [], reviews: [], counts: { mine: 0, reviews: 0 }, viewer: "" }
    const cursors: Partial<Record<Queue, string | null>> = { mine: null, reviews: null }
    while (Object.keys(cursors).length) {
      const keys = Object.keys(cursors) as Queue[]
      const params = keys.map(key => `$${key}: String, $${key}Query: String!`).join(", ")
      const variables: Record<string, string | null> = { ...cursors }
      for (const key of keys) variables[`${key}Query`] = SEARCH[key] + (org ? ` org:${org}` : "")
      const fields = keys.map(key => `${key}: search(type: ISSUE, query: $${key}Query,
        first: ${countsOnly ? 1 : 50}, after: $${key}) {
          issueCount ${countsOnly ? "" : `pageInfo { hasNextPage endCursor }
          nodes { ... on PullRequest { ${FIELDS} } }`}
        }`).join("\n")
      const data = await graphql<Search>(`query Inbox(${params}) { viewer { ${countsOnly ? "login" : ACTOR} } ${fields} }`, variables)
      if (result.viewer && result.viewer !== data.viewer.login) throw new Error("GitHub account changed. Refresh.")
      result.viewer = data.viewer.login
      result.viewerAvatarUrl = data.viewer.avatarUrl
      for (const key of keys) {
        const page = data[key]
        result.counts[key] = page.issueCount
        const seen = new Set(result[key].map(pr => pr.id))
        for (const item of page.nodes || []) {
          if (item?.state !== "OPEN" || seen.has(item.id)) continue
          const pr = normalize(item, result.viewer)
          if (!org || pr.repo.toLowerCase().startsWith(`${org}/`)) result[key].push(pr)
        }
        if (page.pageInfo?.hasNextPage && page.pageInfo.endCursor && result[key].length < 1000) {
          cursors[key] = page.pageInfo.endCursor
        } else delete cursors[key]
      }
    }
    return result
  }
  async function details(item: Pick<Target, "id" | "viewer">): Promise<Details> {
    const data = await graphql<Viewer & { node: RawDetails }>(DETAILS, { id: item.id })
    const pr = normalize(data.node, data.viewer.login)
    if (pr.viewer !== item.viewer || pr.id !== item.id || pr.state !== "OPEN") {
      throw new Error("Account or PR state changed. Refresh your inbox.")
    }
    let page = pr.contexts
    const checks = page?.nodes || []
    while (page?.pageInfo.hasNextPage) {
      const next = await graphql<{ node: Pick<RawSummary, "headRefOid" | "commits"> }>(`query Checks($id: ID!, $cursor: String!) {
        node(id: $id) { ... on PullRequest {
          headRefOid commits(last: 1) { nodes { commit { statusCheckRollup { ${CHECKS} } } } }
        } }
      }`, { id: pr.id, cursor: page.pageInfo.endCursor })
      if (next.node.headRefOid !== pr.headRefOid) throw new Error("New commits arrived. Refresh this PR.")
      page = next.node.commits.nodes[0]?.commit.statusCheckRollup?.contexts
      if (!page) throw new Error("GitHub returned an incomplete check list.")
      checks.push(...page.nodes)
    }
    return { ...pr, checks }
  }
  async function verify(pr: Target) {
    const data = await graphql<Verification>(`query Verify($id: ID!) { viewer { login }
      node(id: $id) { ... on PullRequest { id state url headRefOid baseRefName isDraft } }
    }`, { id: pr.id })
    checkTarget(pr, data)
  }
  async function files(pr: Target & { changedFiles: number }) {
    const result: ChangedFile[] = []
    for (let page = 1; page <= 60; page++) {
      const rows = await api<ChangedFile[]>(`repos/${pr.repo}/pulls/${pr.number}/files?per_page=50&page=${page}`)
      result.push(...rows)
      if (rows.length < 50 || result.length >= pr.changedFiles) break
    }
    await verify(pr)
    return result
  }
  async function labels(pr: Target) {
    const result: Label[] = []
    let cursor: string | null | undefined
    do {
      const [owner, name] = pr.repo.split("/")
      const data = await graphql<{ repository: { labels: Page<Label> } }>(`query Labels($owner: String!, $name: String!, $cursor: String) {
        repository(owner:$owner, name:$name) { labels(first:100, after:$cursor, orderBy:{field:NAME, direction:ASC}) {
          nodes { id name color } pageInfo { hasNextPage endCursor }
        } }
      }`, { owner, name, cursor })
      const page = data.repository.labels
      result.push(...page.nodes)
      cursor = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null
    } while (cursor)
    return result
  }
  async function steps(check: Check) {
    const data = await graphql<{ node?: { steps?: { nodes: Step[] } } }>(`query Steps($id: ID!) {
      node(id:$id) { ... on CheckRun { steps(first:100) { nodes { name status conclusion number } } } }
    }`, { id: check.id })
    return data.node?.steps?.nodes || []
  }
  async function failedLog(pr: Target, job: string) {
    if (!/^\d+$/.test(job)) throw new Error("Invalid Actions job ID.")
    const log = await run(["run", "view", "--repo", `github.com/${pr.repo}`, "--job", job, "--log-failed"])
    return log.trim().slice(-16000) || "No failed step logs available."
  }
  async function write(pr: Target & { viewerDidAuthor?: boolean }, action: Mutation) {
    await verify(pr)
    const root = `repos/${pr.repo}/pulls/${pr.number}`
    const body = action.body?.trim()
    if (["comment", "inline", "reply", "review"].includes(action.kind) && !body &&
        !(action.kind === "review" && action.event === "APPROVE")) throw new Error("Enter a comment first.")
    switch (action.kind) {
      case "comment":
        return api(`repos/${pr.repo}/issues/${pr.number}/comments`, "POST", { body })
      case "review":
        if (!["APPROVE", "COMMENT", "REQUEST_CHANGES"].includes(action.event) ||
            (pr.viewerDidAuthor && action.event !== "COMMENT")) throw new Error("Invalid review choice.")
        return api(`${root}/reviews`, "POST", { event: action.event, commit_id: pr.headRefOid, body })
      case "inline": {
        const { path, line, side, start } = action.anchor
        return api(`${root}/comments`, "POST", {
          body, commit_id: pr.headRefOid, path, line, side,
          ...(start && start < line ? { start_line: start, start_side: side } : {}),
        })
      }
      case "reply":
        if (!/^[1-9]\d*$/.test(String(action.replyTo))) throw new Error("Invalid comment ID.")
        return api(`${root}/comments/${action.replyTo}/replies`, "POST", { body })
      case "merge": {
        if (pr.isDraft || !["squash", "merge", "rebase"].includes(action.method)) throw new Error("Invalid merge choice.")
        const response = await api<{ merged: boolean; message?: string }>(`${root}/merge`, "PUT", { sha: pr.headRefOid, merge_method: action.method })
        if (!response.merged) throw new Error(response.message || "GitHub declined the merge.")
        return response
      }
      case "close":
        return api(root, "PATCH", { state: "closed" })
      case "draft": {
        const field = pr.isDraft ? "markPullRequestReadyForReview" : "convertPullRequestToDraft"
        return graphql(`mutation Draft($id:ID!) { ${field}(input:{pullRequestId:$id}) {
          pullRequest { isDraft }
        } }`, { id: pr.id })
      }
      case "labels": {
        // Only touch the labels that changed, leaving concurrent edits to other labels alone.
        const changes = []
        const variables: Record<string, string | string[]> = { id: pr.id }
        for (const [key, field] of [["add", "addLabelsToLabelable"], ["remove", "removeLabelsFromLabelable"]] as const) {
          if (!action[key].length) continue
          variables[key] = action[key]
          changes.push(`${field}(input:{labelableId:$id, labelIds:$${key}}) { clientMutationId }`)
        }
        if (!changes.length) throw new Error("Select a label to add or remove.")
        const params = Object.keys(variables).map(k => `$${k}: ${k === "id" ? "ID!" : "[ID!]!"}`)
        return graphql(`mutation Labels(${params.join(",")}) { ${changes.join("\n")} }`, variables)
      }
      default: throw new Error("Unknown pull request action.")
    }
  }
  return { inbox, details, files, labels, steps, failedLog, write }
}

export { github, checkTarget, ghError }
