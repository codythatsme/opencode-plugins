const plugin = require("@opencode/plugin")
const { catalog, search, literal } = require("./catalog.js")
const { picker } = require("./picker.js")

module.exports = plugin.defineWindow(ctx => {
  const Composer = ctx.GetService("Composer")
  const Popover = ctx.GetService("Popover")
  const Layout = ctx.GetService("Layout")
  const Server = ctx.GetService("Server")
  const Servers = ctx.GetService("Servers")
  const Tabs = ctx.GetService("Tabs")
  const Dialog = ctx.GetService("Dialog")
  const field = ctx.CreateEditor()
  const changed = ctx.CreateSignal()
  let state
  let cache

  function scope() {
    const tab = Tabs.List().find(item => item.active)
    return { tab: tab?.id, draft: tab?.kind === "draft", server: Servers.Current(), directory: Composer.Directory() }
  }

  function current(s) {
    if (!s || state !== s || !Composer.Active()) return false
    const now = scope()
    return s.tab === now.tab && s.server === now.server && s.directory === now.directory
  }

  function filter(s) {
    s.rows = search(s.items, field.Text())
    s.index = 0
    changed.Fire()
  }

  function load(s) {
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
    const s = { ...scope(), items: [], rows: [], index: 0 }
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

  function finish(s, skill, text) {
    if (!current(s) || !Popover.IsOpen("skills")) return
    close()
    if (skill) {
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

  // Desktop's type-to-compose shortcut can deliver the first key before focus.
  // Only clear a lone trigger, never replace a draft containing text or pills.
  let wasEmpty = true
  let pendingTrigger
  Composer.TextChanged.Connect(text => {
    const firstKey = wasEmpty
    wasEmpty = !text
    if (pendingTrigger) {
      const target = pendingTrigger
      pendingTrigger = undefined
      if (!text && canOpen() && Composer.Focused() && scope().tab === target.tab) open()
      return
    }
    if (firstKey && text === "$" && Composer.Focused() && canOpen() && Composer.Text() === "$") {
      pendingTrigger = scope()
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
    if (current(state) && Popover.IsOpen("skills")) load(state)
  }
  Server.OnEvent("skill.updated").Connect(invalidate)
  Server.Connected.Connect(invalidate)
  ctx.Disposing.Connect(() => { state = undefined })
})
