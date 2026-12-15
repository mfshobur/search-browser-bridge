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

- `tabs` / `list`: Lists all non-private windows (`id`, `space`, `profile`) and their open tabs (`index`, `name`, `url`, `active`).
- `profiles`: Lists all profiles (`id`, `name`) and the `currentProfile`.
- `profile <name-or-id>`: Switches the front window's `currentProfile`.
- `open <url>`: Opens `<url>` in `Search.app` as a new tab (`open -a Search <url>`).
- `nav <url>`: Navigates the currently active tab to `<url>` via `Cmd+L`.
- `type <text> [--enter]`: Types `<text>` into the focused element in `Search.app` (optionally pressing Return).
- `key <name>`: Sends a key (`return`, `tab`, `space`, `escape`, `up`, `down`, `left`, `right`, or a character) to `Search.app`.
- `click <x> <y>`: Clicks at screen coordinates `(x, y)` in `Search.app` via `System Events`.
- `shot [file]`: Activates `Search.app` and captures a screenshot to `[file]` (or a temporary PNG path).

## Capabilities and Limits

`Search.app` is WebKit-based and its `Search.sdef` dictionary is read-only for tabs and windows (aside from setting `current profile`). Unlike Chromium browsers with CDP:
- It does **not** expose a `--remote-debugging-port` or CDP endpoint.
- It does **not** support `do JavaScript`, DOM inspection, or programmatic tab-closing via AppleScript.
