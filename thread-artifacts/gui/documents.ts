type Location = Pick<Session, "directory" | "id">
type Source = "mention" | "link" | "write" | "preview" | "delete"
type Add = (value: unknown, source: Source) => void
export type Artifact = NonNullable<ReturnType<typeof documentPath>> & {
  source: Source
  messageId: string
  size?: number
}
type Input = Record<string, unknown>
export interface Metadata {
  exit?: number
  files?: { file: string; status: string }[]
  toolCalls?: { tool: string; input?: Input; status: string }[]
}
export type Part = { type: "text" | "reasoning"; text: string } | {
  type: "tool"
  name: string
  state: { status: string; input?: Input; metadata?: Metadata; content?: { type: string; uri?: string; text?: string }[] }
}
export interface Message {
  type: string
  id: string
  time: { created?: number; completed?: number }
  content: Part[]
  snapshot?: { files: string[] }
}

// Keep documents separate from the built-in Media gallery and ordinary source files.
const extensions = new Set([
  "html", "htm", "xhtml", "md", "mdx", "markdown", "mdown", "mdc", "qmd",
  "txt", "rst", "adoc", "tex", "typ", "mmd", "mermaid", "csv", "tsv",
  "pdf", "doc", "docx", "rtf", "xls", "xlsx", "ppt", "pptx", "epub",
  "odt", "ods", "odp", "pages", "numbers", "key",
])

function documentPath(value: unknown, session: Location, link = false) {
  if (typeof value !== "string" || !value || value.length > 4096) return
  let path = value.trim()
  const windows = /^[a-z]:[\\/]/i.test(session.directory)
  const workspace = path.startsWith("workspace://")
  if (link || /^file:/i.test(path) || workspace) {
    try {
      path = decodeURIComponent(path.split(/[?#]/, 1)[0])
    } catch {
      return
    }
    path = path.replace(/:\d+(?::\d+)?$/, "")
    if (/^file:/i.test(path)) {
      if (!/^file:\/\/(?:localhost)?\/(?!\/)/i.test(path)) return
      path = path.replace(/^file:\/\/(?:localhost)?/i, "")
      if (windows && /^\/[a-z]:\//i.test(path)) path = path.slice(1)
    }
    const prefix = `workspace://${session.id}/`
    if (workspace) {
      if (!path.startsWith(prefix)) return
      path = path.slice(prefix.length)
    }
  }
  if (/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(path) || /^[\\/]{2}|^~/.test(path)) return
  if (windows) path = path.replace(/\\/g, "/")
  if (windows ? /^\/|:(?!\/)|[<>"|?*]/.test(path) : path.includes("\\")) return
  const drive = windows && /^[a-z]:\//i.test(path)
  if ((drive ? path.slice(2) : path).includes(":")) return
  const root = session.directory.replace(/\\/g, "/").replace(/\/$/, "")
  const absolute = drive || path.startsWith("/") ? path : `${root}/${path}`
  const parts = []
  for (const part of absolute.split("/")) {
    if (!part || part === ".") continue
    if (part === "..") {
      if (parts.length <= (windows ? 1 : 0)) return
      parts.pop()
    } else parts.push(part)
  }
  const name = parts[parts.length - 1]
  if (!name || name.lastIndexOf(".") <= 0 || !extensions.has(name.slice(name.lastIndexOf(".") + 1).toLowerCase())) return
  const normalized = (windows ? "" : "/") + parts.join("/")
  const key = windows ? normalized.toLowerCase() : normalized
  const inside = key.startsWith((windows ? root.toLowerCase() : root) + "/")
  if (workspace && !inside) return
  const relative = inside ? normalized.slice(root.length + 1) : null
  const pathOnDisk = windows ? normalized.replace(/\//g, "\\") : normalized
  return { name, key, path: pathOnDisk, relative }
}

// Read only visible assistant prose. Skip fenced examples, link labels, reasoning and tool logs.
function mentions(text: string, add: Add) {
  const lines = text.replace(/^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, "")
  const tokens = /!?\[[^[\]\n]*\]\((<[^>\n]+>|(?:[^()\n]|\([^()\n]*\))+)\)|`([^`\n]+)`|<((?:file|workspace):\/\/[^>\n]+)>|(?:^|\s)([^\s`<>"'()[\]]+\.[a-z0-9]+)[,.;:!?]?(?=\s|$)/gim
  let match
  while ((match = tokens.exec(lines))) {
    const path = (match[1] || match[2] || match[3] || match[4]).replace(/\s+["'][^"']*["']$/, "").replace(/^<|>$/g, "")
    add(path, match[4] ? "mention" : "link")
  }
}

function tool(name: string, input: Input = {}, metadata: Metadata | null | undefined, add: Add) {
  if (["write", "edit", "browser.tabs.open", "browser.navigate"].includes(name)) {
    add(input.path ?? input.filePath ?? input.file_path, name.startsWith("browser.") ? "preview" : "write")
  }
  if (name === "patch" || name === "apply_patch") {
    if (Array.isArray(metadata?.files) && metadata.files.length) {
      for (const file of metadata.files) add(file?.file, file?.status === "deleted" ? "delete" : "write")
    } else if (typeof input.patchText === "string") {
      let updated
      for (const line of input.patchText.split("\n")) {
        const header = /^\*\*\* (Add File|Update File|Delete File|Move to): (.+)/.exec(line)
        if (!header) continue
        if (header[1] === "Move to" && updated) add(updated, "delete")
        updated = header[1] === "Update File" ? header[2] : null
        add(header[2], header[1] === "Delete File" ? "delete" : "write")
      }
    }
  }
}

// A page arrives newest first. Within a message the last reference wins as well.
function collect(message: Message, session: Location, found: Map<string, Artifact>, subpath = "") {
  if (message.type !== "assistant") return
  const batch: Artifact[] = []
  function add(value: unknown, source: Source) {
    const doc = documentPath(value, session, source === "link" || source === "mention")
    if (!doc || (source === "mention" && !doc.relative)) return
    batch.push({ ...doc, source, messageId: message.id })
  }
  // A shell command can produce a document without a write tool. OpenCode's
  // per-step snapshot lists these paths relative to the Git project root.
  if (message.snapshot?.files && message.content.some(p => p.type === "tool" && p.name === "shell" &&
    p.state?.status === "completed" && !p.state.metadata?.exit)) {
    const prefix = subpath && subpath !== "." ? `${subpath}/` : ""
    for (const file of message.snapshot.files) {
      if (file.startsWith(prefix)) add(file.slice(prefix.length), "write")
    }
  }
  for (const part of message.content) {
    if (part.type === "text" && message.time.completed != null) mentions(part.text, add)
    if (part.type !== "tool" || part.state.status !== "completed") continue
    const { input, metadata, content } = part.state
    tool(part.name, input, metadata, add)
    if (part.name === "execute" && Array.isArray(metadata?.toolCalls)) {
      for (const call of metadata.toolCalls) {
        if (call?.status === "completed") tool(call.tool, call.input || {}, null, add)
      }
    }
    if (part.name !== "read") {
      for (const item of content || []) {
        if (item.type === "file" && item.uri && /^file:\/\//i.test(item.uri)) add(item.uri, "write")
      }
    }
  }
  for (const doc of batch.reverse()) {
    if (!found.has(doc.key)) found.set(doc.key, doc)
  }
}

export { collect, documentPath }
