export default String.raw`
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createRequire } from "node:module"
import { spawnSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { stripVTControlCharacters, isDeepStrictEqual } from "node:util"
import type { Directory, Installed, Scope, Hit, Input, Replies } from "./protocol.ts"

type Root = Directory & { present: boolean }
interface LockEntry {
  source: string
  sourceType: string
  sourceBaseUrl?: string
  sourceUrl?: string
  skillPath?: string
  installMode?: string
}
interface Lock { version: number; skills: Record<string, LockEntry> }
type Inventory = Replies["list"] & { locks: Partial<Record<Scope, Lock>> }
interface Request {
  action: keyof Replies
  input: Input
  lock: { packages: Record<string, object> }
}
const { join, dirname, basename, relative, resolve } = path
const { action, input, lock }: Request = JSON.parse(fs.readFileSync(0, "utf8"))
const data = process.argv[1]
const home = os.homedir()
const mkdir = (dir: string) => fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
const read = (file: string) => fs.readFileSync(file, "utf8")
const json = (value: unknown) => JSON.stringify(value, null, 2) + "\n"
const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const lstat = (file: string) => fs.lstatSync(file, { throwIfNoEntry: false })
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const short = (file: string) => file.startsWith(home + "/") ? "~" + file.slice(home.length) : file
const project = input.project && path.isAbsolute(input.project) && fs.existsSync(input.project) ?
  fs.realpathSync(input.project) : null
const validName = (name: string) => typeof name === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(name)
const validRepo = (repo: string) => typeof repo === "string" && /^[\w-]+\/[\w.-]+$/.test(repo) && !repo.endsWith("/..") && !repo.endsWith("/.")
const validSite = (site: string) => typeof site === "string" && /^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/i.test(site) &&
  !/\.(local|localhost|internal)$/i.test(site)
function insist(ok: unknown, message: string): asserts ok { if (!ok) throw new Error(message) }
function scopeOfRequest(): Scope {
  insist(input.scope === "global" || (project && input.scope === "project"), "Choose a valid scope.")
  return input.scope
}
function clean(message: unknown) {
  return stripVTControlCharacters(String(message)).replace(/https?:\/\/[^/\s]+@/g, "https://").trim().slice(-600)
}

// Provision the CLI in a private, versioned cache. Never load modules from
// the current project or run package lifecycle scripts.
function dependencies() {
  const [major, minor] = process.versions.node.split(".").map(Number)
  insist(major > 22 || major === 22 && minor >= 20, "Skills needs Node.js 22.20 or later.")
  insist(path.isAbsolute(data), "Missing plugin data folder.")
  const dir = join(data, "runtime-" + hash(json(lock)).slice(0, 12))
  if (!fs.existsSync(join(dir, "node_modules/skills/bin/cli.mjs"))) {
    mkdir(data)
    const build = fs.mkdtempSync(join(data, ".runtime-"))
    try {
      fs.writeFileSync(join(build, "package.json"), json({ ...lock.packages[""], private: true }))
      fs.writeFileSync(join(build, "package-lock.json"), json(lock))
      const run = spawnSync("npm", ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-offline"], {
        cwd: build, encoding: "utf8", timeout: 90000, env: { ...process.env, PATH: dirname(process.execPath) + ":" + process.env.PATH },
      })
      insist(run.status === 0, "Could not set up the skills CLI. " + (run.error?.message || run.stderr))
      try { fs.renameSync(build, dir) } catch (error) { if (!fs.existsSync(dir)) throw error }
    } finally { fs.rmSync(build, { force: true, recursive: true }) }
  }
  const load = createRequire(join(dir, "package.json"))
  return { api: load("skills"), yaml: load("yaml"), bin: load.resolve("skills/bin/cli.mjs") }
}
let api: typeof import("skills"), yaml: typeof import("yaml"), bin: string
`
