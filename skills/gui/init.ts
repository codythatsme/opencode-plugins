import plugin from "@opencode/plugin"
import { bridge } from "./bridge.ts"
import { mount } from "./page.ts"
import { filter, filters, updateSet } from "./model.ts"
import { registry } from "./registry.ts"
import type { Actions, State, Input, Replies, Write, Library, Form, FormOptions, Hit, Installed, Scope } from "./types.ts"

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export default plugin.defineWindow(ctx => {
  const worker = bridge(ctx.GetService("Process"), ctx.GetService("App").PluginDataDir())
  const changed = ctx.CreateSignal<[]>()
  const Menu = ctx.GetService("Menu")
  const Toast = ctx.GetService("Toast")
  const System = ctx.GetService("System")
  const Server = ctx.GetService("Server")
  const editors = {
    search: ctx.CreateEditor(), query: ctx.CreateEditor(), id: ctx.CreateEditor(),
    description: ctx.CreateEditor(), body: ctx.CreateEditor(), folder: ctx.CreateEditor(),
  }
  const empty = (): Library => ({ items: [], dirs: [], warnings: [] })
  const s: State = {
    returnLabel: "Back",
    editors, open: false, tab: "installed", filter: "all", index: -1, items: [], library: empty(),
    hits: [], states: {}, notices: [], project: null, width: 1100, height: 750,
  }
  let disposed = false
  let scan = 0, lookup = 0, selection = 0, checks = 0, lastCheck = 0, registrations = 0
  let draft: Pick<Input, "id" | "description" | "body" | "enabled"> | null = null
  const edits = new Map<string, string>()
  const fire = () => { if (!disposed) changed.Fire() }
  const busy = () => !!s.form || s.writing
  const run = <K extends keyof Replies>(action: K, args?: Input) => worker(action, { project: s.project, ...args })
  const focus = (field: Editor) => task.defer(() => { if (s.open && !disposed) field.Focus() })

  function select(index: number, reveal = false) {
    if (busy()) return
    const item = s.items[index]
    s.index = item ? index : -1
    if (!item) s.reveal = false
    else if (reveal) s.reveal = true
    const same = item?.revision && s.item?.revision === item.revision
    s.item = item
    if (same && s.doc) return fire()
    const attempt = ++selection
    s.doc = null
    s.readError = ""
    fire()
    if (!item?.revision) return
    task.delay(0.08, async () => {
      if (attempt !== selection || disposed) return
      try {
        const doc = await run("read", { revision: item.revision })
        if (attempt === selection) s.doc = doc
      } catch (error) { if (attempt === selection) s.readError = errorText(error) }
      fire()
    })
  }
  function apply(id?: string, path?: string | null) {
    if (busy()) return
    s.items = filter(s)
    const index = s.items.findIndex(it => id ? it.id === id && (!path || it.locations?.some(l => l.path === path)) : it.key === s.item?.key)
    select(Math.max(0, index))
  }
  async function check() {
    if (s.checking || s.writing || s.loading) return
    const attempt = ++checks
    s.checking = true
    s.notices = []
    fire()
    try {
      const result = await run("check")
      if (attempt !== checks || disposed) return
      s.states = result.states
      s.notices = result.warnings
      lastCheck = System.Now()
      s.checked = true
    } catch (error) { if (attempt === checks) s.notices = [errorText(error)] }
    finally {
      if (attempt === checks) {
        s.checking = false
        if (s.tab === "updates") apply()
        fire()
      }
    }
  }
  async function checkVisibility() {
    const attempt = ++registrations
    const paths = await registry(Server, s.project)
    if (attempt !== registrations || disposed || !s.open) return
    s.registry = paths
    if (s.filter === "unseen") {
      if (!paths) s.filter = "all"
      if (!s.loading) apply()
    }
    fire()
  }
  async function refresh(force = false, id?: string, path?: string | null) {
    if (busy()) return
    const attempt = ++scan
    s.loading = true
    s.error = ""
    checkVisibility()
    fire()
    try {
      const library = await run("list")
      if (attempt !== scan || disposed) return
      s.library = library
      s.loading = false
      apply(id, path)
      const hasSources = library.items.some(it => it.sources.some(src => src.supported))
      if (hasSources && (force || !s.checked || System.Now() - lastCheck > 900000)) check()
    } catch (error) {
      if (attempt === scan) { s.error = errorText(error); s.loading = false; fire() }
    }
  }
  function discover(immediate = false) {
    if (busy() || s.tab !== "discover") return
    const attempt = ++lookup
    const query = editors.query.Text().trim()
    s.searchError = ""
    s.searching = query.length >= 2
    s.hits = []
    apply()
    if (!s.searching) return
    task.delay(immediate ? 0 : 0.38, async () => {
      if (attempt !== lookup || disposed) return
      try {
        const hits = await run("search", { query })
        if (attempt === lookup) s.hits = hits
      } catch (error) {
        if (attempt === lookup) s.searchError = errorText(error)
      } finally {
        if (attempt === lookup) { s.searching = false; apply() }
      }
    })
  }
  async function preview(item: Hit) {
    if (item.loading || busy()) return
    item.loading = true
    item.error = ""
    fire()
    try { item.preview = await run("preview", { spec: item.key }) }
    catch (error) { item.error = errorText(error) }
    finally { item.loading = false; fire() }
  }
  function tab(name: State["tab"]) {
    if (busy()) return
    if (s.tab !== name) editors.search.SetText("")
    s.tab = name
    s.filter = "all"
    s.reveal = false
    apply()
    if (name === "discover") {
      if (!s.hits.length) discover()
      focus(editors.query)
    } else if (name === "updates" && !s.checked) check()
  }
  async function chooseFilter() {
    const locations = s.library.dirs.filter(root => s.library.items.some(it => it.locations.some(l => root.dir === l.root)))
    const id = await Menu.OpenAsync({ anchorKey: "sk-filter", label: "Filter skills", align: "end", minWidth: 195, items: [
      ...Object.entries(filters).map(([id,title]) => ({ id, title, checked: id === s.filter, enabled: id !== "unseen" || !!s.registry })),
      { kind: "separator" }, ...locations.map(root => ({ id: root.dir, title: root.label, checked: s.filter === root.dir })),
    ] })
    if (!s.open || busy() || !id) return
    s.filter = id
    apply()
  }
  function scope(value: Scope) {
    const f = s.form
    if (!f || s.writing) return
    f.scope = value
    f.error = ""
    if (f.kind === "remove") {
      const { location } = f
      f.selected = new Set(f.item.locations.filter(l => !l.parentLinked && l.scope === value &&
        (!location || l.path === location.path)).map(l => l.path))
    } else if (f.kind === "update") {
      f.items = f.all ? updateSet(s, value) : [f.item]
      f.selected = new Set(f.items.map(it => it.revision))
    } else {
      const primary = s.library.dirs.find(dir => dir.scope === value && dir.primary)
      f.selected = new Set(primary && !(f.kind === "copy" && f.item.locations.some(l => l.root === primary.dir)) ? [primary.dir] : [])
      editors.folder.SetText("")
    }
    fire()
  }
  function begin(kind: Write, extra: FormOptions = {}) {
    if (busy() || s.loading || !s.open) return
    const item = s.item
    const defaults = { enabled: true, link: true, scope: "global" as Scope, selected: new Set<string>(), items: [], ...extra }
    let f: Form
    if (kind === "create") f = { ...defaults, kind }
    else if (kind === "add") {
      if (!item || item.locations) return
      f = { ...defaults, kind, item }
    } else {
      if (!item?.locations || (kind === "edit" && !s.doc)) return
      f = { ...defaults, kind, item }
    }
    s.form = f
    s.reveal = true
    s.writeError = ""
    if (kind === "create") {
      editors.id.SetText(draft?.id || "")
      editors.description.SetText(draft?.description || "")
      editors.body.SetText(draft?.body || "")
      f.enabled = draft?.enabled ?? true
      focus(editors.id)
    }
    if (f.kind === "edit" && s.doc) {
      editors.body.SetText(edits.get(f.item.revision) ?? s.doc.raw)
      focus(editors.body)
    }
    scope(f.kind === "remove" ? f.location?.scope ?? f.item.locations[0].scope : extra.scope ?? "global")
  }
  function cancel(saveDraft = false) {
    if (s.writing) return
    if (s.form?.kind === "create") {
      draft = saveDraft ? { id: editors.id.Text(), description: editors.description.Text(), body: editors.body.Text(), enabled: s.form.enabled } : null
      s.reveal = false
    }
    if (s.form?.kind === "edit") {
      const id = s.form.item.revision
      if (saveDraft && editors.body.Text() !== s.doc?.raw) edits.set(id, editors.body.Text())
      else edits.delete(id)
    }
    s.form = null
    apply()
    fire()
  }
  async function write(kind: Write, input: Input) {
    if (s.writing || !s.open) return
    const form = s.form
    const item = form?.item || s.item
    const project = s.project
    s.writing = true
    s.writeError = ""
    if (form) form.error = ""
    fire()
    try {
      const result = await run(kind, input)
      if (disposed) return
      s.writing = false
      Toast.Success(({ add: "Skill installed", create: "Skill created",
        remove: form?.kind === "remove" && form.location ? "Removed " + form.location.label : "Uninstalled", edit: "Saved changes",
        update: "Skills updated", copy: "Skill copied", toggle: input.enabled ? "Model invocation on" : "Manual invocation only" })[kind])
      if (kind === "create") draft = null
      if (kind === "edit" && item?.revision) edits.delete(item.revision)
      s.form = null
      if (!s.open) return
      if (project !== s.project) return refresh(true)
      if (["add","create","copy"].includes(kind)) {
        s.tab = "installed"
        s.filter = "all"
        editors.search.SetText("")
        s.reveal = true
      }
      const recheck = ["add","remove","update"].includes(kind)
      if (recheck) { checks++; s.checking = false; s.checked = false }
      const path = ["edit", "toggle", "copy"].includes(kind) ? item?.locations?.[0].path : null
      await refresh(recheck, result.id, path)
    } catch (error) {
      s.writing = false
      if (!s.open || project !== s.project) {
        s.form = null
        Toast.Error("Skills", errorText(error))
        if (s.open) refresh(true)
      }
      else if (form) form.error = errorText(error)
      else s.writeError = errorText(error)
    } finally { fire() }
  }
  function submit() {
    const f = s.form
    if (!f || s.writing) return
    const values = [...f.selected]
    write(f.kind, { revision: f.item?.revision, scope: f.scope, enabled: f.enabled, link: f.link, confirmLinks: true,
      ...(["copy", "add", "create"].includes(f.kind) ? { roots: values } : {}),
      ...(f.kind === "create" ? { id: editors.id.Text(), description: editors.description.Text(), body: editors.body.Text() } : {}),
      ...(f.kind === "add" ? { spec: f.item.key, digest: f.item.preview?.digest } : {}),
      ...(f.kind === "edit" ? { text: editors.body.Text() } : {}),
      ...(f.kind === "remove" ? { paths: values } : {}),
      ...(f.kind === "update" ? { revisions: values } : {}) })
  }
  function toggleModel(item: Installed) {
    if (!item.editable || item.problem || busy()) return
    if (item.locations.some(l => l.fileLink) || new Set(item.locations.map(l => l.file)).size > 1)
      return begin("toggle", { enabled: !item.enabled })
    write("toggle", { revision: item.revision, enabled: !item.enabled })
  }
  function key(name: string) {
    const k = name.toLowerCase()
    if (!s.open || s.writing) return
    if (s.form) {
      if (k === "escape") cancel(true)
      return
    }
    const field = s.tab === "discover" ? editors.query : editors.search
    if (k === "escape") {
      if (s.reveal && s.width < 830) { s.reveal = false; fire() }
      else if (field.Text()) field.SetText("")
      else page.close()
    } else if (k === "arrowdown" || k === "arrowup") select(Math.max(0, Math.min(s.items.length - 1, s.index + (k === "arrowdown" ? 1 : -1))))
    else if (k === "enter" && s.item) select(s.index, true)
    else if (k === "/" || k === "mod+f") { s.reveal = false; fire(); focus(field) }
    else if (k === "mod+r") refresh(true)
  }
  const a: Actions = {
    fire, tab, select, key, scope, begin, cancel: () => cancel(), submit, toggleModel, chooseFilter, preview,
    back: () => { s.reveal = false; fire() },
    refresh: () => refresh(true), check, discover: () => discover(true),
    clear: () => { s.filter = "all"; editors.search.SetText(""); apply() },
    reveal: file => System.Reveal(file),
    backups: () => { if (s.library.backupDir) System.OpenPath(s.library.backupDir) },
    copy: value => { System.CopyText(value); Toast.Success("Copied") },
    external: url => { if (/^https:\/\/skills\.sh\//.test(url)) System.OpenExternal(url) },
    enter(project) {
      if (s.project !== project) {
        s.project = project
        checks++
        s.library = empty()
        s.registry = undefined
        s.checked = s.checking = false
        s.states = {}
        s.notices = []
        s.filter = "all"
        s.item = null
        s.items = []
      }
      if (!s.writing) refresh()
      fire()
    },
    leave() {
      scan++; selection++; registrations++
      s.loading = false
      if (!s.writing) cancel(true)
      fire()
    },
  }
  editors.search.Changed.Connect(() => apply())
  editors.query.Changed.Connect(() => discover())
  // Discovery can finish after a copy or removal has already been rescanned.
  Server.OnEvent("skill.updated").Connect(() => { if (s.open) checkVisibility() })
  for (const [name, editor] of Object.entries(editors)) {
    editor.KeyPressed.Connect(key)
    if (!["search","query"].includes(name)) editor.Changed.Connect(fire)
    else editor.Submitted.Connect(() => name === "query" && !s.hits.length ? discover(true) : key("Enter"))
  }
  ctx.Disposing.Connect(() => { disposed = true; scan++; selection++; checks++; lookup++ })
  const page = mount(ctx, changed, s, a)
})
