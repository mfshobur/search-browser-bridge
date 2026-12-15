const WS_URL = 'ws://127.0.0.1:9224';
let ws = null;

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  try {
    ws = new WebSocket(WS_URL);
  } catch {
    return;
  }

  ws.onmessage = async (event) => {
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    const { id, cmd, args = {} } = msg;
    try {
      const result = await handleCommand(cmd, args);
      ws.send(JSON.stringify({ id, ok: true, result }));
    } catch (err) {
      ws.send(JSON.stringify({ id, ok: false, error: String(err?.message || err) }));
    }
  };

  ws.onclose = () => {
    ws = null;
    setTimeout(connect, 2000);
  };

  ws.onerror = () => {
    try { ws?.close(); } catch {}
  };
}

chrome.alarms.create('keepalive', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(() => connect());
chrome.runtime.onStartup.addListener(() => connect());
chrome.runtime.onInstalled.addListener(() => connect());
connect();

function normalizeUrl(u) {
  try {
    const parsed = new URL(u);
    return `${parsed.host}${parsed.pathname.replace(/\/$/, '')}${parsed.search}`;
  } catch {
    return u;
  }
}

async function handleCommand(cmd, args) {
  switch (cmd) {
    case 'list': {
      const tabs = await chrome.tabs.query({});
      return tabs.map((t) => ({
        id: t.id,
        windowId: t.windowId,
        active: t.active,
        title: t.title,
        url: t.url,
      }));
    }

    case 'open': {
      const { url, forceNew } = args;
      if (!url) throw new Error('Missing url');
      if (!forceNew) {
        const tabs = await chrome.tabs.query({});
        const norm = normalizeUrl(url);
        const existing = tabs.find((t) => t.url && normalizeUrl(t.url) === norm);
        if (existing) {
          await chrome.tabs.update(existing.id, { active: true });
          return { reused: true, id: existing.id, title: existing.title, url: existing.url };
        }
      }
      const created = await chrome.tabs.create({ url, active: true });
      return { reused: false, id: created.id, title: created.title, url: created.url };
    }

    case 'nav': {
      const { tabId, url } = args;
      if (!url) throw new Error('Missing url');
      const targetId = tabId ? Number(tabId) : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
      if (!targetId) throw new Error('No target tab');
      const updated = await chrome.tabs.update(targetId, { url });
      return { id: updated.id, url: updated.url };
    }

    case 'eval': {
      const { tabId, code } = args;
      if (!code) throw new Error('Missing code');
      const targetId = tabId ? Number(tabId) : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
      if (!targetId) throw new Error('No target tab');
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: targetId },
        func: (src) => (0, eval)(src),
        args: [code],
      });
      return result;
    }

    case 'click': {
      const { tabId, selector } = args;
      if (!selector) throw new Error('Missing selector');
      const targetId = tabId ? Number(tabId) : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
      if (!targetId) throw new Error('No target tab');
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: targetId },
        func: (sel) => {
          const el = document.querySelector(sel);
          if (!el) throw new Error(`Element not found: ${sel}`);
          el.click();
          return true;
        },
        args: [selector],
      });
      return result;
    }

    case 'type': {
      const { tabId, selector, text, submit } = args;
      if (!selector || text === undefined) throw new Error('Missing selector or text');
      const targetId = tabId ? Number(tabId) : (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.id;
      if (!targetId) throw new Error('No target tab');
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: targetId },
        func: (sel, val, doSubmit) => {
          const el = document.querySelector(sel);
          if (!el) throw new Error(`Element not found: ${sel}`);
          el.focus();
          el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          if (doSubmit) {
            if (el.form) el.form.submit();
            else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
          }
          return true;
        },
        args: [selector, text, Boolean(submit)],
      });
      return result;
    }

    case 'shot': {
      const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
      return { dataUrl };
    }

    default:
      throw new Error(`Unknown command: ${cmd}`);
  }
}
