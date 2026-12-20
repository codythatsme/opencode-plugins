const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")
const { promisify } = require("node:util")
const execFile = promisify(require("node:child_process").execFile)
const { bridge } = require("../gui/bridge")

function worker(home, data, env = {}) {
  return bridge({ GetService: () => ({
    PluginDataDir: () => data,
    async RunAsync(spec) {
      const result = execFile(spec.program, spec.args, {
        cwd: home, timeout: spec.timeout * 1000, maxBuffer: 8 << 20,
        env: { PATH: process.env.PATH, HOME: home, TMPDIR: os.tmpdir(), ...spec.env, ...env },
      })
      result.child.stdin.end(spec.stdin)
      return { ok: true, ...await result }
    },
  }) })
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
module.exports = { worker, fixture }
