import test from "node:test"
import assert from "node:assert/strict"
import { registry } from "../gui/registry.ts"

test("uses the current project's registered paths, including manual and configured skills", async () => {
  const data = [
    {id:"custom",path:"/home/.pi/agent/skills/custom/SKILL.md",content:"Private instructions"},
    {id:"manual",path:"/project/.agents/skills/manual.md",autoinvoke:false},
  ]
  const index = await registry({
    IsLocal: () => true,
    async RequestAsync(...args) {
      assert.deepEqual(args,["GET","/api/skill?location%5Bdirectory%5D=%2Fproject%20%26%20%23test"])
      return {ok:true,json:{data}}
    },
  },"/project & #test")
  assert.deepEqual(index,new Map(data.map(it=>[it.id,it.path])))
})

test("an unavailable or remote registry cannot flag the whole local library", async () => {
  const IsLocal = () => true
  const RequestAsync = async () => ({ok:true,json:{data:[]}})
  assert.deepEqual(await registry({IsLocal,RequestAsync},null),new Map())
  assert.equal(await registry({IsLocal:()=>false,RequestAsync},null),null)
  assert.equal(await registry({IsLocal,RequestAsync:async()=>{throw new Error("offline")}},null),null)
  for (const response of [{ok:false},{ok:true,json:{}},{ok:true,json:{data:[{id:"broken",path:""}]}}]) {
    assert.equal(await registry({IsLocal,RequestAsync:async()=>response},null),null)
  }
})
