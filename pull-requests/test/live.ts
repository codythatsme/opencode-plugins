// Optional, read-only smoke test with the signed-in GitHub CLI. No PR content is printed.
import { spawnSync } from "node:child_process"
import { github } from "../gui/github.ts"

const gh = github({
  RunAsync({ program, args, stdin, env }) {
    if (program !== "gh" || args[0] !== "api" ||
        (args.includes("POST") ? !JSON.parse(stdin ?? "{}").query.startsWith("query ") : !args.includes("GET"))) {
      throw new Error("Live tests only allow queries.")
    }
    const result = spawnSync(program, args, {
      env: { ...process.env, ...env }, input: stdin, encoding: "utf8", maxBuffer: 10_000_000,
    })
    return { ...result, error: result.error?.message, ok: result.status === 0 }
  },
})
async function main() {
  console.log("Counts:", (await gh.inbox(true)).counts)
  const queue = await gh.inbox()
  console.log("Loaded:", queue.mine.length, queue.reviews.length)
  const item = queue.mine[0] || queue.reviews[0]
  if (!item) return
  const pr = await gh.details(item)
  console.log("Checks:", pr.checks.length)
  console.log("Labels:", (await gh.labels(pr)).length)
  console.log("Files:", (await gh.files(pr)).length)
  const check = pr.checks.find(c => c.id)
  if (check) console.log("Steps:", (await gh.steps(check)).length)
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
