const ui = require("@opencode/ui")
const flex = { grow: 1, shrink: true, minW: 0, minH: 0 }
const full = { w: "full", ...flex }
const row = { w: "full", align: "center", gap: 8 }
const click = { focusable: true, role: "button", cursor: "pointer", hover: "surface-hover", press: "surface-press", radius: 6 }
const strong = { color: "text-strong", weight: "medium" }
const title = { ...strong, weight: "semibold", size: 21, tracking: -0.45, wrap: true }
const text = (value, props) => ui.text(String(value), { color: "text-base", size: 13, ...props })
const muted = (value, props) => text(value, { color: "text-muted", size: 12, ...props })
const ellipsis = (value, props) => text(value, { ...flex, truncate: true, help: value, ...props })
const icon = (name, color = "icon-weak", size = 16) => ui.icon("skills:sk-" + name, { color, size })
const button = (key, label, onPress, props) => ui.button({ key: "sk-" + key, text: label, onPress, ...props })
const tool = (key, name, label, onPress, props) => ui.iconButton({ key: "sk-" + key, icon: name, label, help: label, onPress, ...props })
const pill = (value, tone) => ui.row({ h: 19, radius: 5, px: 6, align: "center", shrink: true,
  fill: tone ? `status-${tone}-bg` : "surface-2" }, [
  text(value, { color: tone ? `status-${tone}` : "text-weak", weight: "medium", tabular: true, size: 11, shrink: true, truncate: true }),
])
function empty(name, heading, hint, actions = []) {
  return ui.col({ ...full, center: true, pad: 22, gap: 10, scrollY: true }, [
    name === "loading" ? ui.loader({}) : icon(name, "icon-weak", 25),
    text(heading, { ...strong, textAlign: "center", wrap: true, size: 14 }),
    ...(hint ? [muted(hint, { textAlign: "center", wrap: true, lineHeight: 18, maxW: 340 })] : []),
    ...actions,
  ])
}
function tabs(prefix, items, selected, pick) {
  return ui.row({ align: "center", gap: 10 }, items.map(([key,label,count]) => {
    const active = key === selected
    return ui.col({ ...click, key: "sk-" + prefix + "-" + key, label, gap: 4, onPress: () => pick(key) }, [
      ui.row({ h: 30, align: "center", gap: 5, px: 3 }, [
        text(label, { color: active ? "text-strong" : "text-weak", weight: "medium" }),
        ...(count != null ? [pill(count, key === "updates" && count ? "info" : undefined)] : []),
      ]),
      ui.col({ w: "full", h: 2, radius: 1, fill: active ? "text-strong" : undefined }),
    ])
  }))
}
function invocation(checked, onChange, disabled, detail) {
  return ui.row({ ...row, gap: 14 }, [
    ui.col({ ...flex, gap: 4 }, [
      text("Model invocation", { ...strong, size: 14 }),
      muted(detail || (checked ? "The model can use this skill when relevant." : "Manual only. Invoke this skill explicitly."),
        { wrap: true, lineHeight: 18 }),
    ]),
    ui.switch({ key: "sk-invocation", label: "Model invocation", checked, onChange, disabled }),
  ])
}
module.exports = { flex, full, row, click, strong, title, text, muted, ellipsis, icon, button, tool, pill, empty, tabs, invocation }
