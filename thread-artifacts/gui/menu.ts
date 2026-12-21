import ui from "@opencode/ui"
import type { Artifact } from "./documents.ts"
interface Actions {
  visible(): void
  open(file: Artifact): void
  menu(file: Artifact, key: string): void
}

function size(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${Math.ceil(bytes / 1024)} KB`
  return `${Math.round(bytes / 104857.6) / 10} MB`
}

function row(file: Artifact, index: number, actions: Actions) {
  const key = `ta-more-${index}`
  const folder = (file.relative || file.path).slice(0, -file.name.length).replace(/[\\/]$/, "")
  const detail = file.relative ? `${folder || "Project root"}  ·  ${size(file.size ?? 0)}` : `External  ·  ${folder}`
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

function menu({ items, error }: { items: Artifact[]; error: string }, version: string, actions: Actions) {
  const count = items.length + (error ? 1 : 0)
  return ui.virtualList({
    key: "ta-files", w: "full", h: Math.min(count, 5) * 48, version,
    count, estimatedRowHeight: 48, onVisibleRows: actions.visible,
    rowKey: i => items[i]?.key ?? "ta-error",
    renderRow: i => items[i] ? row(items[i], i, actions) :
      ui.row({ w: "full", h: 48, px: 8, align: "center" }, [
        ui.text(error, { size: 12, color: "status-warning", wrap: true }),
      ]),
  })
}

export { menu }
