#!/usr/bin/env node
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.SEARCH_BRIDGE_PORT || 9224);
let extSocket = null;
let extBuffer = Buffer.alloc(0);
let nextId = 1;
const pending = new Map();

function sendWsText(socket, text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.from([0x81, len]);
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  socket.write(Buffer.concat([header, payload]));
}

function parseWsFrames(chunk) {
  extBuffer = Buffer.concat([extBuffer, chunk]);
  while (extBuffer.length >= 2) {
    const b0 = extBuffer[0];
    const b1 = extBuffer[1];
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;
    let offset = 2;

    if (payloadLen === 126) {
      if (extBuffer.length < 4) return;
      payloadLen = extBuffer.readUInt16BE(2);
      offset = 4;
    } else if (payloadLen === 127) {
      if (extBuffer.length < 10) return;
      payloadLen = Number(extBuffer.readBigUInt64BE(2));
      offset = 10;
    }

    const maskLen = masked ? 4 : 0;
    if (extBuffer.length < offset + maskLen + payloadLen) return;

    const mask = masked ? extBuffer.subarray(offset, offset + 4) : null;
    offset += maskLen;
    const payload = Buffer.from(extBuffer.subarray(offset, offset + payloadLen));
    extBuffer = extBuffer.subarray(offset + payloadLen);

    if (masked && mask) {
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= mask[i % 4];
      }
    }

    if (opcode === 0x8) {
      extSocket?.end();
      extSocket = null;
      return;
    }
    if (opcode === 0x9) {
      // Ping -> Pong
      const pong = Buffer.from([0x8a, payload.length]);
      extSocket?.write(Buffer.concat([pong, payload]));
      continue;
    }
    if (opcode === 0x1) {
      try {
        const msg = JSON.parse(payload.toString('utf8'));
        const cb = pending.get(msg.id);
        if (cb) {
          pending.delete(msg.id);
          cb(msg);
        }
      } catch {}
    }
  }
}

const server = http.createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, connected: Boolean(extSocket) }));
    return;
  }

  if (req.method === 'POST' && req.url === '/cmd') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (!extSocket) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Search extension not connected' }));
        return;
      }
      let payload;
      try {
        payload = JSON.parse(body);
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }));
        return;
      }
      const id = nextId++;
      const timer = setTimeout(() => {
        if (pending.has(id)) {
          pending.delete(id);
          res.writeHead(504, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'Extension timed out' }));
        }
      }, 15000);

      pending.set(id, (msg) => {
        clearTimeout(timer);
        res.writeHead(msg.ok ? 200 : 500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(msg));
      });

      sendWsText(extSocket, JSON.stringify({ id, ...payload }));
    });
    return;
  }

  res.writeHead(404);
  res.end();
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto
    .createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  socket.write(
    [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '',
      '',
    ].join('\r\n')
  );

  if (extSocket && extSocket !== socket) {
    try { extSocket.destroy(); } catch {}
  }
  extSocket = socket;
  extBuffer = Buffer.alloc(0);

  socket.on('data', parseWsFrames);
  socket.on('close', () => {
    if (extSocket === socket) extSocket = null;
  });
  socket.on('error', () => {
    if (extSocket === socket) extSocket = null;
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Search bridge listening on 127.0.0.1:${PORT}`);
});
