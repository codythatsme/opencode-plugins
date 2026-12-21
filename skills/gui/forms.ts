import ui from "@opencode/ui"
import { flex, full, row, click, strong, title, text, muted, ellipsis, icon, button, pill, tabs, invocation } from "./widgets.ts"
import { destinations, updateSet, updateTargets } from "./model.ts"
import { visibility } from "./registry.ts"
import type { State, Actions, Form, Hit } from "./types.ts"

// Desktop's multiline textbox hit area is only as tall as the current lines.
// Forward clicks on the empty part of the field to the same editor.
function multiline(editor: Editor, props: Omit<UiFieldProps, "editor">) {
  return ui.col({ w: "full", cursor: "text", onPress: () => editor.Focus() }, [
    ui.field({ w: "full", editor, multiline: true, keys: ["Escape"], ...props }),
  ])
}
function choice(s: State, a: Actions, f: Form, key: string, value: string, name: string, hint: string, disabled = false) {
  const selected = f.selected.has(value)
  function toggle() {
    if (s.writing || disabled) return
    if (selected) f.selected.delete(value)
    else f.selected.add(value)
    f.error = ""
    a.fire()
  }
  return ui.row({ ...row, ...click, key, label: name, gap: 10, px: 10, py: 8, disabled: s.writing || disabled,
    fill: selected ? "surface-selected" : undefined, onPress: toggle }, [
    ui.checkbox({ key: key + "-box", label: name, text: "", checked: selected, onChange: toggle, disabled: s.writing || disabled }),
    ui.col({ ...flex, gap: 3 }, [text(name, { ...strong, w: "full", truncate: true, lineHeight: 17 }),
      muted(hint, { mono: true, truncate: true, w: "full", lineHeight: 16, help: hint })]),
  ])
}
function scopes(s: State, a: Actions, f: Form) {
  const values = (["global","project"] as const).filter(scope => {
    if (f.kind === "remove") return f.item.locations.some(l => l.scope === scope)
    if (f.kind === "update") return updateSet(s,scope).some(item => f.all || f.item.key === item.key)
    return s.library.dirs.some(root => root.scope === scope)
  })
  return ui.col({ w: "full", gap: 6 }, [
    tabs("scope", values.map(id => [id, id === "global" ? "Global" : "Project"]), f.scope, a.scope),
    ...(f.scope === "project" ? [muted(s.library.project, { wrap: true, mono: true })] : []),
  ])
}
function picker(s: State, a: Actions, f: Form) {
  const dirs = destinations(s,f)
  const shared = s.library.dirs.find(dir => dir.scope === f.scope && dir.primary)
  const hasShared = f.kind === "copy" && f.item.locations.some(l => l.root === shared?.dir && l.direct && !l.link)
  const count = f.selected.size
  const selected = s.library.dirs.filter(dir => f.selected.has(dir.dir)).map(dir => dir.label)
  const height = Math.min(288, Math.max(134, s.height * 0.29))
  const entries = dirs.map((dir, i) => choice(s,a,f,"sk-dest-" + i,dir.dir,
    dir.primary ? "Universal · shared folder" : dir.agents.join(", "),dir.label))
  return [
    ui.row({ ...row }, [text("Install locations", strong), pill(count), ui.spacer()]),
    scopes(s,a,f),
    ui.field({ w: "full", key: "sk-folder-search", editor: s.editors.folder, label: "Find location",
      placeholder: "Find an agent or directory", icon: "sk-find", clearable: !!s.editors.folder.Text(), keys: ["Escape"] }),
    ui.col({ w: "full", h: height, pad: 4, gap: 2, scrollY: true, radius: 8, border: "border-weak", fill: "bg-weak",
      key: "sk-dirs-" + f.scope + "-" + s.editors.folder.Text() },
      entries.length ? entries : [muted("No other locations match.", { pad: 10 })]),
    ...(count && (count > 1 || s.editors.folder.Text()) ?
      [muted("Selected: " + selected.join(", "), { wrap: true, maxLines: 3, help: selected.join("\n") })] : []),
    ...(hasShared || count > 1 && shared && f.selected.has(shared.dir) ?
      [ui.checkbox({ key: "sk-link", label: "Use symlinks", text: "Link other locations to the shared copy", checked: f.link,
        onChange: e => { f.link = !!e.checked; a.fire() } })] :
      [muted(shared && f.selected.has(shared.dir) ? "Agents that read .agents/skills share this installation." :
        "Each selected folder receives a separate copy.", { wrap: true })]),
  ]
}
const labels = {
  add: ["Install skill", "Install"], create: ["New skill", "Create skill"], copy: ["Copy skill", "Copy"],
  edit: ["Edit SKILL.md", "Save changes"], update: ["Update skills", "Update"], remove: ["Uninstall skill", "Uninstall"],
  toggle: ["Model invocation", "Apply"],
}
function form(s: State, a: Actions, f: Form | { kind: "catalog"; item: Hit; installs: string }) {
  const { kind, item } = f
  const ed = s.editors
  const busy = !!s.writing
  const nodes = []
  const detail = (hint: string) => muted(hint, { lineHeight: 18, wrap: true })
  if (kind === "catalog") {
    const match = s.library.items.find(it => it.id === item.id && it.sources.some(src => src.source === item.source))
    return ui.col({ ...full, key: "sk-catalog-" + item.key, pad: 24, scrollY: true, gap: 16 }, [
      ui.row({ ...row }, [icon("skill", "status-success", 22), text(item.id, { ...title, shrink: true })]),
      ui.row({ ...row }, [ellipsis(item.source, { mono: true }), ...(item.installs ? [pill(f.installs)] : [])]),
      ui.divider(),
      detail(item.preview?.description || "Review the skill and its security audits before installing. Skills can include scripts and instructions for your agents."),
      ui.row({ ...row }, [
        button("catalog-link", "View on skills.sh", () => a.external(item.url), { icon: "arrow-up-right", variant: "outline" }),
        button("install", match ? "Manage installed" : "Install…", () => {
          if (!match) return a.begin("add")
          a.clear()
          a.tab("installed")
          a.select(s.items.indexOf(match), true)
        }, { variant: "contrast", disabled: item.loading }),
      ]),
      detail("Default: ~/.agents/skills. You can change the scope and locations before installation."),
      ui.divider(),
      ui.row({ ...row }, [icon("book"), text("SKILL.md", { ...strong, mono: true }), ui.spacer(),
        button("preview", item.preview ? "Refresh preview" : "Preview instructions", () => a.preview(item),
          { loading: !!item.loading, disabled: !!item.loading, size: "small" })]),
      ...(item.error ? [text(item.error, { color: "status-warning", wrap: true })] : []),
      ...(item.preview?.files?.length ? [detail("Also included: " + item.preview.files.join(", "))] : []),
      ...(item.preview ? [ui.markdown({ source: item.preview.body, selectable: true, size: 13, lineHeight: 21, w: "full" })] :
        [detail("Preview downloads a temporary copy without adding it to any agent.")]),
    ])
  }
  const [heading, submit] = kind === "remove" && f.location ? ["Remove from this location?", "Remove"] : labels[kind]
  let valid = true
  nodes.push(text(kind === "update" && !f.all ? "Update skill" : heading, title))
  if (kind === "create") {
    const id = ed.id.Text().trim()
    const correct = /^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) && id.length <= 64
    valid = correct && !!ed.description.Text().trim() && !!ed.body.Text().trim()
    nodes.push(text("Skill ID", strong),
      ui.field({ key: "sk-id", editor: ed.id, label: "Skill ID", placeholder: "release-notes", w: "full", mono: true, keys: ["Escape"] }),
      ...(id && !correct ? [text("Use 1–64 lowercase letters, numbers and single hyphens.", { size: 12, color: "status-warning" })] : []),
      text("Description", strong),
      multiline(ed.description, { key: "sk-description", label: "Description", minH: 58, maxH: 104,
        placeholder: "What does this skill do, and when should the model use it?" }),
      text("Instructions", strong),
      multiline(ed.body, { key: "sk-instructions", label: "Instructions", mono: true,
        minH: 150, maxH: 300, placeholder: "Write the skill instructions in Markdown…" }),
      invocation(f.enabled, event => { f.enabled = !!event.checked; a.fire() }, busy), ui.divider())
  } else if (kind !== "update") nodes.push(text(item.id, { mono: true, color: "text-weak", wrap: true }))
  if (kind === "add") nodes.push(detail("Source: " + item.source))
  if (["create","add","copy"].includes(kind)) {
    nodes.push(...picker(s,a,f))
    valid = valid && f.selected.size > 0
  } else if (kind === "toggle" || kind === "edit") {
    if (kind === "edit") {
      valid = !!ed.body.Text().trim()
      nodes.push(multiline(ed.body, { key: "sk-editor", label: "SKILL.md", mono: true,
        lineNumbers: true, minH: Math.max(180, s.height - 370), maxH: Math.max(280, s.height - 280) }))
    }
    nodes.push(text(kind === "toggle" ? `Turn ${f.enabled ? "on" : "off"} for these files?` : "Files to save", strong))
    for (const file of new Set(item.locations.map(l => l.file))) nodes.push(muted(file, { mono: true, wrap: true }))
  } else if (kind === "remove") {
    if (f.location) {
      const loc = f.location
      nodes.push(text(loc.path, { mono: true, wrap: true, ...strong }),
        detail(loc.link ? "Only the symbolic link will be removed. Its target will stay in place." :
          loc.flat ? "Only this Markdown file will be removed." : "This skill folder and its supporting files will be removed."))
      if (item.locations.length > 1) nodes.push(detail("All other locations will be kept."))
      if (visibility(s.registry, item)?.active === loc) nodes.push(text("OpenCode currently loads this location.",
        { color: "status-warning", wrap: true }))
    } else {
      nodes.push(detail("Select the installations to remove. Removing a link keeps its target. Removing a folder includes its supporting files."),
        scopes(s,a,f))
      item.locations.filter(l => l.scope === f.scope).forEach((l,i) => nodes.push(choice(s,a,f,"sk-remove-" + i,l.path,
        l.parentLinked ? "Read-only folder" : l.link ? "Symbolic link" : l.flat ? "Markdown file" : "Skill folder", l.label,l.parentLinked)))
    }
    valid = f.selected.size > 0
  } else if (kind === "update") {
    nodes.push(detail("The CLI will replace the selected folders, including local edits. Linked locations follow their targets. Model invocation settings are preserved."),
      scopes(s,a,f))
    for (const [i,it] of f.items.entries()) {
      const targets = updateTargets(it, f.scope)
      const source = it.sources.find(src => src.scope === f.scope)
      const label = source && s.states[source.token]?.modified ? it.id + " · Local changes" : it.id
      nodes.push(choice(s,a,f,"sk-review-" + i,it.revision,label,targets.map(l => l.label).join(", ")))
    }
    valid = f.selected.size > 0
  }
  if (["remove","update","toggle","edit"].includes(kind)) nodes.push(detail("Previous files will be saved in the Skills backup folder."))
  return ui.col({ ...full, key: "sk-confirmation" }, [
    ui.col({ ...full, key: "sk-form-" + kind, scrollY: true, pad: 22, align: "center", disabled: busy }, [
      ui.col({ w: "full", maxW: kind === "edit" ? 980 : 680, gap: 13 }, nodes),
    ]),
    ...(f.error ? [text(f.error, { wrap: true, maxLines: 4, help: f.error, color: "status-danger", px: 20, py: 8 })] : []),
    ui.divider(),
    ui.row({ ...row, px: 20, h: 56 }, [
      ...(kind === "update" || kind === "remove" ? [muted(`${f.selected.size} selected`)] : []),
      ui.spacer(), button("cancel", "Cancel", a.cancel, { variant: "ghost", disabled: busy }),
      button("confirm", submit, a.submit, { variant: kind === "remove" ? "danger" : "contrast", disabled: busy || !valid, loading: busy }),
    ]),
  ])
}
export { form }
