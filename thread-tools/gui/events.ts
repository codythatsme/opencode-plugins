interface ToolEvent {
  sessionID: string
  assistantMessageID: string
  id: string
  input?: { command?: string }
  metadata?: { exit?: number; exitCode?: number }
  content?: { type: string; text?: string }[]
}
export type Listener = (event: { data?: ToolEvent | { data: ToolEvent } }) => void
interface Events {
  IsLocal(): boolean
  OnEvent(type: string): { Connect(fn: Listener): void }
}

// Watch only direct gh pr create invocations. A pasted URL or a PR lookup is not a new link.
function watchCreation(server: Events, onCreated: (id: string, url: string) => void) {
  const pending = new Set<string>()
  function listen(type: string, callback: (key: string, data: ToolEvent) => void) {
    server.OnEvent(`session.tool.${type}`).Connect(event => {
      const data = event.data && ("sessionID" in event.data ? event.data : event.data.data)
      if (!data?.sessionID || !data.id || !server.IsLocal()) return
      const key = `${data.sessionID}:${data.assistantMessageID}:${data.id}`
      callback(key, data)
    })
  }
  listen("called", (key, data) => {
    const command = data.input?.command
    if (typeof command === "string" && /^\s*gh\s+pr\s+create(?:\s|$)/.test(command) &&
        !/(?:^|\s)--(?:dry-run|web)(?:\s|$)/.test(command)) {
      if (pending.size >= 64) pending.delete(pending.values().next().value!)
      pending.add(key)
    }
  })
  listen("failed", key => pending.delete(key))
  listen("success", (key, data) => {
    if (!pending.delete(key) || (data.metadata?.exit ?? 0) > 0 || (data.metadata?.exitCode ?? 0) > 0) return
    const text = data.content?.find(part => part.type === "text")?.text?.trim()
    if (text && /^https:\/\/github\.com\/[a-z0-9][\w-]*\/[\w.-]+\/pull\/[1-9]\d*$/i.test(text)) {
      onCreated(data.sessionID, text)
    }
  })
}

export { watchCreation }
