import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import assert from "node:assert/strict"
import { readTree } from "../../test/desktop.ts"

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "skills-render-")))
const plugins = path.join(base, "plugins")
const gui = path.join(plugins, "skills")
fs.cpSync(path.join(import.meta.dirname, "../gui"), gui, { recursive: true })
const [size = "1440x900", ...keys] = process.argv.slice(2)
const patch = (file: string, from: string, to: string) => fs.writeFileSync(file, fs.readFileSync(file, "utf8").replaceAll(from,to))
patch(path.join(gui,"init.ts"), "System.Now()", "Date.now()")
if (!process.env.REAL) {
  // Load the actual bridge (including its dependencies) before substituting
  // fixture replies. Never access the user's home from an offline scene.
  fs.copyFileSync(path.join(import.meta.dirname,"demo.ts"),path.join(gui,"demo.ts"))
  patch(path.join(gui,"init.ts"), 'import { bridge } from "./bridge.ts"', 'import "./bridge.ts"\nimport { demo as bridge, demoServer } from "./demo.ts"')
  patch(path.join(gui,"init.ts"), "registry(Server, s.project)", "registry(demoServer, s.project)")
} else {
  const sample = path.join(base, ".agents/skills/smoke-test")
  fs.mkdirSync(sample, {recursive:true})
  fs.writeFileSync(path.join(sample,"SKILL.md"),"---\nname: smoke-test\ndescription: A temporary local skill in the Desktop test profile.\n---\n\n## Test instructions\n\nConfirm that the library loads.")
}
if (process.env.PEERS) {
  const pr = path.join(plugins,"pull-requests")
  const tt = path.join(plugins,"thread-tools")
  fs.cpSync(path.join(import.meta.dirname,"../../pull-requests/gui"),pr,{recursive:true})
  fs.copyFileSync(path.join(import.meta.dirname,"../../pull-requests/test/demo.ts"),path.join(pr,"github.ts"))
  patch(path.join(pr,"init.ts"),"System.Now()","Date.now()")
  fs.cpSync(path.join(import.meta.dirname,"../../thread-tools/gui"),tt,{recursive:true})
  patch(path.join(tt,"init.ts"),"Server.IsLocal()","true")
  fs.writeFileSync(path.join(tt,"repository.ts"),"export const repository = () => ({ async inspect() { return null }, async pullRequest() {} })")
}
const file = path.join(base,"events.json")
const step = process.env.REAL ? 32 : 0.7
fs.writeFileSync(file,JSON.stringify({ events:keys.map((key,i) => ({ t: 0.6 + i*step,
  ...key.startsWith("text:") ? {type:"type",text:key.slice(5),every:0.01} :
    key.startsWith("key:") ? {type:"key",name:key.slice(4)} : {type:"tap",key},
})) }))
const target = path.join(base,"preview")
console.log(target)
execFileSync(process.env.OPENCODE_DESKTOP || "/Applications/OpenCode.app/Contents/MacOS/OpenCode",[
  "--plugin-dir",plugins,"--scene","layout-side-tabs","--scale",process.env.SCALE || "1","--theme",process.env.THEME || "dark",
  "--size",size,"--script",file,"--at",String(1.4+keys.length*step),"--settle","--snap",target+".png","--tree",target+".json",
],{ cwd:base,stdio:"inherit",timeout:30000,killSignal:"SIGKILL",env:{...process.env,HOME:base,RUNE_DIRS_ROOT:base,
  XDG_CONFIG_HOME:base+"/.config",XDG_STATE_HOME:base+"/state",XDG_DATA_HOME:base+"/data",XDG_CACHE_HOME:base+"/cache",
  HARNESS_OPEN_EXTERNAL_LOG:target+"-opens.jsonl"} })
const { elements, warnings } = readTree(target + ".json")
const find = (key: string) => elements.find(el => el.key===key)
assert.deepEqual(warnings.filter(w=>/sk-|skills/.test(w)),[])
assert.ok(find("sk-open")?.path.includes("/plugin-sidebar-footer/"),"Missing sidebar button")
if (find("sk-workspace")) {
  assert.deepEqual(find("sk-workspace")!.rect,find("panel")!.rect)
  assert.ok(!find("pr-workspace"))
  assert.equal(find("sk-open")!.inert,false)
}
