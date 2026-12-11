/**
 * Minimal Workers auth surface for the SPA login flow.
 *
 * Endpoints (relative to /api):
 *   POST /auth/login
 *   POST /auth/logout
 *   GET  /auth/me
 *   GET  /auth/workspaces
 *   GET  /auth/google/status  → { configured: false }
 *
 * Session tokens match server/auth.js: random 32-byte hex bearer, sha256
 * stored in sessions.token_hash. Password verify uses bcryptjs (same as
 * server) so hashes are interchangeable with Cloud Run.
 */

import bcrypt from 'bcryptjs';

const SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

async function sha256Hex(value) {
  const data = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function bearerToken(request) {
  const h = request.headers.get('authorization') || '';
  if (!h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

function parseSettings(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw) || {}; }
  catch { return {}; }
}

async function listUserWorkspaces(db, userId) {
  const result = await db.prepare(
    `SELECT w.id, w.name, w.slug, w.plan, w.settings, wm.role, wm.joined_at
     FROM workspaces w
     JOIN workspace_members wm ON wm.workspace_id = w.id
     WHERE wm.user_id = ? AND w.deleted_at IS NULL
     ORDER BY wm.joined_at ASC`
  ).bind(userId).all();
  return (result.results || []).map((w) => ({
    ...w,
    settings: parseSettings(w.settings),
  }));
}

async function ensureUserHasWorkspace(db, userId, displayName) {
  const existing = await db.prepare(
    'SELECT workspace_id FROM workspace_members WHERE user_id = ? LIMIT 1'
  ).bind(userId).first();
  if (existing?.workspace_id) return existing.workspace_id;

  const wsId = crypto.randomUUID();
  const baseName = (displayName || 'My').toString().split('@')[0];
  const slug = (
    baseName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'workspace'
  ) + '-' + wsId.replace(/-/g, '').slice(0, 6);
  const wsName = `${baseName}'s workspace`;
  await db.prepare(
    'INSERT INTO workspaces (id, name, slug, owner_user_id, plan) VALUES (?, ?, ?, ?, ?)'
  ).bind(wsId, wsName, slug, userId, 'starter').run();
  await db.prepare(
    'INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, ?)'
  ).bind(wsId, userId, 'admin').run();
  return wsId;
}

async function createSession(db, userId) {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  const expiresAt = new Date(Date.now() + SESSION_MAX_AGE_MS).toISOString();
  const tokenHash = await sha256Hex(token);
  const id = crypto.randomUUID();
  await db.prepare(
    'INSERT INTO sessions (id, user_id, expires_at, token_hash) VALUES (?, ?, ?, ?)'
  ).bind(id, userId, expiresAt, tokenHash).run();
  await db.prepare(
    'UPDATE users SET last_login = CURRENT_TIMESTAMP WHERE id = ?'
  ).bind(userId).run();
  return { token, expiresAt };
}

async function findSessionUser(db, token) {
  if (!token) return null;
  const tokenHash = await sha256Hex(token);
  const row = await db.prepare(
    `SELECT s.id AS session_id, s.expires_at, u.id AS uid, u.email, u.name, u.role, u.avatar_url
     FROM sessions s JOIN users u ON s.user_id = u.id
     WHERE s.token_hash = ?`
  ).bind(tokenHash).first();
  if (!row) {
    // Legacy plaintext session id (unlikely on D1, but match server contract)
    const legacy = await db.prepare(
      `SELECT s.id AS session_id, s.expires_at, u.id AS uid, u.email, u.name, u.role, u.avatar_url
       FROM sessions s JOIN users u ON s.user_id = u.id
       WHERE s.id = ? AND s.token_hash IS NULL`
    ).bind(token).first();
    if (!legacy) return null;
    if (new Date(legacy.expires_at) < new Date()) {
      await db.prepare('DELETE FROM sessions WHERE id = ?').bind(legacy.session_id).run();
      return null;
    }
    return { id: legacy.uid, email: legacy.email, name: legacy.name, role: legacy.role, avatar_url: legacy.avatar_url };
  }
  if (new Date(row.expires_at) < new Date()) {
    await db.prepare('DELETE FROM sessions WHERE id = ?').bind(row.session_id).run();
    return null;
  }
  return { id: row.uid, email: row.email, name: row.name, role: row.role, avatar_url: row.avatar_url };
}

async function destroySession(db, token) {
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
  await db.prepare('DELETE FROM sessions WHERE id = ? AND token_hash IS NULL').bind(token).run();
}

async function handleLogin(request, db) {
  let body;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid JSON body' }, 400); }
  const email = (body.email || '').trim();
  const password = body.password || '';
  if (!email || !password) return json({ error: 'Email and password are required' }, 400);

  const user = await db.prepare('SELECT * FROM users WHERE LOWER(email) = LOWER(?)').bind(email).first();
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return json({ error: 'Invalid email or password' }, 401);
  }

  const session = await createSession(db, user.id);
  await ensureUserHasWorkspace(db, user.id, user.name || user.email);
  const workspaces = await listUserWorkspaces(db, user.id);
  return json({
    token: session.token,
    expiresAt: session.expiresAt,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      avatar_url: user.avatar_url,
    },
    workspaces,
    currentWorkspaceId: workspaces[0]?.id || null,
  });
}

async function handleMe(request, db) {
  const token = bearerToken(request);
  const user = await findSessionUser(db, token);
  if (!user) return json({ error: 'Not authenticated' }, 401);
  await ensureUserHasWorkspace(db, user.id, user.name || user.email);
  const workspaces = await listUserWorkspaces(db, user.id);
  return json({
    ...user,
    workspaces,
    currentWorkspaceId: workspaces[0]?.id || null,
  });
}

async function handleLogout(request, db) {
  await destroySession(db, bearerToken(request));
  return json({ success: true });
}

async function handleWorkspaces(request, db) {
  const token = bearerToken(request);
  const user = await findSessionUser(db, token);
  if (!user) return json({ error: 'Authentication required' }, 401);
  const workspaces = await listUserWorkspaces(db, user.id);
  return json({ workspaces });
}

/**
 * @returns {Promise<Response|null>} Response if handled, else null
 */
export async function handleAuthApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();
  const db = env.DB;

  if (path === '/api/auth/google/status' && method === 'GET') {
    return json({ configured: false });
  }
  if (path === '/api/auth/google/init' && method === 'GET') {
    return json({ error: 'Google SSO not configured on this deployment' }, 501);
  }

  if (!db) {
    return json({ error: 'D1 binding missing' }, 503);
  }

  if (path === '/api/auth/login' && method === 'POST') {
    return handleLogin(request, db);
  }
  if (path === '/api/auth/logout' && method === 'POST') {
    return handleLogout(request, db);
  }
  if (path === '/api/auth/me' && method === 'GET') {
    return handleMe(request, db);
  }
  if (path === '/api/auth/workspaces' && method === 'GET') {
    return handleWorkspaces(request, db);
  }

  return null;
}
