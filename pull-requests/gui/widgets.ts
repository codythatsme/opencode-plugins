import ui from "@opencode/ui"
import { status } from "./model.ts"
import type { Changes, Label } from "./types.ts"

const flex = { grow: 1, shrink: true, minW: 0, minH: 0 }
const full = { w: "full", ...flex } as const
const row = { w: "full", align: "center", gap: 8 } as const
const clickable = {
  focusable: true, role: "button", cursor: "pointer",
  hover: "surface-hover", press: "surface-press", radius: 6,
} as const
const colors = { passed: "status-success", failed: "status-danger", pending: "status-warning", none: "text-weak" } as const
const reviews: Record<string, [string, keyof typeof colors]> = {
  APPROVED: ["Approved", "passed"], CHANGES_REQUESTED: ["Changes requested", "failed"],
  REVIEW_REQUIRED: ["Review required", "pending"], DISMISSED: ["Dismissed", "none"],
  COMMENTED: ["Reviewed", "none"], PENDING: ["Pending", "pending"],
}
function text(value: unknown, props?: UiTextProps) { return ui.text(String(value), { size: 13, color: "text-base", ...props }) }
function muted(value: unknown, props?: UiTextProps) { return text(value, { size: 12, color: "text-muted", ...props }) }
function ellipsis(value: unknown, props?: UiTextProps) { return text(value, { ...flex, truncate: true, help: String(value), ...props }) }
// Virtualized rows render outside the owning plugin's implicit icon namespace.
const local = ["pull", "bubble", "pr-diff", "merge-pr", "passed", "failed", "none", "pending", "repo", "pr-find"]
function icon(name: string, color: Color = "icon-base", size = 16) {
  return ui.icon(local.includes(name) ? `pull-requests:${name}` : name, { size, color })
}
function tool(key: string, name: string, label: string, onPress: UiHandler, props?: Partial<UiIconButtonProps>) {
  return ui.iconButton({ key, icon: name, label, help: label, onPress, ...props })
}
function button(key: string, label: string, onPress: UiHandler, props?: Partial<UiButtonProps>) {
  return ui.button({ key, text: label, onPress, ...props })
}
function tag(value: string | number, color: Color = "text-weak", fill: Color = "surface-2", props?: UiTextProps) {
  return ui.row({ fill, radius: 5, px: 6, h: 19, align: "center", minW: 0, shrink: true }, [
    text(value, { color, size: 11, weight: "medium", truncate: true, shrink: true, ...props }),
  ])
}
function avatar(login: string, size: number, url?: string | null) {
  const palette = ["cyan", "blue", "orange", "purple", "green", "pink"] as const
  const color = palette[login.charCodeAt(0) % palette.length]
  const box = { w: size, h: size, radius: size / 2, help: login }
  const fallback = ui.col({ ...box, fill: `avatar-${color}`, center: true }, [
    text(login.slice(0, 1).toUpperCase(), { weight: "semibold", color: "avatar-text", size: size * 0.5 }),
  ])
  // Desktop also accepts local files and server paths as image sources.
  if (!url?.startsWith("https://avatars.githubusercontent.com/")) return fallback
  return ui.image({ ...box, src: url, label: login, fit: "cover", placeholder: "surface-2" }, fallback)
}
function ci(state?: string | null) {
  const kind = status(state)
  return ui.icon(`pull-requests:${kind}`, { size: 15, color: colors[kind], help: state ? `Checks: ${kind}` : "No checks" })
}
function labelDot(label: Label) {
  return ui.col({ w: 8, h: 8, radius: 4, fill: /^[a-f\d]{6}$/i.test(label.color) ? ui.hex(`#${label.color}`) : "icon-weak" })
}
function changes(pr: Changes, bar = false) {
  const blocks = []
  const total = pr.additions + pr.deletions
  const plus = Math.round(pr.additions / total * 5)
  if (bar && total) {
    for (let i = 0; i < 5; i++) blocks.push(ui.col({ w: 6, h: 10, radius: 1,
      fill: i < plus ? "status-success" : "status-danger" }))
  }
  return ui.row({ align: "center", gap: 7 }, [
    text(`+${pr.additions}`, { size: 12, mono: true, color: "status-success" }),
    text(`−${pr.deletions}`, { size: 12, mono: true, color: "status-danger" }),
    ...(blocks.length ? [ui.row({ gap: 2 }, blocks)] : []),
  ])
}
function empty(title: string, hint?: string, name = "pull", action?: UiNode | null) {
  return ui.col({ ...full, key: "pr-empty", center: true, gap: 9, pad: 20, scrollY: true }, [
    name === "loading" ? ui.loader({}) : icon(name, "icon-weak", 24),
    text(title, { weight: "medium", color: "text-strong", textAlign: "center", wrap: true }),
    ...(hint ? [muted(hint, { maxW: 400, lineHeight: 18, wrap: true, textAlign: "center" })] : []),
    ...(action ? [action] : []),
  ])
}
function tabs<T extends string>(prefix: string, options: [T, string, (number | null)?, (UiNode | null)?][], selected: T, onChange: (id: T) => void) {
  return ui.row({ gap: 12, align: "center" }, options.map(([id, label, count, symbol]) => {
    const active = selected === id
    const color = active ? "text-strong" : "text-weak"
    return ui.col({ ...clickable, key: `${prefix}-${id}`, label, onPress: () => onChange(id), gap: 4 }, [
      ui.row({ align: "center", h: 30, px: 4, gap: 6 }, [
        ...(symbol ? [symbol] : []), text(label, { weight: "medium", color }),
        ...(count != null ? [tag(count, active ? "text-strong" : "text-weak", active ? "surface-3" : "surface-1", { tabular: true })] : []),
      ]),
      ui.col({ h: 2, w: "full", radius: 1, fill: active ? "text-strong" : undefined }),
    ])
  }))
}
export {
  flex, full, row, clickable, colors, reviews, text, muted, ellipsis, icon, tool, button, tag,
  avatar, ci, labelDot, changes, empty, tabs,
}
