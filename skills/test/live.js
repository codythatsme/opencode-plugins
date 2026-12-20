// No operations on the user's installed skills except listing and checking.
const { worker } = require("./worker")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

async function inspect() {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "skills-live-"))
  try {
    const run = worker(os.homedir(), temp, process.env)
    const lib = await run("list", { project: process.cwd() })
    console.log({ version: lib.version, skills: lib.items.length, locations: lib.items.flatMap(it => it.locations).length,
      variants: lib.items.filter(it => it.conflict).map(it => it.id), warnings: lib.warnings,
      readOnly: lib.items.filter(item => !item.editable).map(item => item.id) })
    const { states, warnings } = await run("check")
    console.log(Object.fromEntries(["current", "outdated", "unknown", "removed"].map(state => [
      state, Object.values(states).filter(s => s.state === state).length,
    ])), warnings)
    const hits = await run("search", { query: "find skills" })
    console.log("Catalog results:", hits.length, hits[0]?.key)
  } finally { fs.rmSync(temp, { recursive: true, force: true }) }
}
inspect()
