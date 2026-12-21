import type { Hit, Installed, Item, Library, Location, Replies, Scope, Write } from "./protocol.ts"
export type * from "./protocol.ts"

export interface FormOptions {
  all?: boolean
  scope?: Scope
  enabled?: boolean
  location?: Location
}
export type Form = {
  enabled: boolean
  link: boolean
  selected: Set<string>
  scope: Scope
  error?: string
  all?: boolean
  items: Installed[]
} & (
  | { kind: "create"; item?: undefined }
  | { kind: "add"; item: Hit }
  | { kind: "remove"; item: Installed; location?: Location }
  | { kind: Exclude<Write, "create" | "add" | "remove">; item: Installed }
)
type Tab = "installed" | "discover" | "updates"
export interface State {
  editors: Record<"search" | "query" | "id" | "description" | "body" | "folder", Editor>
  open: boolean
  tab: Tab
  filter: string
  index: number
  items: Item[]
  item?: Item | null
  library: Library
  registry?: Map<string, string> | null
  hits: Hit[]
  states: Replies["check"]["states"]
  notices: string[]
  project: string | null
  width: number
  height: number
  returnLabel: string
  form?: Form | null
  doc?: Replies["read"] | null
  reveal?: boolean
  loading?: boolean
  checking?: boolean
  checked?: boolean
  writing?: boolean
  searching?: boolean
  error?: string
  readError?: string
  writeError?: string
  searchError?: string
}
export interface Actions {
  fire(): void
  tab(name: Tab): void
  select(index: number, reveal?: boolean): void
  key(name: string): void
  scope(value: Scope): void
  begin(kind: Write, options?: FormOptions): void
  cancel(): void
  submit(): void
  toggleModel(item: Installed): void
  chooseFilter(): void
  preview(item: Hit): void
  back(): void
  refresh(): void
  check(): void
  discover(): void
  clear(): void
  reveal(file: string): void
  backups(): void
  copy(value: string): void
  external(url: string): void
  enter(project: string | null): void
  leave(): void
}
export interface Navigation {
  toggle(width?: number): void
  close(): void
}
