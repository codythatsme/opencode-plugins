import ui from "@opencode/ui"
import { labelChanges, mergeMethods } from "./model.ts"
import { full, row, text, muted, ellipsis, icon, button, labelDot, tag } from "./widgets.ts"
import type { Actions, Form, ReviewEvent, State } from "./types.ts"

const REVIEWS: [ReviewEvent, string, string][] = [
  ["COMMENT", "Comment", "Leave feedback without approving or blocking the pull request."],
  ["APPROVE", "Approve", "Approve the changes at this commit."],
  ["REQUEST_CHANGES", "Request changes", "Explain what needs to change before merging."],
]
function choice(key: string, title: string, hint: string, selected: boolean, onPress: UiHandler, disabled: boolean) {
  return ui.row({ ...row, key, role: "button", label: title, focusable: true, radius: 8,
    fill: selected ? "surface-selected" : "surface-1", border: selected ? "border-base" : "border-weak",
    hover: "surface-hover", disabled, pad: 12, gap: 10, onPress }, [
    icon(selected ? "passed" : "none", selected ? "status-success" : "icon-weak"),
    ui.col({ ...full, gap: 4 }, [
      text(title, { weight: "medium", color: "text-strong" }),
      ...(hint ? [muted(hint, { wrap: true, lineHeight: 17 })] : []),
    ]),
  ])
}
function formView(s: State, a: Actions, f: Form) {
  const { pr, kind } = f
  const busy = !!s.writing
  const titles = {
    merge: "Merge pull request", close: "Close pull request", review: "Review changes",
    draft: pr.isDraft ? "Mark ready for review" : "Convert to draft",
    reply: "Reply to thread", inline: "Comment on changes", comment: "Add a comment", labels: "Edit labels",
  }
  let confirm = titles[kind]
  let valid = true
  const content = [
    text(titles[kind], { weight: "semibold", size: 20, color: "text-strong" }),
    ui.col({ w: "full", gap: 7, pad: 14, radius: 9, fill: "bg-weak", border: "border-weak" }, [
      text(pr.title, { size: 14, weight: "medium", wrap: true }),
      muted(`${pr.repo}#${pr.number}  ·  ${pr.headRefName} → ${pr.baseRefName}`, { mono: true, wrap: true }),
      muted(`As @${pr.viewer}  ·  ${pr.headRefOid.slice(0, 7)}`),
    ]),
  ]
  if (kind === "merge") {
    content.push(text(`This will merge the displayed revision into ${pr.baseRefName} on GitHub.`, { wrap: true }))
    if (pr.mergeStateStatus !== "CLEAN") content.push(text(`Merge status: ${pr.mergeStateStatus.toLowerCase()}. GitHub will enforce branch rules.`,
      { color: "status-warning", wrap: true }))
    for (const [method, label] of mergeMethods(pr)) {
      content.push(choice(`pr-method-${method}`, label, "", f.method === method,
        () => { f.method = method; a.fire() }, busy))
      if (f.method === method) confirm = label
    }
  } else if (kind === "close") {
    content.push(text("This closes the pull request without merging. The branch will be kept.", { wrap: true }))
  } else if (kind === "draft") {
    content.push(text(pr.isDraft ? "GitHub will mark the pull request ready and may notify code owners." :
      "This prevents merging until you mark the pull request ready again.", { wrap: true }))
  } else if (kind === "labels") {
    confirm = "Save labels"
    const changes = labelChanges(pr, f.selected)
    valid = !!(changes.add.length + changes.remove.length)
    if (!f.labels && !f.error) content.push(ui.loader({}))
    if (f.labels) {
      content.push(ui.row({ ...row }, [
        muted("Repository labels"), tag(`+${changes.add.length}  −${changes.remove.length}`),
      ]))
      if (!f.labels.length) content.push(muted("This repository has no labels."))
      for (const [index, label] of f.labels.entries()) content.push(ui.row({ ...row }, [
        ui.checkbox({ text: "", key: `pr-label-${index}`, label: label.name, disabled: busy, checked: f.selected.has(label.id),
          onChange: event => { if (event.checked) f.selected.add(label.id); else f.selected.delete(label.id); a.fire() } }),
        labelDot(label), ellipsis(label.name),
      ]))
    }
  } else {
    confirm = kind === "review" ? "Submit review" : kind === "reply" ? "Post reply" : "Post comment"
    if (kind === "review") {
      for (const [value, name, description] of REVIEWS) {
        if (pr.viewerDidAuthor && value !== "COMMENT") continue
        content.push(choice(`pr-review-${value}`, name, description, f.event === value,
          () => { f.event = value; a.fire() }, busy))
        if (f.event === value && value !== "COMMENT") confirm = name
      }
      if (pr.viewerDidAuthor) content.push(muted("GitHub only allows comment reviews on your own pull requests.", { wrap: true }))
    }
    if (f.anchor) {
      const { path, line, side, start } = f.anchor
      content.push(text(`${path}  ·  ${side === "LEFT" ? "old" : "new"}  ${start ? `${start}–` : ""}${line}`,
        { wrap: true, mono: true, color: "text-interactive" }))
      if (f.code) content.push(ui.col({ w: "full", fill: side === "LEFT" ? "status-danger-bg" : "status-info-bg", pad: 10, radius: 6 }, [
        text(f.code, { mono: true, wrap: true, size: 12, maxLines: 4, color: "text-strong" }),
      ]))
    }
    if (f.thread) content.push(muted(f.thread.comments.nodes[0].body, { wrap: true, maxLines: 5 }))
    const optional = kind === "review" && f.event === "APPROVE"
    valid = optional || !!s.message.Text().trim()
    content.push(ui.field({ key: "pr-message", editor: s.message, w: "full", label: "Message", multiline: true,
      minH: 100, maxH: 200, disabled: busy, keys: ["Escape"], placeholder: optional ? "Optional summary" : "Write a comment…" }))
  }
  if (f.error) content.push(text(f.error, { wrap: true, color: "status-danger", lineHeight: 19 }))
  return ui.col({ ...full, scrollY: true, pad: 20, align: "center" }, [
    ui.col({ w: "full", maxW: 600, gap: 14 }, [
      ...content,
      ui.row({ ...row, justify: "end", pt: 6 }, [
        button("pr-cancel", "Cancel", a.cancel, { variant: "ghost", disabled: busy }),
        button("pr-confirm", confirm, a.submit, { variant: kind === "close" ? "danger" : "contrast",
          disabled: busy || !valid, loading: busy }),
      ]),
    ]),
  ])
}
export { formView }
