// File-based IPC bridge between the HTTP server (browser) and the Live AI Agent CLI.
// Everything stays in .chess-bridge/ inside the project directory so the agent
// can read events and send coaching commands without needing extra permissions.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const BRIDGE_DIR = path.resolve(__dirname, '..', '.chess-bridge');
export const STATE_FILE = path.join(BRIDGE_DIR, 'state.json');
export const EVENTS_FILE = path.join(BRIDGE_DIR, 'events.jsonl');
export const COMMANDS_FILE = path.join(BRIDGE_DIR, 'commands.jsonl');
export const AGENT_STATUS_FILE = path.join(BRIDGE_DIR, 'agent.json');

export function ensureBridgeDir() {
  if (!fs.existsSync(BRIDGE_DIR)) {
    fs.mkdirSync(BRIDGE_DIR, { recursive: true });
  }
}

export function writeJsonAtomic(filePath, data) {
  ensureBridgeDir();
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, filePath);
  } catch {
    // Fallback on Windows if target is momentarily locked
    fs.copyFileSync(tmp, filePath);
    try { fs.unlinkSync(tmp); } catch {}
  }
}

export function readJsonSafe(filePath, fallback = null) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function appendJsonl(filePath, entry) {
  ensureBridgeDir();
  const line = JSON.stringify({ ...entry, ts: Date.now() }) + '\n';
  fs.appendFileSync(filePath, line, 'utf8');
}

export function readJsonl(filePath) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    return raw
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        try { return JSON.parse(l); } catch { return null; }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function getAgentStatus() {
  const info = readJsonSafe(AGENT_STATUS_FILE, null);
  if (!info) return { connected: false, state: 'offline', label: 'Agente desconectado', lastSeen: null };
  // Consider agent connected if heartbeat/state is active and updated within last 15 minutes
  const ageMs = Date.now() - (info.updatedAt || 0);
  const alive = info.connected && ageMs < 15 * 60 * 1000;
  return {
    connected: alive,
    state: alive ? (info.state || 'waiting') : 'offline',
    label: alive ? (info.label || 'Agente entrenador conectado') : 'Agente desconectado',
    updatedAt: info.updatedAt || null,
  };
}

export function setAgentStatus({ connected = true, state = 'waiting', label = 'Agente entrenador conectado' }) {
  writeJsonAtomic(AGENT_STATUS_FILE, {
    connected,
    state,
    label,
    updatedAt: Date.now(),
  });
}
