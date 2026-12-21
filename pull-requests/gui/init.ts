import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import { github } from "./github.ts"
import { filter, FILTERS, organizationName, readFilters, diffRows, range, labelChanges, mergeMethods, canMerge, actionsJob } from "./model.ts"
import { sidebar, workspace } from "./workspace.ts"
import type { Actions, Anchor, Check, Context, Form, Job, Kind, Mutation, Queue, State, Tab } from "./types.ts"

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

// Contract 1.21 exposes the side *panel* width, but not live navigation
// bounds. Calibrate against the launcher on every click. At a fixed window
// size, a sidebar drag takes space from the side panel. Below its 320 pt
// minimum Desktop instead shrinks both columns proportionally.
function navigationWidth(width: number, start: number, before: number, after: number) {
  const available = width - 24 // two 8 pt insets and the gap between columns
  const baseline = available - start
  if (before === after || !before || !after) return start
  // The default 600 pt chat column fills the rest of the window on collapse.
  if (after > before && available - after === 600) return 0
  // A clamped pane no longer tells us how much space the sidebar occupies.
  // Leave the native controls accessible instead of covering part of the dock.
  const limits = [320, 480, 800]
  if (limits.includes(after) || limits.includes(before)) return 0
  const chat = baseline - before
  const floor = before < 320 ? Math.round(320 * chat / before) : Math.min(450, chat)
  const row = after < 320 ? after * (1 + floor / 320) : after + Math.max(floor, chat)
  return Math.round(available - row)
}

export default plugin.defineWindow(ctx => {
  const gh = github(ctx.GetService("Process"))
  const Dialog = ctx.GetService("Dialog")
  const Tabs = ctx.GetService("Tabs")
  const Sessions = ctx.GetService("Sessions")
  const Composer = ctx.GetService("Composer")
  const App = ctx.GetService("App")
  const System = ctx.GetService("System")
  const Toast = ctx.GetService("Toast")
  const Menu = ctx.GetService("Menu")
  const Layout = ctx.GetService("Layout")
  const Contracts = ctx.GetService("Contracts")
  const saved = ctx.GetService("Store").Value("filters", readFilters())
  const changed = ctx.CreateSignal()
  const search = ctx.CreateEditor()
  const message = ctx.CreateEditor()
  const s: State = {
    returnLabel: "Back",
    search, message, queue: "mine", filters: readFilters(saved.Get()), items: [], counts: { mine: 0, reviews: 0 }, tab: "overview",
    open: false, width: 1100, height: 750, index: -1, file: -1, now: System.Now(),
  }
  let disposed = false
  let visible = true
  let editingOrganization = false
  let generation = 0
  let selection = 0
  let lastFetch = 0
  const fire = () => { if (!disposed) changed.Fire() }
  const isOpen = () => !disposed && s.open

  // List and selection requests have separate lifetimes. Scrolling to another PR
  // must never let a slow response replace the page the user is now reading.
  async function refresh(countsOnly = false) {
    if (disposed || s.form || s.writing) return
    const attempt = ++generation
    s.loading = true
    s.error = ""
    fire()
    try {
      const data = await gh.inbox(countsOnly, s.filters.organization)
      if (disposed || generation !== attempt || s.form) return
      if (s.viewer !== data.viewer) clearInbox()
      s.viewer = data.viewer
      s.counts = data.counts
      lastFetch = System.Now()
      if (!countsOnly) {
        s.data = data
        s.updated = lastFetch
        applyFilter(true)
      }
    } catch (error) {
      if (generation === attempt) s.error = errorText(error)
    } finally {
      if (generation === attempt) {
        s.loading = false
        fire()
      }
    }
  }

  function clearInbox() {
    s.data = null
    s.updated = undefined
    s.counts = { mine: 0, reviews: 0 }
    s.items = []
    select(-1)
  }
  function applyFilter(reload = false) {
    if (s.form || s.writing) return
    s.items = filter(s.data?.[s.queue] || [], search.Text(), s.filters[s.queue])
    const index = s.items.findIndex(pr => pr.id === s.item?.id)
    select(index >= 0 ? index : 0, false, reload)
  }
  function select(index: number, reveal = false, reload = false) {
    if (s.form || s.writing) return
    const item = s.items[index]
    s.index = item ? index : -1
    if (reveal && item) s.reveal = true
    const same = item && item.id === s.item?.id && item.viewer === s.item?.viewer
    s.item = item
    if (same && !reload) return fire()
    const attempt = ++selection
    s.detailError = ""
    s.job = null
    if (!same || s.pr?.headRefOid !== item.headRefOid) {
      s.pr = null
      s.tab = "overview"
      s.diff = null
      s.file = -1
    }
    if (!item) s.reveal = false
    fire()
    if (!item) return
    // Coalesce fast keyboard repeats and filter edits into one lookup.
    task.delay(0.12, async () => {
      if (!isOpen() || attempt !== selection) return
      try {
        const pr = await gh.details(item)
        if (disposed || attempt !== selection || s.form) return
        s.pr = pr
        s.diff = null
        s.file = -1
        if (s.tab === "files") loadDiff()
      } catch (error) {
        if (attempt === selection) {
          s.pr = null
          s.detailError = errorText(error)
        }
      }
      fire()
    })
  }
  function setQueue(queue: Queue) {
    if (s.form || s.writing) return
    s.queue = queue
    search.SetText("")
    applyFilter()
  }
  function move(delta: number) {
    if (!s.items.length) return
    select(Math.max(0, Math.min(s.items.length - 1, s.index + delta)))
  }
  function tab(name: Tab) {
    if (!s.pr || s.form) return
    s.tab = name
    s.reveal = true
    if (name === "files" && !s.diff) loadDiff()
    fire()
  }
  async function loadDiff() {
    const pr = s.pr
    if (!pr) return
    const loading = { loading: true } as const
    s.diff = loading
    fire()
    try {
      const files = await gh.files(pr)
      if (s.pr !== pr || s.diff !== loading) return
      s.diff = diffRows(files, pr.reviewThreads.nodes)
      s.file = -1
    } catch (error) {
      if (s.diff === loading) s.diff = { error: errorText(error) }
    }
    fire()
  }
  function jump(index: number) {
    if (!s.diff?.files || (index !== -1 && !s.diff.files[index])) return
    s.file = index
    s.diff.start = null
    fire()
  }
  function line(anchor: Anchor, shift: boolean | undefined, code: string) {
    if (!s.diff?.files) return
    if (shift && !s.diff.start) {
      s.diff.start = anchor
      return fire()
    }
    const target = range(s.diff.start, anchor)
    s.diff.start = null
    begin("inline", { anchor: target, code })
  }
  async function job(check: Check, logs = false) {
    if (s.job?.check === check && !logs) {
      s.job = null
      return fire()
    }
    const state: Job = logs && s.job ? s.job : { check }
    s.job = state
    state.busy = true
    state.error = ""
    fire()
    try {
      if (logs) {
        const id = s.pr && actionsJob(s.pr, check)
        if (!id || !s.pr) throw new Error("No GitHub Actions job for this check.")
        state.logs = await gh.failedLog(s.pr, id)
      } else state.steps = await gh.steps(check)
    } catch (error) { state.error = errorText(error) }
    state.busy = false
    fire()
  }
  function openURL(url: string) {
    if (/^https:\/\/[a-zA-Z0-9.-]+(?::\d+)?(?:\/|$)/.test(url)) System.OpenExternal(url)
    else Toast.Error("Only HTTPS links can be opened.")
  }
  function copy(value: string) {
    System.CopyText(value)
    Toast.Success("Copied to clipboard")
  }
  // A change in another window must not replace the PR under an open review.
  // Re-read the store when the form closes as well as on the change signal.
  function syncFilters(reload = false) {
    if (disposed || s.form || s.writing) return
    const previous = s.filters
    s.filters = readFilters(saved.Get())
    if (previous.organization !== s.filters.organization) {
      // Don't leave an out-of-scope selection or badge visible if the new fetch fails.
      clearInbox()
      reload = true
    } else if (previous[s.queue] !== s.filters[s.queue]) applyFilter()
    if (reload) refresh(!isOpen())
  }
  saved.Changed.Connect(() => syncFilters())
  function saveStatus(id: string) {
    saved.Set({ ...readFilters(saved.Get()), [s.queue]: id })
  }
  function saveOrganization(organization: string) {
    saved.Set({ ...readFilters(saved.Get()), organization })
  }
  async function editOrganization() {
    editingOrganization = true
    try {
      const value = await Dialog.PromptAsync({
        title: "Filter by organization",
        body: "Limit both queues and the sidebar count to this GitHub organization. Saved on this device.",
        initial: s.filters.organization, placeholder: "octo-org", confirmLabel: "Apply",
      })
      if (!isOpen() || value == null || s.form) return
      const name = organizationName(value)
      if (name === undefined) return Toast.Error("Enter a GitHub organization name, such as octo-org.")
      saveOrganization(name)
    } finally {
      editingOrganization = false
    }
  }
  async function filters() {
    const id = await Menu.OpenAsync({
      anchorKey: "pr-filters", align: "end", label: "Filter pull requests", minWidth: 216,
      items: [
        { id: "organization", title: "Filter by organization…", checked: !!s.filters.organization },
        { kind: "separator" },
        ...Object.entries(FILTERS).map(([id, title]) => ({ id, title, checked: s.filters[s.queue] === id })),
      ],
    })
    if (!isOpen() || !id || s.form) return
    if (id === "organization") return editOrganization()
    saveStatus(id)
  }
  async function more() {
    const pr = s.pr
    if (!pr) return
    const id = await Menu.OpenAsync({
      anchorKey: "pr-more", align: "end", label: "Pull request actions", minWidth: 216,
      items: [
        { id: "copy", title: "Copy PR details", icon: "copy" },
        { id: "branch", title: "Copy branch" },
        { kind: "separator" },
        { id: "labels", title: "Edit labels…", enabled: pr.viewerCanLabel },
        { id: "draft", title: pr.isDraft ? "Ready for review…" : "Convert to draft…", enabled: pr.viewerCanUpdate },
        { id: "merge", title: "Merge…", icon: "merge-pr", enabled: canMerge(pr) },
        { kind: "separator" },
        { id: "close", title: "Close pull request…", danger: true, enabled: pr.viewerCanClose },
      ],
    })
    if (!id || pr !== s.pr || !isOpen()) return
    if (id === "copy") return copy(`${pr.repo}#${pr.number} · ${pr.title}\n${pr.headRefName} → ${pr.baseRefName}\n${pr.url}`)
    if (id === "branch") return copy(pr.headRefName)
    if (id === "labels" || id === "draft" || id === "merge" || id === "close") begin(id)
  }
  async function shortcuts() {
    const list = [
      ["j", "Next pull request", "J / ↓"], ["k", "Previous pull request", "K / ↑"],
      ["alt+arrowright", "Switch queue", "Alt + →"], ["/", "Search", "/"], ["r", "Refresh", "R"],
      ["d", "Changed files", "D"], ["a", "Checks", "A"], ["[", "Previous file", "["], ["]", "Next file", "]"],
      ["o", "Open on GitHub", "O"], ["y", "Copy URL", "Y"],
      ["shift+r", "Review…", "Shift + R"], ["c", "Comment…", "C"], ["l", "Labels…", "L"],
      ["s", "Toggle draft…", "S"], ["m", "Merge…", "M"], ["x", "Close pull request…", "X"],
    ]
    const name = await Menu.OpenAsync({
      anchorKey: "pr-keys", align: "end", minWidth: 218, label: "Keyboard shortcuts",
      items: list.map(([id, title, detail]) => ({ id, title, detail, enabled: enabled(id) })),
    })
    if (name && isOpen()) key(name)
  }
  function enabled(k: string) {
    if (k === "l") return !!s.pr?.viewerCanLabel
    if (k === "s") return !!s.pr?.viewerCanUpdate
    if (k === "x") return !!s.pr?.viewerCanClose
    if (k === "m") return !!s.pr && canMerge(s.pr)
    if (k === "[" || k === "]") return s.tab === "files" && !!s.diff?.files?.length
    return !!s.pr || ["j", "k", "/", "alt+arrowright", "r"].includes(k)
  }

  // Forms hold the exact account, repository, branch and revision on display.
  // Submitting is the only route to a GitHub mutation.
  async function begin(kind: Kind, extra: Context = {}) {
    const pr = s.pr
    if (!pr || s.form || s.writing || (kind === "merge" && !canMerge(pr))) return
    const form: Form = { kind, pr, selected: new Set(), event: "COMMENT", method: mergeMethods(pr)[0]?.[0], ...extra }
    s.form = form
    s.reveal = true
    message.SetText("")
    fire()
    if (kind === "labels") {
      form.selected = new Set(pr.labels.map(label => label.id))
      try { form.labels = await gh.labels(pr) }
      catch (error) { form.error = errorText(error) }
      fire()
    } else if (["review", "comment", "reply", "inline"].includes(kind)) {
      task.defer(() => { if (isOpen() && s.form === form) message.Focus() })
    }
  }
  function cancel() {
    if (s.writing) return
    s.form = null
    syncFilters()
    fire()
  }
  async function submit() {
    const form = s.form
    if (!isOpen() || !form || s.writing || form.pr !== s.pr) return
    const { pr, kind } = form
    const body = message.Text()
    let action: Mutation
    switch (kind) {
      case "labels": action = { kind, ...labelChanges(pr, form.selected) }; break
      case "review": action = { kind, body, event: form.event }; break
      case "inline":
        if (!form.anchor) return
        action = { kind, body, anchor: form.anchor }
        break
      case "reply":
        if (!form.replyTo) return
        action = { kind, body, replyTo: form.replyTo }
        break
      case "merge":
        if (!form.method) return
        action = { kind, method: form.method }
        break
      default: action = { kind, body }
    }
    s.writing = true
    form.error = ""
    fire()
    try {
      await gh.write(pr, action)
      if (disposed) return
      Toast.Success(`${pr.repo}#${pr.number}`, {
        merge: "Pull request merged", close: "Pull request closed", draft: pr.isDraft ? "Ready for review" : "Converted to draft",
        labels: "Labels updated", review: "Review submitted",
        inline: "Comment posted", reply: "Comment posted", comment: "Comment posted",
      }[kind])
      s.writing = false
      s.form = null
      message.SetText("")
      if (s.data && (kind === "merge" || kind === "close")) {
        for (const key of ["mine", "reviews"] as const) {
          s.data[key] = s.data[key].filter(item => item.id !== pr.id)
        }
        applyFilter()
      }
      if (s.item?.id === pr.id) s.pr = null
      syncFilters(true)
    } catch (error) {
      s.writing = false
      form.error = errorText(error)
      if (!isOpen() || s.form !== form) Toast.Error("GitHub action failed", form.error)
      fire()
    }
  }
  // Desktop has no setting for a plugin-owned main tab. Remember the current
  // tab and leave its chat, draft, selection and side panels untouched.
  let sidebarWidth: number | undefined
  let windowWidth = 1280
  let startWidth: number | undefined
  let startSide = 0
  let activeTab: string | undefined
  // Advertise only the lifetime of this window's inbox. Desktop also withdraws
  // the contribution if the plugin is disabled or reloaded while open.
  let inboxVisibility: Contribution | null = null
  const currentTab = () => Tabs.List().find(tab => tab.active)
  function close() {
    if (!isOpen()) return
    const needsCount = s.loading && !s.data
    s.open = false
    inboxVisibility?.Withdraw()
    inboxVisibility = null
    generation++
    selection++
    s.loading = false
    // Keep unsent text when switching threads, but never resume a pending
    // merge, close, or other write confirmation when the user returns.
    if (!s.writing && s.form && !["comment", "reply", "inline", "review"].includes(s.form.kind)) s.form = null
    syncFilters(needsCount)
    fire()
  }
  function open() {
    if (isOpen()) return
    const tab = currentTab()
    activeTab = tab?.id
    s.returnLabel = tab?.sessionId ? "Back to chat" : tab ? "Back to draft" : "Back"
    startWidth = sidebarWidth
    startSide = Layout.SideWidth()
    inboxVisibility = Contracts.Provide("pull-requests.open", true)
    s.open = true
    fire()
    if (!s.form) refresh()
    task.defer(() => { if (isOpen()) Layout.Focus("pr-workspace") })
  }
  function toggle(width = 0) {
    // The footer excludes the sidebar's 11 pt start and 3 pt end padding.
    if (width > 0) sidebarWidth = width + 14
    if (isOpen()) close()
    else open()
  }
  Tabs.Changed.Connect(() => {
    if (isOpen() && currentTab()?.id !== activeTab) close()
  })
  Sessions.RoutedChanged.Connect(close)
  const skillsOpen = Contracts.Use("skills.open")
  skillsOpen.Changed.Connect(() => { if (skillsOpen.Get()) close() })
  Composer.FocusChanged.Connect(focused => { if (focused) close() })
  App.RouteChanged?.Connect(close)
  function key(name: string) {
    if (!isOpen()) return
    const k = name.toLowerCase()
    if (s.form) {
      if (k === "escape") cancel()
      return
    }
    if (k === "arrowdown" || k === "j") move(1)
    if (k === "arrowup" || k === "k") move(-1)
    if (k === "home") move(-s.items.length)
    if (k === "end") move(s.items.length)
    if (k === "enter" && s.item) { select(s.index, true); Layout.Focus("pr-reader") }
    if (k === "mod+f" || k === "/") { s.reveal = false; fire(); task.defer(() => { if (isOpen()) search.Focus() }) }
    if (k === "mod+r" || k === "r") refresh()
    if (k === "alt+arrowleft" || k === "alt+arrowright") setQueue(s.queue === "mine" ? "reviews" : "mine")
    if (k === "d") tab("files")
    if (k === "a") tab("checks")
    if (k === "[") jump(s.file - 1)
    if (k === "]") jump(s.file + 1)
    const hotkeys: Record<string, Kind> = { "shift+r": "review", c: "comment", l: "labels", s: "draft", m: "merge", x: "close" }
    const action = hotkeys[k]
    if (action && enabled(k)) begin(action)
    if (k === "o" && s.item) openURL(s.item.url)
    if (k === "y" && s.item) copy(s.item.url)
    if (k === "escape") {
      if (search.Text()) search.SetText("")
      else if (s.tab !== "overview") tab("overview")
      else if (s.width < 840 && s.reveal) { s.reveal = false; fire() }
      else close()
    }
  }
  search.Changed.Connect(() => applyFilter())
  search.KeyPressed.Connect(key)
  search.Submitted.Connect(() => key("Enter"))
  message.KeyPressed.Connect(key)
  const actions: Actions = {
    fire, toggle, close, setQueue, select, refresh: () => refresh(), filters, shortcuts, tab, loadDiff, line, jump,
    job, openURL, copy, more, begin, cancel, submit, key, editOrganization,
    clearOrganization: () => saveOrganization(""),
    back: () => { s.reveal = false; fire() },
    clearStatus: () => saveStatus("all"),
  }
  ctx.AddCommand({ id: "open", title: "Open Pull Requests", run: open })
  ctx.AddSlot({
    id: "launcher", at: "sidebar.footer",
    render(view) {
      // Keyboard activation can precede the first measured pointer press.
      sidebarWidth ??= 240
      return view.Memo("pr-sidebar", changed.Version(), () => sidebar(s, actions))
    },
  })
  // Desktop draws window.overlay above the native menu's outside-click target.
  // Pin the inbox from a zero-width edge slot so menus get clicks first and
  // the underlying chat keeps its size. This slot also tracks SideWidth.
  ctx.AddSlot({
    id: "inbox", at: "window.right", order: -100,
    render(view, props) {
      const version = changed.Version()
      if (!props.width || !props.height) return null
      const resized = windowWidth !== props.width || s.height !== props.height - 8
      const side = Layout.SideWidth()
      let next = sidebarWidth
      if (resized) {
        startWidth = sidebarWidth
        startSide = side
      } else if (s.open && startWidth) {
        next = navigationWidth(windowWidth, startWidth, startSide, side)
        // The dock is 136–640 pt. Yield to the title controls on collapse.
        if (next < 136 || next > 640) {
          task.defer(close)
          return null
        }
      }
      windowWidth = props.width
      s.height = props.height - 8
      sidebarWidth = next
      if (!isOpen() || (Dialog.AnyOpen() && !editingOrganization)) return null
      const left = (Layout.Narrow() ? 0 : sidebarWidth ?? 0) + 8
      s.width = windowWidth - left - 8
      const stamp = [version, s.width, s.height, message.Version(), search.Version(), view.dark].join(":")
      return view.Memo("pr-workspace", stamp, () => {
        s.now = System.Now()
        return ui.col({ w: 0, h: "full" }, [
          ui.col({ pin: { right: 8, bottom: 8 }, w: s.width, h: s.height, radius: 10, clip: 10, fill: "bg-base" },
            [workspace(s, actions, stamp)]),
        ])
      })
    },
  })
  ctx.Disposing.Connect(() => { disposed = true })
  App.VisibilityChanged.Connect(value => {
    visible = value
    if (visible && !s.loading && System.Now() - lastFetch > 90000) refresh(!isOpen())
  })
  function tick() {
    if (disposed) return
    if (visible && !s.loading && !s.form && !s.writing) {
      if (!isOpen()) refresh(true)
      else if (s.tab === "overview" && !search.Focused()) refresh()
      else fire()
    }
    task.delay(150, tick)
  }
  task.defer(() => refresh(true))
  task.delay(150, tick)
})
