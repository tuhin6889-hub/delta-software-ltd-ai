/**
 * Delta Software LTD — WhatsApp QR Connect Service (Baileys)
 * -----------------------------------------------------------
 * Panel/CRM থেকে QR স্ক্যান করে WhatsApp Business নম্বর যুক্ত করা,
 * status দেখা, incoming message event পাওয়া এবং message পাঠানো।
 *
 * Official WhatsApp Cloud API-তে QR linking হয় না — তাই এই service
 * Baileys (unofficial) ব্যবহার করে। Production-এ সতর্কতা:
 *  - WA_API_KEY অবশ্যই set করুন (panel-এ একই key বসাবেন)
 *  - CORS_ORIGIN-এ আপনার panel domain দিন
 *  - sessions/ ফোল্ডার backup রাখুন (auth creds — হারালে আবার QR লাগবে)
 *  - Vercel/serverless-এ চলবে না — VPS/Render/Railway/Docker-এ চালান
 */
const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const pino = require('pino');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
} = require('@whiskeysockets/baileys');

const PORT = process.env.PORT || 4001;
const API_KEY = process.env.WA_API_KEY || '';
const SESSIONS_DIR = process.env.SESSIONS_DIR || './sessions';
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

fs.mkdirSync(SESSIONS_DIR, { recursive: true });

const app = express();
app.use(express.json({ limit: '1mb' }));

// CORS — panel browser থেকে fetch (x-api-key header → preflight OPTIONS) কাজ করার জন্য
app.use((req, res, next) => {
  const origin = req.get('origin') || '*';
  let allow = '*';
  if (CORS_ORIGIN !== '*') {
    const list = CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
    allow = list.includes(origin) ? origin : list[0];
  } else {
    allow = origin;
  }
  res.setHeader('Access-Control-Allow-Origin', allow);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-api-key, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

const server = http.createServer(app);
const corsList = CORS_ORIGIN === '*' ? '*' : CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean);
const io = new Server(server, { cors: { origin: corsList } });

// ---------- security helpers ----------
function requireApiKey(req, res, next) {
  if (!API_KEY) return next(); // dev mode — boot-এ সতর্কবার্তা দেওয়া হয়
  const k = req.get('x-api-key') || (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (k === API_KEY) return next();
  return res.status(401).json({ error: 'unauthorized — x-api-key header দিন' });
}

const rlMap = new Map();
function rateLimit(req, res, next) {
  const ip = req.ip || 'unknown';
  const now = Date.now();
  let w = rlMap.get(ip);
  if (!w || now - w.t > 60000) w = { n: 0, t: now };
  w.n += 1;
  rlMap.set(ip, w);
  if (w.n > 120) return res.status(429).json({ error: 'rate limit — একটু পরে আবার চেষ্টা করুন' });
  next();
}

function validTenant(t) {
  return typeof t === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(t);
}

function publicUser(u) {
  if (!u) return null;
  return { id: u.id || null, name: u.name || u.verifiedName || null };
}

function normalizePhone(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('880')) return d;
  if (d.startsWith('0')) return '880' + d.slice(1);
  if (d.length === 10 && d.startsWith('1')) return '880' + d;
  return d;
}

// ---------- sessions ----------
const sessions = new Map();

async function startWhatsAppSession(tenantId) {
  const existing = sessions.get(tenantId);
  if (existing && existing.sock) return existing;

  const authDir = path.join(SESSIONS_DIR, tenantId);
  const { state, saveCreds } = await useMultiFileAuthState(authDir);

  const st = { status: 'initializing', qrDataUrl: null, user: null, sock: null };
  sessions.set(tenantId, st);

  let sock;
  try {
    sock = makeWASocket({
      auth: state,
      logger: pino({ level: 'silent' }),
      printQRInTerminal: false,
      browser: ['Delta Software LTD CRM', 'Chrome', '1.0.0'],
    });
  } catch (e) {
    st.status = 'error';
    console.error('makeWASocket failed:', e.message);
    throw e;
  }
  st.sock = sock;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      st.status = 'qr_ready';
      try { st.qrDataUrl = await QRCode.toDataURL(qr); } catch (e) { st.qrDataUrl = null; }
      io.to(tenantId).emit('wa:qr', { tenantId, qrDataUrl: st.qrDataUrl });
      console.log(`[${tenantId}] QR ready — panel থেকে স্ক্যান করুন`);
    }

    if (connection === 'open') {
      st.status = 'connected';
      st.qrDataUrl = null;
      st.user = publicUser(sock.user);
      io.to(tenantId).emit('wa:connected', { tenantId, user: st.user });
      console.log(`[${tenantId}] connected:`, st.user && st.user.id);
    }

    if (connection === 'close') {
      const code = lastDisconnect && lastDisconnect.error && lastDisconnect.error.output
        ? lastDisconnect.error.output.statusCode : null;
      const loggedOut = code === DisconnectReason.loggedOut;
      st.status = loggedOut ? 'logged_out' : 'reconnecting';
      io.to(tenantId).emit('wa:status', { tenantId, status: st.status });
      sessions.delete(tenantId);

      if (loggedOut) {
        // invalid creds মুছে ফেলুন, যাতে পরের connect-এ নতুন QR আসে
        try { fs.rmSync(authDir, { recursive: true, force: true }); } catch (e) {}
        console.log(`[${tenantId}] logged out — auth cleared, নতুন QR-এর জন্য আবার Connect করুন`);
      } else {
        console.log(`[${tenantId}] disconnected (code=${code}) — 3s পরে reconnect`);
        setTimeout(() => { startWhatsAppSession(tenantId).catch((e) => console.error(e.message)); }, 3000);
      }
    }
  });

  // incoming message → socket event (CRM-এ save/webhook এখান থেকে যুক্ত করুন)
  sock.ev.on('messages.upsert', ({ messages, type }) => {
    try {
      if (type !== 'notify') return;
      for (const m of messages) {
        if (!m.message || (m.key && m.key.fromMe)) continue;
        const txt = m.message.conversation ||
          (m.message.extendedTextMessage && m.message.extendedTextMessage.text) || '';
        const payload = { tenantId, from: m.key.remoteJid, text: txt, pushName: m.pushName || null };
        io.to(tenantId).emit('wa:message', payload);
        console.log(`[${tenantId}] incoming from ${payload.from}: ${String(txt).slice(0, 80)}`);
      }
    } catch (e) { /* ignore */ }
  });

  return st;
}

// ---------- routes ----------
app.get('/', (req, res) => {
  res.json({ service: 'delta-whatsapp-qr-service', health: '/health', api: '/api/whatsapp/*' });
});

app.get('/health', (req, res) => {
  const list = [];
  for (const [tenantId, s] of sessions.entries()) list.push({ tenantId, status: s.status, user: s.user });
  res.json({ ok: true, service: 'delta-whatsapp-qr-service', time: new Date().toISOString(), sessions: list });
});

app.use('/api', requireApiKey, rateLimit);

app.post('/api/whatsapp/connect', async (req, res) => {
  const tenantId = String((req.body && req.body.tenantId) || '');
  if (!validTenant(tenantId)) return res.status(400).json({ error: 'tenantId required (A-Za-z0-9_-, max 64)' });
  try {
    const session = await startWhatsAppSession(tenantId);
    res.json({ tenantId, status: session.status, qrDataUrl: session.qrDataUrl, user: session.user });
  } catch (e) {
    res.status(500).json({ error: 'session start failed: ' + e.message });
  }
});

app.get('/api/whatsapp/status/:tenantId', (req, res) => {
  const tenantId = req.params.tenantId;
  if (!validTenant(tenantId)) return res.status(400).json({ error: 'invalid tenantId' });
  const s = sessions.get(tenantId);
  if (!s) return res.json({ tenantId, status: 'idle', qrDataUrl: null, user: null });
  res.json({ tenantId, status: s.status, qrDataUrl: s.qrDataUrl, user: s.user });
});

app.post('/api/whatsapp/send', async (req, res) => {
  const { tenantId, phone, message } = req.body || {};
  if (!validTenant(String(tenantId || ''))) return res.status(400).json({ error: 'invalid tenantId' });
  const session = sessions.get(String(tenantId));
  if (!session || session.status !== 'connected' || !session.sock) {
    return res.status(400).json({ error: 'WhatsApp not connected' });
  }
  const num = normalizePhone(phone);
  if (num.length < 10) return res.status(400).json({ error: 'invalid phone number' });
  if (!message || !String(message).trim()) return res.status(400).json({ error: 'message required' });
  try {
    const jid = `${num}@s.whatsapp.net`;
    const sent = await session.sock.sendMessage(jid, { text: String(message) });
    res.json({ ok: true, jid, id: sent && sent.key ? sent.key.id : null });
  } catch (e) {
    res.status(500).json({ error: 'send failed: ' + e.message });
  }
});

app.post('/api/whatsapp/disconnect', async (req, res) => {
  const tenantId = String((req.body && req.body.tenantId) || '');
  if (!validTenant(tenantId)) return res.status(400).json({ error: 'invalid tenantId' });
  const session = sessions.get(tenantId);
  if (session && session.sock) {
    try { await session.sock.logout(); } catch (e) {}
    try { session.sock.end(undefined); } catch (e) {}
  }
  sessions.delete(tenantId);
  res.json({ ok: true, status: 'logged_out' });
});

// ---------- socket.io ----------
io.on('connection', (socket) => {
  socket.on('join:tenant', (tenantId) => {
    const t = String(tenantId || '');
    if (validTenant(t)) socket.join(t);
  });
});

// ---------- boot / shutdown ----------
server.listen(PORT, () => {
  console.log(`WA QR Service running on :${PORT}`);
  console.log(`  sessions dir : ${require('path').resolve(SESSIONS_DIR)}`);
  console.log(`  auth         : ${API_KEY ? 'API key ON' : 'OFF (WA_API_KEY set করুন!)'}`);
  console.log(`  CORS origin  : ${CORS_ORIGIN}`);
  if (!API_KEY) console.warn('[WARN] WA_API_KEY নেই — যে কেউ QR session তৈরি করতে পারবে। Production-এ অবশ্যই set করুন।');
});

function shutdown() {
  console.log('shutting down…');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
