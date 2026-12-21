import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import { join } from "node:path"
import { fixture } from "./worker.ts"
import { visibility } from "../gui/registry.ts"

function setup(t: test.TestContext) {
  const f = fixture()
  t.after(f.cleanup)
  return f
}
function skill(root: string, name: string, body = "Use this skill.") {
  const dir = join(root, name)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(join(dir,"SKILL.md"), `---\nname: ${name}\ndescription: Test\n---\n${body}`)
  return dir
}

test("one row per ID and file tree, including grouping folders, flat files and symlinks", async t => {
  const { run, root, pi, claude, project, home } = setup(t)
  const canonical = skill(root,"report")
  fs.mkdirSync(claude, {recursive:true})
  fs.symlinkSync(canonical, join(claude,"report"))
  const second = skill(pi,"report")
  const codex = skill(join(home,".codex/skills"),"report")
  fs.writeFileSync(join(codex,"helper.js"), "different supporting files")
  skill(join(claude,"synced/team"),"qa")
  skill(join(claude,".trash"),"ignore")
  skill(join(project,".opencode/skills"),"report","Project override")
  fs.writeFileSync(join(root,"notes.md"), "Take notes.")
  const { items, dirs, warnings } = await run("list",{project})
  assert.deepEqual(warnings,[])
  assert.equal(dirs.find(d=>d.primary)?.dir, root)
  assert.ok(dirs.some(d=>d.dir===pi))
  assert.ok(dirs.some(d=>d.dir===join(home,".codeium/windsurf/skills")))
  assert.deepEqual(items.map(it=>it.id),["notes","qa","report","report","report"])
  const report = items.find(it=>it.locations.length===3)
  assert.ok(report)
  assert.equal(report.conflict,true)
  assert.equal(report.locations.filter(l=>l.link).length,1)
  const registry = new Map([["report",join(claude,"report/SKILL.md")],["notes",join(root,"notes.md")]])
  assert.equal(visibility(registry,report)?.active?.link,true)
  assert.equal(visibility(registry,items[0])?.visible,true)
  assert.deepEqual(items.filter(it=>visibility(registry,it)?.visible).map(it=>it.id),["notes","report"])
  fs.writeFileSync(join(second,"notes.txt"),"changed after scan")
  await assert.rejects(run("toggle",{project,revision:report.revision,enabled:false}),/changed/)
  assert.doesNotMatch(fs.readFileSync(join(canonical,"SKILL.md"),"utf8"), /disable-model/)
})

test("copy a Pi skill to Universal, then remove only Pi and keep tracking and supporting files", async t => {
  const { run, root, pi, home } = setup(t)
  const id = "release"
  const original = skill(pi,id)
  fs.writeFileSync(join(original,"template.txt"),"Template")
  const lock = join(home,".agents/.skill-lock.json")
  fs.mkdirSync(join(home,".agents"),{recursive:true})
  const tracking = JSON.stringify({version:3,skills:{[id]:{source:"team/repo",sourceType:"github",skillPath:"release/SKILL.md"}}})
  fs.writeFileSync(lock,tracking)
  const before = (await run("list")).items[0]
  assert.equal(visibility(new Map(),before)?.visible,false)
  assert.equal(visibility(new Map([[id,join(original,"SKILL.md")]]),before)?.visible,true)
  await run("copy",{scope:"global",revision:before.revision,roots:[root],link:true})
  const copied = (await run("list")).items[0]
  const shared = join(root,id)
  const registry = new Map([[id,join(shared,"SKILL.md")]])
  assert.equal(copied.locations.length,2)
  assert.equal(visibility(registry,copied)?.active?.path,shared)
  const request = {scope:"global" as const,paths:[original]}
  await assert.rejects(run("remove",{...request,revision:before.revision}),/changed/)
  const { backup } = await run("remove",{...request,revision:copied.revision})
  assert.ok(backup)
  const manifest = JSON.parse(fs.readFileSync(join(backup,"manifest.json"),"utf8"))
  assert.deepEqual(manifest,[{original,saved:join(backup,"0-release")}])
  assert.equal(fs.existsSync(original),false)
  assert.equal(fs.readFileSync(join(shared,"template.txt"),"utf8"),"Template")
  assert.equal(fs.readFileSync(lock,"utf8"),tracking)
  const after = (await run("list")).items[0]
  assert.deepEqual(after.locations.map(l=>l.path),[shared])
  assert.equal(visibility(registry,after)?.visible,true)
})

test("removing one location cannot break a retained SKILL.md link or a chained folder link", async t => {
  const { run, root, pi, claude, project } = setup(t)
  const original = skill(pi,"deploy")
  const shared = join(root,"deploy")
  fs.mkdirSync(shared,{recursive:true})
  fs.symlinkSync(join(original,"SKILL.md"),join(shared,"SKILL.md"))
  const chain = join(claude,"deploy")
  fs.mkdirSync(claude,{recursive:true})
  fs.symlinkSync(shared,chain)
  const projectRoot = join(project,".agents/skills")
  fs.mkdirSync(projectRoot,{recursive:true})
  fs.symlinkSync(chain,join(projectRoot,"deploy"))
  const { revision } = (await run("list",{project})).items[0]
  for (const dir of [original,shared,chain]) {
    await assert.rejects(run("remove",{project,revision,scope:"global",paths:[dir]}),/select the links/)
  }
  assert.equal(fs.realpathSync(join(projectRoot,"deploy/SKILL.md")),join(original,"SKILL.md"))
  await run("remove",{project,revision,scope:"project",paths:[join(projectRoot,"deploy")]})
  assert.equal(fs.existsSync(join(projectRoot,"deploy")),false)
  assert.equal(fs.realpathSync(chain),shared)
})

test("invocation respects OpenCode precedence and preserves YAML comments, CRLF, and body", async t => {
  const { run, root, claude, pi } = setup(t)
  const raw = "---\r\nname: report\r\ndescription: |\r\n  one: two\r\nmetadata:\r\n  opencode/autoinvoke: false # keep\r\ndisable-model-invocation: false\r\n---\r\n# Text\r\n---\r\n"
  for (const dir of [root,pi]) fs.writeFileSync(join(skill(dir,"report"),"SKILL.md"),raw)
  const variant = skill(claude,"report","Another version")
  const { items } = await run("list")
  const item = items.find(it=>it.locations.length===2)
  assert.ok(item)
  assert.equal(item.enabled,false)
  const result = await run("toggle",{revision:item.revision,enabled:true})
  assert.ok(result.backup)
  assert.equal(JSON.parse(fs.readFileSync(join(result.backup,"manifest.json"), "utf8")).length,2)
  for (const dir of [root,pi]) assert.equal(fs.readFileSync(join(dir,"report/SKILL.md"),"utf8"),raw.replace("false # keep","true # keep"))
  assert.doesNotMatch(fs.readFileSync(join(variant,"SKILL.md"),"utf8"), /disable-model/)
  const enabled = (await run("list")).items.find(it=>it.locations.length===2)
  assert.ok(enabled)
  await run("toggle",{revision:enabled.revision,enabled:false})
  assert.match(fs.readFileSync(join(root,"report/SKILL.md"),"utf8"),/disable-model-invocation: true/)
})

test("author, edit, copy and uninstall preserve links and reject collisions and unreviewed paths", async t => {
  const { run, home, root, claude, pi } = setup(t)
  const input = { scope:"global" as const, roots:[root,claude], link:true, id:"make-plan", description:"One: two # three", body:"List actions.", enabled:false }
  await assert.rejects(run("create",{...input,id:"../escape"}),/lowercase/)
  await assert.rejects(run("create",{...input,roots:[home]}),/location/)
  await run("create",input)
  await assert.rejects(run("create",input),/Already installed/)
  const file = join(root,input.id,"SKILL.md")
  const link = join(claude,input.id)
  assert.equal(fs.realpathSync(link),join(root,input.id))
  const it = (await run("list")).items[0]
  assert.equal(it.description,input.description)
  assert.equal(it.enabled,false)
  const doc = await run("read",{revision:it.revision})
  await run("edit",{revision:it.revision,text:doc.raw.replace("List actions.","List revisions.")})
  assert.match(fs.readFileSync(file,"utf8"),/List revisions/)
  const current = (await run("list")).items[0]
  await run("copy",{revision:current.revision,scope:"global" as const,roots:[pi],link:false})
  const one = (await run("list")).items[0]
  assert.equal(one.locations.length,3)
  const remove = {revision:one.revision,scope:"global" as const}
  await assert.rejects(run("remove",{...remove,paths:[home]}),/valid locations/)
  await assert.rejects(run("remove",{...remove,paths:[join(root,input.id)]}),/select the links/)
  await run("remove",{...remove,paths:[link]})
  assert.equal(fs.existsSync(file),true)
  const two = (await run("list")).items[0]
  assert.equal(two.locations.length,2)
  await run("remove",{...remove,revision:two.revision,paths:two.locations.map(l=>l.path)})
  assert.equal((await run("list")).items.length,0)
})

test("a dotfiles SKILL.md requires confirmation and its symlink survives editing", async t => {
  const { run, root, home } = setup(t)
  const dot = join(skill(join(home,"dotfiles"),"deploy"),"SKILL.md")
  const dir = join(root,"deploy")
  fs.mkdirSync(dir,{recursive:true})
  fs.symlinkSync(dot,join(dir,"SKILL.md"))
  const it = (await run("list")).items[0]
  const request = {revision:it.revision,enabled:false}
  await assert.rejects(run("toggle",request),/Confirm/)
  await run("toggle",{...request,confirmLinks:true})
  assert.equal(fs.readlinkSync(join(dir,"SKILL.md")),dot)
  assert.match(fs.readFileSync(dot,"utf8"),/disable-model-invocation: true/)
})

test("project writes reject symlinked parent folders; a malformed lock stays untouched", async t => {
  const { run, root, project } = setup(t)
  fs.mkdirSync(root, {recursive:true})
  const file = join(project,"skills-lock.json")
  fs.writeFileSync(file,"broken")
  fs.symlinkSync(join(root,".."),join(project,".agents"))
  const result = await run("list",{project})
  assert.ok(result.warnings.length)
  await assert.rejects(run("create",{project,scope:"project",id:"hello",description:"Desc",body:"Test",
    roots:[join(project,".agents/skills")]}),/redirected/)
  assert.deepEqual(fs.readdirSync(root),[])
  assert.equal(fs.readFileSync(file,"utf8"),"broken")
})
