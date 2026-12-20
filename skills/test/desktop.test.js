const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const { execFileSync } = require("node:child_process")

const skip = !fs.existsSync(process.env.OPENCODE_DESKTOP || "/Applications/OpenCode.app/Contents/MacOS/OpenCode")
function scene(t, ...steps) {
  const target = execFileSync(process.execPath,[path.join(__dirname,"render.js"),"1440x900",...steps],{
    encoding:"utf8", env:{...process.env, PEERS:"1", REAL:""},
  }).trim().split("\n")[0]
  const base = path.dirname(target)
  if (path.basename(base).startsWith("skills-render-")) t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  return JSON.parse(fs.readFileSync(target+".json")).elements
}
test("each footer switches directly from the other page and hides Thread Tools", {skip}, t => {
  const skills = scene(t,"pr-open","sk-open")
  assert.ok(skills.some(el=>el.key==="sk-invocation"))
  assert.ok(!skills.some(el=>el.key==="tt-toggle" || el.label==="Thread Tools"))
  const pr = scene(t,"sk-open","pr-open")
  assert.ok(pr.some(el=>el.key==="pr-workspace"))
  assert.ok(!pr.some(el=>el.key==="sk-workspace"))
  const chat = scene(t,"sk-open","sk-dismiss")
  assert.ok(!chat.some(el=>el.key==="sk-workspace"))
  assert.ok(chat.some(el=>el.label==="Thread Tools"))
})
test("authoring fields receive typing and enable Create", {skip}, t => {
  const el = scene(t,"sk-open","sk-new","text:release-plan","sk-description","text:Write a plan.","sk-instructions","text:List the tasks.")
  assert.equal(el.find(it=>it.key==="sk-confirm")?.focusable,true)
  assert.ok(el.some(it=>it.text==="~/.agents/skills"))
})
test("catalog search, preview and multi-location install", {skip}, t => {
  const el = scene(t,"sk-open","sk-tab-discover","text:design","sk-preview","sk-install","sk-dest-1-box")
  assert.ok(el.some(it=>it.key==="sk-link"))
  assert.ok(el.some(it=>it.text==="~/.claude/skills"))
})
test("update review supports a subset; removing requires a confirmation", {skip}, t => {
  const el = scene(t,"sk-open","sk-tab-updates","sk-update-all","sk-review-0")
  assert.ok(el.some(it=>it.text==="2 selected"))
  const uninstall = scene(t,"sk-open","sk-remove")
  assert.ok(uninstall.some(it=>it.key==="sk-confirm"))
  assert.ok(uninstall.some(it=>it.text==="3 selected"))
})
