// Optional integration test. All CLI writes take place in a throwaway HOME.
import { fixture } from "./worker.ts"
import { join } from "node:path"
import fs from "node:fs"
import assert from "node:assert/strict"

async function integration() {
  const { run, home, root, claude, project, cleanup } = fixture()
  try {
    const spec = "vercel-labs/skills@find-skills"
    const hits = await run("search",{query:"find skills"})
    assert.ok(hits.some(hit=>hit.key===spec))
    const preview = await run("preview",{spec})
    assert.ok(preview.body)
    assert.equal(fs.existsSync(root),false)
    await run("add",{scope:"global",roots:[root,claude],link:true,spec,digest:preview.digest})
    const file = join(home,".agents/.skill-lock.json")
    const lock = JSON.parse(fs.readFileSync(file, "utf8"))
    lock.skills["find-skills"].skillFolderHash = "0".repeat(40)
    delete lock.skills["find-skills"].commit
    lock.dismissed = { example: true }
    fs.writeFileSync(file,JSON.stringify(lock))
    const first = async () => (await run("list")).items[0]
    const state = async () => Object.values((await run("check")).states)[0].state
    await run("toggle",{revision:(await first()).revision,enabled:false})
    assert.equal(await state(),"outdated")
    await run("update",{scope:"global",revisions:[(await first()).revision]})
    assert.equal(await state(),"current")
    const item = await first()
    assert.equal(item.enabled,false)
    assert.equal(item.locations.length,2)
    assert.ok(item.locations.some(l=>l.link))
    await run("remove",{scope:"global",revision:item.revision,paths:item.locations.map(l=>l.path)})
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).dismissed,{example:true})
    assert.equal(await first(),undefined)
    await run("add",{project,scope:"project",roots:[join(project,".agents/skills")],spec})
    const local = (await run("list",{project})).items[0]
    assert.equal(local.sources[0].scope,"project")
    await run("remove",{project,scope:"project",revision:local.revision,paths:local.locations.map(l=>l.path)})
    assert.deepEqual(JSON.parse(fs.readFileSync(join(project,"skills-lock.json"), "utf8")).skills,{})
    console.log("Catalog, preview, install, update, invocation and uninstall passed.")
  } finally { cleanup() }
}
integration()
