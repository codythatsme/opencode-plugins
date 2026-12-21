import ui from "@opencode/ui"
import type { State, Safe, Checkout, PullRequest, Script } from "./types.ts"
interface CardModel {
  s: State
  script?: Script
  floating: boolean
  writing: boolean
  safe: Safe
  run(): void
  scriptMenu(): void
  gitMenu(): void
  git(name: string): void
  copy(): void
  open(pr: PullRequest): void
  prMenu(pr: PullRequest, key: string): void
  githubError(): void
  refresh(): void
}

// Leave a clear gutter around the centered transcript, including space for the left rail.
function fits(width = 0, height = 0) {
  return width >= 1400 && height >= 510
}

function quickAction(info: Checkout, prs: PullRequest[]) {
  if (!info.branch) return ["changes", "View changes"]
  if (info.files.length) return ["commit", "Commit changes"]
  if (info.behind) return ["pull", "Pull changes"]
  if (info.hasRemote && (info.ahead || !info.upstream) && info.head !== "(initial)") return ["push", "Push branch"]
  if (info.repo && !prs.length && info.head !== "(initial)" && !/^(main|master)$/.test(info.branch)) {
    return ["create", "Create pull request"]
  }
  return ["menu", "Git actions"]
}

function card(model: CardModel) {
  const { s, floating, script, writing, safe } = model
  const { info, prs } = s
  const icon = (name: string) => ui.icon(name, { size: 15, color: "icon-base" })
  const label = (text: string, opts: UiTextProps = {}) => ui.text(text, {
    size: 13, grow: 1, shrink: true, minW: 0, truncate: true, color: "text-chrome", ...opts,
  })
  function button(key: string, name: string, fn: () => unknown, children: UiNode[], overrides: UiBoxProps = {}) {
    return ui.row({
      key, role: "button", label: name, help: name, focusable: true,
      align: "center", h: 31, gap: 9, px: 8, radius: 6, minW: 0,
      hover: "surface-hover", press: "surface-press", cursor: "pointer",
      onPress: safe(fn), ...overrides,
    }, children)
  }
  const more = (key: string, text: string, fn: () => unknown) => button(key, text, fn, [icon("chevron-down")],
    { w: 29, px: 0, justify: "center", menuTrigger: true })
  const split = (main: UiNode, menu: UiNode) => ui.row({ w: "full", gap: 1, align: "center" }, [main, menu])
  const section = (children: UiNode[]) => ui.col({ w: "full", pad: 7, gap: 1 }, children)
  const scriptName = script ? `Run ${script.name}` : "Add project script"
  const first = section([
    ui.row({ h: 34, w: "full", pl: 8, pr: 3, align: "center", gap: 9, help: s.session.directory }, [
      icon("arrow-up-right"), label("Open in editor"), ui.openInButton({ key: "tt-open", path: "" }),
    ]),
    split(button("tt-script", script?.command || scriptName, model.run,
      [icon(script ? "tools-play" : "plus"), label(scriptName)], { grow: 1, shrink: true, label: scriptName }),
      more("tt-scripts-menu", "Project scripts", model.scriptMenu)),
  ])
  const blocks = [first]
  const git = []
  if (info) {
    const branch = info.branch || `Detached · ${info.head.slice(0, 7)}`
    const sync = `${info.ahead ? `↑${info.ahead}` : ""} ${info.behind ? `↓${info.behind}` : ""}`.trim()
    git.push(button("tt-branch", `Copy ${branch}`, model.copy, [
      icon("tools-branch"), label(branch, { mono: true, size: 12 }),
      ...(sync ? [ui.text(sync, { size: 11, color: "text-weak", tabular: true })] : []),
      ui.icon("copy", { size: 13, color: "icon-weak", revealOnHover: true }),
    ], { w: "full", hoverGroup: true }))
    const [action, name] = quickAction(info, prs)
    git.push(split(button("tt-git", name, () => action === "menu" ? model.gitMenu() : model.git(action),
      [icon("tools-commit"), label(writing ? "Working…" : name)],
      { grow: 1, shrink: true, disabled: writing }), more("tt-git-menu", "Git actions", model.gitMenu)))
    const changes = [icon("tools-changes"), label("Changes")]
    if (info.untracked) changes.push(ui.text(`${info.untracked} new`, { color: "text-weak", size: 11 }))
    if (info.added || info.removed || !info.untracked) {
      changes.push(ui.text(`+${info.added}`, { color: "status-success", mono: true, size: 12 }))
      changes.push(ui.text(`−${info.removed}`, { color: "status-danger", mono: true, size: 12 }))
    }
    git.push(button("tt-changes", `Review ${info.files.length} changed ${info.files.length === 1 ? "file" : "files"} · line counts exclude untracked files`,
      () => model.git("changes"), changes, { w: "full" }))
  } else if (s.error) {
    git.push(button("tt-error", s.error, model.refresh, [icon("refresh"), label("Retry Git status")], { w: "full" }))
  }
  if (git.length) blocks.push(ui.divider(), section(git))
  const rows = prs.map((pr, i) => {
    const key = `tt-pr-more-${i}`
    const color = pr.state === "Merged" ? "avatar-purple" : pr.state === "Open" ? "status-success" : "text-weak"
    const detail = [ui.text(`#${pr.number}`, { size: 11, mono: true, color: "text-weak" }),
      ui.text(pr.state, { size: 11, color })]
    if (pr.checks) detail.push(ui.text(pr.checks.label, { size: 11, color: pr.checks.color }))
    return split(button(`tt-pr-${i}`, `${pr.url}\n${pr.title}`, () => model.open(pr), [
      ui.icon("tools-pr", { color, size: 15 }),
      ui.col({ gap: 2, minW: 0, grow: 1, shrink: true, h: 34, justify: "center" }, [
        label(pr.title, { grow: 0, w: "full", lineHeight: 16 }),
        ui.row({ align: "center", gap: 8 }, detail),
      ]),
    ], { h: 44, shrink: true, grow: 1 }), more(key, `PR #${pr.number} actions`, () => model.prMenu(pr, key)))
  })
  if (!info && !s.error && s.info !== undefined && !prs.length) {
    rows.push(button("tt-link", "Link a GitHub pull request to this chat", () => model.git("link"),
      [icon("tools-pr"), label("Link pull request", { color: "text-weak" })], { w: "full" }))
  }
  if (s.githubError) rows.push(button("tt-gh-error", s.githubError, model.githubError,
    [icon("tools-pr"), label("GitHub unavailable", { color: "status-warning" })], { w: "full" }))
  if (rows.length) blocks.push(ui.divider(), section([
    ui.col({ w: "full", maxH: 145, scrollY: true, gap: 1 }, rows),
  ]))
  const style: UiBoxProps = {
    pin: floating ? { top: 98, right: 21 } : undefined,
    w: 264, fill: "surface-1", border: "border-base", borderWidth: 1,
    shadow: floating ? "raised" : "floating", radius: 13,
  }
  return ui.col({ ...style, key: "tt-card", role: "region", label: "Thread Tools" }, blocks)
}

export { card, fits, quickAction }
