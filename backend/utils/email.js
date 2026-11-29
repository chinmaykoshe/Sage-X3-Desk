import os from 'os';
import nodemailer from 'nodemailer';
import Settings from '../../db/models/Settings.js';
import { decryptSecret } from './secretVault.js';

// ─── Transporter cache ──────────────────────────────────────────────────────
let _transporter = null;
let _cacheBuiltAt = 0;
let _cachedStatus = { configured: false, host: '', user: '', hasPassword: false };
let _cachedAuth = null; // { host, port, secure, user, pass }
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 min

export function invalidateMailerCache() {
  _transporter = null;
  _cacheBuiltAt = 0;
  _cachedStatus = { configured: false, host: '', user: '', hasPassword: false };
  _cachedAuth = null;
}

export function getMailerStatus() {
  return { ..._cachedStatus };
}

async function buildTransporter() {
  // 1. Try DB-stored config first
  try {
    const settings = await Settings.findOne({ key: 'global' }).select('+mailerConfig.encryptedPass').lean();
    const mc = settings?.mailerConfig;
    if (mc?.enabled && mc.host && mc.user && mc.hasPassword) {
      const decrypted = decryptSecret(mc.encryptedPass);
      const pass = decrypted?.password;
      if (pass) {
        const port = mc.port || 587;
        const secure = mc.secure || port === 465;
        const t = nodemailer.createTransport({
          host: mc.host,
          port,
          secure,
          auth: { user: mc.user, pass },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 12000,
        });
        _cachedStatus = { configured: true, host: mc.host, user: mc.user, hasPassword: true, from: mc.from };
        _cachedAuth = { host: mc.host, port, secure, user: mc.user, pass };
        return t;
      }
    }
  } catch (e) {
    // DB not ready – fall through to env
  }

  // 2. Fall back to .env SMTP vars
  if (process.env.SMTP_HOST && process.env.SMTP_USER) {
    const port = Number(process.env.SMTP_PORT) || 587;
    const secure = port === 465;
    const t = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 12000,
    });
    _cachedStatus = {
      configured: true,
      host: process.env.SMTP_HOST,
      user: process.env.SMTP_USER,
      hasPassword: !!process.env.SMTP_PASS,
      from: process.env.SMTP_FROM,
    };
    _cachedAuth = { host: process.env.SMTP_HOST, port, secure, user: process.env.SMTP_USER, pass: process.env.SMTP_PASS };
    return t;
  }

  _cachedStatus = { configured: false, host: '', user: '', hasPassword: false };
  _cachedAuth = null;
  return null;
}

async function getTransporter() {
  const now = Date.now();
  if (_transporter && now - _cacheBuiltAt < CACHE_TTL_MS) return _transporter;
  _transporter = await buildTransporter();
  _cacheBuiltAt = now;
  return _transporter;
}

function getFrom() {
  return (
    _cachedStatus.from ||
    process.env.SMTP_FROM ||
    'Sage X3 Desk <noreply@sagex3desk.local>'
  );
}

/**
 * Sends an email notification. If SMTP is not configured, gracefully no-ops.
 * @param {object} opts
 * @param {string} opts.to
 * @param {string} opts.subject
 * @param {string} [opts.text]
 * @param {string} [opts.html]
 * @param {string} [opts.replyTo]
 */
async function relayEmailViaPeers(payload) {
  const host = os.hostname().toLowerCase();
  const peers = (process.env.PEER_SYNC_URLS || 'https://chinmaysloq.tail43ed85.ts.net,https://gt-72.tail43ed85.ts.net')
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .filter((u) => u && !u.toLowerCase().includes(host));

  const tokens = [
    ...new Set(
      [
        process.env.GATEWAY_SECRET,
        process.env.NODE_ENV === 'production' ? null : 'sage_x3_desk_gateway_secret_2026',
      ].filter(Boolean)
    ),
  ];
  for (const peerUrl of peers) {
    for (const token of tokens) {
      try {
        const res = await fetch(`${peerUrl}/_gateway/mail/relay`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-gateway-token': token },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(10000),
        });
        if (res.status === 401) continue;
        const json = await res.json().catch(() => ({}));
        if (res.ok && json?.sent) {
          return { sent: true, messageId: json.messageId, relayedVia: peerUrl };
        }
        break;
      } catch {
        break;
      }
    }
  }
  return null;
}

export async function sendEmailNotification({ to, subject, text, html, replyTo, _skipRelay = false } = {}) {
  if (!to) return { sent: false, reason: 'No recipient' };
  const transport = await getTransporter();
  if (!transport) {
    if (!_skipRelay) {
      const relayed = await relayEmailViaPeers({ to, subject, text, html, replyTo });
      if (relayed?.sent) return relayed;
    }
    return { sent: false, reason: 'SMTP not configured' };
  }

  const mail = { from: getFrom(), to, subject, text, html };
  if (replyTo) mail.replyTo = replyTo;

  try {
    const info = await transport.sendMail(mail);
    return { sent: true, messageId: info.messageId };
  } catch (err) {
    const isPortBlock = /EACCES|ECONNREFUSED|ETIMEDOUT|ESOCKET/i.test(err.code || err.message || '');
    // Fallback 1: If port 587 failed due to firewall/network, automatically try port 465 (SMTPS)
    if (isPortBlock && _cachedAuth && _cachedAuth.port !== 465) {
      try {
        console.warn(`[mailer] Port ${_cachedAuth.port} blocked (${err.message}); retrying on port 465 (SSL/TLS)...`);
        const sslTransport = nodemailer.createTransport({
          host: _cachedAuth.host,
          port: 465,
          secure: true,
          auth: { user: _cachedAuth.user, pass: _cachedAuth.pass },
          connectionTimeout: 8000,
          greetingTimeout: 8000,
          socketTimeout: 12000,
        });
        const info465 = await sslTransport.sendMail(mail);
        return { sent: true, messageId: info465.messageId, port: 465 };
      } catch (err465) {
        console.warn('[mailer] Port 465 fallback also failed:', err465.message);
      }
    }

    // Fallback 2: Relay via online Tailscale peer over HTTPS (443) if local firewall blocks SMTP ports
    if (isPortBlock && !_skipRelay) {
      const relayed = await relayEmailViaPeers({ to, subject, text, html, replyTo });
      if (relayed?.sent) {
        console.log(`[mailer] Relayed email via peer ${relayed.relayedVia}`);
        return relayed;
      }
    }

    console.warn('[mailer] Email delivery error:', err.message);
    return { sent: false, reason: err.message };
  }
}

/**
 * Returns whether SMTP is currently configured (async – checks DB).
 */
export async function isMailerConfigured() {
  await getTransporter(); // populates _cachedStatus
  return _cachedStatus.configured;
}
