import type { State, Item, Installed, Scope, Form, Status } from "./types.ts"
import { visibility } from "./registry.ts"

function state(s: State, item: Item, status: Status) {
  return item.sources?.find(source => s.states[source.token]?.state === status)
}
function pending(s: State) {
  return s.library.items.filter(item => state(s, item, "outdated"))
}
function filter(s: State) {
  if (s.tab === "discover") return s.hits
  const words = s.editors.search.Text().toLowerCase().trim().split(/\s+/)
  const items = s.library.items.filter(item => {
    if (s.tab === "updates" && !state(s, item, "outdated") && !state(s, item, "removed")) return false
    if (s.filter === "unseen" && visibility(s.registry, item)?.visible !== false) return false
    if (s.filter === "manual" && item.enabled) return false
    if (s.filter === "auto" && !item.enabled) return false
    if (s.filter === "conflict" && !item.conflict) return false
    if (s.filter === "local" && item.sources.length) return false
    if (s.filter.startsWith("/") && !item.locations.some(l => l.root === s.filter)) return false
    const haystack = [item.id, item.name, item.description, ...item.sources.map(entry => entry.source),
      ...item.locations.map(l => l.label)].join(" ").toLowerCase()
    return words.every(word => haystack.includes(word))
  })
  if (s.tab === "updates") items.sort((a,b) => +!!state(s, b, "outdated") - +!!state(s, a, "outdated"))
  return items
}
function options(s: State, f: Form) {
  return s.library.dirs.filter(dir => dir.scope === f.scope)
}
function destinations(s: State, f: Form) {
  const query = s.editors.folder.Text().toLowerCase().trim()
  return options(s, f).filter(dir => !query || (dir.agents.join(" ") + " " + dir.label).toLowerCase().includes(query))
    .filter(dir => f.kind !== "copy" || !f.item.locations.some(l => l.root === dir.dir && l.direct))
}
function updateTargets(item: Installed, scope: Scope) {
  return item.locations.filter(l => l.scope === scope && l.direct && !l.link && !l.parentLinked && !l.fileLink)
}
function updateSet(s: State, scope: Scope) {
  return pending(s).filter(item => item.sources.some(source => source.scope === scope &&
    s.states[source.token]?.state === "outdated") && updateTargets(item, scope).length)
}
const filters: Record<string, string> = { all: "All skills", unseen: "Not in OpenCode", auto: "Model invocation on", manual: "Manual only", conflict: "Different versions", local: "Untracked" }
export { state, pending, filter, filters, destinations, updateSet, updateTargets }
