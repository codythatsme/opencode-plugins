import plugin from "@opencode/plugin"
import { catalog, search, literal } from "./catalog.ts"
import { picker } from "./picker.ts"
import type { Skill } from "./catalog.ts"
import type { PickerState } from "./picker.ts"

export default plugin.defineWindow(ctx => {
  const Composer = ctx.GetService("Composer")
  const Popover = ctx.GetService("Popover")
  const Layout = ctx.GetService("Layout")
  const Server = ctx.GetService("Server")
  const Servers = ctx.GetService("Servers")
  const Tabs = ctx.GetService("Tabs")
  const Dialog = ctx.GetService("Dialog")
  const field = ctx.CreateEditor()
  const changed = ctx.CreateSignal()
  type State = PickerState & ReturnType<typeof scope>
  let state: State | undefined
  let cache: Pick<State, "server" | "directory" | "items"> | undefined

  function scope() {
    const tab = Tabs.List().find(item => item.active)
    return { tab: tab?.id, draft: tab?.kind === "draft", server: Servers.Current(), directory: Composer.Directory() }
  }

  function current(s: State | undefined): s is State {
    if (!s || state !== s || !Composer.Active()) return false
    const now = scope()
    return s.tab === now.tab && s.server === now.server && s.directory === now.directory
  }

  function filter(s: State) {
    s.rows = search(s.items, field.Text())
    s.index = 0
    changed.Fire()
  }

  function load(s: State) {
    if (cache && cache.server === s.server && cache.directory === s.directory) {
      s.items = cache.items
      filter(s)
      return
    }
    const request = {}
    s.request = request
    s.error = false
    changed.Fire()
    task.spawn(async () => {
      try {
        const items = await catalog(Server, s.directory)
        if (request !== s.request || !current(s)) return
        cache = { server: s.server, directory: s.directory, items }
        s.items = items
      } catch {
        if (request !== s.request || !current(s)) return
        s.error = true
      }
      s.request = null
      filter(s)
    })
  }

  function open() {
    const s: State = { ...scope(), items: [], rows: [], index: 0 }
    state = s
    field.SetText("$")
    Popover.Open({ id: "skills", anchorKey: "composer", triggerKey: "prompt", side: "top", gap: 7 })
    field.Focus()
    // Restore the actual input on repeat opens; the popover itself also takes focus.
    Layout.Focus("sp-search")
    load(s)
  }

  function close() {
    state = undefined
    if (Popover.IsOpen("skills")) Popover.Close()
  }

  function finish(s: State, skill?: Skill | null, text?: string) {
    if (!current(s) || !Popover.IsOpen("skills")) return
    close()
    if (skill) {
      // In the middle of a draft Desktop adds a space on both sides of the
      // pill. Include the existing separator so the draft keeps one space.
      const caret = Composer.Selection?.()
      const text = Composer.Text()
      if (caret && caret.start === caret.stop && caret.start < text.length && text[caret.start - 1] === " ") {
        Composer.SetSelection(caret.start - 1, caret.start)
      }
      // Same pill ID and label as the native skill mention. Preserve existing pills.
      Composer.InsertPill(`skill:${skill.id}`, `@${skill.id}`)
    } else {
      if (text) Composer.InsertText(text)
      Composer.Focus()
    }
  }

  function canOpen() {
    return Composer.Active() && !Composer.Composing() && !Composer.Picker() &&
      !Dialog.AnyOpen() && !Popover.IsOpen("skills")
  }

  ctx.AddCommand({
    id: "dollar", title: "Open skill picker with $", section: "session",
    bind: "$, shift+$, shift+4", hidden: true, editable: true,
    run() {
      if (!Composer.Focused() || !canOpen()) return false
      const text = Composer.Text()
      const caret = Composer.Selection?.().start ?? text.length
      if (caret > 0 && !/\s/.test(text[caret - 1])) return false
      open()
    },
  })
  ctx.AddCommand({
    id: "open", title: "Insert skill", section: "session", keywords: "skills $",
    enabled: () => Composer.Active(), run() { if (Composer.Active()) open() },
  })

  // Desktop can deliver a typed $ as text without running the shortcut.
  // Remove only that one insertion, preserving existing pills and surrounding text.
  let previous = Composer.Active() ? Composer.Text() : ""
  let pendingTrigger: { tab: string | undefined; draft: string } | undefined
  Composer.TextChanged.Connect(text => {
    const draft = previous
    previous = text
    if (pendingTrigger) {
      const target = pendingTrigger
      pendingTrigger = undefined
      if (text === target.draft && canOpen() && Composer.Focused() && scope().tab === target.tab) open()
      return
    }
    if (text.length !== draft.length + 1 || !Composer.Focused() || !canOpen() || Composer.Text() !== text) return
    const caret = Composer.Selection?.().start ?? text.length
    if (text[caret - 1] !== "$" || (caret > 1 && !/\s/.test(text[caret - 2]))) return
    if (text.slice(0, caret - 1) + text.slice(caret) !== draft) return
    if (draft && !Composer.SetSelection?.(caret - 1, caret)) return
    pendingTrigger = { tab: scope().tab, draft }
    if (draft) {
      Composer.InsertText("")
    } else {
      Composer.SetText("")
    }
  })

  field.Changed.Connect(text => {
    const s = state
    if (!s || !Popover.IsOpen("skills")) return
    if (!text || literal(text)) return finish(s, null, text)
    filter(s)
  })
  field.KeyPressed.Connect(key => {
    const s = state
    if (!s || !Popover.IsOpen("skills")) return
    if (key === "Escape") return finish(s)
    if (!s.rows.length) return
    const step = key === "ArrowDown" ? 1 : -1
    s.index = (s.index + step + s.rows.length) % s.rows.length
    changed.Fire()
  })
  field.Submitted.Connect(() => {
    const s = state
    if (!current(s) || !Popover.IsOpen("skills") || s.request) return
    if (s.error) return load(s)
    finish(s, s.rows[s.index], field.Text())
  })
  ctx.AddPopover({
    id: "skills", title: "Insert skill",
    render(view) {
      const s = state
      if (!s) return null
      const narrow = Layout.Narrow()
      const version = `${changed.Version()}:${field.Version()}:${narrow}`
      return view.Memo("sp-picker", version, () => picker(s, field, narrow, version, {
        choose: item => finish(s, item),
        retry: () => load(s),
        literal: () => finish(s, null, field.Text()),
      }))
    },
  })

  Tabs.Changed.Connect(() => { if (state && !current(state)) close() })
  function invalidate() {
    cache = undefined
    const s = state
    if (current(s) && Popover.IsOpen("skills")) load(s)
  }
  Server.OnEvent("skill.updated").Connect(invalidate)
  Server.Connected.Connect(invalidate)
  ctx.Disposing.Connect(() => { state = undefined })
})
