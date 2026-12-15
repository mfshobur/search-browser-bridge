#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BRIDGE_URL = process.env.SEARCH_BRIDGE_URL || 'http://127.0.0.1:9224';

async function callBridge(cmd, args = {}) {
  const res = await fetch(`${BRIDGE_URL}/cmd`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cmd, args }),
  });
  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || `Bridge error (${res.status})`);
  }
  return data.result;
}

async function isBridgeConnected() {
  try {
    const res = await fetch(`${BRIDGE_URL}/status`);
    const data = await res.json();
    return Boolean(data.ok && data.connected);
  } catch {
    return false;
  }
}

function runJxa(script) {
  return execFileSync('osascript', ['-l', 'JavaScript', '-e', script], {
    encoding: 'utf8',
  }).trim();
}

function cmdTabs() {
  const out = runJxa(`
    const app = Application("Search");
    if (!app.running()) {
      JSON.stringify({ running: false, windows: [] });
    } else {
      const wins = app.windows().map(w => {
        let curUrl = null;
        try { const ct = w.currentTab(); if (ct) curUrl = ct.url(); } catch {}
        const tabs = w.tabs().map((t, i) => ({
          index: i + 1,
          name: t.name(),
          url: t.url(),
          active: curUrl !== null && t.url() === curUrl
        }));
        return {
          id: w.id(),
          space: w.space(),
          profile: w.profile(),
          tabs
        };
      });
      JSON.stringify({ running: true, windows: wins }, null, 2);
    }
  `);
  console.log(out);
}

function cmdProfiles() {
  const out = runJxa(`
    const app = Application("Search");
    if (!app.running()) {
      JSON.stringify({ running: false, profiles: [] });
    } else {
      let current = null;
      try { const cp = app.currentProfile(); if (cp) current = { id: cp.id(), name: cp.name() }; } catch {}
      const profiles = app.profiles().map(p => ({ id: p.id(), name: p.name() }));
      JSON.stringify({ running: true, currentProfile: current, profiles }, null, 2);
    }
  `);
  console.log(out);
}

function cmdSetProfile(nameOrId) {
  if (!nameOrId) {
    console.error('Usage: search-ctl profile <name-or-id>');
    process.exit(1);
  }
  const escaped = JSON.stringify(nameOrId);
  const out = runJxa(`
    const app = Application("Search");
    app.currentProfile = ${escaped};
    const cp = app.currentProfile();
    JSON.stringify({ id: cp.id(), name: cp.name() });
  `);
  console.log(out);
}

function cmdOpen(url) {
  if (!url) {
    console.error('Usage: search-ctl open <url>');
    process.exit(1);
  }
  execFileSync('open', ['-a', 'Search', url], { stdio: 'inherit' });
  console.log(`Opened in Search: ${url}`);
}

function cmdShot(outFile) {
  const target = outFile || join(tmpdir(), `search-shot-${Date.now()}.png`);
  execFileSync('osascript', ['-e', 'tell application "Search" to activate']);
  execFileSync('screencapture', ['-x', target]);
  console.log(target);
}

function cmdNav(url) {
  if (!url) {
    console.error('Usage: search-ctl nav <url>');
    process.exit(1);
  }
  const escaped = JSON.stringify(url);
  execFileSync('osascript', [
    '-e', 'tell application "Search" to activate',
    '-e', 'delay 0.15',
    '-e', 'tell application "System Events" to keystroke "l" using command down',
    '-e', 'delay 0.1',
    '-e', `tell application "System Events" to keystroke ${escaped}`,
    '-e', 'delay 0.05',
    '-e', 'tell application "System Events" to key code 36',
  ]);
  console.log(`Navigated current tab to: ${url}`);
}

function cmdType(text, pressEnter = false) {
  if (!text) {
    console.error('Usage: search-ctl type <text> [--enter]');
    process.exit(1);
  }
  const escaped = JSON.stringify(text);
  const args = [
    '-e', 'tell application "Search" to activate',
    '-e', 'delay 0.15',
    '-e', `tell application "System Events" to keystroke ${escaped}`,
  ];
  if (pressEnter) {
    args.push('-e', 'delay 0.05', '-e', 'tell application "System Events" to key code 36');
  }
  execFileSync('osascript', args);
  console.log(`Typed${pressEnter ? ' + Enter' : ''}: ${text}`);
}

function cmdKey(keyName) {
  const keyCodes = {
    return: 36,
    enter: 36,
    tab: 48,
    space: 49,
    delete: 51,
    escape: 53,
    esc: 53,
    left: 123,
    right: 124,
    down: 125,
    up: 126,
  };
  if (!keyName) {
    console.error('Usage: search-ctl key <return|tab|space|escape|up|down|left|right|char>');
    process.exit(1);
  }
  const lower = keyName.toLowerCase();
  const action = keyCodes[lower] !== undefined
    ? `tell application "System Events" to key code ${keyCodes[lower]}`
    : `tell application "System Events" to keystroke ${JSON.stringify(keyName)}`;
  execFileSync('osascript', [
    '-e', 'tell application "Search" to activate',
    '-e', 'delay 0.1',
    '-e', action,
  ]);
  console.log(`Sent key: ${keyName}`);
}

function cmdClick(x, y) {
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    console.error('Usage: search-ctl click <x> <y>');
    process.exit(1);
  }
  execFileSync('osascript', [
    '-e', 'tell application "Search" to activate',
    '-e', 'delay 0.1',
  ]);
  execFileSync('swift', [
    '-e',
    `import CoreGraphics; let p = CGPoint(x: ${nx}, y: ${ny}); CGEvent(mouseEventSource: nil, mouseType: .leftMouseDown, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap); CGEvent(mouseEventSource: nil, mouseType: .leftMouseUp, mouseCursorPosition: p, mouseButton: .left)?.post(tap: .cghidEventTap)`,
  ]);
  console.log(`Clicked at: ${nx}, ${ny}`);
}

const [, , cmd, ...args] = process.argv;

(async () => {
  const connected = await isBridgeConnected();

  switch (cmd) {
    case 'status':
      console.log(JSON.stringify({ bridge: BRIDGE_URL, connected }));
      break;
    case 'list':
    case 'tabs':
      if (connected) {
        console.log(JSON.stringify(await callBridge('list'), null, 2));
      } else {
        cmdTabs();
      }
      break;
    case 'profiles':
      cmdProfiles();
      break;
    case 'profile':
      cmdSetProfile(args[0]);
      break;
    case 'open':
      if (connected) {
        console.log(JSON.stringify(await callBridge('open', { url: args[0], forceNew: args.includes('--new') })));
      } else {
        cmdOpen(args[0]);
      }
      break;
    case 'nav':
      if (connected) {
        const tabId = args[1] && !args[1].startsWith('--') ? args[1] : undefined;
        console.log(JSON.stringify(await callBridge('nav', { url: args[0], tabId })));
      } else {
        cmdNav(args[0]);
      }
      break;
    case 'eval': {
      const tabId = args[1] ? args[1] : undefined;
      console.log(JSON.stringify(await callBridge('eval', { code: args[0], tabId }), null, 2));
      break;
    }
    case 'type':
      cmdType(args[0], args.includes('--enter'));
      break;
    case 'key':
      cmdKey(args[0]);
      break;
    case 'click':
      cmdClick(args[0], args[1]);
      break;
    case 'shot':
      cmdShot(args[0]);
      break;
    default:
      console.error('Commands: status | tabs | list | profiles | profile <name-or-id> | open <url> [--new] | nav <url> [tabId] | eval <js> [tabId] | type <text> [--enter] | key <name> | click <x> <y> | shot [file]');
      process.exit(1);
  }
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
