// Desktop's JS runtime has no Node APIs. Keep the worker in the approved
// plugin sources and send only the request (including editor text) on stdin.
const lock = require("./runtime/package-lock.json")
const program = [
  require("./node/start.js"),
  require("./node/library.js"),
  require("./node/cli.js"),
  require("./node/write.js"),
  require("./node/main.js"),
].join("\n")

function bridge(ctx) {
  const process = ctx.GetService("Process")
  const data = ctx.GetService("App").PluginDataDir()
  return async (action, input = {}) => {
    const result = await process.RunAsync({
      // Finder launches may lack the Homebrew and fnm paths. All parameters
      // remain separate argv entries, including the fixed worker program.
      program: "/bin/sh",
      args: ["-c", 'PATH="$PATH:$HOME/.local/share/fnm/aliases/default/bin:/opt/homebrew/bin:/usr/local/bin"; exec node "$@"',
        "skills", "--input-type=commonjs", "-e", program, data],
      stdin: JSON.stringify({ action, input, lock }),
      encoding: "utf8", timeout: 180,
      env: { DISABLE_TELEMETRY: "1", GIT_TERMINAL_PROMPT: "0", NO_COLOR: "1" },
    })
    if (result.timedOut) throw new Error("Skills timed out. Refresh the library before retrying.")
    if (!result.ok) {
      const message = (result.stderr || result.error || "").trim()
      if (!message || /node: (not found|No such file)/.test(message)) throw new Error("Skills needs Node.js 22.20+ and npm on PATH.")
      throw new Error(message.slice(-450))
    }
    let reply
    try { reply = JSON.parse(result.stdout) }
    catch { throw new Error("Incomplete reply from the Skills worker. Refresh and try again.") }
    if (reply.error) throw new Error(reply.error)
    return reply.value
  }
}
module.exports = { bridge }
