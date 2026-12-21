import ui from "@opencode/ui"
import type { Skill } from "./catalog.ts"

export interface PickerState {
  items: Skill[]
  rows: Skill[]
  index: number
  draft: boolean
  request?: object | null
  error?: boolean
}
interface PickerActions {
  choose(item: Skill): void
  retry(): void
  literal(): void
}

const height = 46
const muted: UiTextProps = { size: 12, color: "text-muted" }

function row(item: Skill, active: boolean, choose: PickerActions['choose']) {
  const detail = item.description || item.name
  return ui.row({
    w: "full", h: height, align: "center", gap: 10, px: 10, radius: 6,
    fill: active ? "surface-press" : undefined, hover: "surface-hover", cursor: "pointer",
    role: "button", focusable: true, label: `Insert ${item.id}`, help: detail.slice(0, 320), onPress: () => choose(item),
  }, [
    ui.icon("skill-picker:sp-skill", { size: 17, color: active ? "icon-base" : "icon-weak" }),
    ui.col({ minW: 0, grow: 1, shrink: true, gap: 1 }, [
      ui.text(item.id, { w: "full", size: 13, lineHeight: 17, weight: "medium", color: "text-strong", truncate: true }),
      ui.text(detail, { ...muted, w: "full", lineHeight: 16, truncate: true }),
    ]),
    ...(active ? [ui.text("↵", { size: 15, color: "text-weak" })] : []),
  ])
}

function results(s: PickerState, narrow: boolean, version: string, actions: PickerActions) {
  if (s.request || s.error || !s.rows.length) {
    const message = s.request ? "Loading skills…" : s.error ? "Couldn’t load skills" :
      s.items.length ? "No matching skills" : "No skills in this project"
    const button = s.error ? { text: "Retry", onPress: actions.retry } :
      { text: "Insert as text", onPress: actions.literal }
    return ui.row({ w: "full", h: 52, px: 10, align: "center", gap: 8 }, [
      ui.text(message, { ...muted, grow: 1, shrink: true, truncate: true }),
      ...(!s.request ? [ui.button({ ...button, size: "small" })] : []),
    ])
  }
  const { rows, index } = s
  const visible = narrow || s.draft ? 4 : 6
  return ui.virtualList({
    key: "sp-results", w: "full", h: Math.min(rows.length, visible) * height, version,
    count: rows.length, estimatedRowHeight: height, scrollToIndex: index,
    // Anchor by position so re-ranking never scrolls the best match out of view.
    rowKey: i => `sp-skill-${i}`,
    renderRow: i => row(rows[i], i === index, actions.choose),
  })
}

function picker(s: PickerState, field: Editor, narrow: boolean, version: string, actions: PickerActions) {
  return ui.col({ key: "sp-picker", w: narrow ? 300 : 450, fill: "surface-1", shadow: "floating", pad: 5, radius: 11 }, [
    ui.row({ w: "full", h: 38, align: "center", gap: 10, pl: 4, pr: 10 }, [
      ui.field({
        key: "sp-search", editor: field, icon: "magnifying-glass", placeholder: "Search skills",
        grow: 1, minW: 0, shrink: true, keys: ["ArrowDown", "ArrowUp", "Escape"],
      }),
      ui.text(s.request || s.error ? "Skills" : `Skills · ${s.rows.length}`, { ...muted, tabular: true }),
    ]),
    results(s, narrow, version, actions),
  ])
}

export { picker }
