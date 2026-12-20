# Skill Picker

Type `$` in OpenCode Desktop to search the current project’s skills. For example, type `$rev`, pick `code-review`, and press **Enter**. The composer inserts a native `@code-review` skill mention and leaves the prompt ready to edit.

- Type at the start of a prompt or after whitespace. Search matches skill IDs, display names and descriptions.
- Use **↑** and **↓** to move through results, **Enter** or a click to choose, and **Esc** to cancel. Backspacing over the initial `$` also cancels.
- Prices such as `$12.50`, shell expressions such as `$(pwd)` and `${name}`, and uppercase variables such as `$HOME` pass through as text. When there are no matches, **Enter** inserts the query as text.
- Use **Insert skill** in the command palette to open the picker directly. On Desktop 2.6.3 the plugin checks the end of the draft for whitespace because that release does not expose the caret position. Use the palette when editing in the middle of a prompt.

The picker leaves `/` commands and `@` suggestions unchanged. If a command and a skill share a name, both remain available.

## Install locally

Add this package’s absolute directory to the `plugins` array in `~/.config/opencode/opencode.jsonc`, keeping your existing entries. Alternatively, copy `gui/` as `skill-picker/` in the Desktop plugins directory. Use one installation method.

In Desktop select the local server, then approve **Skill Picker** under **Settings → Extensions → Plugins**. Tested on Desktop 2.6.3, GUI contract 1.21.

The plugin requests no privileged capabilities. It reads the active server’s `/api/skill` endpoint, caches the list of IDs, names and descriptions in memory, and refreshes it when the server reports a skill change. Queries are filtered locally. It never submits prompts.

## Tests

From this directory, run `npm test` for search and catalog tests and `npm run test:desktop` for interactive checks in isolated Desktop scenes. The latter uses the macOS application by default; set `OPENCODE_DESKTOP` to the executable on other installations.
