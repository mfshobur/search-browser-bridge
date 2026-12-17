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

function findSearchWindowId(preferredTitle = '') {
  const swift = `
import CoreGraphics
import Foundation
let list = CGWindowListCopyWindowInfo(.optionAll, kCGNullWindowID) as? [[String: Any]] ?? []
var wins: [[String: Any]] = []
for w in list {
  guard (w[kCGWindowOwnerName as String] as? String) == "Search",
        (w[kCGWindowLayer as String] as? Int) == 0,
        let wid = w[kCGWindowNumber as String] as? Int else { continue }
  let bounds = w[kCGWindowBounds as String] as? [String: Any] ?? [:]
  let width = (bounds["Width"] as? Double) ?? 0
  let height = (bounds["Height"] as? Double) ?? 0
  if width < 100 || height < 100 { continue }
  let name = (w[kCGWindowName as String] as? String) ?? ""
  wins.append(["id": wid, "name": name, "area": width * height])
}
if let data = try? JSONSerialization.data(withJSONObject: wins),
   let s = String(data: data, encoding: .utf8) {
  print(s)
} else {
  print("[]")
}`;
  try {
    const raw = execFileSync('swift', ['-e', swift], { encoding: 'utf8' }).trim();
    const wins = JSON.parse(raw);
    if (!Array.isArray(wins) || wins.length === 0) return null;
    if (preferredTitle) {
      const exact = wins.find((w) => w.name === preferredTitle);
      if (exact) return exact.id;
      const partial = wins.find((w) => w.name && (preferredTitle.includes(w.name) || w.name.includes(preferredTitle)));
      if (partial) return partial.id;
    }
    const named = wins.filter((w) => w.name && w.name.trim().length > 0);
    const pool = named.length > 0 ? named : wins;
    pool.sort((a, b) => (b.area || 0) - (a.area || 0));
    return pool[0]?.id ?? null;
  } catch {
    return null;
  }
}

async function cmdShot(outFile, front = false, connected = false) {
  const target = outFile || join(tmpdir(), `search-shot-${Date.now()}.png`);
  if (!front) {
    let preferredTitle = '';
    if (connected) {
      try {
        const tabs = await callBridge('list');
        const active = Array.isArray(tabs) ? tabs.find((t) => t.active) : null;
        if (active?.title) preferredTitle = active.title;
      } catch {}
    }
    const wid = findSearchWindowId(preferredTitle);
    if (wid) {
      execFileSync('screencapture', ['-x', '-o', '-l', String(wid), target]);
      console.log(target);
      return;
    }
  }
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

function parseTabAndFlags(rawArgs) {
  const flags = new Set();
  const positional = [];
  let tabId;
  for (let i = 0; i < rawArgs.length; i++) {
    const a = rawArgs[i];
    if (a === '--tab' && i + 1 < rawArgs.length) {
      tabId = rawArgs[++i];
    } else if (a.startsWith('--')) {
      flags.add(a);
    } else {
      positional.push(a);
    }
  }
  return { flags, positional, tabId };
}

async function bridgeType(text, pressEnter = false, tabId) {
  const code = `(() => {
    const isEditable = (el) => el && (
      el.tagName === 'TEXTAREA' ||
      (el.tagName === 'INPUT' && !['hidden','button','submit','checkbox','radio'].includes(el.type)) ||
      el.isContentEditable
    );
    let el = isEditable(document.activeElement) ? document.activeElement : null;
    if (!el) {
      el = Array.from(document.querySelectorAll('textarea, input:not([type=hidden]), [contenteditable="true"]'))
        .find((c) => c.offsetParent !== null);
    }
    if (!el) return { ok: false, error: 'No editable input found' };
    el.focus();
    const text = ${JSON.stringify(text)};
    if (el.isContentEditable) {
      el.textContent = (el.textContent || '') + text;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
    } else {
      const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      const next = (el.value || '') + text;
      if (setter) setter.call(el, next);
      else el.value = next;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (${JSON.stringify(pressEnter)}) {
      for (const type of ['keydown', 'keypress', 'keyup']) {
        el.dispatchEvent(new KeyboardEvent(type, { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      }
    }
    return { ok: true, tag: el.tagName, valueLen: (el.value ?? el.textContent ?? '').length };
  })()`;
  const res = await callBridge('eval', { code, tabId });
  console.log(JSON.stringify(res));
}

async function bridgeKey(keyName, tabId) {
  const map = {
    return: { key: 'Enter', code: 'Enter', keyCode: 13 },
    enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
    tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
    space: { key: ' ', code: 'Space', keyCode: 32 },
    delete: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
    escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
    esc: { key: 'Escape', code: 'Escape', keyCode: 27 },
    left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
    up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
    right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
    down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  };
  const info = map[keyName.toLowerCase()] || { key: keyName, code: keyName, keyCode: keyName.charCodeAt(0) || 0 };
  const code = `(() => {
    const el = document.activeElement || document.body;
    const init = { key: ${JSON.stringify(info.key)}, code: ${JSON.stringify(info.code)}, keyCode: ${info.keyCode}, which: ${info.keyCode}, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent('keydown', init));
    el.dispatchEvent(new KeyboardEvent('keypress', init));
    el.dispatchEvent(new KeyboardEvent('keyup', init));
    return { ok: true, target: el.tagName, key: init.key };
  })()`;
  const res = await callBridge('eval', { code, tabId });
  console.log(JSON.stringify(res));
}

async function bridgeClick(target, yOpt, tabId) {
  const nx = Number(target);
  const ny = Number(yOpt);
  const byCoords = yOpt !== undefined && Number.isFinite(nx) && Number.isFinite(ny);
  const code = byCoords
    ? `(() => {
        const el = document.elementFromPoint(${nx}, ${ny});
        if (!el) return { ok: false, error: 'No element at viewport point (${nx}, ${ny})' };
        for (const t of ['mousedown', 'mouseup', 'click']) {
          el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window, clientX: ${nx}, clientY: ${ny} }));
        }
        if (typeof el.focus === 'function') el.focus();
        return { ok: true, tag: el.tagName, text: (el.innerText || '').trim().slice(0, 80) };
      })()`
    : `(() => {
        const el = document.querySelector(${JSON.stringify(target)});
        if (!el) return { ok: false, error: 'Selector not found: ' + ${JSON.stringify(target)} };
        for (const t of ['mousedown', 'mouseup', 'click']) {
          el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, view: window }));
        }
        if (typeof el.focus === 'function') el.focus();
        return { ok: true, tag: el.tagName, text: (el.innerText || '').trim().slice(0, 80) };
      })()`;
  const res = await callBridge('eval', { code, tabId });
  console.log(JSON.stringify(res));
}

function cmdClick(x, y) {
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
    console.error('Usage: search-ctl click <selector | x y> [tabId] [--front]');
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
  const { flags, positional, tabId: flaggedTab } = parseTabAndFlags(args);
  const front = flags.has('--front');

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
      cmdSetProfile(positional[0]);
      break;
    case 'open':
      if (connected && !front) {
        console.log(JSON.stringify(await callBridge('open', { url: positional[0], forceNew: flags.has('--new') })));
      } else {
        cmdOpen(positional[0]);
      }
      break;
    case 'nav':
      if (connected && !front) {
        const tabId = flaggedTab || positional[1];
        console.log(JSON.stringify(await callBridge('nav', { url: positional[0], tabId })));
      } else {
        cmdNav(positional[0]);
      }
      break;
    case 'eval': {
      const tabId = flaggedTab || positional[1];
      console.log(JSON.stringify(await callBridge('eval', { code: positional[0], tabId }), null, 2));
      break;
    }
    case 'type':
      if (connected && !front) {
        await bridgeType(positional[0], flags.has('--enter'), flaggedTab || positional[1]);
      } else {
        cmdType(positional[0], flags.has('--enter'));
      }
      break;
    case 'key':
      if (connected && !front) {
        await bridgeKey(positional[0], flaggedTab || positional[1]);
      } else {
        cmdKey(positional[0]);
      }
      break;
    case 'click':
      if (connected && !front) {
        const byCoords = positional[1] !== undefined && Number.isFinite(Number(positional[0])) && Number.isFinite(Number(positional[1]));
        const tabId = flaggedTab || (byCoords ? positional[2] : positional[1]);
        await bridgeClick(positional[0], byCoords ? positional[1] : undefined, tabId);
      } else {
        cmdClick(positional[0], positional[1]);
      }
      break;
    case 'shot':
      await cmdShot(positional[0], front, connected);
      break;
    default:
      console.error('Commands: status | tabs | list | profiles | profile <name-or-id> | open <url> [--new] | nav <url> [tabId] | eval <js> [tabId] | type <text> [--enter] [--tab <id>] [--front] | key <name> [tabId] [--front] | click <selector|x y> [tabId] [--front] | shot [file] [--front]');
      process.exit(1);
  }
})().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
