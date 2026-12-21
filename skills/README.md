# Skills

Click **Skills** below your threads to manage local agent skills in the chat area. With top tabs, run **Open Skills** from the command palette. Use **Back to chat**, click **Skills** again, or select a thread to return.

![Installed skills, locations, invocation and instructions in a sample Desktop profile](preview.png)

## Setup

Use OpenCode Desktop v2 with GUI contract 1.21 or later on macOS or Linux. Install Node.js 22.20 or later, npm and Git. With the v2 CLI:

```sh
opencode plugin add 'github:codythatsme/opencode-plugins#main::path:skills'
```

For a local checkout, add the absolute path to this package to the `plugins` array in `~/.config/opencode/opencode.jsonc`, or copy `gui/` to Desktop's `plugins/skills/` directory. Use one installation method at a time. Enable **Skills** in **Settings → Extensions → Plugins**. Desktop may ask for approval again after plugin files change.

The plugin requests `process` to run a local Node.js worker. On first use it runs `npm ci --ignore-scripts` in private plugin storage with the bundled dependency lock, including [skills](https://github.com/vercel-labs/skills) 1.11.0. It leaves your global CLI and project dependencies alone. An internet connection is required for setup, search, previews, installs and update checks. After setup, browsing installed skills and editing files work offline.

## Manage your library

- **Installed** scans user-level skill locations from the CLI’s agent registry and the current local chat's project. It includes older paths such as `~/.pi/agent/skills`, `~/.codex/skills` and `.opencode/skills`. Select a location to reveal it, or use the copy icon to copy its path. Filter by location, invocation, untracked skills or different versions.
- **Not in OpenCode** flags versions missing from the local server’s skill list for the active project. Use the filter beside search to see them together. The **OpenCode** badge under **Locations** marks the file OpenCode uses, including custom sources. If another version wins, the details show its path. Manual skills can still be registered, and agent permissions can limit access. The visibility check is unavailable offline or on a remote server.
- **Discover** accepts a search phrase, `owner/repo@skill` or a skills.sh skill URL. Previewing runs an isolated CLI install to inspect the instructions. An install following a preview checks the downloaded files against what you saw. Review the source and any scripts before installing.
- **New skill** generates `SKILL.md` from an ID, description and Markdown instructions. **Edit** opens the complete file including frontmatter. **Model invocation** changes `disable-model-invocation` and keeps an existing `metadata.opencode/autoinvoke` in sync. Manual skills remain explicitly loadable in OpenCode. Other agents may interpret the setting differently.
- **Updates** lists available updates and skills that disappeared upstream. Opening the page checks tracked sources if the last check is over 15 minutes old. Refresh rescans and requests a fresh check. Select **Update…** for one skill or **Update all…** to review a batch and deselect individual skills. Review global and project updates separately. Updates preserve invocation settings and replace the rest of the selected folders, including local edits. Upstream removals never delete local files.
- **Remove…** beside a location asks you to confirm that exact path and backs it up before removal. **Uninstall…** lets you select several locations in a scope. Removing a symlink leaves the original intact. Remove links before or together with their target.

`/` or `Cmd/Ctrl+F` focuses search. Use the arrow keys to select a skill, `Cmd/Ctrl+R` to refresh, and `Esc` to leave a form, clear the search or return to chat.

### Keep a single copy

New skills and installs default to `~/.agents/skills`. Choose **Project** for `./.agents/skills`. Select additional agent folders to link them to the shared folder. Clear the link option for independent copies. Selecting only agent-specific folders writes a copy to each.

To move a skill from Pi to the shared folder, choose **Copy to… → Universal**. Check that `~/.agents/skills` has the **OpenCode** badge, then choose **Remove…** beside `~/.pi/agent/skills` and confirm the Pi path. Leave any links needed by agents that don't read the shared folder.

The library groups matching IDs by file contents, including scripts and references. It ignores `.DS_Store` and `.git`. Different versions appear separately. Edits affect the listed identical copies, including copies in both scopes; the confirmation lists the real files when several files or a linked dotfile are involved. Folder links pointing outside the library are read-only, but uninstalling the link is possible.

### Updates and backups

The plugin reads `~/.agents/.skill-lock.json` (or `$XDG_STATE_HOME/skills/.skill-lock.json`) and the active project's `skills-lock.json`. Automatic checks support public GitHub and HTTPS well-known sources recorded by the CLI. Untracked skills remain local. If versions differ, the shared copy takes priority for matching a lock entry. When no copy can be identified unambiguously, the plugin skips that update.

CLI changes run in a temporary home and project with telemetry off and the CLI's normal audit checks. The worker checks the selected files again before applying results to the reviewed locations. It preserves other lock entries. **Backups** appears after the first replacement or removal. Each dated folder contains the previous files and a `manifest.json` mapping them to their original paths. To restore files, copy them back to the paths in the manifest. If restoring tracking, merge the relevant entry from the saved lock into the current one. Backups stay local until you remove them.

### Scope and limits

The library covers standard local install folders on this computer and the active local project, including nested skills up to six levels deep and root-level Markdown skills. It skips hidden folders and `node_modules`. It does not crawl unrelated repositories, enumerate remote servers, or manage built-in, MCP or custom HTTP catalog skills. An agent's sync service may restore changes it manages. Backups use filesystem renames; files on a different volume from plugin storage may require manual management.

Desktop 2.6.3 uses a non-modal overlay sized to the chat area. If you collapse the sidebar or hit a panel limit, reopen Skills from the footer. Update [Pull Requests](../pull-requests/) and [Thread Tools](../thread-tools/) together with Skills for direct switching and automatic hiding of the floating card.

## Development

```sh
npm test
node test/catalog.ts
node test/live.ts
PEERS=1 node test/render.ts 1440x900 sk-open
REAL=1 node test/render.ts 1260x800 sk-open sk-invocation
```

`npm test` uses disposable homes and runs Desktop interaction tests if the executable is available. Set `OPENCODE_DESKTOP` outside the default macOS installation. `catalog.ts` exercises the live CLI in a disposable home. `live.ts` lists and checks your actual local library without changing it. The renderer uses sample data and an isolated Desktop profile. `REAL=1` uses the worker with a temporary local skill.
