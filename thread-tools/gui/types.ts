import type { repository, checks } from "./repository.ts"

export interface FileChange {
  status: string
  path: string
  conflict?: boolean
}
export interface Status {
  branch: string
  head: string
  upstream: string
  ahead: number
  behind: number
  files: FileChange[]
}
export interface Checkout extends Status {
  root: string
  remote: string
  remoteBranch: string
  remoteUrl: string
  hasRemote: boolean
  repo: string | null
  added: number
  removed: number
  untracked: number
}
export interface PullRequest {
  url: string
  number: number
  title: string
  state: string
  linked: boolean
  checks?: ReturnType<typeof checks>
}
export interface State {
  session: Session
  repo: ReturnType<typeof repository>
  info?: Checkout | null
  prs: PullRequest[]
  lastLookup: number
  loading?: boolean
  again?: boolean
  key?: string
  error?: string
  githubError?: string
}
export interface Script {
  id: string
  name: string
  command: string
  previewUrl: string
}
export interface Form {
  title: string
  hint: string
  submit: string
  fields: {
    key: string
    label: string
    value?: string
    placeholder?: string
    multiline?: boolean
    mono?: boolean
  }[]
  files?: FileChange[]
  save(values: Record<string, string>, files: FileChange[]): void | Promise<void>
}
export type Safe = (fn: () => unknown) => () => Promise<void>
