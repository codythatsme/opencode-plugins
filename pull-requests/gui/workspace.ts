import ui from "@opencode/ui"
import { age, FILTERS } from "./model.ts"
import { flex, full, row, clickable, reviews, colors, text, muted, ellipsis, icon, tool, button, tag, avatar, ci, empty, tabs } from "./widgets.ts"
import { reader } from "./reader.ts"
import { formView } from "./forms.ts"
import type { Actions, State, Summary } from "./types.ts"

function sidebar(s: State, a: Actions) {
  const count = (s.counts.mine || 0) + (s.counts.reviews || 0)
  const scope = s.filters.organization ? ` · org:${s.filters.organization}` : ""
  const hint = s.error || (s.viewer ? `@${s.viewer}${scope} · ${s.counts.mine} authored · ${s.counts.reviews} to review` : "Open Pull Requests")
  return ui.col({ w: "full" }, [
    ui.row({ ...row, ...clickable, key: "pr-open", px: 8, gap: 8, h: 28, selected: s.open,
      label: `Pull Requests, ${count} open`, help: hint, onPress: () => a.toggle() }, [
      icon("pull", s.open ? "icon-strong" : "text-muted", 16),
      ellipsis("Pull Requests", { color: s.open ? "text-chrome" : "text-muted" }),
      ...(s.error ? [icon("failed", "status-warning", 14)] :
        s.viewer ? [tag(count, "text-muted", "surface-2", { tabular: true })] : []),
      // Surface pointer events report the actual row width, including after
      // a sidebar resize. The parent is the keyboard and accessibility target.
      ui.surface({ pin: { top: 0, bottom: 0, left: 0, right: 0 }, role: "none",
        onPointerUp: (event: SurfacePointerEvent) => {
          if (event.inside && event.button === "left") a.toggle(event.width)
        } }),
    ]),
  ])
}

function itemRow(s: State, a: Actions, item: Summary, i: number) {
  const active = s.item?.id === item.id
  const review = reviews[item.reviewDecision || ""]
  const info = []
  if (item.isDraft) info.push(tag("Draft"))
  else if (review) info.push(text(review[0], { color: colors[review[1]], size: 11, weight: "medium" }))
  else if (s.queue === "mine") info.push(muted(item.headRefName, { mono: true, size: 11, truncate: true, shrink: true, minW: 0 }))
  const author = s.queue === "reviews" ? [
    avatar(item.login, 16, item.avatarUrl), muted(`@${item.login}`, { size: 11, truncate: true, shrink: true, minW: 0 }),
  ] : []
  const count = item.comments.totalCount
  return ui.col({ w: "full", px: 9, py: 2 }, [
    ui.col({ ...clickable, w: "full", key: `pr-item-${i}`, gap: 6, radius: 8,
      fill: active ? "surface-selected" : undefined, px: 12, py: 11,
      label: `${item.repo} #${item.number} ${item.title}`, onPress: () => a.select(i, true) }, [
      ui.row({ ...row, gap: 6 }, [
        icon("pull", item.isDraft ? "icon-weak" : "status-success", 15),
        ellipsis(`${item.repo}  #${item.number}`, { size: 12, color: "text-muted" }),
        muted(age(item.updatedAt, s.now), { size: 11, tabular: true }),
      ]),
      text(item.title, { w: "full", wrap: true, maxLines: 2, size: 14, lineHeight: 19,
        color: "text-strong", weight: "medium", help: item.title.length > 68 ? item.title : undefined }),
      ui.row({ ...row, h: 17, gap: 6 }, [
        ...info, ...(info.length ? [ui.spacer(), ...author] : [...author, ui.spacer()]),
        ...(count ? [icon("bubble", "icon-weak", 13), muted(count, { size: 11 })] : []),
        ci(item.ci),
      ]),
    ]),
  ])
}

function inbox(s: State, a: Actions, version: string, narrow: boolean, width: number) {
  const disabled = !!s.form || !!s.writing
  const { organization } = s.filters
  const status = s.filters[s.queue]
  const filtered = status !== "all" || !!s.search.Text()
  const rows = [
    ui.row({ ...row, px: 19, h: 55, gap: 10 }, [
      icon("pull", "text-strong", 19),
      ellipsis("Pull Requests", { size: 16, weight: "semibold", color: "text-strong", tracking: -0.3 }),
      tool("pr-keys", "pr-keys", "Keyboard shortcuts", a.shortcuts, { disabled, menuTrigger: true }),
      s.loading ? ui.loader({}) : tool("pr-refresh", "refresh", "Refresh pull requests", a.refresh, { disabled }),
      ...(narrow ? [tool("pr-dismiss", "pr-close", s.returnLabel, a.close)] : []),
    ]),
    ui.row({ w: "full", px: 15 }, [tabs("pr-queue", [
      ["mine", "Mine", s.counts.mine], ["reviews", "Review requests", s.counts.reviews],
    ], s.queue, a.setQueue)]),
    ui.divider(),
    ui.row({ ...row, px: 14, py: 12, gap: 6 }, [
      ui.field({ key: "pr-search", editor: s.search, ...flex, label: "Search pull requests", icon: "pr-find",
        placeholder: "Search title, repo, # or branch", clearable: !!s.search.Text(), disabled,
        keys: ["ArrowDown", "ArrowUp", "Escape", "Alt+ArrowLeft", "Alt+ArrowRight", "Mod+R"] }),
      tool("pr-filters", "pr-filter", "Filter pull requests", a.filters,
        { menuTrigger: true, pressed: status !== "all" || !!organization, disabled }),
    ]),
  ]
  if (organization || status !== "all") rows.push(ui.row({ ...row, key: "pr-active-filters", px: 16, pb: 6, gap: 4 }, [
    ...(organization ? [
      ui.row({ ...clickable, key: "pr-org", label: `Change organization: ${organization}`, onPress: a.editOrganization,
        minW: 0, shrink: true }, [tag(`org:${organization}`, "text-interactive", "status-info-bg", { help: organization })]),
      tool("pr-clear-org", "pr-close", "Show all organizations", a.clearOrganization, { size: "small", disabled }),
    ] : []),
    ...(status !== "all" ? [
      tag(FILTERS[status], "text-muted"), tool("pr-clear", "pr-close", "Clear status filter", a.clearStatus, { size: "small", disabled }),
    ] : []),
  ]))
  if (s.error && s.items.length) rows.push(ui.col({ w: "full", px: 16, pb: 8 }, [
    text(s.error, { wrap: true, color: "status-warning", size: 12 }),
  ]))
  if (s.items.length) {
    const items = s.items
    rows.push(ui.virtualList({
      key: `pr-list-${s.queue}`, ...full, count: items.length, estimatedRowHeight: 100,
      version, scrollToIndex: s.index, rowKey: i => items[i].id,
      renderRow: i => itemRow(s, a, items[i], i),
    }))
  } else if (s.loading) rows.push(empty("Loading pull requests…", "", "loading"))
  else if (s.error) rows.push(empty("GitHub unavailable", s.error, "failed", button("pr-retry", "Retry", a.refresh)))
  else if (filtered) rows.push(empty("No matches", "Try another search or filter.", "pr-find",
    button("pr-reset", "Clear search and status", () => { a.clearStatus(); s.search.SetText("") })))
  else if (organization) rows.push(empty(s.queue === "mine" ? "No open pull requests" : "No reviews pending",
    `Showing only repositories owned by ${organization}.`, "passed", button("pr-edit-org", "Change organization", a.editOrganization)))
  else rows.push(empty(s.queue === "mine" ? "No open pull requests" : "No reviews pending",
    s.queue === "mine" ? "Your open PRs and drafts will appear here." : "You’re all caught up.", "passed"))
  if (s.counts[s.queue] > 1000) rows.push(muted("Showing GitHub’s first 1,000 results.", { px: 18, py: 5 }))
  if (s.viewer) rows.push(ui.divider(), ui.row({ ...row, key: "pr-account", px: 18, h: 48 }, [
    avatar(s.viewer, 21, s.data?.viewerAvatarUrl), ellipsis(`@${s.viewer}`, { size: 12, color: "text-weak" }),
    muted(filtered ? `${s.items.length} result${s.items.length === 1 ? "" : "s"}` :
      s.updated ? `Updated ${age(s.updated, s.now)}` : "GitHub CLI", { size: 11 }),
  ]))
  return ui.col({ w: narrow ? "full" : width, h: "full", fill: "bg-weak", clip: true, disabled }, rows)
}

function detail(s: State, a: Actions, version: string, narrow: boolean, available: number) {
  const item = s.item
  const header = []
  if (narrow && !s.form) header.push(button("pr-back", "Back", a.back, { variant: "ghost", size: "small" }))
  if (item) {
    header.push(icon("repo", "icon-weak"), ellipsis(`${item.repo}  /  #${item.number}`, { weight: "medium" }),
      tool("pr-copy", "copy", "Copy pull request URL", () => a.copy(item.url)),
      tool("pr-external", "arrow-up-right", "Open on GitHub", () => a.openURL(item.url)))
    if (s.pr && !s.form) header.push(tool("pr-more", "pr-more", "More pull request actions", a.more, { menuTrigger: true }))
  } else header.push(ui.spacer())
  header.push(ui.col({ h: 16, w: 1, fill: "border-weak", mx: 4 }),
    s.form ? tool("pr-dismiss", "pr-close", "Cancel", a.cancel, { disabled: s.writing }) :
      available < 560 ? tool("pr-dismiss", "pr-close", s.returnLabel, a.close) :
        button("pr-dismiss", s.returnLabel, a.close, { variant: "ghost", size: "small", icon: "pr-back" }))
  const other = s.queue === "mine" ? "reviews" : "mine"
  const content = s.form ? formView(s, a, s.form) :
    s.pr ? reader({ ...s, pr: s.pr }, a, version, available) :
    s.detailError ? empty("Couldn’t load this pull request", s.detailError, "failed", button("pr-retry-detail", "Refresh", a.refresh)) :
    s.error && item ? empty("Couldn’t reload pull request", s.error, "failed", button("pr-reload", "Retry", a.refresh)) :
    s.loading || item ? empty("Loading pull request…", "", "loading") :
    empty("Pull Requests", s.error ? "Check the GitHub CLI connection and refresh." :
      s.counts[other] ? `You have ${s.counts[other]} ${other === "mine" ? "open pull requests" : "review requests"}.` :
      "This inbox follows your GitHub account across repositories.", "pull",
      !s.error && s.counts[other] ? button("pr-switch", other === "mine" ? "View my pull requests" : "View review requests",
        () => a.setQueue(other), { variant: "outline" }) : null)
  return ui.col({ key: "pr-reader", ...flex, h: "full", clip: true, focusable: true, fill: "bg-base" }, [
    ui.row({ ...row, px: available < 520 ? 10 : 22, h: 54, gap: 6 }, header), ui.divider(), content,
  ])
}

function workspace(s: State, a: Actions, version: string) {
  const narrow = s.width < 840
  const width = Math.round(Math.min(400, Math.max(312, s.width * 0.29)))
  const children = []
  if (!narrow || !s.reveal) children.push(inbox(s, a, version, narrow, width))
  if (!narrow) children.push(ui.divider({ vertical: true }))
  if (!narrow || s.reveal) children.push(detail(s, a, version, narrow, s.width - (narrow ? 0 : width + 1)))
  return ui.frame({ key: "pr-workspace", w: "full", h: "full", direction: "row", clip: true,
    role: "region", label: "Pull Requests", focusable: true, onPress: () => {},
    focusReturn: "pr-open", keys: ["ArrowDown", "ArrowUp", "Home", "End", "Escape", "mod+f", "mod+r",
      "alt+ArrowLeft", "alt+ArrowRight", "j", "k", "/", "r", "d", "a", "o", "y",
      "[", "]", "shift+r", "c", "l", "s", "m", "x"],
    onKey: event => a.key(event.keyName ?? ""),
  }, children)
}
export { sidebar, workspace }
