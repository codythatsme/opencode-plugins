import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { execFile as execute } from "node:child_process"
const execFile = promisify(execute)
import { bridge } from "../gui/bridge.ts"

function worker(home: string, data: string, env: NodeJS.ProcessEnv = {}) {
  return bridge({
    async RunAsync(spec) {
      const result = execFile(spec.program, spec.args ?? [], {
        cwd: home, timeout: (spec.timeout ?? 180) * 1000, maxBuffer: 8 << 20,
        env: { PATH: process.env.PATH, HOME: home, TMPDIR: os.tmpdir(), ...spec.env, ...env },
      })
      result.child.stdin!.end(spec.stdin)
      return { ok: true, timedOut: false, ...await result }
    },
  }, data)
}
function fixture() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skills-test-")))
  const project = path.join(home, "Example Project")
  fs.mkdirSync(project)
  const root = path.join(home, ".agents/skills")
  const claude = path.join(home, ".claude/skills")
  const pi = path.join(home, ".pi/agent/skills")
  const data = path.join(home, "data")
  return { home, data, project, root, claude, pi, run: worker(home, data),
    cleanup: () => fs.rmSync(home, { recursive: true, force: true }) }
}
export { worker, fixture }
