// Watch only direct gh pr create invocations. A pasted URL or a PR lookup is not a new link.
function watchCreation(server, onCreated) {
  const pending = new Set()
  function listen(type, callback) {
    server.OnEvent(`session.tool.${type}`).Connect(event => {
      const data = event.data?.sessionID ? event.data : event.data?.data
      if (!data?.sessionID || !data.id || !server.IsLocal()) return
      const key = `${data.sessionID}:${data.assistantMessageID}:${data.id}`
      callback(key, data)
    })
  }
  listen("called", (key, data) => {
    const command = data.input?.command
    if (typeof command === "string" && /^\s*gh\s+pr\s+create(?:\s|$)/.test(command) &&
        !/(?:^|\s)--(?:dry-run|web)(?:\s|$)/.test(command)) {
      if (pending.size >= 64) pending.delete(pending.values().next().value)
      pending.add(key)
    }
  })
  listen("failed", key => pending.delete(key))
  listen("success", (key, data) => {
    if (!pending.delete(key) || data.metadata?.exit > 0 || data.metadata?.exitCode > 0) return
    const text = data.content?.find(part => part.type === "text")?.text?.trim()
    if (text && /^https:\/\/github\.com\/[a-z0-9][\w-]*\/[\w.-]+\/pull\/[1-9]\d*$/i.test(text)) {
      onCreated(data.sessionID, text)
    }
  })
}

module.exports = { watchCreation }
