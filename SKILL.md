---
name: search-browser
description: Open URLs, inspect open windows/tabs/spaces/profiles, switch profiles, and take screenshots in the Search browser (/Applications/Search.app) on macOS.
---

# Search Browser (`Search.app`)

Controls `/Applications/Search.app` (`com.officecommun.search`) via its AppleScript/JXA dictionary (`Search.sdef`), `open -a Search`, and `screencapture`.

The CLI lives at `~/.claude/skills/search-browser/scripts/search-ctl.mjs`. Run it with:

```bash
node ~/.claude/skills/search-browser/scripts/search-ctl.mjs <command>
```

## Commands

- `status`: Prints bridge status (`{"bridge":"http://127.0.0.1:9224","connected":true|false}`).
- `tabs` / `list`: Lists open windows/tabs (`id`, `windowId`, `active`, `title`, `url` via bridge; falls back to JXA when disconnected).
- `profiles`: Lists all profiles (`id`, `name`) and the `currentProfile`.
- `profile <name-or-id>`: Switches the front window's `currentProfile`.
- `open <url> [--new]`: Opens `<url>` in `Search.app` in the background via bridge (or activates `Search.app` when disconnected or `--front`).
- `nav <url> [tabId]`: Navigates a tab in the background via bridge (or front tab via `Cmd+L` when disconnected or `--front`).
- `eval <js> [tabId]`: Evaluates JavaScript in a tab silently via bridge.
- `type <text> [--enter] [--tab <tabId>] [--front]`: Types into the active editable element silently via bridge (or foreground `System Events` with `--front` or when disconnected).
- `key <name> [tabId] [--front]`: Sends a key (`return`, `tab`, `space`, `escape`, `up`, `down`, `left`, `right`, or a character) silently via bridge.
- `click <selector|x y> [tabId] [--front]`: Clicks a DOM element by CSS selector or viewport `(x, y)` silently via bridge (or screen `(x, y)` via `CGEvent` with `--front` or when disconnected).
- `shot [file] [--front]`: Captures the `Search.app` window silently in the background via `screencapture -l <windowId>` (use `--front` to activate `Search.app` first).

## Capabilities and Limits

`Search.app` is WebKit-based and its `Search.sdef` dictionary is read-only for tabs and windows (aside from setting `current profile`). Without the local WebSocket extension bridge connected, `type`, `key`, and `click` fall back to foreground UI automation (`System Events` / `CGEvent`). When the bridge is running (`search-ctl.mjs status`), DOM commands and `shot` operate in the background without activating `Search.app`.
