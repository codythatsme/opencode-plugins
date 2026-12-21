import { collect } from "./documents.ts"
import type { Artifact, Message } from "./documents.ts"

export interface SessionInfo { subpath?: string; revert?: { messageID: string } }
export interface History { items: Artifact[]; newest?: string | null; subpath?: string; revert?: string }
export interface Services {
  Server: { RequestAsync(method: "GET", path: string, body: undefined, options: { server: string; headers: Record<string, string> }): Promise<{ ok: boolean; json?: unknown }> }
  Workspace: { StatAsync(path: string): Promise<{ exists: boolean; isDir?: boolean; size: number } | null> }
}

// Keep only document metadata and the last completed message. A new turn normally
// needs one page, even in a thread with years of history.
async function history({ Server, Workspace }: Services, session: Pick<Session, "id" | "directory" | "serverId">, previous: History | null, active: () => boolean, recheck = false) {
  const base = `/api/session/${encodeURIComponent(session.id)}`
  const options = { server: session.serverId, headers: { "x-opencode-capabilities": "experimental-media-uri" } }
  async function get<T>(path: string) {
    const res = await Server.RequestAsync("GET", path, undefined, options)
    if (!res.ok || !res.json) throw new Error("Couldn’t load thread history.")
    return res.json as T
  }

  const found = new Map<string, Artifact>()
  const seen = new Set<string>()
  let cursor: string | null | undefined
  let newest: string | undefined
  let matched = false
  // A staged undo can start at a user prompt. In that case walk all message IDs
  // to find the boundary; otherwise ask for assistant messages only.
  const info = previous ? undefined : (await get<{ data: SessionInfo }>(base)).data
  const subpath = previous?.subpath ?? info?.subpath
  const revert = previous?.revert ?? info?.revert?.messageID
  let skipping = !!revert
  while (active()) {
    const page = cursor ? `cursor=${encodeURIComponent(cursor)}` : "order=desc"
    // A step can include large tool outputs. Avoid fetching a full page again
    // when only one or two messages have changed since the last step.
    const limit = previous && !cursor ? 4 : 20
    const result = await get<{ data: Message[]; cursor?: { next?: string | null } }>(`${base}/message?limit=${limit}&${page}${revert ? "" : "&type=assistant"}`)
    if (!active()) return
    if (!Array.isArray(result.data)) throw new Error("Unexpected thread history format.")
    for (const message of result.data) {
      if (skipping) {
        if (message.id === revert) skipping = false
        continue
      }
      if (previous?.newest === message.id) {
        matched = true
        break
      }
      if (!newest && message.type === "assistant" && message.time.completed != null) newest = message.id
      collect(message, session, found, subpath)
    }
    cursor = result.cursor?.next
    if (matched || !cursor || !result.data.length) break
    if (seen.has(cursor)) throw new Error("Couldn’t load older messages.")
    seen.add(cursor)
  }

  // The dropdown can recheck known files without paging through old messages.
  // Copy cached entries so an interrupted check can't change the visible list.
  if (matched && previous && recheck) {
    for (const file of previous.items) {
      if (!found.has(file.key)) found.set(file.key, { ...file })
    }
  }
  const items: Artifact[] = []
  for (const file of found.values()) {
    if (!active()) return
    if (file.source === "delete") continue
    if (file.relative) {
      const stat = await Workspace.StatAsync(file.relative)
      if (!stat?.exists || stat.isDir) continue
      file.size = stat.size
    }
    items.push(file)
  }
  if (matched && previous && !recheck) {
    for (const file of previous.items) {
      if (!found.has(file.key)) items.push(file)
    }
  }
  return { items, newest: newest || (matched && previous ? previous.newest : null), revert, subpath }
}

export { history }
