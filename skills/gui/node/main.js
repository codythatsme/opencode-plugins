module.exports = String.raw`
async function main() {
  ;({api, yaml, bin} = dependencies())
  if (action === "search") return search()
  if (action === "preview") return preview()
  const library = inventory()
  if (action === "list") {
    const { locks, ...publicData } = library
    return publicData
  }
  if (action === "read") {
    const item = find(library, input.revision)
    const raw = read(item.locations[0].file)
    return { raw, body: document(raw).body }
  }
  if (action === "check") return check(library)
  if (action === "edit" || action === "toggle") return edit(library)
  insist(input.scope === "global" || (project && input.scope === "project"), "Choose a valid scope.")
  if (action === "create") return create(library)
  if (action === "copy") return copy(library)
  if (action === "add") return add(library)
  if (action === "remove") return remove(library)
  if (action === "update") return update(library)
  throw new Error("Unknown Skills operation.")
}
main().then(value => console.log(JSON.stringify({ value })), error => console.log(JSON.stringify({ error: clean(error.message) })))
`
