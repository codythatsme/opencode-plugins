# Thread Tools

A floating card for **local OpenCode Desktop chats**, tested with Desktop 2.6.3 (GUI contract 1.21).

[Wide layout](preview.png) · [Compact layout](compact.png) — rendered in OpenCode’s offline test scene with sample data.

## Install

```sh
opencode plugin add 'github:codythatsme/opencode-plugins#main::path:thread-tools'
```

This command uses the OpenCode v2 CLI. For macOS Desktop or a shared configuration, see the [installation guide](https://github.com/codythatsme/opencode-plugins#install).

Review the permissions when Desktop prompts you. Thread Tools uses `process` to run Git and `gh`, `terminal` to run saved commands, and `embeds` to open preview tabs. GitHub features require an authenticated [GitHub CLI](https://cli.github.com/). The plugin works with local chats on the app's own server.

## Use

Choose **Enable** when OpenCode asks about Thread Tools. The card icon beside the session usage indicator toggles the card. You can also run **Toggle Thread Tools** from the command palette. The card floats at 1400 × 510 logical points or larger. Smaller windows and chats with an open side region use a popover. Desktop remembers visibility for its 50 most recently accessed sessions.

Thread Tools hides while you browse [Pull Requests](../pull-requests/) or [Skills](../skills/) and respects each chat’s saved visibility when you return.

- **Open in editor:** Click the app icon to launch the last-used app for this folder or worktree. The arrow lists installed apps and Copy path. OpenCode manages this preference.
- **Scripts:** Choose **Add project script**, then enter a name and a single-line command. Add a preview URL to open a browser tab when the script runs. Saving a command never runs it.
- **Manage scripts:** Use the arrow to run another script or change the primary script, edit or delete an action. The last script run becomes primary. Each script runs in a new OpenCode terminal and has an assignable action in **Settings → Shortcuts**. Saved commands are stored locally as plain text; use environment variables for credentials.
- **Git:** Click the branch to copy it, or **Changes** to open OpenCode’s review pane. Totals cover tracked changes versus `HEAD`; new untracked files have a separate count. Git actions apply to the whole repository, including when the session starts in a subfolder. Git rows only appear in checkouts.
- **Publish:** Use the Git arrow to commit, pull, push or create a PR. Each action has its own confirmation. A commit includes the full working copy of each selected file, including partially staged files. Unselected staged files stay staged. Pull is fast-forward only. Push uses the configured upstream branch, or sets one on `origin` if needed. For remotes with multiple push URLs or different fetch and push repositories, use a terminal. Push your branch before creating a PR.
- **GitHub:** Install and sign into `gh` on the local machine. **Link GitHub pull request to chat** accepts a github.com URL or a PR number in the current repository. The PR menu shows checks, copy, link and unlink actions. PRs created by the card are linked automatically. The plugin also recognizes live, direct `gh pr create` tool calls when their result is a single PR URL. It does not scan chat history. Without explicit links, the card looks for an open PR on the current branch in the same repository. Link cross-repository PRs by URL.

Git status refreshes every 20 seconds while the card is visible. GitHub status refreshes about every 90 seconds and on branch or link changes. Choose **Git actions → Refresh** for an immediate update.

## Development

The package exposes `./gui-experimental` through [OpenCode's GUI plugin API](https://opencode.ai/docs/build/plugins/gui/). The `gui/` directory is the entire plugin. It has no build step. To load a local checkout, add the absolute path to `thread-tools/` to the global `plugins` array in place of the GitHub entry.

Run `npm test` with Node 22.20+ and Git. The tests use disposable local checkouts and simulate GitHub writes. To reproduce the screenshots on macOS, run `node test/render.ts 1440x820 wide` or `THEME=light node test/render.ts 1100x790 narrow tt-toggle`. The renderer prints the output path.

To test file selection and a real commit in a temporary repository, run:

```sh
LOCAL_FIXTURE=1 node test/render.ts 1440x820 commit tt-git tt-include-0 tt-input-0 'text:First commit' tt-submit
```
