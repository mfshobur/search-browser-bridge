#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")" && pwd)"
NODE_BIN="$(command -v node)"
SKILL_DIR="$HOME/.claude/skills/search-browser"
AGY_SKILL_DIR="$HOME/.gemini/config/plugins/migrated-settings/skills/search-browser"
PLIST="$HOME/Library/LaunchAgents/com.search.bridge.plist"

mkdir -p "$SKILL_DIR/scripts" "$SKILL_DIR/extension" "$AGY_SKILL_DIR" "$HOME/Library/LaunchAgents"

cp "$REPO_DIR/scripts/search-bridge.mjs" "$SKILL_DIR/scripts/"
cp "$REPO_DIR/scripts/search-ctl.mjs" "$SKILL_DIR/scripts/"
cp "$REPO_DIR/extension/manifest.json" "$SKILL_DIR/extension/"
cp "$REPO_DIR/extension/background.js" "$SKILL_DIR/extension/"
cp "$REPO_DIR/SKILL.md" "$AGY_SKILL_DIR/SKILL.md"

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.search.bridge</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE_BIN</string>
    <string>$SKILL_DIR/scripts/search-bridge.mjs</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>/tmp/search-bridge.log</string>
  <key>StandardErrorPath</key>
  <string>/tmp/search-bridge.log</string>
</dict>
</plist>
EOF

launchctl unload "$PLIST" 2>/dev/null || true
launchctl load -w "$PLIST"

echo "Installed search-browser-bridge."
echo "Next: load $SKILL_DIR/extension as an unpacked extension in Search.app."
