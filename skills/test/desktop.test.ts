import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { readTree, type DesktopElement } from "../../test/desktop.ts"

const skip = !fs.existsSync(process.env.OPENCODE_DESKTOP || "/Applications/OpenCode.app/Contents/MacOS/OpenCode")
function scene(t: test.TestContext, ...steps: string[]): DesktopElement[] {
  const target = execFileSync(process.execPath,[path.join(import.meta.dirname,"render.ts"),"1440x900",...steps],{
    encoding:"utf8", env:{...process.env, PEERS:"1", REAL:""},
  }).trim().split("\n")[0]
  const base = path.dirname(target)
  if (path.basename(base).startsWith("skills-render-")) t.after(()=>fs.rmSync(base,{recursive:true,force:true}))
  return readTree(target + ".json").elements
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
test("Pi-only skills are flagged separately from manual invocation", {skip}, t => {
  const el = scene(t,"sk-open","sk-item-2")
  assert.equal(el.filter(it=>it.text==="Not in OpenCode").length,1)
  assert.ok(el.some(it=>it.text?.includes("Choose Copy to… → Universal")))
  assert.ok(el.some(it=>it.text==="~/.pi/agent/skills/brand-guidelines"))
  const filtered = scene(t,"sk-open","sk-filter","key:ArrowDown","key:ArrowDown","key:Enter")
  assert.deepEqual(filtered.filter(it=>it.key?.startsWith("sk-item-")).map(it=>it.label),
    ["brand-guidelines, ~/.pi/agent/skills, Not in OpenCode"])
})
test("Remove beside the Pi path confirms just that copy and keeps the shared installation", {skip}, t => {
  const steps = ["sk-open","sk-remove-location-2"]
  const confirm = scene(t,...steps)
  assert.ok(confirm.some(it=>it.text==="1 selected"))
  assert.ok(confirm.some(it=>it.text==="~/.pi/agent/skills/accessibility-review"))
  assert.ok(!confirm.some(it=>it.key==="sk-remove-0"))
  const after = scene(t,...steps,"sk-confirm")
  assert.ok(after.some(it=>it.text==="~/.agents/skills/accessibility-review"))
  assert.ok(after.some(it=>it.text==="~/.claude/skills/accessibility-review"))
  assert.ok(!after.some(it=>it.key==="sk-location-2"))
  assert.ok(after.some(it=>it.text==="OpenCode"))
})
