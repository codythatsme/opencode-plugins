export interface Skill { id: string; name: string; description: string }
interface CatalogServer {
  RequestAsync(method: "GET", path: string): Promise<{ ok: boolean; json?: { data?: (Partial<Skill> | null)[] } }>
}

// /api/skill includes the Markdown bodies. Retain only searchable metadata.
async function catalog(Server: CatalogServer, directory: string) {
  const query = directory ? `?location%5Bdirectory%5D=${encodeURIComponent(directory)}` : ""
  const response = await Server.RequestAsync("GET", `/api/skill${query}`)
  if (!response.ok || !Array.isArray(response.json?.data)) throw new Error("Skills unavailable")
  const items: Skill[] = []
  for (const skill of response.json.data) {
    if (typeof skill?.id !== "string" || !skill.id) continue
    const id = skill.id
    const name = skill.name || id
    const description = (skill.description || "").replace(/\s+/g, " ").trim()
    items.push({ id, name, description })
  }
  return items.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
}

function score(item: Skill, query: string) {
  const id = item.id.toLowerCase()
  const name = item.name.toLowerCase()
  if (id === query || name === query) return 0
  if (id.startsWith(query) || name.startsWith(query)) return 1
  const words = `${id} ${name}`.split(/[\s._:-]+/)
  if (words.some(word => word.startsWith(query))) return 2
  if (id.includes(query) || name.includes(query)) return 3
  if (query.split(/\s+/).every(term => words.some(word => word.includes(term)))) return 4
  if (item.description.toLowerCase().includes(query)) return 5
  return -1
}

function search(items: Skill[], text: string) {
  const query = text.replace(/^\$/, "").trim().toLowerCase()
  if (!query) return items
  return items.map(item => ({ item, rank: score(item, query) }))
    .filter(hit => hit.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map(hit => hit.item)
}

// Pass prices, shell expressions and common environment variables straight through.
function literal(text: string) {
  return /^\$(?:[\d\s$({.?!#@*'"/\\-]|[A-Z_][A-Z_0-9])/.test(text)
}

export { catalog, search, literal }
