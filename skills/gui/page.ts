import ui from "@opencode/ui"
import { workspace, sidebar } from "./workspace.ts"
import type { Actions, Navigation, State } from "./types.ts"

// Like Pull Requests, calibrate the footer against the current navigation
// width. Desktop 1.21 exposes only the adjacent panel's live width.
function navigationWidth(width: number, start: number, before: number, after: number) {
  const available = width - 24
  if (before === after || !before || !after) return start
  if (after > before && available - after === 600) return 0
  if ([320, 480, 800].some(limit => limit === before || limit === after)) return 0
  const chat = available - start - before
  const floor = before < 320 ? Math.round(320 * chat / before) : Math.min(450, chat)
  const row = after < 320 ? after * (1 + floor / 320) : after + Math.max(floor, chat)
  return Math.round(available - row)
}

function mount(ctx: WindowContext, changed: ScriptSignal, s: State, actions: Actions) {
  const Layout = ctx.GetService("Layout")
  const Dialog = ctx.GetService("Dialog")
  const Tabs = ctx.GetService("Tabs")
  const Sessions = ctx.GetService("Sessions")
  const Contracts = ctx.GetService("Contracts")
  const Composer = ctx.GetService("Composer")
  const Server = ctx.GetService("Server")
  const current = () => Tabs.List().find(tab => tab.active)
  let navigation: number | undefined, start: number | undefined, side = 0, windowWidth = 0
  let active: string | undefined, shown: Contribution | undefined

  function close() {
    if (!s.open) return
    s.open = false
    shown?.Withdraw()
    a.leave()
  }
  function open() {
    if (s.open) return
    const tab = current()
    active = tab?.id
    s.returnLabel = tab?.sessionId ? "Back to chat" : tab ? "Back to draft" : "Back"
    start = navigation
    side = Layout.SideWidth()
    shown = Contracts.Provide("skills.open", true)
    s.open = true
    const project = Server.IsLocal() ? Sessions.Routed()?.directory || Composer.Directory() || null : null
    a.enter(project)
    task.defer(() => { if (s.open) Layout.Focus("sk-workspace") })
  }
  function toggle(width = 0) {
    if (width > 0) navigation = width + 14
    if (s.open) close()
    else open()
  }
  const a: Actions & Navigation = { ...actions, close, toggle }
  const inbox = Contracts.Use("pull-requests.open")
  inbox.Changed.Connect(() => { if (inbox.Get()) close() })
  Tabs.Changed.Connect(() => { if (s.open && current()?.id !== active) close() })
  Sessions.RoutedChanged.Connect(close)
  Composer.FocusChanged.Connect(focused => { if (focused) close() })
  ctx.GetService("App").RouteChanged?.Connect(close)
  ctx.AddCommand({ id: "open", title: "Open Skills", run: open })
  ctx.AddSlot({
    id: "launcher", at: "sidebar.footer", order: 1,
    render(view) {
      navigation ??= 240
      return view.Memo("sk-sidebar", changed.Version(), () => sidebar(s, a))
    },
  })
  ctx.AddSlot({
    id: "library", at: "window.right", order: -99,
    render(view, props) {
      const version = changed.Version()
      if (!props.width || !props.height) return null
      const currentSide = Layout.SideWidth()
      if (windowWidth !== props.width || s.height !== props.height - 8) {
        start = navigation
        side = currentSide
      } else if (s.open && start) {
        const next = navigationWidth(windowWidth, start, side, currentSide)
        if (next < 136 || next > 640) { task.defer(close); return null }
        navigation = next
      }
      windowWidth = props.width
      s.height = props.height - 8
      if (!s.open || Dialog.AnyOpen()) return null
      s.width = windowWidth - (Layout.Narrow() ? 0 : navigation ?? 0) - 16
      const stamp = [version, s.width, s.height, view.dark, ...Object.values(s.editors).map(e => e.Version())].join(":")
      return view.Memo("sk-workspace", stamp, () => ui.col({ w: 0, h: "full" }, [
        ui.col({ pin: { right: 8, bottom: 8 }, w: s.width, h: s.height, radius: 10, clip: 10, fill: "bg-base" },
          [workspace(s, a, stamp)]),
      ]))
    },
  })
  return a
}
export { mount }
