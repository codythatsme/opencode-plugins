const { collect } = require("./documents.js")

// Keep only document metadata and the last completed message. A new turn normally
// needs one page, even in a thread with years of history.
async function history({ Server, Workspace }, session, previous, active, recheck = false) {
  const base = `/api/session/${encodeURIComponent(session.id)}`
  const options = { server: session.serverId, headers: { "x-opencode-capabilities": "experimental-media-uri" } }
  async function get(path) {
    const res = await Server.RequestAsync("GET", path, undefined, options)
    if (!res.ok || !res.json) throw new Error("Couldn’t load thread history.")
    return res.json
  }

  const found = new Map()
  const seen = new Set()
  let cursor
  let newest
  let matched = false
  // A staged undo can start at a user prompt. In that case walk all message IDs
  // to find the boundary; otherwise ask for assistant messages only.
  const info = previous || (await get(base)).data
  const subpath = info?.subpath
  const revert = info?.revert?.messageID
  let skipping = !!revert
  while (active()) {
    const page = cursor ? `cursor=${encodeURIComponent(cursor)}` : "order=desc"
    // A step can include large tool outputs. Avoid fetching a full page again
    // when only one or two messages have changed since the last step.
    const limit = previous && !cursor ? 4 : 20
    const result = await get(`${base}/message?limit=${limit}&${page}${revert ? "" : "&type=assistant"}`)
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
  if (matched && recheck) {
    for (const file of previous.items) {
      if (!found.has(file.key)) found.set(file.key, { ...file })
    }
  }
  const items = []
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
  if (matched && !recheck) {
    for (const file of previous.items) {
      if (!found.has(file.key)) items.push(file)
    }
  }
  return { items, newest: newest || (matched ? previous.newest : null), revert, subpath }
}

module.exports = { history }
