# Pull Requests

A GitHub inbox for OpenCode Desktop, inspired by [ghui](https://github.com/kitlangton/ghui). Click **Pull Requests** in the sidebar footer below your threads to open the inbox in the chat area. The count combines **Mine** (your open PRs, including drafts) and **Review requests** (open PRs awaiting your review). Both queues span repositories and work outside a Git checkout.

![A sample pull request with status, reviewers, labels and discussion in OpenCode Desktop](preview.png)

## Setup

Use OpenCode Desktop v2 with GUI contract 1.21 or newer and [GitHub CLI](https://cli.github.com/) on your PATH. Run `gh auth status --hostname github.com` to check the active account. If necessary, run `gh auth login --hostname github.com` once in your terminal.

With the OpenCode v2 CLI:

```sh
opencode plugin add 'github:codythatsme/opencode-plugins#main::path:pull-requests'
```

For a **local checkout**, add the absolute path of this package to the existing `plugins` array in `~/.config/opencode/opencode.jsonc`. For example:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["/absolute/path/to/opencode-plugins/pull-requests"]
}
```

Use one installation at a time. If you installed by copying `gui/` to Desktop’s `plugins/pull-requests` folder, remove that copy before switching to the package.

Enable **Pull Requests** in **Settings → Extensions → Plugins** on the local server. With top tabs, use **Open Pull Requests** from the command palette.

Choose another thread to switch directly to it. To return to the current conversation, click **Back to chat** or click **Pull Requests** again. Unsent comments and reviews stay in memory when you switch threads.

If you also use [Thread Tools](../thread-tools/), its floating card hides while the inbox is open. Returning to chat restores that chat’s visibility preference. Click [Skills](../skills/) to switch directly to the skill library. Update the plugins together to get this behavior.

## Filter the inbox

On a work machine, click the filter icon beside search, choose **Filter by organization…**, enter the GitHub organization name (for example, `octo-org`) and click **Apply**. GitHub searches only repositories owned by that organization for **Mine**, **Review requests** and the sidebar count. Click the `org:octo-org` tag to change it or the **×** beside it to see all repositories again.

Desktop saves the organization on this device across windows and restarts. It also remembers a separate status filter for each queue, such as **Drafts** for Mine and **Failing checks** for Review requests. Status filters and temporary searches narrow the visible list without changing the counts. Clearing them keeps the organization in place.

## Review a pull request

- Search the active queue by title, `owner/repo`, `#number`, branch, author or label. Combine words to narrow results.
- **Overview** shows the description, discussion, review threads, labels and merge status. Use **…** to copy metadata, change labels, toggle draft status or close the PR.
- **Files** shows a unified diff. Browse all files or choose one. Click a line to comment; Shift-click the first line and click another line on the same side of the same hunk to select a range. Inline comments post individually. Use **Reply** on an existing thread to continue it.
- **Checks** groups results by status. Expand a check to inspect job steps. For failed GitHub Actions jobs with a job URL, you can load the tail of the failed step logs.
- **Review** lets you comment, approve or request changes. On your own PRs GitHub allows comment reviews. **Merge** shows the repository’s allowed merge methods. GitHub enforces permissions and branch protection.

Each write requires a separate confirmation or submission. The plugin rechecks the active account, PR identity, state, target branch and head commit first. A merge also sends GitHub the reviewed commit SHA. If a request times out, refresh to check the result before trying again.

## Keyboard

Click the keyboard icon for a list of actions. Press `Esc`, click outside the menu, or click the icon again to dismiss it. Outside a text field:

| Keys | Action |
| --- | --- |
| `J` / `K`, `↓` / `↑`, `Home` / `End` | Select a pull request |
| `Alt` + `←` / `→` | Switch queues |
| `/`, `R` | Search, refresh |
| `D`, `[` / `]` | Open files, previous / next file |
| `A`, `O`, `Y` | Checks, open on GitHub, copy URL |
| `C`, `Shift` + `R` | Comment, review |
| `L`, `S`, `M`, `X` | Labels, draft/ready, merge, close PR |
| `Esc` | Cancel, clear search, go back or close |

## Permissions and limits

OpenCode Desktop 2.6.3 gives plugins no dedicated page in the main window. The inbox uses a non-modal overlay sized to the chat area. The current thread stays selected underneath. The sidebar button measures the available space when clicked. Collapsing the sidebar or reaching a panel size limit can return you to chat. If you change the layout and the edges no longer line up, reopen the inbox from the sidebar.

The only requested capability is `process`. The plugin runs `gh` locally with argument arrays and sends request bodies as JSON on stdin. It uses the current **github.com** account, stores no credentials and keeps PR data in window memory. Desktop loads profile pictures from `avatars.githubusercontent.com` without credentials and falls back to initials when an image is unavailable. The plugin never switches branches or modifies a checkout. The badge refreshes about every 2½ minutes while the window is visible. Opening the inbox fetches both queues; use Refresh to update a diff or check run.

GitHub search returns up to 1,000 results per queue. The overview loads the latest 40 comments, 40 reviews and 50 review threads, with the first 20 messages per thread. The files API returns up to 3,000 files and can omit patches for binary or large files. Use **Open on GitHub** for omitted details. Job details show up to 100 steps and the last 16,000 characters of failed-step logs.

## Development

No build or runtime dependencies beyond OpenCode Desktop and `gh`. From this folder:

```sh
npm test
node test/live.ts
node test/render.ts 1440x900 --sessions pr-open
node test/render.ts 1512x900 --with-tools pr-open
node test/render.ts 1200x760 pr-open pr-tab-files
node test/render.ts 1450x850 sidebar:80 pr-open sidebar:-55
node test/render.ts 1280x760 pr-open sec-tab-ses_fx0003aaaaaaaaaaaaaaaaaa --closed
```

`live.ts` only makes queries using the signed-in account and prints counts. `render.ts` uses simulated data and a disposable profile. It prints the output path for the screenshot and element tree. Set `OPENCODE_DESKTOP` to the Desktop executable outside the default macOS installation, or `THEME=light` for light mode.
