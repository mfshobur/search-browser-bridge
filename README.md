# search-browser-bridge

Control `Search.app` (WebKit) from LLM harnesses (`agy`, Claude Code, etc.) in the background via a Manifest V3 extension and a local WebSocket bridge.

## Installation

1. Run the installer:

   ```bash
   chmod +x install.sh && ./install.sh
   ```

2. Load the extension in `Search.app`:
   - Enable Developer features in `Search.app` settings.
   - Load `~/.claude/skills/search-browser/extension` as an unpacked extension.

3. Verify the connection:

   ```bash
   node ~/.claude/skills/search-browser/scripts/search-ctl.mjs status
   ```

   Expected output: `{"bridge":"http://127.0.0.1:9224","connected":true}`
