import ui from "@opencode/ui"
import { flex, full, row, click, strong, title, text, muted, ellipsis, icon, button, tool, pill, empty, tabs, invocation } from "./widgets.ts"
import { filters, state, pending, updateSet, updateTargets } from "./model.ts"
import { visibility } from "./registry.ts"
import { form } from "./forms.ts"
import type { State, Actions, Navigation, Installed, Item } from "./types.ts"
type Controls = Actions & Navigation

function sidebar(s: State, a: Controls) {
  const count = pending(s).length
  return ui.col({ w: "full" }, [
    ui.row({ ...row, ...click, key: "sk-open", px: 8, h: 28, selected: s.open, label: "Skills",
      help: count ? `${count} skill updates available` : "Open Skills", onPress: () => a.toggle() }, [
      icon("library", s.open ? "icon-strong" : "text-muted"),
      ellipsis("Skills", { color: s.open ? "text-chrome" : "text-muted" }),
      ...(count ? [pill(count, "info")] : []),
      ui.surface({ key: "sk-hit", pin: { top: 0, bottom: 0, left: 0, right: 0 }, role: "none", onPointerUp: (event: SurfacePointerEvent) => {
        if (event.inside && event.button === "left") a.toggle(event.width)
      } }),
    ]),
  ])
}
function entry(s: State, a: Controls, item: Item, i: number) {
  const local = !!item.locations
  const unseen = local && visibility(s.registry, item)?.visible === false
  const manual = local && !item.enabled
  const active = s.item?.key === item.key
  const out = state(s, item, "outdated")
  const removed = state(s, item, "removed")
  const source = local ? item.conflict ? item.locations[0].label.split("/").slice(0, -1).join("/") :
    item.sources[0]?.source || item.locations[0].label.split("/").slice(0, -1).join("/") : item.source
  const amount = local ? item.locations.length : item.installs
  return ui.col({ w: "full", px: 9, py: 2 }, [
    ui.col({ ...click, key: `sk-item-${i}`, w: "full", fill: active ? "surface-selected" : undefined,
      label: item.id + ", " + source + (unseen ? ", " + filters.unseen : ""), gap: 7, radius: 8, px: 12, py: 11, onPress: () => a.select(i, true) }, [
      ui.row({ ...row, gap: 7 }, [
        icon(manual ? "book" : "skill", unseen ? "status-warning" : manual ? "icon-weak" : "status-success", 15),
        ellipsis(item.id, { ...strong, size: 14 }),
        ...(removed ? [pill("Removed", "warning")] : out ? [icon("update", "status-info")] :
          item.conflict ? [pill("Variant", "warning")] : manual ? [pill("Manual")] : []),
      ]),
      ui.row({ ...row, gap: 5 }, [
        ellipsis(source, { color: "text-muted", size: 12 }),
        ...(unseen ? [pill(filters.unseen, "warning")] :
          amount ? [muted(local ? amount + (amount === 1 ? " location" : " locations") : installs(amount), { size: 11, tabular: true })] : []),
      ]),
    ]),
  ])
}
function installs(n = 0) {
  return (n > 999999 ? (n / 1e6).toFixed(1) + "M" : n > 999 ? (n / 1e3).toFixed(1) + "K" : n) + " installs"
}
function topics(s: State) {
  return [ui.row({ align: "center", gap: 6, pt: 5 }, ["Design", "Testing", "Git"].map(topic =>
    button("topic-" + topic, topic, () => s.editors.query.SetText(topic), { variant: "outline", size: "small" })))]
}
function list(s: State, a: Controls, stamp: string, narrow: boolean, width: number) {
  const discover = s.tab === "discover"
  const updates = s.tab === "updates"
  const count = pending(s).length
  const field = discover ? s.editors.query : s.editors.search
  const warning = [s.error, ...s.library.warnings, ...s.notices].filter(Boolean)
  const nodes = [
    ui.row({ ...row, px: 18, h: 55, gap: 9 }, [
      icon("library", "text-strong", 19),
      ellipsis("Skills", { ...strong, size: 16, weight: "semibold", tracking: -0.3 }),
      s.loading ? ui.loader({}) : tool("refresh", "refresh", "Rescan skills and check for updates", a.refresh),
      button("new", "New skill", () => a.begin("create"), { icon: "plus", size: "small", disabled: s.loading || !s.library.dirs.length }),
      ...(narrow ? [tool("dismiss", "sk-close", s.returnLabel, a.close)] : []),
    ]),
    ui.row({ w: "full", px: 15 }, [tabs("tab", [
      ["installed", "Installed", s.library.items.length], ["discover", "Discover"], ["updates", "Updates", count || null],
    ], s.tab, a.tab)]),
    ui.divider(),
    ui.row({ ...row, px: 14, py: 12, gap: 6 }, [
      ui.field({ ...flex, key: "sk-search", editor: field, label: discover ? "Search skills.sh" : "Filter skills",
        placeholder: discover ? "Search skills.sh or paste a skill URL" : "Search skills, sources or paths",
        icon: "sk-find", clearable: !!field.Text(), keys: ["ArrowDown", "ArrowUp", "Escape", "Mod+R"] }),
      ...(!discover ? [tool("filter", "sk-filter", "Filter by location or status", a.chooseFilter,
        { menuTrigger: true, pressed: s.filter !== "all" })] : []),
    ]),
  ]
  if (!discover && s.filter !== "all") nodes.push(ui.row({ ...row, px: 16, pb: 6 }, [
    pill(filters[s.filter] || s.library.dirs.find(d => d.dir === s.filter)?.label || "Location"),
    tool("clear", "sk-close", "Clear filter", a.clear, { size: "small" }),
  ]))
  if (warning.length) nodes.push(ui.col({ w: "full", px: 17, pb: 10 }, [
    text(warning[0], { wrap: true, maxLines: 3, size: 12, color: "status-warning", help: warning.join("\n") }),
  ]))
  if (s.items.length) {
    const items = s.items
    nodes.push(ui.virtualList({ ...full, key: `sk-list-${s.tab}`, version: stamp, count: items.length, estimatedRowHeight: 70,
      scrollToIndex: s.index, rowKey: i => items[i].key, renderRow: i => entry(s,a,items[i],i) }))
  } else if (s.loading || updates && s.checking || discover && s.searching) {
    nodes.push(empty("loading", s.loading ? "Reading skills…" : discover ? "Searching skills.sh…" : "Checking sources…"))
  } else if (s.error) nodes.push(empty("library", "Couldn’t load skills", "", [button("retry", "Retry", a.refresh)]))
  else if (discover && s.searchError) nodes.push(empty("find", "Search failed", s.searchError, [button("retry", "Retry", a.discover)]))
  else if (discover && field.Text().trim().length < 2) nodes.push(empty("find", "Search the catalog", "Try a topic or enter owner/repo@skill.", topics(s)))
  else if (discover || field.Text() || s.filter !== "all") nodes.push(empty("find", "No matches", "Try another search.",
    discover ? topics(s) : [button("reset", "Clear filters", a.clear)]))
  else if (updates) nodes.push(empty("update", warning.length ? "Check incomplete" : "No updates found",
    "Only tracked skills with supported sources can be checked."))
  else nodes.push(empty("library", "Your library is empty", "Create a skill or install one from skills.sh.",
    [button("explore", "Discover skills", () => a.tab("discover"))]))
  const global = updateSet(s, "global").length
  const canUpdate = global || updateSet(s, "project").length
  nodes.push(ui.divider(), ui.row({ ...row, h: 48, px: 16 }, discover ?
    [icon("find"), ellipsis("skills.sh", { color: "text-muted" }), muted(`${s.items.length} result${s.items.length === 1 ? "" : "s"}`)] :
    [s.checking ? ui.loader({}) : icon("update", count ? "status-info" : "icon-weak"),
      ellipsis(s.checking ? "Checking sources…" : count ? `${count} update${count === 1 ? "" : "s"} available` :
        s.checked ? "Checked for updates" : `${s.library.items.length} skill${s.library.items.length === 1 ? "" : "s"}`, { color: "text-weak", size: 12 }),
      ...(s.checking ? [] : [updates && canUpdate ?
        button("update-all", "Update all…", () => a.begin("update", { all: true, scope: global ? "global" : "project" }), { size: "small" }) :
        button("check", count && !updates ? "Review" : "Check now", count && !updates ? () => a.tab("updates") : a.check,
          { size: "small", variant: "ghost", disabled: s.loading })])]))
  return ui.col({ w: narrow ? "full" : width, h: "full", clip: true, fill: "bg-weak", disabled: !!s.form || s.writing }, nodes)
}

function installed(s: State, a: Controls, item: Installed, width: number) {
  const registration = visibility(s.registry, item)
  const out = state(s,item,"outdated")
  const removed = state(s,item,"removed")
  const upToDate = state(s,item,"current")
  const pad = width < 520 ? 16 : 24
  const canUpdate = out && updateTargets(item, out.scope).length
  const top = [
    ui.row({ ...row, gap: 8 }, [
      text(item.id, { ...title, shrink: true, minW: 0 }),
      ...(item.conflict ? [pill("Variant " + item.digest.slice(0, 6), "warning")] : []),
    ]),
    ...(item.name !== item.id ? [muted(item.name, { wrap: true })] : []),
    text(item.description || "No description provided.", { lineHeight: 21, wrap: true }),
    ui.row({ ...row, pt: 2 }, [
      ...(!item.sources.length ? [pill("Local")] : []),
      ...(out ? [pill("Update available", "info")] : removed ? [pill("Removed upstream", "warning")] :
        upToDate ? [pill("Up to date", "success")] : item.sources.length ? [pill(s.checking ? "Checking…" : "Tracked")] : []),
      ellipsis(item.sources.map(e => e.source).join(" · ") || "No tracked source", { color: "text-muted", size: 12 }),
      ...(item.sources[0]?.supported ? [tool("source", "arrow-up-right", "View on skills.sh",
        () => a.external(`https://skills.sh/${item.sources[0].source}/${item.id}`), { size: "small" })] : []),
    ]),
  ]
  if (removed) top.push(muted("The CLI could no longer find this skill upstream. Your local files are intact.", { wrap: true }))
  if (registration?.visible === false) {
    const shared = s.library.dirs.find(d => d.primary && d.scope === "global")
    const installed = item.locations.some(l => l.root === shared?.dir)
    const hint = installed ? "Refresh to check again." : "Choose Copy to… → Universal to add it to the shared skills folder."
    top.push(text(registration.path ? "OpenCode uses a different file for this ID: " + registration.path :
      "OpenCode can’t find this skill. " + hint, { color: "status-warning", size: 13, wrap: true, lineHeight: 19 }))
  }
  if (s.registry === null) top.push(muted("Couldn’t check which skills OpenCode can load.", { wrap: true }))
  if (item.conflict) top.push(muted("Another version has different files. Changes here affect only the locations below.", { wrap: true }))
  if (!item.editable || item.problem) top.push(text(item.problem || "External links are read-only. Reveal the skill to edit its source.",
    { color: "status-warning", size: 12, wrap: true }))
  const places = [
    ui.row({ ...row }, [
      text("Locations", { ...strong, size: 14 }), pill(item.locations.length), ui.spacer(),
      button("copy-to", "Copy to…", () => a.begin("copy"), { size: "small", variant: "ghost", disabled: s.writing }),
    ]),
    ...item.locations.map((loc, i) => ui.row({ ...row, h: 32, gap: 5 }, [
      ui.row({ ...flex, ...click, key: "sk-location-" + i, h: 32, px: 6, gap: 8, align: "center",
        label: "Reveal " + loc.label, help: loc.file, onPress: () => a.reveal(loc.path) }, [
        icon("folder"), ellipsis(loc.label, { mono: true, size: 12, help: loc.path }),
      ]),
      ...(loc.link || loc.fileLink || loc.parentLinked ? [pill("Link")] : []),
      ...(registration?.active === loc ? [pill("OpenCode", "success")] :
        registration?.active && registration.active.file !== loc.file ? [pill("Other copy")] : []),
      tool("copy-" + i, "copy", "Copy path", () => a.copy(loc.path), { size: "small" }),
      button("remove-location-" + i, "Remove…", () => a.begin("remove", { location: loc }), {
        variant: "ghost", size: "small", label: "Remove " + loc.label,
        disabled: s.writing || loc.parentLinked, help: loc.parentLinked ? "Read-only folder" : "Remove only " + loc.label,
      }),
    ])),
  ]
  const body = [
    ui.col({ w: "full", gap: 10 }, top), ui.divider(),
    invocation(item.enabled, () => a.toggleModel(item), !item.editable || !!item.problem || s.writing,
      registration?.visible === false ? "This setting applies when OpenCode can load this copy." :
        !item.description ? "Add a description to make this skill discoverable in OpenCode." : undefined),
    ui.divider(), ui.col({ w: "full", gap: 4 }, places), ui.divider(),
    ui.col({ w: "full", gap: 14 }, [
      ui.row({ ...row }, [icon("book"), text("SKILL.md", { ...strong, mono: true, size: 13 })]),
      s.doc ? ui.markdown({ source: s.doc.body, selectable: true, size: 13, lineHeight: 21, w: "full" }) :
        s.readError ? muted(s.readError, { wrap: true, color: "status-danger" }) : ui.loader({}),
    ]),
  ]
  return ui.col({ ...full, key: "sk-installed" }, [
    ui.col({ ...full, key: "sk-body-" + item.key, scrollY: true, pad, gap: 19 }, body),
    ...(s.writeError ? [text(s.writeError, { px: pad, py: 6, color: "status-danger", wrap: true })] : []),
    ui.divider(),
    ui.row({ ...row, px: pad, h: 54 }, [
      button("remove", "Uninstall…", () => a.begin("remove"), { variant: "ghost", size: "small", disabled: s.writing }),
      ui.spacer(),
      button("edit", "Edit", () => a.begin("edit"), { size: "small", disabled: s.writing || !s.doc || !item.editable }),
      ...(canUpdate ? [button("update", "Update…", () => a.begin("update", { scope: out.scope }),
        { variant: "contrast", disabled: s.writing, size: "small", icon: "sk-update" })] : []),
    ]),
  ])
}

function detail(s: State, a: Controls, narrow: boolean, width: number) {
  const item = s.item
  const header = []
  if (narrow && !s.form) header.push(button("back", "Back", a.back, { variant: "ghost", size: "small", icon: "sk-back" }))
  else header.push(icon("library"))
  header.push(ellipsis(s.form ? "Skills" : s.tab === "discover" ? "skills.sh" : s.tab === "updates" ? "Updates" : "Installed skills",
    { weight: "medium", color: "text-weak" }))
  if (!s.form && s.library.hasBackups) header.push(button("backups", "Backups", () => a.backups(),
    { variant: "ghost", size: "small" }))
  if (!s.form && item?.locations) header.push(tool("reveal", "sk-folder", "Reveal skill in file manager", () => a.reveal(item.locations[0].path)))
  header.push(ui.col({ h: 16, w: 1, fill: "border-weak", mx: 4 }),
    s.form ? tool("dismiss", "sk-close", "Cancel", a.cancel, { disabled: s.writing }) :
    width < 480 ? tool("dismiss", "sk-close", s.returnLabel, a.close) :
      button("dismiss", s.returnLabel, a.close, { variant: "ghost", size: "small", icon: "sk-back" }))
  const content = s.form ? form(s, a, s.form) :
    item?.locations ? installed(s, a, item, width) :
    item ? form(s, a, { kind: "catalog", item, installs: installs(item.installs) }) :
    s.tab === "discover" ? empty("library", "Discover skills", "Search skills.sh to choose a skill and its install locations.") :
    s.loading ? empty("loading", "Loading library…") : empty("library", "Skills", "Select a skill to view its instructions and locations.")
  return ui.col({ key: "sk-detail", ...flex, h: "full", clip: true, fill: "bg-base" }, [
    ui.row({ ...row, h: 54, px: width < 480 ? 12 : 22 }, header), ui.divider(), content,
  ])
}
function workspace(s: State, a: Controls, stamp: string) {
  const narrow = s.width < 830
  const width = Math.round(Math.max(328, Math.min(s.width * 0.31, 404)))
  const nodes = []
  if (!narrow || !s.reveal) nodes.push(list(s,a,stamp,narrow,width))
  if (!narrow) nodes.push(ui.divider({ vertical: true }))
  if (!narrow || s.reveal) nodes.push(detail(s,a,narrow,s.width - (narrow ? 0 : width + 1)))
  return ui.frame({ key: "sk-workspace", w: "full", h: "full", direction: "row", clip: true, label: "Skills",
    role: "region", focusable: true, onPress: () => {}, focusReturn: "sk-open",
    keys: ["Escape","ArrowUp","ArrowDown","mod+f","mod+r","/"], onKey: e => a.key(e.keyName ?? "") }, nodes)
}
export { sidebar, workspace }
