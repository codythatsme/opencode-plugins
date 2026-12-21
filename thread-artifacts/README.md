# Thread Artifacts

Open **Artifacts** above the composer to browse documents from a local OpenCode Desktop chat. The number shows how many distinct document paths the thread contains.

![The dropdown in dark mode and the file actions in light mode, using sample data](preview.png)

## Install

Run this once per device with the OpenCode v2 CLI:

```sh
opencode plugin add 'github:codythatsme/opencode-plugins#main::path:thread-artifacts'
```

On macOS you can use the CLI bundled with Desktop:

```sh
"/Applications/OpenCode.app/Contents/Resources/opencode-cli" plugin add 'github:codythatsme/opencode-plugins#main::path:thread-artifacts'
```

Select the local server and approve **Thread Artifacts** in **Settings → Extensions → Plugins**. No other plugins or experimental media settings are required.

## Use

- **Click** a workspace document to open it in the operating system's default application.
- **Right-click** or use **…** to copy its absolute path, reveal it in the file manager, open it in OpenCode, or jump to the latest message that referenced it.
- **External** marks files outside the active workspace. Clicking one reveals it in the file manager. You can still copy the path and jump to the message. Desktop restricts default-app opening to workspace files.
- Open the dropdown to see the file list immediately. It checks for changes in the background when the list needs updating. To rescan the entire thread, run **Refresh thread artifacts** from the command palette.

## What appears

Thread Artifacts looks for HTML, Markdown, plain text, Mermaid, CSV/TSV, PDF, Office, iWork, OpenDocument and other document formats. The [extension list](gui/documents.ts) is case-insensitive. For images, video and audio, use Desktop's separate Media panel.

Opening a local thread loads its saved history, including messages from before installation. The dropdown appears when there are matches. New results appear as the assistant finishes steps. Each path appears once, most recent first, with the current file on disk.

The plugin reads successful write, edit and patch records, local browser previews, file results, and paths in assistant replies. It also checks document paths from Git snapshots of successful shell steps. A linked document may predate the chat. Files created by a script without a recorded path, snapshot or reply link can be missed. User attachments alone, read-only tool calls, web URLs and code blocks are excluded.

The plugin uses OpenCode's local services. It requests no privileged capabilities, keeps its list in memory and checks metadata only for paths inside the workspace. It does not copy documents, traverse the project tree or send history to an external service. A deleted workspace file disappears on refresh. External paths cannot be checked for existence.

## Update or remove

```sh
opencode plugin update 'github:codythatsme/opencode-plugins#main::path:thread-artifacts'
opencode plugin remove 'github:codythatsme/opencode-plugins#main::path:thread-artifacts'
```

## Development

Desktop loads `gui/` directly through the [GUI plugin API](https://opencode.ai/docs/build/plugins/gui/), contract 1.21. To develop locally, put the absolute path of `thread-artifacts/` in the global `plugins` array in place of the GitHub entry.

Run `npm ci` at the repository root with Node 22.20+, then `npm test` in this directory. The following commands exercise the dropdown with sample data in Desktop's isolated offline session scene (tested on macOS, Desktop 2.6.5). Each prints the paths for the snapshots and element trees.

```sh
node test/render.ts 1080x720
THEME=light node test/render.ts 1080x720 ta-more-1
node test/render.ts 1080x720 right:ta-open-1 popup-item-copy
```
