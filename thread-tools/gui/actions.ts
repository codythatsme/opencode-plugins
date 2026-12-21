import type { Script, Form, Safe } from "./types.ts"

type ScriptSession = Pick<Session, "id" | "directory" | "projectId" | "serverId">
interface ProjectScripts { items: Script[]; preferred: string }
export type Scripts = Record<string, ProjectScripts>
interface Services {
  Store: { Value(name: string, initial: Scripts): Pick<StoreValue<Scripts>, "Get" | "Set"> & {
    Changed: { Connect(callback: () => void): void }
  } }
  Terminal: Pick<TerminalService, "Available" | "OpenAsync"> & {
    Attach(id: string): Pick<PtySession, "Write"> | null
  }
  Browser: { OpenAsync(spec: BrowserOpenSpec): Promise<object | null> }
  Dialog: Pick<DialogService, "ConfirmAsync">
  System: Pick<SystemService, "RandomId">
  Toast: Pick<ToastService, "Info">
  Menu: Pick<MenuService, "OpenAsync">
  Commands: Pick<CommandsService, "Keybind">
  current(): ScriptSession | null
  guard(session: ScriptSession, write?: boolean): void
  safe: Safe
  form(spec: Form): void
  changed: Pick<ScriptSignal, "Fire">
}

function projectKey(session: Pick<Session, "projectId" | "directory">) {
  return session.projectId && session.projectId !== "global"
    ? `project:${session.projectId}` : `folder:${session.directory}`
}

function normalizeAction(input: Partial<Script>) {
  const name = input.name?.trim()
  const command = input.command?.trim()
  const previewUrl = input.previewUrl?.trim() || ""
  if (!name || !command) throw new Error("Enter a name and a command.")
  if (/[\x00-\x1f\x7f]/.test(name + command + previewUrl)) {
    throw new Error("Use a single command line without control characters.")
  }
  if (previewUrl && !/^https?:\/\/[^\s/@]+(?:\/[^\s]*)?$/i.test(previewUrl)) {
    throw new Error("Use a full http:// or https:// preview URL.")
  }
  return { name, command, previewUrl }
}

function setupActions(ctx: Pick<WindowContext, "AddCommand">, services: Services) {
  const { Store, Terminal, Browser, Dialog, System, Toast, Menu, Commands,
    current, guard, safe, form, changed } = services
  const saved = Store.Value("actions", {})
  const shortcuts = new Map<string, { name: string; contribution: Contribution }>()
  function get(session: ScriptSession) {
    return saved.Get()[projectKey(session)] || { items: [], preferred: "" }
  }
  function update(session: ScriptSession, data: ProjectScripts) {
    saved.Set({ ...saved.Get(), [projectKey(session)]: data })
  }
  function primary(session: ScriptSession) {
    const { items, preferred } = get(session)
    return items.find(item => item.id === preferred) || items[0]
  }
  async function run(session: ScriptSession, action: Script) {
    guard(session, true)
    const item = get(session).items.find(i => i.id === action.id)
    if (!item || item.command !== action.command) throw new Error("The script changed. Select it again.")
    if (!Terminal.Available()) throw new Error("OpenCode terminals are unavailable.")
    const terminal = await Terminal.OpenAsync(session.id, true)
    guard(session, true)
    const pty = terminal.id && Terminal.Attach(terminal.id)
    if (!pty) throw new Error("Could not open a new terminal.")
    pty.Write(`${item.command}\r`)
    update(session, { ...get(session), preferred: item.id })
    if (item.previewUrl) {
      const tab = await Browser.OpenAsync({ url: item.previewUrl, sessionId: session.id, background: true })
      if (!tab) Toast.Info("Preview unavailable", item.previewUrl)
    }
  }

  // These native commands also appear in Settings > Shortcuts. Each binding follows its saved action.
  function register() {
    const values = saved.Get()
    const wanted = new Set<string>()
    for (const key of Object.keys(values)) {
      for (const item of values[key].items) {
        wanted.add(item.id)
        const prev = shortcuts.get(item.id)
        if (prev?.name === item.name) continue
        if (prev) prev.contribution.Withdraw()
        const contribution = ctx.AddCommand({
          id: `run-${item.id}`, group: "Thread Tools", section: "session", requiresSession: true,
          title: `Run script: ${item.name}`,
          enabled: () => {
            const session = current()
            return !!session && projectKey(session) === key
          },
          run: safe(() => {
            const session = current()
            if (!session || projectKey(session) !== key) return
            const action = get(session).items.find(a => a.id === item.id)
            if (action) return run(session, action)
          }),
        })
        shortcuts.set(item.id, { name: item.name, contribution })
      }
    }
    for (const [id, entry] of shortcuts) {
      if (wanted.has(id)) continue
      entry.contribution.Withdraw()
      shortcuts.delete(id)
    }
    changed.Fire()
  }
  register()
  saved.Changed.Connect(register)

  function edit(session: ScriptSession, item: Partial<Script> = {}) {
    guard(session)
    form({
      title: item.id ? "Edit project script" : "Add project script",
      hint: "Runs in a new terminal in the current chat’s folder. Assign a key in Settings → Shortcuts.",
      fields: [
        { key: "name", label: "Name", value: item.name, placeholder: "Dev server" },
        { key: "command", label: "Command", value: item.command, placeholder: "npm run dev", mono: true },
        { key: "previewUrl", label: "Open preview on run · optional", value: item.previewUrl,
          placeholder: "http://localhost:3000", mono: true },
      ],
      submit: "Save script",
      save(values) {
        guard(session)
        const data = get(session)
        const action = { ...normalizeAction(values), id: item.id || System.RandomId() }
        if (data.items.some(a => a.id !== action.id && a.name.toLowerCase() === action.name.toLowerCase())) {
          throw new Error("A script with this name already exists.")
        }
        const items = item.id ? data.items.map(a => a.id === item.id ? action : a) : [...data.items, action]
        update(session, { items, preferred: data.preferred || action.id })
      },
    })
  }

  async function menu(session: ScriptSession, anchorKey: string) {
    const { items } = get(session)
    const selected = primary(session)
    const manage = items.map((a, i) => ({
      title: a.name,
      children: [
        { id: `prefer:${i}`, title: "Make primary", checked: a.id === selected.id },
        { id: `edit:${i}`, title: "Edit…" },
        { id: `delete:${i}`, title: "Delete…", danger: true },
      ],
    }))
    const choice = await Menu.OpenAsync({
      anchorKey, align: "end", label: "Project scripts", minWidth: 232,
      items: [
        ...items.map((a, i) => ({
          title: a.name, id: `run:${i}`, icon: "terminal",
          keys: Commands.Keybind(`thread-tools.run-${a.id}`) || undefined,
        })),
        ...(items.length ? [{ kind: "separator" as const }, { title: "Manage scripts", children: manage }] : []),
        { id: "new", title: "Add script…", icon: "plus" },
      ],
    })
    if (!choice) return
    guard(session)
    if (choice === "new") return edit(session)
    const [verb, index] = choice.split(":")
    const item = items[Number(index)]
    if (!item) return
    if (verb === "run") return run(session, item)
    if (verb === "prefer") update(session, { ...get(session), preferred: item.id })
    if (verb === "edit") edit(session, item)
    if (verb === "delete" && await Dialog.ConfirmAsync({
      title: `Delete ${item.name}?`, body: "Removes the saved action from this project. Files on disk are unchanged.",
      confirmLabel: "Delete", destructive: true,
    })) {
      guard(session)
      const data = get(session)
      const remaining = data.items.filter(a => a.id !== item.id)
      update(session, { items: remaining, preferred: data.preferred === item.id ? remaining[0]?.id || "" : data.preferred })
    }
  }
  return { primary, menu, run, edit }
}

export { setupActions, projectKey, normalizeAction }
