import type { FileChange, Status, Checkout } from "./types.ts"

type Check = Partial<Record<"status" | "conclusion" | "context" | "name" | "state", string>>
interface GithubPR {
  url: string
  title: string
  number: number
  state: string
  isDraft: boolean
  isCrossRepository: boolean
  statusCheckRollup?: Check[]
}
export type Invocation = ProcessSpec & { args: string[] }
type Result = Pick<ProcessOutput, "ok" | "stdout"> & Partial<ProcessOutput>
interface Runner { RunAsync(spec: Invocation): Promise<Result> }

// Run git and gh directly. No branch, path, message or pull request text is shell syntax.
const ENV = {
  GIT_TERMINAL_PROMPT: "0", GIT_LITERAL_PATHSPECS: "1", GIT_OPTIONAL_LOCKS: "0",
  GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", GH_PAGER: "cat",
}
const PR_FIELDS = "number,title,url,state,isDraft,statusCheckRollup,isCrossRepository"
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/

function githubRepo(remote: string) {
  const match = /^(?:https:\/\/(?:[^/@]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)\/?$/i.exec(remote.trim())
  const name = match && match[1].replace(/\.git$/i, "")
  return name && REPO.test(name) ? name : null
}

function reference(input: string, repo?: string | null) {
  const text = input.trim()
  const url = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/pull\/([1-9]\d*)(?:[/?#].*)?$/i.exec(text)
  const number = url ? url[2] : /^#?([1-9]\d*)$/.exec(text)?.[1]
  const target = url ? url[1] : repo
  if (!target || !REPO.test(target) || /\/\.{1,2}$/.test(target) || !number || !Number.isSafeInteger(+number)) {
    throw new Error("Enter a github.com pull request URL, or a PR number in this repository.")
  }
  return `https://github.com/${target}/pull/${number}`
}

function checks(rollup?: Check[]) {
  const rows = (rollup || []).map(item => {
    const state = item.conclusion || item.state || item.status || "PENDING"
    const kind = /^(SUCCESS|SKIPPED|NEUTRAL)$/.test(state) ? "passed" :
      /^(PENDING|EXPECTED|QUEUED|IN_PROGRESS|WAITING|REQUESTED)$/.test(state) ? "pending" : "failed"
    return { name: item.name || item.context || "Check", kind }
  })
  const failed = rows.filter(c => c.kind === "failed").length
  const pending = rows.filter(c => c.kind === "pending").length
  const label = failed ? `${failed} failed` : pending ? `${pending} pending` :
    rows.length ? `${rows.length} passed` : "No checks"
  const color: Color = failed ? "status-danger" : pending ? "status-warning" :
    rows.length ? "status-success" : "text-weak"
  return { rows, label, color }
}

function parseStatus(output: string) {
  const data: Status = { branch: "", head: "", upstream: "", ahead: 0, behind: 0, files: [] }
  for (const row of output.split("\0")) {
    if (row.startsWith("# branch.head ")) data.branch = row.slice(14)
    if (row.startsWith("# branch.oid ")) data.head = row.slice(13)
    if (row.startsWith("# branch.upstream ")) data.upstream = row.slice(18)
    if (row.startsWith("# branch.ab ")) {
      const [, , a, b] = row.split(" ")
      data.ahead = Number(a)
      data.behind = Math.abs(Number(b))
    }
    // --no-renames makes both halves of a rename individually selectable.
    if (row.startsWith("? ")) data.files.push({ path: row.slice(2), status: "??" })
    if (row.startsWith("1 ") || row.startsWith("u ")) {
      const fields = row.split(" ")
      const path = fields.slice(row[0] === "u" ? 10 : 8).join(" ")
      data.files.push({ path, status: fields[1], conflict: row[0] === "u" })
    }
  }
  if (data.branch === "(detached)") data.branch = ""
  return data
}

function failure(result: Result, tool: string) {
  const text = result.timedOut ? `${tool} timed out.` :
    result.error ? `Could not start ${tool}. Check that it is installed and on PATH.` :
    result.stderr || result.stdout || `${tool} exited with status ${result.code}`
  return new Error(text.trim().replace(/https?:\/\/[^/ @]+@/gi, "https://").slice(0, 600))
}

function repository(process: Runner, cwd: string) {
  async function run(program: string, args: string[], timeout = 15, stdin?: string) {
    const result = await process.RunAsync({ program, args, cwd, env: ENV, timeout, stdin, encoding: "utf8" })
    if (!result.ok) throw failure(result, program)
    return result.stdout
  }
  const git = (...args: string[]) => run("git", args)
  const gh = (...args: string[]) => run("gh", args, 30)

  async function status() {
    const raw = await process.RunAsync({
      program: "git", cwd, env: ENV, timeout: 15, encoding: "utf8",
      args: ["status", "--porcelain=v2", "--branch", "-z", "--no-renames", "--untracked-files=all"],
    })
    if (!raw.ok) {
      if (/not a git repository/i.test(raw.stderr || "")) return null
      throw failure(raw, "git")
    }
    return parseStatus(raw.stdout)
  }

  async function tracking(info: Status) {
    if (!info.upstream) return { remote: "origin", remoteBranch: info.branch }
    // The upstream's display name can be ambiguous (remotes can contain slashes).
    const value = await git("for-each-ref", "--format=%(upstream:remotename)%00%(upstream:remoteref)",
      `refs/heads/${info.branch}`)
    const [remote, ref] = value.trimEnd().split("\0")
    if (!remote || !ref?.startsWith("refs/heads/")) return { remote: "", remoteBranch: "" }
    return { remote, remoteBranch: ref.slice(11) }
  }

  async function inspect() {
    const statusInfo = await status()
    if (!statusInfo) return null
    // Porcelain paths are root-relative even if the session is in a subfolder.
    const root = (await git("rev-parse", "--show-toplevel")).trimEnd()
    const target = await tracking(statusInfo)
    const remote = await git("remote", "get-url", "--", target.remote).catch(() => "")
    const info: Checkout = {
      ...statusInfo, root, ...target, repo: githubRepo(remote), remoteUrl: remote.trim(),
      hasRemote: !!remote, added: 0, removed: 0,
      untracked: statusInfo.files.filter(f => f.status === "??").length,
    }
    if (info.files.length > info.untracked) {
      const args = ["diff", "--no-ext-diff", "--no-textconv", "--numstat", "-z"]
      if (info.head !== "(initial)") args.push("HEAD")
      else args.push("--cached")
      for (const line of (await git(...args, "--")).split("\0")) {
        const [plus, minus] = line.split("\t")
        info.added += Number(plus) || 0
        info.removed += Number(minus) || 0
      }
    }
    return info
  }

  async function validate(info: Checkout) {
    const now = await status()
    if (!now || !info.branch || now.branch !== info.branch || now.head !== info.head ||
        now.upstream !== info.upstream || (await git("rev-parse", "--show-toplevel")).trimEnd() !== info.root) {
      throw new Error("The branch or checkout changed. Refresh and review it again.")
    }
    return now
  }

  async function commit(info: Checkout, selected: FileChange[], message: string) {
    const now = await validate(info)
    if (!selected.length || !message.trim()) throw new Error("Choose files and enter a commit message.")
    if (now.files.some(f => f.conflict)) throw new Error("Resolve conflicts before committing.")
    const current = new Map(now.files.map(f => [f.path, f.status]))
    const paths = selected.map(f => f.path)
    if (selected.some(f => !f.path || current.get(f.path) !== f.status)) {
      throw new Error("The selection changed. Review the files again.")
    }
    // --only takes the working copy of just the reviewed paths and preserves all other staged files.
    const added = selected.filter(f => f.status === "??").map(f => f.path)
    if (added.length) await run("git", ["-C", info.root, "add", "--intent-to-add", "--", ...added])
    await run("git", ["-C", info.root, "commit", "--only", "-m", message.trim(), "--", ...paths], 120)
  }

  async function validateRemote(info: Checkout, push: boolean) {
    const target = await tracking(info)
    if (!target.remote || !target.remoteBranch || target.remote !== info.remote || target.remoteBranch !== info.remoteBranch) {
      throw new Error("The upstream changed. Refresh and review the destination.")
    }
    const destination = (await git("remote", "get-url", ...(push ? ["--push", "--all"] : []), "--", info.remote)).trim()
    // Git sends a push to every configured push URL. Only one was confirmed.
    if (push && /[\r\n]/.test(destination)) throw new Error("This remote has multiple push URLs. Push from a terminal.")
    if (destination !== info.remoteUrl && !(info.repo && githubRepo(destination) === info.repo)) {
      throw new Error("The remote changed. Check the push and fetch URLs.")
    }
  }

  async function sync(info: Checkout, action: "push" | "pull") {
    await validate(info)
    await validateRemote(info, action === "push")
    if (action === "pull") {
      if (!info.upstream) throw new Error("Set the branch’s upstream before pulling.")
      return run("git", ["pull", "--ff-only", "--no-rebase", "--no-autostash", "--",
        info.remote, `refs/heads/${info.remoteBranch}`], 90)
    }
    if (action !== "push" || !info.hasRemote || info.behind || info.head === "(initial)") {
      throw new Error("Check the remote and sync incoming changes before pushing.")
    }
    const args = ["push", "--no-follow-tags", "--recurse-submodules=no"]
    if (!info.upstream) args.push("--set-upstream")
    return run("git", [...args, "--", info.remote, `HEAD:refs/heads/${info.remoteBranch}`], 90)
  }

  async function pullRequest(url: string | null, info: Partial<Pick<Checkout, "branch" | "remoteBranch" | "repo">> | null) {
    let data: GithubPR | undefined
    if (url) {
      const [, , , owner, name, , number] = reference(url).split("/")
      data = JSON.parse(await gh("pr", "view", number, "--repo", `${owner}/${name}`, "--json", PR_FIELDS))
    } else {
      if (!info?.repo || !info.branch) return null
      const list: GithubPR[] = JSON.parse(await gh("pr", "list", "--repo", info.repo, "--state", "open",
        "--head", info.remoteBranch || info.branch, "--json", PR_FIELDS, "--limit", "10"))
      // A PR from someone else's fork can also have a branch called "main".
      data = list.find(pr => !pr.isCrossRepository)
    }
    if (!data) return null
    return {
      url: reference(data.url), title: data.title, number: data.number,
      state: data.isDraft && data.state === "OPEN" ? "Draft" : data.state[0] + data.state.slice(1).toLowerCase(),
      checks: checks(data.statusCheckRollup),
    }
  }

  async function defaultBranch(info: Checkout) {
    if (!info.repo) throw new Error("No GitHub repository selected.")
    return (await gh("repo", "view", info.repo, "--json", "defaultBranchRef", "--jq", ".defaultBranchRef.name")).trim()
  }

  async function create(info: Checkout, title: string, base: string, body: string) {
    await validate(info)
    if (!info.repo || !title.trim() || !base.trim() || base.trim() === info.remoteBranch) {
      throw new Error("Choose a different base branch and enter a title.")
    }
    await validateRemote(info, false)
    const remoteHead = (await git("ls-remote", "--heads", "--", info.remote, `refs/heads/${info.remoteBranch}`)).split(/\s/)[0]
    if (remoteHead !== info.head) throw new Error("Push this branch before creating its pull request.")
    const output = await run("gh", ["pr", "create", "--repo", info.repo, "--head", info.remoteBranch,
      "--base", base.trim(), "--title", title.trim(), "--body-file", "-"], 90, body || "\n")
    return reference(output.trim().split("\n").pop() || "")
  }

  return { inspect, commit, sync, pullRequest, defaultBranch, create }
}

export { repository, githubRepo, reference, checks, parseStatus }
