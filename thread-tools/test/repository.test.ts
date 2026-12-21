import { test } from "node:test"
import assert from "node:assert/strict"
import { execFileSync, execFile } from "node:child_process"
import { mkdtempSync, writeFileSync, rmSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { repository, githubRepo, reference, checks } from "../gui/repository.ts"
import type { Invocation } from "../gui/repository.ts"

async function inspect(repo: ReturnType<typeof repository>) {
  const status = await repo.inspect()
  assert.ok(status)
  return status
}

const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_EMAIL: "test@example.com", GIT_AUTHOR_NAME: "Test",
  GIT_COMMITTER_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test" }
const local = {
  RunAsync(spec: Invocation) {
    assert.equal(spec.program, "git")
    return new Promise<{ ok: boolean; stdout: string; stderr: string }>(resolve => {
      execFile(spec.program, spec.args, { cwd: spec.cwd, env: { ...env, ...spec.env } },
        (err, stdout, stderr) => resolve({ ok: !err, stdout, stderr }))
    })
  },
}
function fixture(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), "thread-tools-test-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, "first checkout")
  mkdirSync(cwd)
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: "pipe" }).trim()
  const write = (path: string, data: string) => writeFileSync(join(cwd, path), data)
  git("init", "-b", "main")
  write("a", "one\n")
  write("b", "two\n")
  git("add", ".")
  git("commit", "-m", "Start")
  return { cwd, root, git, write, repo: repository(local, cwd) }
}

test("non-repositories still support standalone PR links", async t => {
  const { root } = fixture(t)
  assert.equal(await repository(local, root).inspect(), null)
  assert.equal(reference("https://github.com/test/example/pull/12/files"), "https://github.com/test/example/pull/12")
})

test("combines tracked line counts, commits literal paths and leaves other staged files alone", async t => {
  const { repo, git, write } = fixture(t)
  write("a", "changed\nextra\n")
  write("b", "other staged change\n")
  git("add", "b")
  write(":(glob)*", "pathspec")
  write("test\n name", "odd")
  const status = await inspect(repo)
  assert.equal(status.added, 3)
  assert.equal(status.removed, 2)
  assert.equal(status.untracked, 2)
  const selection = status.files.filter(f => f.path !== "b")
  const message = "Fix #1; $(no shell) ' < >"
  await repo.commit(status, selection, message)
  assert.equal(git("log", "-1", "--format=%s"), message)
  assert.equal(git("show", "HEAD::(glob)*"), "pathspec")
  assert.equal(git("show", "HEAD:test\n name"), "odd")
  assert.equal(git("show", "HEAD:b"), "two")
  assert.equal(git("diff", "--cached", "--name-only"), "b")
})

test("checks branch before acting and refuses an empty selection", async t => {
  const { repo, git, write } = fixture(t)
  write("a", "changed")
  const status = await inspect(repo)
  await assert.rejects(repo.commit(status, [], "empty"), /Choose files/)
  git("switch", "-c", "elsewhere")
  await assert.rejects(repo.commit(status, status.files, "stale"), /checkout changed/)
  await assert.rejects(repo.sync(status, "push"), /checkout changed/)
  assert.equal(git("log", "-1", "--format=%s"), "Start")
})

test("a session in a subfolder can commit a selection across the repository", async t => {
  const { cwd, git, write } = fixture(t)
  const dir = join(cwd, "sub folder")
  mkdirSync(dir)
  write("sub folder/new", "inside")
  write("a", "first edit")
  git("add", "a")
  write("a", "final edit")
  write("b", "leave staged")
  git("add", "b")
  const repo = repository(local, dir)
  const status = await inspect(repo)
  assert.equal(status.added, 2)
  await repo.commit(status, status.files.filter(f => f.path !== "b"), "From a subfolder")
  assert.equal(git("show", "HEAD:sub folder/new"), "inside")
  assert.equal(git("show", "HEAD:a"), "final edit")
  assert.equal(git("diff", "--cached", "--name-only"), "b")
})

test("a changed destination or a second push URL stops the push", async t => {
  const { repo, git, root } = fixture(t)
  const first = join(root, "first.git")
  const second = join(root, "second.git")
  git("init", "--bare", first)
  git("init", "--bare", second)
  git("remote", "add", "origin", first)
  const status = await inspect(repo)
  git("remote", "set-url", "origin", second)
  await assert.rejects(repo.sync(status, "push"), /remote changed/)
  git("remote", "set-url", "origin", first)
  git("remote", "set-url", "--add", "--push", "origin", first)
  git("remote", "set-url", "--add", "--push", "origin", second)
  await assert.rejects(repo.sync(status, "push"), /multiple push URLs/)
  assert.equal(git("-C", first, "branch"), "")
  assert.equal(git("-C", second, "branch"), "")
})

test("resolves the configured remote name and differently named upstream branch", async t => {
  const { repo, git, root, write } = fixture(t)
  const bare = join(root, "remote.git")
  git("init", "--bare", bare)
  git("remote", "add", "team/origin", bare)
  git("push", "-u", "team/origin", "HEAD:refs/heads/feature/demo")
  write("a", "new content")
  git("commit", "-am", "Local change")
  const info = await inspect(repo)
  assert.equal(info.remote, "team/origin")
  assert.equal(info.remoteBranch, "feature/demo")
  await repo.sync(info, "push")
  assert.equal(git("-C", bare, "rev-parse", "refs/heads/feature/demo"), info.head)
})

test("creates an upstream and fast-forwards from a local remote", async t => {
  const { repo, git, root, write } = fixture(t)
  const bare = join(root, "remote.git")
  const other = join(root, "other")
  git("init", "--bare", "-b", "main", bare)
  git("remote", "add", "origin", bare)
  await repo.sync(await inspect(repo), "push")
  const tracked = await inspect(repo)
  assert.equal(tracked.upstream, "origin/main")
  git("clone", bare, other)
  writeFileSync(join(other, "b"), "from there")
  git("-C", other, "commit", "-am", "Incoming")
  git("-C", other, "push")
  await repo.sync(tracked, "pull")
  assert.equal(git("log", "-1", "--format=%s"), "Incoming")
  write("a", "from here")
  git("commit", "-am", "Outgoing")
  const changed = await inspect(repo)
  assert.equal(changed.ahead, 1)
  await repo.sync(changed, "push")
  assert.equal(git("-C", bare, "log", "-1", "--format=%s"), "Outgoing")
})

test("PRs use GitHub URLs and actual repository identity", () => {
  assert.equal(githubRepo("git@github.com:Team/Repo.git"), "Team/Repo")
  assert.equal(githubRepo("https://github.com/Team/Repo.git"), "Team/Repo")
  assert.equal(githubRepo("ssh://git@github.com/Team/Repo.git"), "Team/Repo")
  assert.equal(githubRepo("https://github.com.example.org/Team/Repo.git"), null)
  assert.equal(reference("#73", "Team/Repo"), "https://github.com/Team/Repo/pull/73")
  for (const bad of ["#0", "bad", "--help", "https://github.com.evil/Team/Repo/pull/1", "https://github.com/Team/Repo/issues/1"]) {
    assert.throws(() => reference(bad, "Team/Repo"), /Enter/)
  }
  assert.equal(checks([{ state: "SUCCESS" }, { conclusion: "SKIPPED" }]).label, "2 passed")
  assert.equal(checks([{ conclusion: "", status: "QUEUED" }]).label, "1 pending")
  assert.equal(checks([{ state: "FAILURE" }, { status: "WAITING" }]).label, "1 failed")
})

test("branch lookup excludes forks and explicit links work across repositories", async () => {
  const sample = { number: 4, title: "Fix it", state: "OPEN", isDraft: true, url: "https://github.com/one/two/pull/4" }
  const calls: Invocation[] = []
  const repo = repository({ async RunAsync(spec: Invocation) {
    calls.push(spec)
    return { ok: true, stdout: JSON.stringify(spec.args[1] === "list"
      ? [{ ...sample, number: 2, isCrossRepository: true }, sample] : sample) }
  } }, "/folder")
  const found = await repo.pullRequest(null, { repo: "one/two", branch: "test" })
  assert.ok(found)
  assert.equal(found.number, 4)
  assert.equal(found.state, "Draft")
  const linked = await repo.pullRequest(sample.url, { repo: "other/one" })
  assert.ok(linked)
  assert.equal(linked.url, sample.url)
  assert.deepEqual(calls[1].args.slice(0, 5), ["pr", "view", "4", "--repo", "one/two"])
})

test("creating a PR requires a pushed head, sends an explicit base and body, and returns its URL", async t => {
  const { cwd, root, git, repo } = fixture(t)
  const bare = join(root, "remote.git")
  git("init", "--bare", bare)
  git("remote", "add", "origin", bare)
  const calls: Invocation[] = []
  const client = repository({ RunAsync(spec: Invocation) {
    if (spec.program === "git") return local.RunAsync(spec)
    calls.push(spec)
    return Promise.resolve({ ok: true, stdout: "https://github.com/example/demo/pull/3\n" })
  } }, cwd)
  const before = { ...await inspect(repo), repo: "example/demo" }
  await assert.rejects(client.create(before, "PR", "develop", ""), /Push this branch/)
  assert.equal(calls.length, 0)
  await repo.sync(await inspect(repo), "push")
  const info = { ...await inspect(repo), repo: "example/demo" }
  const url = await client.create(info, "PR", "develop", "one\ntwo")
  assert.equal(url, "https://github.com/example/demo/pull/3")
  assert.deepEqual(calls[0].args, ["pr", "create", "--repo", "example/demo", "--head", "main",
    "--base", "develop", "--title", "PR", "--body-file", "-"])
  assert.equal(calls[0].stdin, "one\ntwo")
})
