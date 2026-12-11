/**
 * Workspace resolution + RBAC helpers for the Workers cut.
 * Mirrors server/workspace-middleware.js + server/rbac.js permission surface
 * enough for SPA gating (not full Express middleware).
 */

export const ROLE_PERMISSIONS = {
  admin: [
    'campaign.create', 'campaign.read', 'campaign.update', 'campaign.delete',
    'kol.create', 'kol.read', 'kol.update', 'kol.delete',
    'contact.create', 'contact.read', 'contact.update', 'contact.delete', 'contact.send',
    'data.read', 'data.write', 'data.export',
    'content.create', 'content.read', 'content.update', 'content.delete',
    'workspace.manage', 'member.invite', 'member.remove', 'settings.manage',
    'agent.run', 'agent.manage',
  ],
  editor: [
    'campaign.create', 'campaign.read', 'campaign.update',
    'kol.create', 'kol.read', 'kol.update',
    'contact.create', 'contact.read', 'contact.update', 'contact.send',
    'data.read', 'data.write', 'data.export',
    'content.create', 'content.read', 'content.update',
    'agent.run',
  ],
  viewer: [
    'campaign.read', 'kol.read', 'contact.read', 'data.read', 'content.read',
  ],
};

export async function hashToken(token) {
  const data = new TextEncoder().encode(String(token));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function getCookie(request, name) {
  const raw = request.headers.get('cookie') || '';
  for (const part of raw.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('=') || '');
  }
  return null;
}

function bearerToken(request) {
  const h = request.headers.get('authorization') || '';
  if (!h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

/**
 * Resolve session user from Authorization Bearer (primary SPA path) or cookie.
 */
export async function resolveSessionUser(env, request) {
  const token = bearerToken(request) || getCookie(request, 'influencex_session');
  if (!token) return null;
  const tokenHash = await hashToken(token);
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.role, u.avatar_url, u.google_picture, u.current_workspace_id, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ?`
  ).bind(tokenHash).first();
  if (!row) return null;
  if (new Date(row.expires_at) < new Date()) return null;
  return row;
}

/**
 * Resolve workspace for request: X-Workspace-Id → user.current_workspace_id → first membership.
 * Enforces membership when header is present.
 */
export async function resolveWorkspace(env, request, user) {
  if (!user) return null;

  const headerWs = request.headers.get('x-workspace-id');
  if (headerWs) {
    const membership = await env.DB.prepare(
      `SELECT wm.role as member_role, w.id, w.name, w.slug, w.plan, w.settings
       FROM workspace_members wm
       JOIN workspaces w ON w.id = wm.workspace_id
       WHERE wm.workspace_id = ? AND wm.user_id = ?`
    ).bind(headerWs, user.id).first();
    if (!membership) {
      return { error: json({ error: 'Not a member of this workspace', code: 'WORKSPACE_FORBIDDEN' }, 403) };
    }
    return {
      workspace: {
        id: membership.id,
        name: membership.name,
        slug: membership.slug,
        plan: membership.plan,
        settings: membership.settings,
      },
      role: membership.member_role || user.role || 'viewer',
    };
  }

  if (user.current_workspace_id) {
    const membership = await env.DB.prepare(
      `SELECT wm.role as member_role, w.id, w.name, w.slug, w.plan, w.settings
       FROM workspace_members wm
       JOIN workspaces w ON w.id = wm.workspace_id
       WHERE wm.workspace_id = ? AND wm.user_id = ?`
    ).bind(user.current_workspace_id, user.id).first();
    if (membership) {
      return {
        workspace: {
          id: membership.id,
          name: membership.name,
          slug: membership.slug,
          plan: membership.plan,
          settings: membership.settings,
        },
        role: membership.member_role || user.role || 'viewer',
      };
    }
  }

  const first = await env.DB.prepare(
    `SELECT wm.role as member_role, w.id, w.name, w.slug, w.plan, w.settings
     FROM workspace_members wm
     JOIN workspaces w ON w.id = wm.workspace_id
     WHERE wm.user_id = ?
     ORDER BY wm.joined_at ASC
     LIMIT 1`
  ).bind(user.id).first();

  if (!first) {
    return { error: json({ error: 'No workspace', code: 'NO_WORKSPACE' }, 403) };
  }

  return {
    workspace: {
      id: first.id,
      name: first.name,
      slug: first.slug,
      plan: first.plan,
      settings: first.settings,
    },
    role: first.member_role || user.role || 'viewer',
  };
}

export function hasPermission(role, permission) {
  const perms = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.viewer;
  return perms.includes(permission);
}

export function requirePermission(role, permission) {
  if (!hasPermission(role, permission)) {
    return json({ error: 'Forbidden', code: 'FORBIDDEN', permission }, 403);
  }
  return null;
}

export async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return {};
  }
}

export function newId(prefix = '') {
  const id = crypto.randomUUID().replace(/-/g, '').slice(0, 16);
  return prefix ? `${prefix}_${id}` : id;
}

/** Static agent catalog (Workers cannot load agents-v2 Node modules). */
export const AGENT_CATALOG = [
  { id: 'strategy', name: 'Strategy Agent', description: 'Campaign strategy and positioning', capabilities: ['plan'] },
  { id: 'research', name: 'Research Agent', description: 'Market and competitor research', capabilities: ['research'] },
  { id: 'content-text', name: 'Content Text', description: 'Copy and captions', capabilities: ['write'] },
  { id: 'content-visual', name: 'Content Visual', description: 'Creative briefs', capabilities: ['visual'] },
  { id: 'kol-outreach', name: 'KOL Outreach', description: 'Outreach email drafting', capabilities: ['email'] },
  { id: 'publisher', name: 'Publisher', description: 'Scheduled publishing', capabilities: ['publish'] },
  { id: 'community', name: 'Community', description: 'Community replies', capabilities: ['moderate'] },
  { id: 'ads', name: 'Ads Agent', description: 'Ad creative suggestions', capabilities: ['ads'] },
];
