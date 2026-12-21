export default String.raw`
interface Change {
  target: string
  link?: string
  source?: string | null
  body?: string | null
  text?: string
  replace?: boolean
  unlink?: boolean
  previous?: string
  remove?: boolean
  installed?: boolean
}
function safeParent(target: string) {
  let dir = dirname(target)
  while (!lstat(dir)) dir = dirname(dir)
  insist(fs.realpathSync(dir) === dir, "Refusing to write through a redirected folder: " + short(dir))
}
function targets(library: Inventory) {
  const choices = library.dirs.filter(root => input.roots?.includes(root.dir) && root.scope === input.scope)
  insist(choices.length && choices.length === input.roots?.length, "Select at least one valid install location.")
  return choices
}
function planNew(library: Inventory, id: string, source?: string | null, body?: string | null): Change[] {
  const dirs = targets(library)
  const shared = dirs.find(root => root.primary) || (action === "copy" && library.dirs.find(root => root.scope === input.scope &&
    root.primary && library.items.some(it => it.revision === input.revision && it.locations.some(l => l.root === root.dir && l.direct && !l.link))))
  const existing = library.items.filter(it => it.id === id && it.locations.some(l => l.scope === input.scope && l.direct))
  if (action === "add") insist(!existing.length, "This ID already exists in this scope. Choose a different scope or use Copy to from Installed.")
  else if (Object.hasOwn(library.locks[scopeOfRequest()]?.skills || {}, id)) {
    insist(action === "copy" && existing.some(it => it.revision === input.revision && it.sources.some(src => src.scope === input.scope)),
      "A different skill with this ID is already tracked. Choose a different ID or scope.")
  }
  return dirs.map(root => {
    const target = join(root.dir, id)
    insist(!lstat(target) && !lstat(target + ".md"), "Already installed in " + root.label + ". Select a different location.")
    if (shared && !root.primary && input.link) return { target, link: relative(root.dir, join(shared.dir, id)) }
    return { target, source, body }
  })
}

// Complete network work first. Lock and rescan immediately before switching
// paths. Each replacement is prepared alongside its destination. Keep the
// previous files and lock with a manifest; undo in reverse order on failure.
function commit(library: Inventory, changes: Change[], items: Installed[], nextLock?: Lock) {
  const scope = nextLock ? scopeOfRequest() : undefined
  const file = scope && lockPath(scope)
  const backup = join(data, "backups", new Date().toISOString().replaceAll(":", "-") + "-" + randomUUID().slice(0,8))
  let locked = false
  const saved: { original: string; saved: string }[] = []
  const done: Change[] = []
  try {
    if (file && scope) {
      safeParent(file)
      mkdir(dirname(file))
      fs.closeSync(fs.openSync(file + ".lock", "wx"))
      locked = true
      insist(same(readLock(scope), library.locks[scope]), "Skills lock changed. Refresh and try again.")
      changes.push({ target: file, text: json(nextLock), replace: !!lstat(file) })
    }
    const now = inventory()
    for (const item of items) find(now, item.revision)
    const paths = new Set<string>()
    for (const change of changes) {
      const { target, replace } = change
      safeParent(target)
      insist(!paths.has(target), "Two changes would affect the same file.")
      paths.add(target)
      const stat = lstat(target)
      insist(!!stat === !!replace, "Location changed: " + short(target))
      insist(!stat?.isSymbolicLink() || change.unlink, "Refusing to overwrite a symbolic link.")
      if (stat) {
        change.previous = join(backup, String(saved.length) + "-" + basename(target))
        saved.push({ original: target, saved: change.previous })
      }
    }
    if (saved.length) {
      mkdir(backup)
      fs.writeFileSync(join(backup, "manifest.json"), json(saved))
    }
    for (const change of changes) {
      const { target, previous, text, source, link, remove, body } = change
      mkdir(dirname(target))
      const temp = join(dirname(target), ".skills-" + randomUUID())
      try {
        if (text != null) fs.writeFileSync(temp, text, { flag: "wx", mode: lstat(target)?.mode ?? 0o600 })
        else if (link) fs.symlinkSync(link, temp)
        else if (source) fs.cpSync(source, temp, { recursive: true, verbatimSymlinks: true, force: false, errorOnExist: true })
        else if (!remove) {
          insist(body != null, "Missing skill body.")
          fs.mkdirSync(temp)
          fs.writeFileSync(join(temp, "SKILL.md"), body)
        }
        if (previous) fs.renameSync(target, previous)
        done.push(change)
        if (!remove) {
          insist(!lstat(target), "Another install appeared at " + short(target))
          fs.renameSync(temp, target)
          change.installed = true
        }
      } finally { fs.rmSync(temp, { force: true, recursive: true }) }
    }
    return { backup: saved.length ? backup : null }
  } catch (error) {
    let failed = false
    for (const change of done.reverse()) {
      try {
        if (change.installed) fs.rmSync(change.target, { force: true, recursive: true })
        if (change.previous) fs.renameSync(change.previous, change.target)
      } catch { failed = true }
    }
    if (failed) throw new Error("Could not restore every file. Check " + backup)
    throw error
  } finally { if (locked) fs.unlinkSync(file + ".lock") }
}

function create(library: Inventory) {
  const id = input.id?.trim() ?? ""
  insist(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) && id.length <= 64, "Use a lowercase skill ID with single hyphens, up to 64 characters.")
  const description = input.description?.trim()
  const body = input.body?.trim()
  insist(description && body, "Enter a description and instructions.")
  const front: Record<string, string | boolean> = { name: id, description }
  if (!input.enabled) front["disable-model-invocation"] = true
  const text = "---\n" + yaml.stringify(front, { lineWidth: 0 }) + "---\n\n" + body + "\n"
  return { id, ...commit(library, planNew(library, id, null, text), []) }
}
function edit(library: Inventory) {
  const item = find(library, input.revision)
  insist(item.editable, "This skill includes a redirected file or invalid YAML. Open the file to edit it.")
  insist(!item.locations.some(l => l.fileLink) || input.confirmLinks, "Confirm the linked file paths before editing.")
  const files = [...new Set(item.locations.map(l => l.file))]
  const changes = files.map(target => {
    const raw = read(target)
    const text = action === "toggle" ? invocation(raw, !!input.enabled) : input.text
    insist(text != null, "Missing skill text.")
    const parsed = document(text)
    insist(!parsed.problem && parsed.body.trim(), parsed.problem || "Enter skill instructions.")
    insist(!/^\uFEFF?---\s/.test(text) || parsed.header, "Unclosed YAML frontmatter.")
    return { target, text, replace: true }
  })
  return { id: item.id, ...commit(library, changes, [item]) }
}
function copy(library: Inventory) {
  const item = find(library, input.revision)
  insist(validName(item.id), "Unsupported skill ID.")
  const loc = item.locations[0]
  const changes = planNew(library, item.id, loc.flat ? null : loc.real, loc.flat ? read(loc.file) : null)
  if (loc.fileLink) {
    // A dotfiles link relative to its old parent would break at the destination.
    const folder = fs.mkdtempSync(join(os.tmpdir(), "skill-copy-"))
    try {
      fs.cpSync(loc.real, folder, { recursive: true, verbatimSymlinks: true })
      fs.unlinkSync(join(folder, "SKILL.md"))
      fs.copyFileSync(loc.file, join(folder, "SKILL.md"))
      for (const change of changes) if (!change.link) change.source = folder
      return { id: item.id, ...commit(library, changes, [item]) }
    } finally { fs.rmSync(folder, { recursive: true, force: true }) }
  }
  return { id: item.id, ...commit(library, changes, [item]) }
}
function add(library: Inventory) {
  const hit = catalogHit(input.spec)
  insist(hit, "Choose a valid skills.sh result.")
  const { id } = hit
  const old = library.locks[scopeOfRequest()]
  insist(old && !Object.hasOwn(old.skills, id), "A lock entry already exists for this skill. Manage it from Installed.")
  const changes = planNew(library, id)
  return withStage(scopeOfRequest(), library, [], ({dir,command}) => {
    const { lock, entry, folder } = fetchSkill(hit, command, dir)
    insist(!input.digest || input.digest === fingerprint(folder,false), "Skill contents changed. Preview the new version before installing.")
    if (changes.some(c => c.link)) entry.installMode = "symlink"
    for (const c of changes) if (!c.link) c.source = folder
    const next = { ...old, version: lock.version, skills: { ...old.skills, [id]: entry } }
    return { id, ...commit(library, changes, [], next) }
  })
}
function remove(library: Inventory) {
  const item = find(library, input.revision)
  const chosen = item.locations.filter(loc => input.paths?.includes(loc.path))
  insist(chosen.length && chosen.length === input.paths?.length && chosen.every(l => l.scope === input.scope && !l.parentLinked),
    "Select valid locations in one scope.")
  // A retained installation may link to a whole folder, a SKILL.md inside
  // it, or another symlink. Check the immediate destination and the real file.
  const kept = library.items.flatMap(it => it.locations).filter(other => !chosen.includes(other))
  for (const loc of chosen) {
    const inside = (file: string) => file === loc.path || file.startsWith(loc.path + "/")
    const pointsInside = (link: string) => inside(resolve(dirname(link), fs.readlinkSync(link)))
    const linked = kept.find(other => inside(other.real) || inside(other.file) ||
      other.link && pointsInside(other.path) || other.fileLink && pointsInside(join(other.real, "SKILL.md")))
    insist(!linked, "Remove " + linked?.label + " first, or use Uninstall… to select the links and their target together.")
  }
  const changes = chosen.map(loc => ({ target: loc.path, unlink: loc.link, remove: true, replace: true }))
  const tracked = item.sources.find(s => s.scope === input.scope)
  let next
  if (tracked && !item.locations.some(loc => loc.scope === input.scope && loc.direct && !chosen.includes(loc))) {
    const old = library.locks[scopeOfRequest()]
    insist(old, "Missing skills lock.")
    next = { ...old, skills: { ...old.skills } }
    if (tracked.supported) withStage(scopeOfRequest(), library, [item], ({command}) => {
      const {lock} = command(["remove", item.id, "-y"])
      insist(!Object.hasOwn(lock.skills, item.id), "The skills CLI could not remove the lock entry.")
    })
    delete next.skills[item.id]
  }
  return commit(library, changes, [item], next)
}
function update(library: Inventory) {
  const scope = scopeOfRequest()
  const items = (input.revisions ?? []).map(revision => find(library, revision))
  insist(items.length && items.every(it => it.sources.some(s => s.scope === scope && s.supported)), "Select tracked skills to update.")
  return withStage(scope, library, items, ({command, dir}) => {
    const {lock, text} = command(["update", ...items.map(it => it.id), "-y"])
    const old = library.locks[scope]
    insist(old, "Missing skills lock.")
    const next = { ...old, version: lock.version, skills: { ...old.skills } }
    const changes = []
    for (const item of items) {
      const id = item.id
      const source = join(dir, id)
      const entry = lock.skills[id]
      insist(entry && !isDeepStrictEqual(entry, old.skills[id]) && lstat(join(source, "SKILL.md"))?.isFile(),
        "No update applied for " + id + ". Check again. " + clean(text).slice(-220))
      const md = join(source, "SKILL.md")
      const raw = read(md)
      if (document(raw).enabled !== item.enabled) fs.writeFileSync(md, invocation(raw, item.enabled))
      const locations = updateLocations(item, scope)
      insist(locations.length, "Cannot safely update an external link: " + id)
      for (const loc of locations) changes.push({ target: loc.path, source, replace: true })
      next.skills[id] = entry
    }
    return commit(library, changes, items, next)
  })
}
function updateLocations(item: Installed, scope: Scope) {
  return item.locations.filter(loc => loc.scope === scope && loc.direct && !loc.parentLinked && !loc.link && !loc.fileLink)
}
`
