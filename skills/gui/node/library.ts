export default String.raw`
const universal = ".agents/skills"
const legacy = {
  ".pi/agent/skills": "Pi", ".pi/skills": "Pi", ".codex/skills": "Codex",
  ".opencode/skills": "OpenCode", ".cline/skills": "Cline", ".factory/skills": "Droid",
  ".github/skills": "GitHub Copilot", ".goose/skills": "Goose", ".kilo/skills": "Kilo Code",
  ".kilocode/skills": "Kilo Code", ".zencoder/skills": "Zencoder", ".cursor/skills": "Cursor",
  ".gemini/skills": "Gemini CLI", ".windsurf/skills": "Windsurf",
}
function roots() {
  const byPath = new Map<string, Root>()
  function add(scope: Scope, dir: string | null | undefined, name: string, primary = false) {
    if (!dir || !path.isAbsolute(dir)) return
    dir = resolve(dir)
    let root = byPath.get(dir)
    if (!root) {
      root = { dir, scope, primary, agents: [], present: fs.existsSync(dir),
        label: scope === "global" ? short(dir) : "./" + relative(project!, dir) }
      byPath.set(dir, root)
    }
    if (!root.agents.includes(name)) root.agents.push(name)
  }
  for (const scope of ["global", "project"] as const) {
    const global = scope === "global"
    const base = global ? home : project
    if (!base || !global && (base === home || base === "/")) continue
    const shared = join(base, universal)
    add(scope, shared, "Universal", true)
    for (const agent of api.getSupportedAgents()) {
      if (agent.id === "universal") continue
      const native = global ? agent.globalSkillsDir : join(base, agent.projectSkillsDir)
      add(scope, native, agent.name)
      if (agent.universal && (!global || !agent.id.startsWith("antigravity"))) add(scope, shared, agent.name)
    }
    for (const [dir, name] of Object.entries(legacy)) add(scope, join(base, dir), name)
    if (global) {
      for (const name of [".openclaw", ".clawdbot", ".moltbot"]) {
        const dir = join(home, name, "skills")
        if (fs.existsSync(dir)) add(scope, dir, "OpenClaw")
      }
      add(scope, join(home, ".config/opencode/skills"), "OpenCode")
      add(scope, join(home, ".claude/skills"), "Claude Code")
      if (process.env.CODEX_HOME) add(scope, join(process.env.CODEX_HOME, "skills"), "Codex")
      if (process.env.PI_CODING_AGENT_DIR) add(scope, join(process.env.PI_CODING_AGENT_DIR, "skills"), "Pi")
    } else {
      const subagents = join(base, "agent/subagents")
      if (lstat(subagents)?.isDirectory()) {
        for (const entry of fs.readdirSync(subagents, {withFileTypes: true})) {
          if (entry.isDirectory() && validName(entry.name)) add(scope, join(subagents, entry.name, "skills"), "Eve · " + entry.name)
        }
      }
    }
  }
  return [...byPath.values()].sort((a,b) => a.scope.localeCompare(b.scope) ||
    Number(b.primary) - Number(a.primary) || Number(b.present) - Number(a.present) ||
    a.agents[0].localeCompare(b.agents[0]))
}

function document(raw: string) {
  const match = /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*(?:\r?\n|$))/m.exec(raw)
  const header = match && match.index === 0 ? match : null
  const doc = yaml.parseDocument(header ? header[2] : "", { logLevel: "silent" })
  const problem = doc.errors[0]?.message || (doc.contents && !yaml.isMap(doc.contents) ? "Expected a YAML map." : "")
  const auto = doc.getIn(["metadata", "opencode/autoinvoke"])
  const disabled = doc.get("disable-model-invocation")
  const enabled = auto != null ? String(auto) !== "false" : String(disabled) !== "true"
  return { doc, enabled, problem, header, body: raw.slice(header?.[0].length || 0),
    name: String(doc.get("name") || ""), description: String(doc.get("description") || "") }
}

// Edit scalar ranges in place. Preserve comments, quoting elsewhere, block
// scalars, line endings and the Markdown body, even with both flags present.
function invocation(raw: string, enabled: boolean) {
  const { doc, header, problem } = document(raw)
  insist(!problem, problem)
  const nl = raw.includes("\r\n") ? "\r\n" : "\n"
  const field = "disable-model-invocation"
  if (!header) {
    insist(!/^\uFEFF?---\s/.test(raw), "Unclosed YAML frontmatter.")
    return "---" + nl + field + ": " + !enabled + nl + "---" + nl + raw
  }
  const edits: [number, number, string][] = []
  for (const [keys, value] of [[[field], !enabled], [["metadata", "opencode/autoinvoke"], enabled]] as const) {
    const node = doc.getIn(keys, true)
    if (node) {
      insist(yaml.isScalar(node) && node.range && !node.anchor, "Invocation setting must be a simple YAML value.")
      edits.push([node.range[0], node.range[1], String(value)])
    }
  }
  let front = header[2]
  if (!doc.has(field)) edits.push([front.length, front.length, field + ": " + !enabled + nl])
  for (const [start, end, value] of edits.sort((a,b) => b[0]-a[0])) front = front.slice(0,start) + value + front.slice(end)
  const result = header[1] + front + raw.slice(header[1].length + header[2].length)
  const after = document(result)
  insist(!after.problem && after.enabled === enabled, "Could not safely edit this frontmatter.")
  return result
}

function fingerprint(target: string, flat: boolean) {
  const digest = createHash("sha256")
  let count = 0
  function visit(file: string, name: string) {
    const stat = fs.lstatSync(file)
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(file).sort()) {
        if (child !== ".DS_Store" && child !== ".git") visit(join(file, child), name ? name + "/" + child : child)
      }
      return
    }
    insist(++count <= 20000 && (stat.isSymbolicLink() || stat.isFile()), "Unsupported skill contents: " + file)
    if (stat.isSymbolicLink() && name === "SKILL.md") visit(fs.realpathSync(file), name)
    else if (stat.isSymbolicLink()) digest.update(JSON.stringify([name, "link", fs.readlinkSync(file)]))
    else {
      digest.update(JSON.stringify([name, stat.size, !!(stat.mode & 0o111)]))
      const fd = fs.openSync(file, "r")
      try {
        const chunk = Buffer.allocUnsafe(65536)
        let n
        while ((n = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) digest.update(chunk.subarray(0,n))
      } finally { fs.closeSync(fd) }
    }
  }
  visit(target, flat ? "SKILL.md" : "")
  return digest.digest("hex")
}

function lockPath(scope: Scope) {
  if (scope === "project") return join(project!, "skills-lock.json")
  return process.env.XDG_STATE_HOME ? join(process.env.XDG_STATE_HOME, "skills/.skill-lock.json") :
    join(home, ".agents/.skill-lock.json")
}
function readLock(scope: Scope): Lock {
  const file = lockPath(scope)
  if (!lstat(file)) return { version: scope === "global" ? 3 : 2, skills: {} }
  const result: Lock = JSON.parse(read(file))
  insist(result && typeof result.version === "number" && result.skills && typeof result.skills === "object" &&
    !Array.isArray(result.skills), "Invalid skills lock: " + short(file))
  return result
}
function supported(id: string, entry: LockEntry) {
  if (entry.sourceType === "well-known") {
    const origin = "https://" + entry.source
    return validName(id) && validSite(entry.source) && (!entry.sourceBaseUrl || entry.sourceBaseUrl === origin) &&
      (entry.sourceUrl === origin || !!entry.sourceUrl?.startsWith(origin + "/.well-known/"))
  }
  return validName(id) && entry.sourceType === "github" && validRepo(entry.source) &&
    (!entry.sourceUrl || ["https://github.com/" + entry.source, "https://github.com/" + entry.source + ".git"].includes(entry.sourceUrl)) &&
    typeof entry.skillPath === "string" && !entry.skillPath.startsWith("/") && !entry.skillPath.split("/").includes("..")
}
function inventory(): Inventory {
  const dirs = roots()
  const warnings = []
  const seen = new Map<string, Pick<Installed, "digest" | "name" | "enabled" | "description" | "problem">>()
  const groups = new Map<string, Installed>()
  function record(root: Root, target: string, flat: boolean) {
    const id = flat ? basename(target).slice(0,-3) : basename(target)
    const real = fs.realpathSync(target)
    const file = flat ? real : join(real, "SKILL.md")
    if (!seen.has(real)) {
      const stat = fs.statSync(file)
      insist(stat.isFile() && stat.size < 4 * 1024 * 1024, "Unsupported skill file: " + short(file))
      const doc = document(read(file))
      seen.set(real, { digest: fingerprint(real, flat), name: doc.name || id, enabled: doc.enabled,
        description: doc.description.slice(0, 1400), problem: doc.problem.slice(0, 180) })
    }
    const info = seen.get(real)!
    const key = id + ":" + info.digest
    if (!groups.has(key)) groups.set(key, { key, id, ...info, locations: [], sources: [], revision: "", editable: false, conflict: false })
    const link = fs.lstatSync(target).isSymbolicLink()
    const parentLinked = fs.realpathSync(dirname(target)) !== dirname(target)
    groups.get(key)!.locations.push({ path: target, real, file: fs.realpathSync(file), flat, root: root.dir, scope: root.scope,
      label: root.label + "/" + relative(root.dir, target), link, parentLinked,
      fileLink: !!lstat(file)?.isSymbolicLink(), direct: dirname(target) === root.dir && !flat })
  }
  function walk(root: Root, dir: string, depth: number) {
    for (const name of fs.readdirSync(dir).sort()) {
      if (name.startsWith(".") || name === "node_modules") continue
      const target = join(dir, name)
      try {
        const stat = fs.statSync(target)
        if (depth === 0 && stat.isFile() && name.endsWith(".md")) record(root, target, true)
        if (!stat.isDirectory()) continue
        if (fs.existsSync(join(target, "SKILL.md"))) record(root, target, false)
        else if (depth < 5 && !fs.lstatSync(target).isSymbolicLink()) walk(root, target, depth + 1)
      } catch (error) { warnings.push(short(target) + ": " + (error instanceof Error ? error.message : String(error))) }
    }
  }
  for (const root of dirs) if (root.present) {
    try { walk(root, root.dir, 0) } catch (error) { warnings.push(short(root.dir) + ": " + (error instanceof Error ? error.message : String(error))) }
  }
  const items = [...groups.values()].sort((a,b) => a.id.localeCompare(b.id))
  const locks: Inventory["locks"] = {}
  for (const scope of new Set(dirs.map(root => root.scope))) {
    try { locks[scope] = readLock(scope) }
    catch (error) { warnings.push(short(lockPath(scope)) + ": " + (error instanceof Error ? error.message : String(error))); continue }
    const primary = dirs.find(root => root.scope === scope && root.primary)
    for (const [id, entry] of Object.entries(locks[scope].skills)) {
      if (!entry?.source) continue
      const candidates = items.filter(item => item.id === id && item.locations.some(l => l.direct && l.scope === scope))
      const item = candidates.find(it => it.locations.some(l => l.root === primary?.dir && l.direct)) ||
        (candidates.length === 1 ? candidates[0] : null)
      if (!item) {
        if (candidates.length) warnings.push(id + ": several versions without a shared copy. Could not match its lock.")
        continue
      }
      item.sources.push({ scope, source: clean(entry.source), token: hash(json([scope,id,entry])), supported: supported(id, entry) })
    }
  }
  for (const item of items) {
    item.conflict = items.some(other => other !== item && other.id === item.id)
    item.editable = item.locations.every(l =>
      (!l.fileLink || l.scope === "global" && l.file.startsWith(home + "/") &&
        basename(l.file) === "SKILL.md" && basename(dirname(l.file)) === item.id) &&
      item.locations.some(other => other.path === l.real && !other.parentLinked))
    item.revision = hash(json([item.key, item.locations, item.sources]))
  }
  const backupDir = join(data, "backups")
  return { dirs, items, warnings, locks, project, version: api.version, backupDir, hasBackups: fs.existsSync(backupDir) }
}
function find(library: Inventory, revision?: string) {
  const item = library.items.find(it => it.revision === revision)
  insist(item, "The skill or its locations changed. Refresh before continuing.")
  return item
}
`
