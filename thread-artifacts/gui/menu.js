const ui = require("@opencode/ui")

function size(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${Math.ceil(bytes / 1024)} KB`
  return `${Math.round(bytes / 104857.6) / 10} MB`
}

function matches(file, query) {
  if ((file.relative || file.path).toLowerCase().includes(query)) return true
  if (query === "markdown") return /\.(md|mdx|mdown|mdc|qmd)$/i.test(file.name)
  if (query === "html") return /\.htm$/i.test(file.name)
  return false
}

function row(file, index, actions) {
  const key = `ta-more-${index}`
  const folder = (file.relative || file.path).slice(0, -file.name.length).replace(/[\\/]$/, "")
  const detail = file.relative ? `${folder || "Project root"}  ·  ${size(file.size)}` : `External  ·  ${folder}`
  const label = file.relative ? `Open ${file.name} in default app` : `Reveal ${file.name}`
  // A coordinate-positioned menu paints behind the composer popover on Desktop 2.6.
  const more = () => actions.menu(file, key)
  return ui.frame({
    direction: "row", w: "full", h: 48, radius: 6, align: "center", pr: 4, hover: "surface-hover",
    onContextMenu: more,
  }, [
    ui.row({
      key: `ta-open-${index}`, label, role: "button", focusable: true,
      help: file.path, helpSide: "top", grow: 1, minW: 0, shrink: true, h: "full", gap: 10, pl: 9, pr: 6,
      align: "center", cursor: "pointer", onPress: () => actions.open(file),
    }, [
      ui.icon(`file:${file.name}`, { size: 22 }),
      ui.col({ gap: 2, minW: 0, grow: 1, shrink: true }, [
        ui.text(file.name, { w: "full", size: 13, lineHeight: 17, weight: "medium", color: "text-chrome", truncate: true }),
        ui.text(detail, { w: "full", size: 11, lineHeight: 15, color: "text-muted", truncate: true }),
      ]),
    ]),
    ui.row({
      key, role: "button", focusable: true, label: `Actions for ${file.name}`,
      w: 26, h: 26, gap: 2, center: true, radius: 6, cursor: "pointer", menuTrigger: true,
      hover: "surface-press", onPress: more,
    }, [0, 1, 2].map(() => ui.box({ w: 2.5, h: 2.5, radius: 2, fill: "icon-weak" }))),
  ])
}

function menu({ items, loading, error }, search, version, actions) {
  const query = search.Text().trim().toLowerCase()
  const files = query ? items.filter(file => matches(file, query)) : items
  const children = [
    ui.row({ w: "full", align: "center", gap: 5, pad: 5 }, [
      ui.field({
        key: "ta-find", editor: search, placeholder: "Find an artifact", label: "Find an artifact",
        icon: "artifacts-find", clearable: !!search.Text(), grow: 1, minW: 0, size: "small", focusDown: "ta-open-0",
      }),
      loading ? ui.row({ w: 24, center: true }, [ui.loader({ size: 14 })]) :
        ui.iconButton({ key: "ta-refresh", icon: "refresh", size: "small", label: "Refresh artifacts",
          help: "Refresh artifacts", onPress: actions.refresh }),
    ]),
    ui.divider(),
  ]
  if (error) children.push(ui.row({ w: "full", px: 8, py: 6, align: "center", gap: 5 }, [
    ui.text(error, { grow: 1, shrink: true, size: 12, color: "status-warning", wrap: true }),
    ui.button({ key: "ta-retry", text: "Retry", size: "small", onPress: actions.refresh }),
  ]))
  if (files.length) {
    children.push(ui.virtualList({
      key: "ta-files", w: "full", h: Math.min(files.length, 5) * 48, mt: 3, version,
      count: files.length, estimatedRowHeight: 48, rowKey: i => files[i].key,
      renderRow: i => row(files[i], i, actions),
    }))
  } else if (!error) {
    const message = loading ? "Finding artifacts…" : query ? "No matching documents" : "No documents in this thread yet"
    children.push(ui.row({ w: "full", h: 62, center: true }, [
      ui.text(message, { size: 13, color: "text-muted" }),
    ]))
  }
  return ui.col({ key: "ta-menu", w: "full" }, children)
}

module.exports = { menu }
