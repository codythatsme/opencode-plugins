function sample() {
  const dirs = [["Universal","~/.agents/skills"],["Claude Code","~/.claude/skills"],["Pi","~/.pi/agent/skills"],
    ["OpenCode","~/.config/opencode/skills"], ["Codex","~/.codex/skills"],["Cursor","~/.cursor/skills"]]
    .map(([name,label],i)=>({dir:label,label,agents:[name],scope:"global",primary:i===0}))
  dirs.push({dir:"./.agents/skills",label:"./.agents/skills",primary:true,agents:["Universal"],scope:"project"})
  const items = ([
    ["accessibility-review","northwind/design-tools",3],["api-design","lumen/engineering",2],
    ["brand-guidelines","",1],["code-review","lumen/engineering",2],["design-tokens","northwind/design-tools",3],
    ["frontend-design","",1],["git-release","lumen/engineering",2],["product-research","lumen/team",2],
    ["release-notes","lumen/team",1],["test-driven-development","lumen/engineering",2],["writing-style","",1],
  ] as const).map(([id,source,n],i)=>({ id,name:id,key:id,revision:id,enabled:![2,5,9].includes(i),editable:true,
    description:"Review a web interface for keyboard navigation, screen reader support and color contrast. Use when auditing a page or preparing a design for release.",
    sources:source ? [{source,scope:"global",token:id,supported:true}] : [],
    locations:(i===2 ? [dirs[2]] : dirs.slice(0,n)).map((dir,j)=>({root:dir.dir,path:dir.label+"/"+id,label:dir.label+"/"+id,scope:"global",
      direct:true,file:(j===1 ? dirs[0] : dir).label+"/"+id+"/SKILL.md",link:j===1})) }))
  const states: Record<string, { state: string }> = {}
  items.forEach((it,i)=>{states[it.id]={state:[0,4,6].includes(i)?"outdated":"current"}})
  return {dirs,items,states}
}
const {dirs,items,states} = sample()
const demoServer = {
  IsLocal: () => true,
  async RequestAsync() {
    const data = items.flatMap(item => item.locations.filter(l=>l.root===dirs[0].dir).map(l=>({id:item.id,path:l.file})))
    return {ok:true,json:{data}}
  },
}
function demo() {
  return async (action: string, input: { revision?: string; id?: string; paths?: string[]; scope?: string }) => {
    if(action==="list") return {dirs,items,project:"~/Projects/studio",warnings:[],version:"1.11.0"}
    if(action==="check") return {states,warnings:[]}
    if(action==="read") {
      const body = "## Review the interface\n\nStart with the primary user journey. Complete it using only the keyboard and record where focus moves after each action.\n\n1. Check that every interactive control has an accessible name.\n2. Verify that focus is visible and follows the reading order.\n3. Test text and controls against WCAG contrast requirements.\n\n## Report findings\n\nFor each issue, describe who is affected, how to reproduce it, and the smallest change that resolves it."
      return {body,raw:"---\nname: "+input.revision+"\ndescription: Example\n---\n\n"+body}
    }
    if(action==="search") return [{id:"design-guide",key:"northwind/guide@design-guide",source:"northwind/guide",installs:12042,url:"https://skills.sh/northwind/guide/design-guide"}]
    if(action==="preview") return {description:"Design review instructions",body:"## Preparation\n\nRead the style guide.",files:["examples"]}
    if(action==="remove") {
      const item = items.find(it=>it.revision===input.revision)!
      item.locations = item.locations.filter(l=>l.scope!==input.scope || !input.paths?.includes(l.path))
      if (!item.locations.length) items.splice(items.indexOf(item),1)
    }
    return {id:input.id}
  }
}
export { demo, demoServer }
