import ui from "@opencode/ui"
import { age, checkStatus, canMerge, actionsJob } from "./model.ts"
import { flex, full, row, clickable, colors, reviews, text, muted, ellipsis, icon, tool, button, tag,
  avatar, ci, labelDot, changes, empty, tabs } from "./widgets.ts"
import type { Actions, Actor, Comment, Details, DiffRow, Review, State, Thread } from "./types.ts"
type Reader = State & { pr: Details }

function markdown(body: string) {
  return ui.markdown({ source: body, selectable: true, size: 13, lineHeight: 21, w: "full" })
}
function author(actor: Actor | null | undefined, time: string, now: number, label?: string) {
  const login = actor?.login || "ghost"
  return ui.row({ ...row, gap: 8 }, [
    avatar(login, 22, actor?.avatarUrl), text(login, { size: 13, weight: "medium", color: "text-strong", truncate: true, shrink: true }),
    ...(label ? [muted(label, { shrink: true, truncate: true })] : []),
    ui.spacer(), muted(age(time, now), { size: 11, help: time }),
  ])
}
function note(s: Reader, a: Actions, comment: Comment | Review, thread?: Thread) {
  const state = reviews[comment.state ?? ""]?.[0]
  const content = [author(comment.author, "submittedAt" in comment ? comment.submittedAt : comment.createdAt, s.now, state)]
  if (thread) {
    content.push(ui.row({ ...row }, [
      ellipsis(`${thread.path}${thread.line ? `:${thread.line}` : ""}`, { mono: true, size: 11, color: "text-weak" }),
      ...(thread.isOutdated || thread.isResolved ? [tag(thread.isOutdated ? "Outdated" : "Resolved")] : []),
    ]))
  }
  if (comment.body?.trim()) content.push(markdown(comment.body))
  if (thread) {
    for (const reply of thread.comments.nodes.slice(1)) {
      content.push(ui.divider(), author(reply.author, reply.createdAt, s.now), markdown(reply.body))
    }
    if (thread.comments.totalCount > thread.comments.nodes.length) content.push(muted("More replies on GitHub"))
    if (thread.viewerCanReply && comment.databaseId) content.push(ui.row({ w: "full", justify: "end" }, [
      button(`pr-reply-${comment.databaseId}`, "Reply", () => a.begin("reply", { replyTo: comment.databaseId, thread }),
        { size: "small", variant: "outline" }),
    ]))
  }
  return ui.col({ w: "full", gap: 10, pad: 14, border: "border-weak", radius: 9, fill: "surface-1" }, content)
}
function activity(s: Reader, a: Actions, wide: boolean) {
  const pr = s.pr
  const entries: { comment: Comment | Review; time: string; thread?: Thread }[] = [
    ...pr.comments.nodes.map(comment => ({ comment, time: comment.createdAt })),
    ...pr.reviews.nodes.filter(review => review.submittedAt && (review.body || review.state !== "COMMENTED"))
      .map(comment => ({ comment, time: comment.submittedAt })),
    ...pr.reviewThreads.nodes.filter(thread => thread.comments.nodes.length).map(thread => ({
      thread, comment: thread.comments.nodes[0], time: thread.comments.nodes[0].createdAt,
    })),
  ].sort((a, b) => a.time < b.time ? -1 : a.time === b.time ? 0 : 1)
  const nodes = [
    ui.col({ w: "full", gap: 14, pb: 6 }, [
      author(pr, pr.createdAt, s.now, "opened this pull request"),
      pr.body?.trim() ? markdown(pr.body) : muted("No description provided."),
    ]),
    ui.divider(),
    ui.row({ ...row, py: 2 }, [
      text("Activity", { weight: "semibold", size: 14, color: "text-strong" }), tag(entries.length),
      ui.spacer(), button("pr-add-comment", "Comment", () => a.begin("comment"),
        { variant: "ghost", size: "small", icon: "bubble" }),
    ]),
  ]
  if ([pr.comments, pr.reviews, pr.reviewThreads].some(group => group.nodes.length < group.totalCount)) {
    nodes.push(button("pr-older", "View earlier activity on GitHub", () => a.openURL(pr.url), { size: "small", variant: "outline" }))
  }
  if (!entries.length) nodes.push(muted("No comments or reviews yet."))
  for (const { comment, thread } of entries) nodes.push(note(s, a, comment, thread))
  return ui.col({ ...(wide ? flex : { w: "full" }), gap: 14 }, nodes)
}

function summary(s: Reader, a: Actions, wide: boolean) {
  const pr = s.pr
  const title = (label: string) => text(label, { color: "text-strong", size: 12, weight: "semibold" })
  const latest = new Map<string, { state: string; avatarUrl?: string | null }>()
  for (const review of pr.reviews.nodes) {
    if (review.author && review.state !== "PENDING") {
      latest.set(review.author.login, { state: review.state, avatarUrl: review.author.avatarUrl })
    }
  }
  for (const { requestedReviewer: reviewer } of pr.reviewRequests.nodes) {
    const name = reviewer?.login || reviewer?.name
    if (name) latest.set(name, { state: "REVIEW_REQUIRED", avatarUrl: reviewer?.avatarUrl })
  }
  const reviewRows = []
  for (const [name, { state, avatarUrl }] of latest) {
    const [label, kind] = reviews[state] || ["Reviewed", "none"]
    reviewRows.push(ui.row({ ...row, help: label }, [
      avatar(name, 20, avatarUrl), ellipsis(name, { size: 12 }), icon(kind, colors[kind], 15),
    ]))
  }
  const passed = pr.checks.filter(check => checkStatus(check) === "passed").length
  const conflict = pr.mergeable === "CONFLICTING"
  const group = (nodes: UiNode[]) => ui.col({ w: "full", gap: 10 }, nodes)
  const labels = pr.labels.map(label => ui.row({ gap: 5, align: "center", h: 21, px: 7, radius: 6,
    border: "border-weak", minW: 0, shrink: true }, [
    labelDot(label), text(label.name, { size: 11, truncate: true, shrink: true }),
  ]))
  const rows = [
    group([
      title("Status"),
      ui.row({ ...row, ...clickable, key: "pr-status", label: "View checks", onPress: () => a.tab("checks") }, [
        ci(pr.ci), muted(pr.checks.length ? `${passed} of ${pr.checks.length} checks passed` : "No checks", { shrink: true }),
      ]),
      ui.row({ ...row }, [
        icon("merge-pr", conflict ? "status-danger" : "icon-weak"),
        muted(conflict ? "Merge conflicts" : pr.mergeable === "MERGEABLE" ? "No conflicts" : "Mergeability unknown",
          { color: conflict ? "status-danger" : "text-weak", shrink: true }),
      ]),
      ...(pr.reviewDecision && reviews[pr.reviewDecision] ? [ui.row({ ...row }, [
        icon("bubble", "icon-weak", 15), muted(reviews[pr.reviewDecision][0]),
      ])] : []),
    ]),
    ui.divider(),
    group([title("Reviewers"), ...(reviewRows.length ? reviewRows : [muted("None requested")])]),
    ui.divider(),
    group([
      ui.row({ ...row }, [title("Labels"), ui.spacer(),
        ...(pr.viewerCanLabel ? [tool("pr-labels", "plus", "Edit labels", () => a.begin("labels"), { size: "small" })] : [])]),
      labels.length ? ui.row({ ...row, wrap: true, gap: 5 }, labels) : muted("No labels"),
    ]),
    ui.divider(),
    group([
      title("Changes"),
      ui.row({ ...row, ...clickable, key: "pr-changes", label: "Open changed files", onPress: () => a.tab("files") }, [
        icon("pr-diff", "icon-weak"), muted(`${pr.changedFiles} files · ${pr.commits.totalCount} commits`),
      ]),
      changes(pr, true),
    ]),
  ]
  return ui.col({ w: wide ? 208 : "full", gap: 17, px: 15, py: 16, radius: 10,
    fill: "bg-weak", border: "border-weak" }, rows)
}

function overview(s: Reader, a: Actions, width: number) {
  const wide = width > 730
  return ui.frame({ ...full, key: `pr-overview-${s.pr.id}`, scrollY: true, direction: wide ? "row" : "col",
    align: "start", gap: 26, px: width < 500 ? 16 : 26, py: 24 }, [activity(s, a, wide), summary(s, a, wide)])
}

function checks(s: Reader, a: Actions) {
  const pr = s.pr
  if (!pr.checks.length) return empty("No checks reported", "GitHub has no checks for this commit.", "none")
  const content: UiNode[] = []
  for (const kind of ["failed", "pending", "passed"] as const) {
    const group = pr.checks.filter(check => checkStatus(check) === kind)
    if (!group.length) continue
    content.push(ui.row({ ...row, pt: 10, pb: 4 }, [
      icon(kind, colors[kind]), text(`${group.length} ${kind}`, { weight: "semibold" }),
    ]))
    for (const check of group) {
      const key = `pr-job-${content.length}`
      const expanded = s.job?.check === check
      const url = check.detailsUrl || check.targetUrl
      const label = check.name || check.context
      const subtitle = check.conclusion || check.state || check.status || "unknown"
      const lines: UiNode[] = [ui.row({ ...row }, [
        ui.row({ ...row, ...flex, ...(check.id ? clickable : {}), key, label, h: 36,
          onPress: check.id ? () => a.job(check) : undefined }, [
          ...(check.id ? [icon(expanded ? "chevron-down" : "chevron-right", "icon-weak", 14)] : []),
          ellipsis(label, { weight: "medium" }), muted(subtitle.toLowerCase().replace(/_/g, " "), { color: colors[kind] }),
        ]),
        ...(url ? [tool(`${key}-external`, "arrow-up-right", "Open check", () => a.openURL(url))] : []),
      ])]
      if (expanded && s.job) {
        const job = s.job
        if (job.busy) lines.push(ui.loader({}))
        if (job.error) lines.push(text(job.error, { wrap: true, color: "status-danger", size: 12 }))
        for (const step of job.steps || []) {
          const type = checkStatus(step)
          lines.push(ui.row({ ...row, pl: 20, py: 2 }, [
            icon(type, colors[type], 14), muted(step.number, { mono: true }), ellipsis(step.name, { size: 12 }),
          ]))
        }
        if (!job.busy && !job.steps?.length && !job.error) lines.push(muted("No job steps reported."))
        if (kind === "failed" && actionsJob(pr, check)) {
          if (job.logs) lines.push(ui.col({ w: "full", maxH: 310, scrollY: true, fill: "bg-base", pad: 12, radius: 6 }, [
            text(job.logs, { mono: true, size: 11, lineHeight: 16, wrap: true, selectable: true }),
          ]))
          else lines.push(button("pr-logs", "Show failed step logs", () => a.job(check, true), { disabled: job.busy, size: "small" }))
        }
      }
      content.push(ui.col({ w: "full", gap: 6, px: 12, pt: 2, pb: expanded ? 12 : 2,
        radius: 8, border: "border-weak", fill: "surface-1" }, lines))
    }
  }
  return ui.col({ ...full, key: `pr-checks-${pr.id}`, scrollY: true, pad: 20, gap: 7 }, content)
}

function diffRow(s: Reader, a: Actions, entry: DiffRow, i: number) {
  const { type } = entry
  if (type === "file") return ui.row({ ...row, h: 42, px: 15, fill: "surface-2" }, [
    icon("pr-diff"), ellipsis(entry.file.filename, { size: 12, mono: true, weight: "medium" }),
    tag(entry.file.status), changes(entry.file),
  ])
  if (type === "notice") return button(`pr-patch-${i}`, entry.text, () => a.openURL(`${s.pr.url}/files`), { variant: "ghost" })
  if (type === "thread") return ui.col({ w: "full", px: 16, py: 8 }, [note(s, a, entry.thread.comments.nodes[0], entry.thread)])
  if (type === "hunk") return ui.row({ ...row, px: 15, py: 6, fill: "status-info-bg" }, [
    ellipsis(entry.text, { color: "text-weak", mono: true, size: 11 }),
  ])
  const { old, next, anchor, mark } = entry
  const added = mark === "+"
  const deleted = mark === "-"
  const fill = added ? "status-success-bg" : deleted ? "status-danger-bg" : undefined
  const number = (n: number | null) => muted(n || "", { w: 37, textAlign: "end", mono: true, size: 11, lineHeight: 19 })
  return ui.row({ ...clickable, w: "full", radius: 0, hoverGroup: true, gap: 4, py: 1, pr: 10, key: `pr-line-${i}`,
    fill: s.diff?.files && s.diff.start === anchor ? "surface-selected" : fill, label: `Comment on ${anchor.path}:${anchor.line}`,
    onPress: event => a.line(anchor, event.shift, entry.text) }, [
    number(old), number(next), ui.col({ w: 16, h: 19, center: true }, [
      ui.icon("plus", { color: "text-interactive", size: 13, revealOnHover: true }),
    ]),
    text(mark, { size: 12, w: 10, mono: true, color: added ? "status-success" : "status-danger", lineHeight: 19 }),
    text(entry.text.replace(/\t/g, "    ") || " ", { ...flex, color: "text-strong", mono: true, size: 12, wrap: true, lineHeight: 19 }),
  ])
}

function files(s: Reader, a: Actions, version: string) {
  const diff = s.diff
  if (!diff || diff.loading) return empty("Loading changed files…", "", "loading")
  if (!diff.files) return empty("Couldn’t load changes", diff.error, "failed", button("pr-retry-diff", "Retry", a.loadDiff))
  if (!diff.files.length) return empty("No changed files")
  const first = diff.starts[s.file] ?? 0
  const end = s.file === -1 ? diff.rows.length : diff.starts[s.file + 1] ?? diff.rows.length
  return ui.col({ ...full }, [
    ui.row({ ...row, px: 14, py: 10 }, [
      ui.select({ key: "pr-file", ...flex, value: String(s.file),
        options: [{ value: "-1", label: `All ${diff.files.length} files` },
          ...diff.files.map((file, i) => ({ value: String(i), label: file.filename }))],
        onChange: event => a.jump(Number(event.value)) }),
      ...(s.file >= 0 ? [muted(`${s.file + 1} / ${diff.files.length}`)] : []),
      tool("pr-prev-file", "chevron-left", s.file === 0 ? "All files" : "Previous file", () => a.jump(s.file - 1), { disabled: s.file < 0 }),
      tool("pr-next-file", "chevron-right", "Next file", () => a.jump(s.file + 1), { disabled: s.file === diff.files.length - 1 }),
    ]),
    ui.row({ ...row, px: 16, pb: 10 }, [
      ellipsis(diff.start ? `Range starts at ${diff.start.line}. Select another line on the same side.` :
        "Click a line to comment. Shift-click to start a range.", { size: 11, color: "text-weak" }),
      ...(diff.start ? [button("pr-clear-start", "Cancel range", () => { diff.start = null; a.fire() }, { size: "small" })] : []),
    ]),
    ...(diff.files.length < s.pr.changedFiles ? [muted("GitHub omitted some files. Open the full diff on GitHub.", { px: 16 })] : []),
    ui.virtualList({ key: `pr-diff-${s.pr.id}-${s.file}`, ...full, count: end - first, estimatedRowHeight: 23,
      version, renderRow: i => ui.col({ w: "full" }, [diffRow(s, a, diff.rows[first + i], first + i)]),
    }),
  ])
}

function reader(s: Reader, a: Actions, version: string, width: number) {
  const pr = s.pr
  const tight = width < 560
  const short = s.height < 580
  const inset = width < 500 ? 14 : 24
  const footer = [
    button("pr-comment", "Comment", () => a.begin("comment"), { variant: "outline", icon: tight ? undefined : "bubble" }),
    button("pr-review", "Review", () => a.begin("review"), { variant: pr.viewerDidAuthor ? "outline" : "contrast" }),
  ]
  if (pr.isDraft && pr.viewerCanUpdate) footer.push(button("pr-ready", tight ? "Ready" : "Ready for review",
    () => a.begin("draft"), { variant: "contrast" }))
  else if (canMerge(pr)) footer.push(button("pr-merge", "Merge", () => a.begin("merge"),
    { variant: pr.viewerDidAuthor ? "contrast" : "outline", icon: tight ? undefined : "merge-pr" }))
  const header = [
    text(pr.title, { size: short ? 16 : tight ? 18 : 22, weight: "semibold", color: "text-strong",
      tracking: -0.4, maxLines: short ? 1 : 2, w: "full", wrap: true, help: pr.title }),
  ]
  if (!short) header.push(ui.row({ ...row, gap: 8 }, [
    pr.isDraft ? tag("Draft") : tag("Open", "status-success", "status-success-bg"),
    ui.row({ ...clickable, gap: 6, shrink: true, minW: 0, align: "center", label: "Copy branch",
      key: "pr-head", help: `Copy ${pr.headRefName}`, onPress: () => a.copy(pr.headRefName) }, [
      tag(pr.headRefName, "text-interactive", "status-info-bg", { mono: true }), muted("→"),
      tag(pr.baseRefName, "text-base", "surface-2", { mono: true }),
    ]),
    ...(!tight ? [muted(`·  ${pr.headRefOid.slice(0, 7)}`, { mono: true, size: 11 })] : []),
  ]))
  header.push(ui.row({ ...row, pt: short ? 0 : 6 }, [
    tabs("pr-tab", [
      ["overview", "Overview", null, tight ? null : icon("bubble", "icon-weak", 15)],
      ["files", "Files", pr.changedFiles, tight ? null : icon("pr-diff", "icon-weak", 15)],
      ["checks", "Checks", pr.checks.length, tight ? null : ci(pr.ci)],
    ], s.tab, a.tab),
    ui.spacer(), ...(!tight ? [changes(pr, width > 660)] : []),
  ]))
  return ui.col({ ...full, key: `pr-details-${pr.id}` }, [
    ui.col({ w: "full", pt: short ? 10 : 18, gap: short ? 5 : 12, px: inset }, header),
    ui.divider(),
    s.tab === "overview" ? overview(s, a, width) : s.tab === "files" ? files(s, a, version) : checks(s, a),
    ui.divider(),
    ui.row({ ...row, h: short ? 46 : 60, px: inset, gap: 8, justify: "end" }, [
      ...(!tight ? [ellipsis(pr.mergeable === "CONFLICTING" ? "Resolve conflicts before merging" :
        `Updated ${age(pr.updatedAt, s.now)}`, { size: 12, color: "text-weak" })] : []),
      ...footer,
    ]),
  ])
}
export { reader }
