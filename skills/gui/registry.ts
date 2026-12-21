import type { Installed } from "./protocol.ts"

interface SkillServer {
  IsLocal(): boolean
  RequestAsync(method: "GET", path: string): Promise<{ ok: boolean; json?: { data?: { id: string; path: string }[] } }>
}

// Keep only the selected file for each ID. The response also contains the
// instructions, including those of manual and built-in skills.
async function registry(server: SkillServer, project: string | null) {
  if (!server.IsLocal()) return null
  const query = project ? `?location%5Bdirectory%5D=${encodeURIComponent(project)}` : ""
  try {
    const response = await server.RequestAsync("GET", `/api/skill${query}`)
    if (!response.ok || !Array.isArray(response.json?.data)) return null
    const paths = new Map<string, string>()
    for (const skill of response.json.data) {
      if (typeof skill?.id !== "string" || !skill.id || typeof skill.path !== "string" || !skill.path) return null
      paths.set(skill.id, skill.path)
    }
    return paths
  } catch {
    // Local browsing and editing still work while the server is unavailable.
    return null
  }
}

function visibility(paths: Map<string, string> | null | undefined, item: Installed) {
  if (!paths) return
  const path = paths.get(item.id)
  if (!path) return { visible: false }
  // Prefer the registered symlink itself over another location with the same target.
  const active = item.locations.find(l => (l.flat ? l.path : l.path + "/SKILL.md") === path) ??
    item.locations.find(l => l.file === path)
  return { visible: !!active, active, path }
}

export { registry, visibility }
