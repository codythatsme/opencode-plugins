export default String.raw`
// The CLI identifies a skill by (scope, name). It can replace or remove
// several installations with that name. Run it against a temporary copy of
// just the selected entries, then apply its results to reviewed paths only.
type Command = (args: string[]) => { text: string; stdout: string; lock: Lock }
function withStage<T>(scope: Scope, library: Inventory | null, selected: Installed[], work: (tools: { dir: string; command: Command }) => T): T {
  const base = fs.mkdtempSync(join(os.tmpdir(), "opencode-skills-"))
  const global = scope === "global"
  const cwd = join(base, "project")
  const dir = join(global ? base : cwd, universal)
  const lockFile = global ? join(base, ".agents/.skill-lock.json") : join(cwd, "skills-lock.json")
  const env = {
    PATH: dirname(process.execPath) + ":" + process.env.PATH, HOME: base, XDG_CONFIG_HOME: join(base, ".config"),
    DISABLE_TELEMETRY: "1", SKILLS_NO_CONFIG: "1", GIT_TERMINAL_PROMPT: "0", NO_COLOR: "1",
    GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
  }
  function command(args: string[]) {
    const flags = global ? ["-g"] : args[0] === "remove" ? [] : ["-p"]
    const result = spawnSync(process.execPath, [bin, ...args, ...flags], {
      cwd, env, encoding: "utf8", timeout: 110000, maxBuffer: 4 * 1024 * 1024,
    })
    if (result.error) throw result.error
    const text = stripVTControlCharacters(result.stdout + "\n" + result.stderr)
    const report = args[0] === "check" && result.status === 1 && /has an update|has local changes|Failed to check/.test(text)
    insist(result.status === 0 || report, clean(text) || "The skills CLI failed.")
    return { text, stdout: result.stdout, lock: fs.existsSync(lockFile) ? JSON.parse(read(lockFile)) : { skills: {} } }
  }
  try {
    mkdir(cwd)
    mkdir(dir)
    const skills: Lock["skills"] = Object.create(null)
    const lock = library?.locks[scope]
    for (const item of selected) {
      insist(validName(item.id), "Unsupported skill ID.")
      const loc = item.locations.find(l => l.scope === scope && l.direct)
      insist(loc, "Missing installation for " + item.id)
      const entry = lock?.skills[item.id]
      insist(entry && supported(item.id, entry), "This lock source is not supported for automatic updates.")
      skills[item.id] = entry
      const dest = join(dir, item.id)
      // Global checks need only the on-disk identity. For updates preserve
      // every supporting file even when the CLI leaves an entry unchanged.
      if (global && action !== "update") {
        mkdir(dest)
        fs.copyFileSync(loc.file, join(dest, "SKILL.md"))
      } else fs.cpSync(loc.real, dest, { recursive: true, verbatimSymlinks: true })
    }
    if (selected.length && lock) fs.writeFileSync(lockFile, json({ version: lock.version, skills }))
    return work({ dir, command })
  } finally { fs.rmSync(base, { force: true, recursive: true }) }
}

function check(library: Inventory) {
  const states: Replies["check"]["states"] = {}
  const warnings = []
  for (const scope of Object.keys(library.locks) as Scope[]) {
    const tracked = library.items.filter(item => item.sources.some(s => s.scope === scope && s.supported))
    if (!tracked.length) continue
    try {
      const { text } = withStage(scope, library, tracked, ({command}) => command(["check"]))
      const failed = /Failed to check|cannot be checked automatically|cannot be updated automatically|No .*skills to check/i.test(text)
      if (failed) warnings.push("Some " + scope + " sources could not be verified. Retry the update check later.")
      const lines = text.split(/\r?\n/).map(line => line.trim())
      for (const item of tracked) {
        const token = item.sources.find(s => s.scope === scope)!.token
        const state = lines.includes("↑ " + item.id + " has an update") ? "outdated" :
          lines.includes("• " + item.id) && /deleted upstream/.test(text) ? "removed" :
          failed ? "unknown" : "current"
        states[token] = { state, modified: lines.includes("✎ " + item.id + " has local changes") }
      }
    } catch (error) { warnings.push(scope + ": " + clean((error instanceof Error ? error.message : String(error)))) }
  }
  return { states, warnings }
}
type CatalogHit = Hit & { site: boolean }
function catalogHit(spec?: string, installs?: number): CatalogHit | null {
  if (!spec) return null
  const [source, id, extra] = spec.split("@")
  if (!(validRepo(source) || validSite(source)) || !validName(id) || extra != null) return null
  return { key: spec, id, name: id, source, installs, site: validSite(source), url: "https://skills.sh/" + source + "/" + id }
}
async function search(): Promise<Hit[]> {
  const query = (input.query ?? "").trim()
  insist(query.length >= 2 && query.length <= 200, "Enter 2–200 characters.")
  const exact = catalogHit(query.replace(/^https:\/\/(?:www\.)?skills\.sh\/((?:[\w-]+\/)?[\w.-]+)\/([\w.-]+)\/?$/, "$1@$2"))
  if (exact) return [exact]
  const results = await api.searchSkills(query, { limit: 50, signal: AbortSignal.timeout(18000), config: { telemetry: false } })
  return results.skills.map(hit => catalogHit(hit.source, hit.installs)).filter(hit => hit !== null)
}
function fetchSkill(hit: CatalogHit, command: Command, dir: string) {
  const { source, id, site } = hit
  const { lock } = command(["add", site ? "https://" + source : source, "--skill", id, "--agent", "universal", "--copy", "-y",
    ...(site ? [] : ["--json"])])
  const entry = lock.skills[id]
  const folder = join(dir, id)
  insist(Object.keys(lock.skills).length === 1 && entry?.source === source && supported(id,entry) &&
    lstat(join(folder, "SKILL.md"))?.isFile(), "The CLI did not install the exact requested skill.")
  return { lock, entry, folder }
}
function preview() {
  const hit = catalogHit(input.spec)
  insist(hit, "Invalid catalog result.")
  return withStage("global", null, [], ({command,dir}) => {
    const { folder } = fetchSkill(hit,command,dir)
    const doc = document(read(join(folder,"SKILL.md")))
    return { description: doc.description, body: doc.body, digest: fingerprint(folder,false),
      files: fs.readdirSync(folder).filter(file => file !== "SKILL.md").slice(0,30) }
  })
}
`
