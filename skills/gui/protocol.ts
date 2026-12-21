export type Scope = "global" | "project"
export interface Directory {
  dir: string
  scope: Scope
  label: string
  primary: boolean
  agents: string[]
}
export interface Location {
  root: string
  scope: Scope
  path: string
  real: string
  file: string
  label: string
  link: boolean
  direct: boolean
  fileLink: boolean
  flat: boolean
  parentLinked: boolean
}
export interface Source {
  source: string
  supported: boolean
  token: string
  scope: Scope
}
export interface Installed {
  id: string
  name: string
  description: string
  key: string
  revision: string
  digest: string
  locations: Location[]
  sources: Source[]
  editable: boolean
  enabled: boolean
  conflict: boolean
  problem?: string
}
export interface Library {
  items: Installed[]
  dirs: Directory[]
  warnings: string[]
  project?: string | null
  backupDir?: string
  hasBackups?: boolean
  version?: string
}
interface Preview {
  description: string
  body: string
  files: string[]
  digest: string
}
export interface Hit {
  id: string
  name: string
  key: string
  source: string
  url: string
  installs?: number
  loading?: boolean
  error?: string
  preview?: Preview
  locations?: never
  sources?: never
  revision?: never
  conflict?: never
}
export type Item = Installed | Hit
export type Write = "create" | "copy" | "edit" | "remove" | "update" | "toggle" | "add"
export type Status = "current" | "removed" | "outdated" | "unknown"
export type Replies = {
  list: Library
  read: { raw: string; body: string }
  check: { states: Record<string, { state: Status; modified?: boolean }>; warnings: string[] }
  search: Hit[]
  preview: Preview
} & Record<Write, { id?: string; backup: string | null }>

export interface Input {
  project?: string | null
  query?: string
  revision?: string
  scope?: Scope
  enabled?: boolean
  link?: boolean
  confirmLinks?: boolean
  roots?: string[]
  id?: string
  description?: string
  body?: string
  spec?: string
  digest?: string
  text?: string
  paths?: string[]
  revisions?: string[]
}
