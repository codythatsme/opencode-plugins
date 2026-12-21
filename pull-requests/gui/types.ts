export type Queue = "mine" | "reviews"
export type Filters = Record<Queue, string> & { organization: string }
export interface Actor { login: string; avatarUrl?: string | null }
export type Tab = "overview" | "checks" | "files"
export interface Label { id: string; name: string; color: string }
export interface Check {
  id?: string
  name?: string
  context?: string
  detailsUrl?: string
  targetUrl?: string
  conclusion?: string | null
  state?: string
  status?: string
}
export interface Step extends Check { number: number; name: string }
export interface Entry {
  databaseId?: string | number
  author?: Actor | null
  body: string
  state?: string
}
export interface Comment extends Entry { createdAt: string }
export interface Review extends Entry { submittedAt: string; state: string }
interface Connection<T> { nodes: T[]; totalCount: number }
export interface Thread {
  path: string
  diffSide: string
  line: number | null
  isOutdated?: boolean
  isResolved?: boolean
  viewerCanReply?: boolean
  comments: Connection<Comment>
}
export interface Target {
  viewer: string
  id: string
  number: number
  url: string
  repo: string
  baseRefName: string
  headRefOid: string
  isDraft: boolean
}
export interface Changes { additions: number; deletions: number }
export interface Summary extends Target, Changes, Actor {
  title: string
  state: string
  updatedAt: string
  createdAt: string
  headRefName: string
  labels: Label[]
  ci?: string | null
  reviewDecision: string | null
  changedFiles: number
  commits: { totalCount: number }
  comments: { totalCount: number }
}
export interface Details extends Summary {
  body: string
  viewerDidAuthor: boolean
  viewerCanClose: boolean
  viewerCanLabel: boolean
  viewerCanUpdate: boolean
  mergeable: string
  mergeStateStatus: string
  repository: {
    viewerPermission: string
    squashMergeAllowed: boolean
    mergeCommitAllowed: boolean
    rebaseMergeAllowed: boolean
  }
  checks: Check[]
  comments: Connection<Comment>
  reviews: Connection<Review>
  reviewThreads: Connection<Thread>
  reviewRequests: { nodes: { requestedReviewer: (Partial<Actor> & { name?: string }) | null }[] }
}
export type Inbox = Record<Queue, Summary[]> & {
  viewer: string
  viewerAvatarUrl?: string | null
  counts: Record<Queue, number>
}
export interface ChangedFile extends Changes {
  filename: string
  status: string
  patch?: string
  previous_filename?: string
}
export interface Anchor {
  path: string
  side: "LEFT" | "RIGHT"
  line: number
  hunk?: number
  start?: number
}
export type DiffRow = { index: number } & (
  | { type: "file"; file: ChangedFile }
  | { type: "thread"; thread: Thread }
  | { type: "notice"; text: string }
  | { type: "hunk"; text: string }
  | { type: "line"; old: number | null; next: number | null; text: string; mark: string; anchor: Anchor }
)
type Diff =
  | { loading: true; files?: never; error?: never }
  | { error: string; files?: never; loading?: never }
  | { files: ChangedFile[]; starts: number[]; rows: DiffRow[]; start?: Anchor | null; loading?: never; error?: never }
export interface Job {
  check: Check
  steps?: Step[]
  logs?: string
  busy?: boolean
  error?: string
}
export type Method = "merge" | "squash" | "rebase"
export type ReviewEvent = "APPROVE" | "COMMENT" | "REQUEST_CHANGES"
export type Mutation = { body?: string } & (
  | { kind: "comment" | "draft" | "close" }
  | { kind: "review"; event: ReviewEvent }
  | { kind: "inline"; anchor: Anchor }
  | { kind: "reply"; replyTo: string | number }
  | { kind: "merge"; method: Method }
  | { kind: "labels"; add: string[]; remove: string[] }
)
export type Kind = Mutation["kind"]
export interface Context {
  anchor?: Anchor
  code?: string
  replyTo?: string | number
  thread?: Thread
}
export interface Form extends Context {
  kind: Kind
  pr: Details
  event: ReviewEvent
  method?: Method
  selected: Set<string>
  labels?: Label[]
  error?: string
}
export interface State {
  search: Editor
  message: Editor
  queue: Queue
  filters: Filters
  items: Summary[]
  counts: Record<Queue, number>
  tab: Tab
  open: boolean
  width: number
  height: number
  index: number
  file: number
  now: number
  returnLabel: string
  form?: Form | null
  writing?: boolean
  loading?: boolean
  error?: string
  detailError?: string
  viewer?: string
  data?: Inbox | null
  item?: Summary
  pr?: Details | null
  job?: Job | null
  diff?: Diff | null
  updated?: number
  reveal?: boolean
}
export interface Actions {
  fire(): void
  toggle(width?: number): void
  close(): void
  setQueue(queue: Queue): void
  select(index: number, reveal?: boolean): void
  refresh(): void
  filters(): void
  editOrganization(): void
  clearOrganization(): void
  shortcuts(): void
  tab(name: Tab): void
  loadDiff(): void
  line(anchor: Anchor, shift: boolean | undefined, code: string): void
  jump(index: number): void
  job(check: Check, logs?: boolean): void
  openURL(url: string): void
  copy(value: string): void
  more(): void
  begin(kind: Kind, extra?: Context): void
  cancel(): void
  submit(): void
  key(name: string): void
  back(): void
  clearStatus(): void
}
