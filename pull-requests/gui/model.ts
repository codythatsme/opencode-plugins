import type { Anchor, ChangedFile, Check, Details, DiffRow, Filters, Method, Summary, Thread } from "./types.ts"

function age(iso: string | number, now: number) {
  const seconds = Math.floor((now - (typeof iso === "number" ? iso : Date.parse(iso))) / 1000)
  if (!Number.isFinite(seconds) || seconds < 60) return "now"
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  if (seconds < 86400 * 30) return `${Math.floor(seconds / 86400)}d`
  if (seconds < 86400 * 365) return `${Math.floor(seconds / (86400 * 30))}mo`
  return `${Math.floor(seconds / (86400 * 365))}y`
}

function status(state?: string | null) {
  if (!state) return "none"
  if (/^(SUCCESS|NEUTRAL|SKIPPED)$/.test(state)) return "passed"
  if (/^(PENDING|EXPECTED|QUEUED|IN_PROGRESS|WAITING|REQUESTED)$/.test(state)) return "pending"
  return "failed"
}
function checkStatus(check: Check) {
  return status(check.conclusion || check.state || check.status)
}
const FILTERS: Record<string, string> = {
  all: "All open", ready: "Ready for review", drafts: "Drafts",
  failed: "Failing checks", changes: "Changes requested", approved: "Approved",
}
function organizationName(value: string) {
  const name = value.trim()
  if (!name) return ""
  const login = name.replace(/^@/, "").toLowerCase()
  if (login.length <= 39 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(login)) return login
}
function readFilters(value?: Partial<Filters> | null): Filters {
  const status = (id?: string) => typeof id === "string" && Object.keys(FILTERS).includes(id) ? id : "all"
  return {
    organization: typeof value?.organization === "string" ? organizationName(value.organization) ?? "" : "",
    mine: status(value?.mine), reviews: status(value?.reviews),
  }
}
function filter(items: Summary[], query: string, filter: string) {
  const terms = query.trim().toLowerCase().split(/\s+/)
  return items.filter(pr => {
    if (filter === "drafts" && !pr.isDraft || filter === "ready" && pr.isDraft ||
        filter === "failed" && status(pr.ci) !== "failed" ||
        filter === "changes" && pr.reviewDecision !== "CHANGES_REQUESTED" ||
        filter === "approved" && pr.reviewDecision !== "APPROVED") return false
    const haystack = [pr.title, pr.repo, `#${pr.number}`, `@${pr.login}`, pr.headRefName, pr.baseRefName,
      ...pr.labels.map(l => l.name)].join(" ").toLowerCase()
    return terms.every(term => haystack.includes(term))
  })
}

// The REST endpoint supplies filenames separately, so whitespace, unicode and
// renames never have to be decoded from a `diff --git` header.
function diffRows(files: ChangedFile[], threads: Thread[]) {
  const rows: DiffRow[] = []
  const starts: number[] = []
  const byLine = new Map<string, Thread[]>()
  const key = (path: string, side: string, line: number) => `${path}:${side}:${line}`
  for (const thread of threads) {
    if (thread.isOutdated || !thread.line) continue
    const id = key(thread.path, thread.diffSide, thread.line)
    if (!byLine.has(id)) byLine.set(id, [])
    byLine.get(id)!.push(thread)
  }
  files.forEach((file, index) => {
    starts.push(rows.length)
    rows.push({ type: "file", file, index })
    if (!file.patch) {
      rows.push({ type: "notice", text: "No text patch available. Open this change on GitHub.", index })
      return
    }
    let left = 0, right = 0, hunk = 0
    for (const raw of file.patch.split("\n")) {
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(raw)
      if (match) {
        left = +match[1]
        right = +match[2]
        hunk++
        rows.push({ type: "hunk", text: raw, index })
        continue
      }
      if (!hunk || !/^[ +\-]/.test(raw)) {
        if (raw) rows.push({ type: "hunk", text: raw, index })
        continue
      }
      const old = raw[0] !== "+" ? left++ : null
      const next = raw[0] !== "-" ? right++ : null
      const path = file.filename
      const anchor: Anchor = { path, side: next === null ? "LEFT" : "RIGHT", line: next ?? old!, hunk }
      rows.push({ type: "line", old, next, text: raw.slice(1), mark: raw[0], anchor, index })
      for (const [side, line] of [["LEFT", old], ["RIGHT", next]] as const) {
        if (line === null) continue
        for (const thread of byLine.get(key(path, side, line)) || []) rows.push({ type: "thread", thread, index })
      }
    }
  })
  return { rows, starts, files }
}

function range(first: Anchor | null | undefined, last: Anchor) {
  if (!first || first.path !== last.path || first.hunk !== last.hunk ||
      first.side !== last.side || first.line === last.line) return last
  return { ...last, start: Math.min(first.line, last.line), line: Math.max(first.line, last.line) }
}
function labelChanges(pr: Summary, selected: Set<string>) {
  const initial = new Set(pr.labels.map(l => l.id))
  const add = [...selected].filter(id => !initial.has(id))
  const remove = [...initial].filter(id => !selected.has(id))
  return { add, remove }
}
function mergeMethods(pr: Details) {
  const repo = pr.repository
  const methods: [Method, string, boolean][] = [
    ["squash", "Squash and merge", repo.squashMergeAllowed],
    ["merge", "Create a merge commit", repo.mergeCommitAllowed],
    ["rebase", "Rebase and merge", repo.rebaseMergeAllowed],
  ]
  return methods.filter(row => row[2])
}
function canMerge(pr: Details) {
  return !pr.isDraft && pr.mergeable !== "CONFLICTING" && mergeMethods(pr).length > 0 &&
    ["ADMIN", "MAINTAIN", "WRITE"].includes(pr.repository.viewerPermission)
}
function actionsJob(pr: Summary, check: Check) {
  const prefix = `https://github.com/${pr.repo}/actions/runs/`
  if (!check.detailsUrl?.startsWith(prefix)) return
  return /^\d+\/job\/(\d+)/.exec(check.detailsUrl.slice(prefix.length))?.[1]
}
export { age, status, checkStatus, filter, FILTERS, organizationName, readFilters, diffRows, range, labelChanges, mergeMethods, canMerge, actionsJob }
