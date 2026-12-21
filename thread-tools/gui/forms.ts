import ui from "@opencode/ui"
import type { Form } from "./types.ts"
type Active = Form & { selected: Set<string>; busy?: boolean; error?: string }

function setupForms(ctx: WindowContext, Dialog: DialogService) {
  const editors = [ctx.CreateEditor(), ctx.CreateEditor(), ctx.CreateEditor()]
  const changed = ctx.CreateSignal()
  let active: Active | null = null

  function close() {
    active = null
    Dialog.Close()
  }

  async function submit() {
    const form = active
    if (!form || form.busy) return
    const values: Record<string, string> = {}
    form.fields.forEach((field, i) => { values[field.key] = editors[i].Text() })
    form.busy = true
    form.error = ""
    changed.Fire()
    try {
      await form.save(values, form.files?.filter(file => form.selected.has(file.path)) ?? [])
      if (active === form) close()
    } catch (error) {
      form.busy = false
      form.error = (error instanceof Error ? error.message : String(error))
      changed.Fire()
    }
  }

  function filePicker(form: Active) {
    const { files = [], selected } = form
    const count = selected.size
    return ui.col({ w: "full", gap: 6 }, [
      ui.checkbox({
        key: "tt-select-all", text: `${count} of ${files.length} ${files.length === 1 ? "file" : "files"}`,
        checked: count === files.length,
        indeterminate: count > 0 && count < files.length, disabled: form.busy,
        onChange: event => {
          form.selected = new Set(event.checked ? files.map(f => f.path) : [])
          changed.Fire()
        },
      }),
      ui.col({ key: "tt-files", maxH: 206, w: "full", gap: 4, scrollY: true, fill: "bg-base",
        border: "border-weak", radius: 7, pad: 8 },
        files.map((file, i) => ui.row({ key: `tt-file-${i}`, align: "center", gap: 6, w: "full" }, [
          ui.checkbox({
            key: `tt-include-${i}`, checked: selected.has(file.path), text: "", label: `Include ${file.path}`, disabled: !!form.busy,
            onChange: event => {
              if (event.checked) selected.add(file.path)
              else selected.delete(file.path)
              changed.Fire()
            },
          }),
          ui.text(file.status, { mono: true, size: 11, color: file.status === "??" ? "status-warning" : "text-weak" }),
          ui.text(file.path, { mono: true, size: 12, truncate: true, shrink: true, help: file.path }),
        ]))),
    ])
  }

  ctx.AddDialog({
    id: "form", title: "Thread Tools", size: "normal", radius: 12,
    onDismiss: () => { active = null },
    render(view) {
      const form = active
      if (!form) return null
      const version = [changed.Version(), ...editors.map(e => e.Version())].join(":")
      return view.Memo("tt-form", version, () => {
        const rows = [
          ui.text(form.title, { weight: "semibold", size: 16, color: "text-strong" }),
          ui.text(form.hint, { size: 12, wrap: true, lineHeight: 18, color: "text-weak" }),
        ]
        if (form.files) rows.push(filePicker(form))
        form.fields.forEach((field, i) => rows.push(
          ui.col({ w: "full", gap: 6 }, [
            ui.text(field.label, { size: 12, weight: "medium" }),
            ui.field({
              key: `tt-input-${i}`, editor: editors[i], w: "full", label: field.label,
              placeholder: field.placeholder || "", mono: !!field.mono, disabled: !!form.busy,
              multiline: !!field.multiline, maxH: field.multiline ? 110 : undefined,
            }),
          ]),
        ))
        if (form.error) rows.push(ui.text(form.error, { size: 12, color: "status-danger", wrap: true }))
        rows.push(ui.row({ w: "full", justify: "end", gap: 8, pt: 4 }, [
          ui.button({ text: "Cancel", variant: "ghost", disabled: !!form.busy, onPress: close }),
          ui.button({ key: "tt-submit", text: form.submit, variant: "contrast", loading: !!form.busy,
            disabled: !!form.busy || (form.files && !form.selected.size), onPress: submit }),
        ]))
        return ui.col({ w: "full", pad: 20, gap: 14 }, rows)
      })
    },
  })
  return function open(spec: Form) {
    const staged = spec.files?.filter(f => f.status !== "??" && f.status[0] !== ".")
    const initial = staged?.length ? staged : spec.files?.filter(f => f.status !== "??")
    active = { ...spec, selected: new Set(initial?.map(f => f.path) || []) }
    editors.forEach((editor, i) => editor.SetText(spec.fields[i]?.value || ""))
    changed.Fire()
    Dialog.Open("form")
  }
}

export { setupForms }
