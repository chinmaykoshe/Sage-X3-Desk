/**
 * peerSyncService.js
 * Keeps local MongoDB nodes (e.g. chinmaysloq & gt-72) consistent when multiple hosts are online.
 * Authenticated strictly via GATEWAY_SECRET (x-gateway-token).
 * Merges collections cleanly by _id + updatedAt (latest timestamp wins).
 */

import crypto from 'crypto';
import mongoose from 'mongoose';
import User from '../../db/models/User.js';
import Settings from '../../db/models/Settings.js';
import Client from '../../db/models/Client.js';
import Project from '../../db/models/Project.js';
import Ticket from '../../db/models/Ticket.js';
import Task from '../../db/models/Task.js';
import Comment from '../../db/models/Comment.js';
import TimeLog from '../../db/models/TimeLog.js';
import Deployment from '../../db/models/Deployment.js';
import ScreenRegistry from '../../db/models/ScreenRegistry.js';
import PermissionGroup from '../../db/models/PermissionGroup.js';
import UserPermissions from '../../db/models/UserPermissions.js';
import Notification from '../../db/models/Notification.js';
import Counter from '../../db/models/Counter.js';
import { invalidateMailerCache } from '../utils/email.js';
import os from 'os';

const SYNC_MODELS = [
  ['Settings', Settings],
  ['ScreenRegistry', ScreenRegistry],
  ['PermissionGroup', PermissionGroup],
  ['UserPermissions', UserPermissions],
  ['User', User],
  ['Client', Client],
  ['Project', Project],
  ['Ticket', Ticket],
  ['Task', Task],
  ['Comment', Comment],
  ['TimeLog', TimeLog],
  ['Deployment', Deployment],
  ['Notification', Notification],
  ['Counter', Counter],
];

const DEV_GATEWAY_SECRET =
  process.env.NODE_ENV === 'production' ? '' : 'sage_x3_desk_gateway_secret_2026';

export function getSyncSecret() {
  return process.env.GATEWAY_SECRET || DEV_GATEWAY_SECRET;
}

export function verifySyncToken(provided) {
  const expected = getSyncSecret();
  if (!expected || !provided) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(expected));
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Returns full raw snapshot of core collections (including password hashes and mailerConfig)
 * for authenticated peer-to-peer DB replication.
 */
export async function exportSyncSnapshot() {
  const { EJSON } = mongoose.mongo.BSON;
  const raw = {};
  for (const [name, Model] of SYNC_MODELS) {
    raw[name] = await Model.collection.find({}).toArray();
  }
  return { node: os.hostname(), generatedAt: new Date().toISOString(), snapshot: EJSON.serialize(raw) };
}

/**
 * Upserts documents from a remote peer snapshot into local MongoDB.
 * Uses EJSON deserialization to preserve ObjectIds and Dates, and updatedAt comparison so newest wins.
 */
export async function applySyncSnapshot(serializedSnapshot = {}) {
  const { EJSON } = mongoose.mongo.BSON;
  const snapshot = EJSON.deserialize(serializedSnapshot);
  let mergedCount = 0;
  for (const [name, Model] of SYNC_MODELS) {
    const docs = snapshot[name];
    if (!Array.isArray(docs) || docs.length === 0) continue;

    for (const doc of docs) {
      if (!doc || !doc._id) continue;
      const existing =
        (await Model.collection.findOne({ _id: doc._id })) ||
        (name === 'Settings' && doc.key ? await Model.collection.findOne({ key: doc.key }) : null) ||
        (name === 'User' && doc.email ? await Model.collection.findOne({ email: doc.email }) : null);

      if (!existing) {
        try {
          await Model.collection.insertOne(doc);
          mergedCount++;
        } catch {
          // ignore unique key conflict
        }
      } else {
        const remoteTime = new Date(doc.updatedAt || doc.createdAt || 0).getTime();
        const localTime = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
        const counterAdvanced = name === 'Counter' && Number(doc.seq || 0) > Number(existing.seq || 0);
        if (counterAdvanced || remoteTime > localTime || (name === 'Settings' && !existing.mailerConfig?.enabled && doc.mailerConfig?.enabled)) {
          const { _id, ...withoutId } = doc;
          await Model.collection.updateOne({ _id: existing._id }, { $set: withoutId });
          mergedCount++;
        }
      }
    }
  }
  return mergedCount;
}

function getPeerUrls() {
  const host = os.hostname().toLowerCase();
  const envPeers = (process.env.PEER_SYNC_URLS || 'https://chinmaysloq.tail43ed85.ts.net,https://gt-72.tail43ed85.ts.net')
    .split(',')
    .map((u) => u.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  // Exclude self by hostname match
  return envPeers.filter((u) => !u.toLowerCase().includes(host));
}

let _syncRunning = false;
export async function syncWithPeersOnce() {
  if (_syncRunning || process.env.VERCEL) return;
  const peers = getPeerUrls();
  if (peers.length === 0) return;

  _syncRunning = true;
  try {
    const tokens = [...new Set([getSyncSecret(), DEFAULT_GATEWAY_SECRET].filter(Boolean))];
    let localSnapshot = null;

    for (const peerUrl of peers) {
      for (const token of tokens) {
        try {
          // 1. Pull newer records from peer
          const res = await fetch(`${peerUrl}/_gateway/sync/snapshot`, {
            headers: { 'x-gateway-token': token },
            signal: AbortSignal.timeout(5000),
          });
          if (res.status === 401) continue; // try next token
          if (res.ok) {
            const payload = await res.json();
            if (payload?.success && payload?.snapshot) {
              const merged = await applySyncSnapshot(payload.snapshot);
              if (merged > 0) {
                invalidateMailerCache();
                console.log(`[peer-sync] Pulled ${merged} record(s) from ${peerUrl}`);
              }
            }
          }

          // 2. Push local records (e.g. ChinmaysLOQ's users & SMTP Settings) to peer
          if (!localSnapshot) localSnapshot = await exportSyncSnapshot();
          const pushRes = await fetch(`${peerUrl}/_gateway/sync/push`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-gateway-token': token },
            body: JSON.stringify({ snapshot: localSnapshot.snapshot }),
            signal: AbortSignal.timeout(6000),
          });
          if (pushRes.ok) {
            const pushData = await pushRes.json().catch(() => ({}));
            if (pushData?.merged > 0) {
              console.log(`[peer-sync] Pushed ${pushData.merged} record(s) to ${peerUrl}`);
            }
          }
          break; // auth succeeded with this token, move to next peer
        } catch {
          // Peer offline — skip
          break;
        }
      }
    }
  } finally {
    _syncRunning = false;
  }
}

export function startPeerSyncLoop() {
  if (process.env.VERCEL) return;
  // Initial sync 3s after boot, then every 30s
  setTimeout(() => { syncWithPeersOnce().catch(() => {}); }, 3000).unref();
  setInterval(() => { syncWithPeersOnce().catch(() => {}); }, 30000).unref();
}
