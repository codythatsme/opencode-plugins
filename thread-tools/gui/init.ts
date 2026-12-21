import plugin from "@opencode/plugin"
import ui from "@opencode/ui"
import { setupActions } from "./actions.ts"
import { setupForms } from "./forms.ts"
import { repository, reference } from "./repository.ts"
import { watchCreation } from "./events.ts"
import { card, fits } from "./card.ts"
import type { State, PullRequest } from "./types.ts"

type Chat = Pick<Session, "directory" | "id" | "serverId">

function errorText(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

export default plugin.defineWindow(ctx => {
  const Sessions = ctx.GetService("Sessions")
  const Server = ctx.GetService("Server")
  const System = ctx.GetService("System")
  const Process = ctx.GetService("Process")
  const Commands = ctx.GetService("Commands")
  const Layout = ctx.GetService("Layout")
  const App = ctx.GetService("App")
  const Popover = ctx.GetService("Popover")
  const Dialog = ctx.GetService("Dialog")
  const Menu = ctx.GetService("Menu")
  const Toast = ctx.GetService("Toast")
  const Store = ctx.GetService("Store")
  const inboxOpen = ctx.GetService("Contracts").Use("pull-requests.open")
  const skillsOpen = ctx.GetService("Contracts").Use("skills.open")
  const hidden = Store.SessionValue("hidden", false)
  // SessionValue evicts after 50 chats. Only store chats with explicit links, until unlinked.
  const links = Store.Value<Record<string, string[]>>("links", {})
  const changed = ctx.CreateSignal()
  const form = setupForms(ctx, Dialog)
  let state: State | null = null
  let visible = true
  let wide = false
  let disposed = false
  let writing = false

  function current() {
    const session = Sessions.Routed()
    return session?.directory && Server.IsLocal() ? session : null
  }
  function same(a?: Chat | null, b?: Chat | null) {
    return !!a && !!b && a.id === b.id && a.serverId === b.serverId && a.directory === b.directory
  }
  function guard(session: Chat, write = false) {
    if (!same(current(), session)) throw new Error("The active chat changed. Try again in the original chat.")
    if (write && !Server.CanWrite()) throw new Error("This session is read-only.")
  }
  function safe(fn: () => unknown) {
    return async () => {
      try { await fn() }
      catch (error) { Toast.Error("Thread Tools", errorText(error)) }
    }
  }
  const scripts = setupActions(ctx, {
    Store, Dialog, System, Toast, Menu, Commands, current, guard, safe, form, changed,
    Terminal: ctx.GetService("Terminal"), Browser: ctx.GetService("Browser"),
  })

  async function refresh(force: boolean) {
    if (!visible || disposed || writing) return
    const session = current()
    if (!session) {
      state = null
      return
    }
    if (!state || !same(session, state.session)) {
      state = { session, repo: repository(Process, session.directory), prs: [], lastLookup: 0 }
      changed.Fire()
    }
    const s = state
    if (s.loading) {
      if (force) s.again = true
      return
    }
    s.loading = true
    try {
      const info = await s.repo.inspect()
      if (state !== s || !same(current(), session)) return
      s.error = ""
      const urls = links.Get()[session.id] || []
      const key = JSON.stringify([info?.repo, info?.branch, info?.remoteBranch, info?.head, urls])
      const lookup = force || s.key !== key || System.Now() - s.lastLookup >= 90000
      if (s.key !== key) {
        s.prs = []
        s.githubError = ""
        s.key = key
      }
      s.info = info
      changed.Fire()
      if (lookup) {
        s.lastLookup = System.Now()
        s.githubError = ""
        const prs: PullRequest[] = []
        // An explicit link belongs to this session even if its branch or folder changes.
        for (const url of urls.length ? urls : [null]) {
          if (disposed || state !== s || s.key !== key || writing || !same(current(), session)) return
          try {
            const pr = await s.repo.pullRequest(url, info)
            if (pr) prs.push({ ...pr, linked: !!url })
          } catch (error) {
            if (url) prs.push({ url, linked: true, number: Number(url.split("/").pop()), title: "Open on GitHub", state: "Unavailable" })
            s.githubError = errorText(error)
          }
        }
        if (s.key === key) s.prs = prs
      }
    } catch (error) {
      s.info = null
      s.error = errorText(error)
    } finally {
      s.loading = false
      if (!disposed && state === s) {
        changed.Fire()
        if (s.again) {
          s.again = false
          task.defer(() => refresh(true))
        }
      }
    }
  }

  async function write(s: State, title: string, work: () => Promise<unknown>) {
    guard(s.session, true)
    if (writing) throw new Error("Another Git action is still running.")
    writing = true
    changed.Fire()
    try {
      await work()
      Toast.Success(title, s.session.directory)
    } finally {
      writing = false
      changed.Fire()
      task.defer(() => refresh(true))
    }
  }

  function changeLink(id: string, url: string, add = true) {
    const data = { ...links.Get() }
    const rest = (data[id] || []).filter(item => item.toLowerCase() !== url.toLowerCase())
    if (add) rest.unshift(url)
    if (rest.length) data[id] = rest
    else delete data[id]
    links.Set(data)
  }
  watchCreation(Server, changeLink)
  links.Changed.Connect(() => task.defer(() => refresh(true)))

  async function pin(s: Pick<State, "session" | "info">) {
    const value = await Dialog.PromptAsync({
      title: "Link a pull request", body: `Keep this PR with this chat, even after you switch branches.`,
      placeholder: s.info?.repo ? "GitHub URL or #123" : "https://github.com/owner/repo/pull/123",
      confirmLabel: "Link PR",
    })
    if (value == null) return
    guard(s.session)
    changeLink(s.session.id, reference(value, s.info?.repo))
  }

  async function prMenu(s: State, pr: PullRequest, anchorKey: string) {
    const choice = await Menu.OpenAsync({
      label: `Pull request #${pr.number}`, anchorKey, align: "end", minWidth: 208,
      items: [
        { id: "open", title: "Open on GitHub", icon: "arrow-up-right" },
        { id: "copy", title: "Copy PR URL", icon: "copy" },
        { id: "checks", title: "View checks", enabled: !!pr.checks?.rows.length },
        { kind: "separator" },
        { id: "link", title: pr.linked ? "Unlink from chat" : "Keep with this chat" },
        { id: "add", title: "Link another PR…", icon: "plus" },
      ],
    })
    if (!choice) return
    guard(s.session)
    if (choice === "open") System.OpenExternal(pr.url)
    if (choice === "copy") System.CopyText(pr.url)
    if (choice === "checks" && pr.checks) {
      const rows = pr.checks.rows.map(c => `${c.kind === "passed" ? "✓" : c.kind === "failed" ? "×" : "…"}  ${c.name}`)
      await Dialog.AlertAsync({ title: `Checks · #${pr.number}`, body: rows.join("\n") })
    }
    if (choice === "link") changeLink(s.session.id, pr.url, !pr.linked)
    if (choice === "add") await pin(s)
  }

  async function gitAction(s: State, action: string) {
    const info = s.info
    guard(s.session)
    if (action === "link") return pin(s)
    if (action === "refresh") return refresh(true)
    if (action === "changes") {
      if (!Commands.Run("review.open")) Layout.OpenPanel("review:changes")
      return
    }
    guard(s.session, true)
    if (!info?.branch) throw new Error("Check out a branch first.")
    if (action === "commit") {
      if (!info.files.length) throw new Error("No uncommitted changes.")
      if (info.files.some(file => file.conflict)) throw new Error("Resolve merge conflicts first.")
      return form({
        title: `Commit to ${info.branch}`,
        hint: `Includes the entire working copy of each selected file, even if partially staged. Other staged files stay staged.\n${info.root}`,
        fields: [{ key: "message", label: "Commit message", placeholder: "Describe this change", multiline: true }],
        files: info.files, submit: "Commit selected",
        save: (values, files) => write(s, "Changes committed", () => s.repo.commit(info, files, values.message)),
      })
    }
    if (action === "create") {
      const base = await s.repo.defaultBranch(info)
      guard(s.session)
      return form({
        title: "Create pull request",
        hint: `${info.repo} · ${info.remoteBranch}\nOnly pushed commits are included. This will publish the PR on GitHub.`,
        fields: [
          { key: "base", label: "Base branch", value: base, mono: true },
          { key: "title", label: "Title", value: s.session.title },
          { key: "body", label: "Description", multiline: true, placeholder: "Summary and testing" },
        ],
        submit: "Create PR",
        save: values => write(s, "Pull request created", async () => {
          const url = await s.repo.create(info, values.title, values.base, values.body)
          changeLink(s.session.id, url)
          Toast.Info("Linked to chat", url)
        }),
      })
    }
    if (action !== "push" && action !== "pull") return
    const push = action === "push"
    const dest = `${info.remote}/${info.remoteBranch}`
    const ok = await Dialog.ConfirmAsync({
      title: push ? `Push ${info.branch}?` : `Pull into ${info.branch}?`,
      body: `${info.root}\n${info.repo || info.remote}\n\n` +
        (push ? `Publish local commits to ${dest}${info.upstream ? "." : " and set it as upstream."}` :
          `Fast-forward from ${dest}. Diverged history will stop the pull.`),
      confirmLabel: push ? "Push commits" : "Pull changes",
    })
    if (ok) await write(s, push ? "Push complete" : "Pull complete", () => s.repo.sync(info, action))
  }

  async function gitMenu(s: State, anchorKey: string) {
    const info = s.info
    const can = !!info?.branch && Server.CanWrite() && !writing
    const action = await Menu.OpenAsync({
      anchorKey, align: "end", label: "Git actions", minWidth: 225,
      items: [
        { id: "commit", title: "Commit changes…", enabled: can && !!info.files.length },
        { id: "pull", title: "Pull · fast-forward…", enabled: can && !!info.upstream },
        { id: "push", title: "Push…", enabled: can && info.hasRemote && !info.behind && info.head !== "(initial)" },
        { id: "create", title: "Create pull request…", enabled: can && !!info.repo && info.head !== "(initial)" },
        { kind: "separator" },
        { id: "link", title: "Link pull request…", icon: "plus" },
        { id: "refresh", title: "Refresh", icon: "refresh" },
      ],
    })
    if (action) await gitAction(s, action)
  }

  function content(view: View, session: Session, floating: boolean) {
    const s: State = state && same(session, state.session) ? state :
      { session, repo: repository(Process, session.directory), prs: [], lastLookup: 0 }
    const script = scripts.primary(session)
    const version = [session.id, session.directory, changed.Version(), script?.id, writing].join(":")
    return view.Memo("tt-content", version, () => card({
      s, floating, script, writing, safe,
      run: () => script ? scripts.run(session, script) : scripts.edit(session),
      scriptMenu: () => scripts.menu(session, "tt-scripts-menu"),
      gitMenu: () => gitMenu(s, "tt-git-menu"),
      git: name => gitAction(s, name),
      copy: () => { if (!s.info) return; System.CopyText(s.info.branch || s.info.head); Toast.Success("Copied to clipboard") },
      open: pr => System.OpenExternal(pr.url),
      prMenu: (pr, key) => prMenu(s, pr, key),
      githubError: () => Dialog.AlertAsync({ title: "GitHub unavailable", body: `${s.githubError}\n\nCheck GitHub CLI (gh auth status) and refresh.` }),
      refresh: () => refresh(true),
    }))
  }

  // Contract 1.21 supplies window dimensions to edge slots, but not yet to window.overlay.
  // This slot contributes no pixels; only crossing a breakpoint needs to rebuild the card.
  ctx.AddSlot({
    id: "measure", at: "window.bottom",
    render(_view, props) {
      const next = fits(props.width, props.height)
      if (next !== wide) {
        wide = next
        task.defer(() => changed.Fire())
      }
      return null
    },
  })
  function canFloat(session: Session) {
    return wide && !Layout.Narrow() && !Layout.RegionOpen(session.id)
  }
  // Leave chat preferences and in-flight Git work alone on full-page views.
  function cardSession() {
    return inboxOpen.Get() || skillsOpen.Get() ? null : current()
  }
  for (const page of [inboxOpen, skillsOpen]) page.Changed.Connect(() => {
    if (page.Get() && Popover.IsOpen("tools")) Popover.Close()
  })
  function toggle() {
    const session = cardSession()
    if (!session) return
    if (canFloat(session)) {
      Popover.Close()
      hidden.Set(session.id, !hidden.Get(session.id))
    } else {
      Popover.Toggle({ id: "tools", anchorKey: "tt-toggle", align: "end", gap: 8 })
    }
    changed.Fire()
    task.defer(() => refresh(false))
  }
  ctx.AddSlot({
    at: "session.header", id: "toggle", order: 5,
    render(view, props) {
      const session = cardSession()
      if (!session || session.id !== props.sessionId || !props.active) return null
      const shown = canFloat(session) ? !hidden.Get(session.id) : Popover.IsOpen("tools")
      const label = shown ? "Hide Thread Tools" : "Show Thread Tools"
      // The shell assigns the slot root its own key. Keep the popover anchor one level below it.
      return view.Memo("tt-button", `${session.id}:${shown}`, () => ui.row({}, [
        ui.iconButton({ key: "tt-toggle", icon: "tools-card", label, help: label, pressed: shown, onPress: toggle }),
      ]))
    },
  })
  ctx.AddSlot({
    at: "window.overlay", id: "card",
    render(view, props) {
      const session = cardSession()
      if (!session || session.id !== props.sessionId || !canFloat(session) || hidden.Get(session.id) ||
          Dialog.AnyOpen() || Popover.IsOpen("tools")) return null
      return content(view, session, true)
    },
  })
  ctx.AddPopover({
    id: "tools", width: 264, title: "Thread Tools",
    render(view) {
      const session = cardSession()
      return session ? content(view, session, false) : null
    },
  })
  ctx.AddCommand({ id: "toggle", title: "Toggle Thread Tools", section: "session", requiresSession: true,
    enabled: () => !!cardSession(), run: toggle })
  ctx.AddCommand({ id: "link", title: "Link GitHub pull request to chat", section: "session", requiresSession: true,
    enabled: () => !!current(), run: safe(() => {
      const session = current()
      if (session) return pin({ session, info: same(session, state?.session) ? state?.info : null })
    }) })

  Sessions.RoutedChanged.Connect(() => {
    Popover.Close()
    task.defer(() => refresh(false))
  })
  App.VisibilityChanged.Connect(shown => {
    visible = shown
    if (shown) task.defer(() => refresh(false))
  })
  ctx.Disposing.Connect(() => { disposed = true })
  async function tick() {
    if (disposed) return
    const session = cardSession()
    if (session && ((canFloat(session) && !hidden.Get(session.id)) || Popover.IsOpen("tools"))) {
      await refresh(false)
    }
    if (!disposed) task.delay(20, tick)
  }
  task.defer(() => refresh(false))
  task.delay(20, tick)
})
