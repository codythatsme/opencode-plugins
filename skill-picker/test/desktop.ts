// Replay keyboard and mouse input in Desktop's offline scenes, with an isolated
// profile and a disposable copy of the plugin. Only the server response is stubbed.
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { readTree } from "../../test/desktop.ts"

const desktop = process.env.OPENCODE_DESKTOP || "/Applications/OpenCode.app/Contents/MacOS/OpenCode"
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skill-picker-")))
const gui = path.join(base, "gui")
const skills = ["alpha", "code-review", "codebase-design", "docs", "docx", "pdf", "test", "xlsx"]
  .map(id => ({ id, name: id, description: `Use ${id} for this project.` }))

function replay(actions: (string | { key: string } | { tap: string })[], scene = "session", size = "1120x780") {
  const script = path.join(base, "events.json")
  const tree = path.join(base, "tree.json")
  fs.writeFileSync(script, JSON.stringify({ events: actions.map((action, i) => ({
    t: (i + 1) * 0.5,
    ...typeof action === "string" ? { type: "type", text: action, every: 0.02 } :
      "key" in action ? { type: "key", name: action.key } : { type: "tap", key: action.tap },
  })) }))
  execFileSync(desktop, [
    "--scene", scene, "--plugin-dir", gui, "--script", script, "--scale", "1", "--size", size,
    "--at", String(1 + actions.length * 0.5), "--settle", "--tree", tree, "--snap", path.join(base, "snap.png"),
  ], {
    cwd: base, timeout: 15000, killSignal: "SIGKILL",
    env: {
      ...process.env, HOME: base, RUNE_DIRS_ROOT: base, XDG_CONFIG_HOME: path.join(base, "config"),
      XDG_DATA_HOME: path.join(base, "data"), XDG_STATE_HOME: path.join(base, "state"), XDG_CACHE_HOME: path.join(base, "cache"),
    },
  })
  const { elements, warnings } = readTree(tree)
  assert.deepEqual(warnings.filter(line => /sp-|skill-picker/.test(line)), [])
  const find = (key: string) => {
    const element = elements.find(item => item.key === key)
    assert.ok(element, `Missing ${key}`)
    return element
  }
  return { elements, find, prompt: find("prompt").text }
}

const prompt = { tap: "prompt" }
const enter = { key: "Enter" }
const escape = { key: "Escape" }
try {
  fs.cpSync(path.join(import.meta.dirname, "../gui"), gui, { recursive: true })
  const file = path.join(gui, "catalog.ts")
  const source = fs.readFileSync(file, "utf8")
  const request = 'await Server.RequestAsync("GET", `/api/skill${query}`)'
  assert.ok(source.includes(request))
  fs.writeFileSync(file, source.replace(request, JSON.stringify({ ok: true, json: { data: skills } })))

  const opened = replay([prompt, "$code"], "draft")
  assert.ok(opened.elements.some(el => el.text === "Skills · 2"))
  assert.equal(opened.find("sp-skill-0").rect[1], opened.find("sp-results").rect[1])
  assert.equal(replay([prompt, "$code", { key: "Down" }, enter]).prompt, "@codebase-design ")
  assert.equal(replay([prompt, "$", { key: "Up" }, enter]).prompt, "@xlsx ")
  assert.equal(replay([prompt, "$code", { tap: "sp-skill-1" }], "session", "414x768").prompt, "@codebase-design ")
  assert.equal(replay(["$pdf", enter, "and $docx", enter, "please"]).prompt, "@pdf and @docx please")
  assert.equal(replay([prompt, "Read now", { key: "Left" }, { key: "Left" }, { key: "Left" },
    "$pdf", enter]).prompt, "Read @pdf now")
  assert.equal(replay([prompt, "Keep $pdf", escape, "$", { key: "Backspace" }, "draft"]).prompt, "Keep draft")
  assert.equal(replay([prompt, "$unknown", enter]).prompt, "$unknown")
  assert.equal(replay([prompt, "Cost $12.50 $HOME x$y"]).prompt, "Cost $12.50 $HOME x$y")
  assert.equal(replay([prompt, "$ ", { key: "Backspace" }]).prompt, "$")
  fs.writeFileSync(file, source.replace(request, "({ ok: false })"))
  const failure = replay([prompt, "Keep $pdf", enter])
  assert.equal(failure.prompt, "Keep ")
  assert.ok(failure.elements.some(el => el.text === "Retry"))
  console.log("Desktop skill picker checks passed.")
} finally {
  fs.rmSync(base, { recursive: true, force: true })
}
