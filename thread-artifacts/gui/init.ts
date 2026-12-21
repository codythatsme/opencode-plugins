import plugin from "@opencode/plugin"
import { history } from "./history.ts"
import { menu } from "./menu.ts"
import type { Artifact } from "./documents.ts"
import type { History } from "./history.ts"

interface State extends History {
  session: Session
  checkedAt: number
  error: string
  loading?: boolean
  pending?: boolean
  recheck?: boolean
  full?: boolean
}

export default plugin.defineWindow(ctx => {
  const Sessions = ctx.GetService("Sessions")
  const Server = ctx.GetService("Server")
  const Workspace = ctx.GetService("Workspace")
  const System = ctx.GetService("System")
  const Popover = ctx.GetService("Popover")
  const Menu = ctx.GetService("Menu")
  const Toast = ctx.GetService("Toast")
  const Timeline = ctx.GetService("Timeline")
  const platform = ctx.GetService("App").Platform
  const reveal = platform === "macos" ? "Reveal in Finder" :
    platform === "windows" ? "Show in File Explorer" : "Show in file manager"
  const changed = ctx.CreateSignal()
  let state: State | null = null
  let disposed = false

  function current() {
    const session = Sessions.Routed()
    return !disposed && session?.directory && Server.IsLocal() ? session : null
  }

  function active(s: State) {
    const session = current()
    return !!session && s === state && s.session.id === session.id &&
      s.session.directory === session.directory && s.session.serverId === session.serverId
  }

  async function load(s: State) {
    if (!active(s) || s.loading) return
    s.loading = true
    const previous = !s.full && !s.revert && s.newest ? s : null
    const recheck = s.recheck
    s.recheck = false
    s.full = false
    s.pending = false
    try {
      const result = await history({ Server, Workspace }, s.session, previous, () => active(s), recheck)
      if (result && active(s)) Object.assign(s, result, { error: "" })
    } catch (error) {
      s.error = (error instanceof Error ? error.message : String(error)) || "Couldn’t load artifacts."
      s.full = true
    } finally {
      s.loading = false
      if (active(s)) {
        if (!previous || recheck || s.error) s.checkedAt = System.Now()
        changed.Fire()
        if (s.pending) task.defer(() => load(s))
      }
    }
  }

  // Desktop reports visible rows on open and on scroll. Keep the cached list
  // interactive, and skip repeat checks as the user scrolls or quickly reopens it.
  function visible(s: State) {
    if (!active(s) || s.loading || System.Now() - s.checkedAt < 2000) return
    s.recheck = true
    refresh()
  }

  function refresh(full = false) {
    const session = current()
    if (!session) return
    if (!state || !active(state)) state = { session, items: [], error: "", checkedAt: 0 }
    const s = state
    if (full) s.full = true
    if (s.pending) return
    s.pending = true
    if (!s.loading) task.delay(0.2, () => load(s))
  }

  function perform(s: State, file: Artifact, action: string) {
    if (!active(s)) return
    Popover.Close()
    if (action === "copy") {
      System.CopyText(file.path)
      Toast.Success("Path copied", file.name)
    } else if (action === "jump") {
      Timeline.ScrollToMessage(s.session.id, file.messageId, { highlight: true })
    } else if (action === "preview" && file.relative) {
      Workspace.OpenFile(s.session.id, file.relative)
    } else if (action === "reveal" || !file.relative) {
      System.Reveal(file.path)
    } else if (!System.OpenPath(file.path)) {
      Toast.Error(`Couldn’t open ${file.name}`, "The file may have moved or OpenCode may have blocked it.")
      refresh(true)
    }
  }

  async function options(s: State, file: Artifact, anchorKey: string) {
    const action = await Menu.OpenAsync({
      anchorKey, align: "end", label: file.name, minWidth: 208,
      items: [
        ...(file.relative ? [
          { id: "open", title: "Open in default app", icon: "arrow-up-right" },
          { id: "preview", title: "Open in OpenCode", icon: "file-document" },
        ] : []),
        { id: "reveal", title: reveal, icon: "folder" },
        { id: "copy", title: "Copy path", icon: "copy" },
        { kind: "separator" },
        { id: "jump", title: "Jump to message" },
      ],
    })
    if (action) perform(s, file, action)
  }

  ctx.AddComposerPill({
    id: "files",
    show(props) {
      changed.Version()
      if (!state || props.sessionId !== state.session.id || !active(state)) return null
      const count = state.items.length
      if (!count && !state.error) return null
      return { label: count ? `Artifacts · ${count}` : "Artifacts", icon: "artifacts", title: "Thread artifacts" }
    },
    renderMenu(view, props) {
      const s = state
      if (!s || props.sessionId !== s.session.id || !active(s)) return null
      const version = `${s.session.id}:${changed.Version()}`
      return view.Memo("ta-menu", version, () => menu(s, version, {
        visible: () => visible(s),
        open: file => perform(s, file, "open"),
        menu: (file, key) => options(s, file, key),
      }))
    },
  })
  ctx.AddCommand({
    id: "refresh", title: "Refresh thread artifacts", section: "session", requiresSession: true,
    enabled: () => !!current(), run: () => refresh(true),
  })
  Sessions.RoutedChanged.Connect(() => {
    state = null
    Popover.Close()
    task.defer(() => refresh(true))
  })
  for (const prefix of ["session.step.ended", "session.idle", "session.revert.", "session.moved"]) {
    Server.OnEvent(prefix).Connect(event => {
      const session = current()
      if (!session || (event.serverId && event.serverId !== session.serverId)) return
      if (event.data?.sessionID === session.id) refresh(prefix === "session.revert." || prefix === "session.moved")
    })
  }
  Server.Connected.Connect(up => { if (up) refresh(true) })
  ctx.Disposing.Connect(() => { disposed = true })
  task.defer(() => refresh(true))
})
