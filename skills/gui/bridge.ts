// Desktop's JS runtime has no Node APIs. Keep the worker in the approved
// plugin sources and send only the request (including editor text) on stdin.
import lock from "./runtime/package-lock.json" with { type: "json" }
import start from "./node/start.ts"
import library from "./node/library.ts"
import cli from "./node/cli.ts"
import write from "./node/write.ts"
import main from "./node/main.ts"
import type { Input, Replies } from "./protocol.ts"
export const program = [start, library, cli, write, main].join("\n")

interface Runner {
  RunAsync(spec: ProcessSpec): Promise<ProcessOutput>
}

function bridge(process: Runner, data: string) {
  return async <K extends keyof Replies>(action: K, input: Input = {}): Promise<Replies[K]> => {
    const result = await process.RunAsync({
      // Finder launches may lack the Homebrew and fnm paths. All parameters
      // remain separate argv entries, including the fixed worker program.
      program: "/bin/sh",
      args: ["-c", 'PATH="$PATH:$HOME/.local/share/fnm/aliases/default/bin:/opt/homebrew/bin:/usr/local/bin"; exec node "$@"',
        "skills", "--input-type=module-typescript", "-e", program, data],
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
    let reply: { error: string } | { value: Replies[K] }
    try { reply = JSON.parse(result.stdout) }
    catch { throw new Error("Incomplete reply from the Skills worker. Refresh and try again.") }
    if ("error" in reply) throw new Error(reply.error)
    return reply.value
  }
}
export { bridge }
