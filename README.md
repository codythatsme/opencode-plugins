# OpenCode plugins

Install each plugin directly from its folder in this repository. Each has its own package, permissions, and setup instructions.

[Pull Requests](#pull-requests) · [Skills](#skills) · [Thread Artifacts](#thread-artifacts) · [Thread Tools](#thread-tools)

## [Pull Requests](pull-requests/)

Select **Pull Requests** in the sidebar footer below your threads to see open PRs and review requests in the chat area. Read diffs, investigate checks, post reviews, manage labels and merge across repositories using your existing GitHub CLI login.

![Pull Requests in OpenCode Desktop with sample data](pull-requests/preview.png)

### Install Pull Requests

```sh
opencode plugin add 'github:codythatsme/opencode-plugins#main::path:pull-requests'
```

Enable **Pull Requests** in Desktop under **Settings → Extensions → Plugins**. If you use top tabs, run **Open Pull Requests** from the command palette.

[Local setup, keyboard shortcuts and permissions](pull-requests/README.md)

## [Skills](skills/)

Open **Skills** in the sidebar footer to see your installed agent skills, their locations and available updates. Search skills.sh, preview instructions, install to `~/.agents/skills` or other agent folders, edit skills and control model invocation.

![Skills in OpenCode Desktop with sample data](skills/preview.png)

### Install Skills

```sh
opencode plugin add 'github:codythatsme/opencode-plugins#main::path:skills'
```

Enable **Skills** in **Settings → Extensions → Plugins**. Requires macOS or Linux, Node.js 22.20+, npm and Git.

[Setup, supported locations, backups and permissions](skills/README.md)

## [Thread Artifacts](thread-artifacts/)

Browse HTML, Markdown, PDFs and other documents from a local chat in the **Artifacts** dropdown above the composer. Click a file to open it in your default app. Right-click for **Copy path**, **Reveal in Finder**, **Open in OpenCode** and **Jump to message**.

![Thread Artifacts dropdown and file actions in OpenCode Desktop with sample data](thread-artifacts/preview.png)

### Install Thread Artifacts

```sh
opencode plugin add 'github:codythatsme/opencode-plugins#main::path:thread-artifacts'
```

Use the OpenCode **v2** CLI, then enable **Thread Artifacts** in Desktop under **Settings → Extensions → Plugins**. The dropdown appears in chats with matching files.

[macOS install, supported formats and file access](thread-artifacts/README.md)

## [Thread Tools](thread-tools/)

Open your editor, run project scripts, commit selected files, and check GitHub pull requests from a floating card in a local OpenCode Desktop chat. In smaller windows, open it from the chat header.

![Thread Tools in a wide OpenCode Desktop chat with sample data](thread-tools/preview.png)

[Compact preview](thread-tools/compact.png) · [Features and permissions](thread-tools/README.md)

### Install

With the OpenCode **v2** CLI, run this on each device:

```sh
opencode plugin add 'github:codythatsme/opencode-plugins#main::path:thread-tools'
```

On macOS, if `opencode` is missing or still on v1, use the CLI bundled with Desktop:

```sh
"/Applications/OpenCode.app/Contents/Resources/opencode-cli" plugin add 'github:codythatsme/opencode-plugins#main::path:thread-tools'
```

In Desktop, select the local server and approve **Thread Tools** under **Settings → Extensions → Plugins**. The card appears in local chats. Git features need Git; GitHub features also need an authenticated [GitHub CLI](https://cli.github.com/).

<details>
<summary>Install using a shared OpenCode v2 configuration</summary>

Add the same string to the `plugins` array in your global `~/.config/opencode/opencode.jsonc`. Keep any existing entries.

```json
{
  "plugins": ["github:codythatsme/opencode-plugins#main::path:thread-tools"]
}
```

The CLI command and the configuration entry are two ways to set up the same installation. If you previously copied the plugin into Desktop's data folder, move that copy out of `plugins/` before switching to GitHub.

</details>

### Updates and removal

`#main` follows the branch. OpenCode v2 checks for updates on startup and every 24 hours. Desktop may ask you to approve changed plugin files. Scripts, shortcuts, and chat preferences stay on each device.

```sh
opencode plugin update 'github:codythatsme/opencode-plugins#main::path:thread-tools'
opencode plugin remove 'github:codythatsme/opencode-plugins#main::path:thread-tools'
```

To pin a revision, replace `main` with a full commit hash when installing. See [OpenCode’s plugin documentation](https://opencode.ai/docs/plugins/) for details.

## Development

All five plugins, including [Skill Picker](skill-picker/), use TypeScript and ES modules. Desktop loads `gui/init.ts` directly through each `gui/plugin.toml`. There is no build step.

With Node.js 22.20+ and Git, run these commands from the repository root:

```sh
npm ci
npm run typecheck
npm test
npm run test:desktop
```

`typecheck` checks the GUI code against OpenCode’s Desktop types, then checks the Node tests and the embedded Skills worker. `npm test` runs all five suites, including Pull Requests and Skills interaction tests when Desktop is available. `test:desktop` runs Skill Picker’s keyboard and mouse checks. Set `OPENCODE_DESKTOP` to the Desktop executable if it’s outside the default macOS location.
