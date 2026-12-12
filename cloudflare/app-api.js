/**
 * Critical post-login SPA APIs for Cloudflare Workers + D1.
 * Workspace-scoped. Agent execution / scrapers / email send return 501.
 */

import {
  json,
  resolveSessionUser,
  resolveWorkspace,
  requirePermission,
  hasPermission,
  ROLE_PERMISSIONS,
  readJson,
  newId,
  AGENT_CATALOG,
  PUBLISH_PLATFORM_CATALOG,
  sanitizePlatformConnection,
} from './workspace-api.js';

async function withAuth(env, request, permission, handler) {
  const user = await resolveSessionUser(env, request);
  if (!user) return json({ error: 'Unauthorized' }, 401);

  const wsResult = await resolveWorkspace(env, request, user);
  if (wsResult.error) return wsResult.error;

  if (permission) {
    const denied = requirePermission(wsResult.role, permission);
    if (denied) return denied;
  }

  return handler({ user, workspace: wsResult.workspace, role: wsResult.role });
}

function parseMaybeJson(value) {
  if (value == null || value === '') return value;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** Express-compatible campaign row for the Campaigns SPA. */
function formatCampaign(row, stats = null) {
  if (!row) return row;
  const platforms = parseMaybeJson(row.platforms) || [];
  return {
    ...row,
    brief: row.description || '',
    platforms,
    filter_criteria: parseMaybeJson(row.filter_criteria) || {},
    target_platforms: parseMaybeJson(row.target_platforms) || platforms,
    kol_total: stats ? (stats.total || 0) : (row.kol_total || 0),
    kol_approved: stats ? (stats.approved || 0) : (row.kol_approved || 0),
  };
}

async function loadCampaignKolStats(db, workspaceId) {
  const { results } = await db.prepare(
    `SELECT campaign_id,
            COUNT(*) AS total,
            SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved
     FROM kols
     WHERE workspace_id = ?
     GROUP BY campaign_id`
  ).bind(workspaceId).all();
  const map = new Map();
  for (const row of results || []) {
    map.set(row.campaign_id, {
      total: Number(row.total) || 0,
      approved: Number(row.approved) || 0,
    });
  }
  return map;
}

async function campaignAttachmentCounts(db, campaignId, workspaceId) {
  const contacts = await db.prepare(
    `SELECT COUNT(*) AS n FROM contacts WHERE campaign_id = ? AND workspace_id = ?`
  ).bind(campaignId, workspaceId).first();
  const jobs = await db.prepare(
    `SELECT COUNT(*) AS n FROM pipeline_jobs WHERE campaign_id = ? AND workspace_id = ?`
  ).bind(campaignId, workspaceId).first();
  return {
    contacts: Number(contacts?.n) || 0,
    jobs: Number(jobs?.n) || 0,
  };
}

/** Soft-archive (status=archived). Blocks when contacts or pipeline jobs remain. */
async function softArchiveCampaign(db, campaignId, workspaceId) {
  const existing = await db.prepare(
    `SELECT id, status FROM campaigns WHERE id = ? AND workspace_id = ?`
  ).bind(campaignId, workspaceId).first();
  if (!existing) return { error: json({ error: 'Campaign not found' }, 404) };
  if (existing.status === 'archived') {
    return { ok: json({ success: true, status: 'archived', id: campaignId }) };
  }
  const counts = await campaignAttachmentCounts(db, campaignId, workspaceId);
  if (counts.contacts > 0 || counts.jobs > 0) {
    return {
      error: json({
        error: 'Cannot archive campaign while jobs or contacts are still attached',
        code: 'CAMPAIGN_HAS_ATTACHMENTS',
        contacts: counts.contacts,
        jobs: counts.jobs,
      }, 409),
    };
  }
  const now = new Date().toISOString();
  await db.prepare(
    `UPDATE campaigns SET status = 'archived', updated_at = ? WHERE id = ? AND workspace_id = ?`
  ).bind(now, campaignId, workspaceId).run();
  return { ok: json({ success: true, status: 'archived', id: campaignId }) };
}

/** Hard-delete a campaign. Same attachment guard as soft-archive. */
async function hardDeleteCampaign(db, campaignId, workspaceId) {
  const existing = await db.prepare(
    `SELECT id FROM campaigns WHERE id = ? AND workspace_id = ?`
  ).bind(campaignId, workspaceId).first();
  if (!existing) return { error: json({ error: 'Campaign not found' }, 404) };
  const counts = await campaignAttachmentCounts(db, campaignId, workspaceId);
  if (counts.contacts > 0 || counts.jobs > 0) {
    return {
      error: json({
        error: 'Cannot delete campaign while jobs or contacts are still attached',
        code: 'CAMPAIGN_HAS_ATTACHMENTS',
        contacts: counts.contacts,
        jobs: counts.jobs,
      }, 409),
    };
  }
  const result = await db.prepare(
    `DELETE FROM campaigns WHERE id = ? AND workspace_id = ?`
  ).bind(campaignId, workspaceId).run();
  if (!result.meta?.changes) return { error: json({ error: 'Campaign not found' }, 404) };
  return { ok: json({ success: true, deleted: true, id: campaignId }) };
}

/** Deterministic stub plan when LLM keys are unavailable on Workers. */
function stubConductorPlan(goal) {
  const g = String(goal || '').trim() || 'Untitled goal';
  return {
    steps: [
      {
        id: 's1',
        agent: 'research',
        stage: 'research',
        input: { topic: g, notes: 'Workers stub — expand research once LLM is configured' },
        dependsOn: [],
        humanApproval: false,
        notes: 'Gather market / audience context',
      },
      {
        id: 's2',
        agent: 'strategy',
        stage: 'strategy',
        input: { goal: g },
        dependsOn: ['s1'],
        humanApproval: false,
        notes: 'Lock positioning from research',
      },
      {
        id: 's3',
        agent: 'content-text',
        stage: 'draft',
        input: { brief: g },
        dependsOn: ['s2'],
        humanApproval: false,
        notes: 'Draft primary copy',
      },
      {
        id: 's4',
        agent: 'kol-outreach',
        stage: 'review',
        input: { campaign_goal: g },
        dependsOn: ['s3'],
        humanApproval: true,
        notes: 'Prepare outreach drafts (approval required before send)',
      },
    ],
    stages: ['research', 'strategy', 'draft', 'review'],
    rationale: `Stub plan for "${g.slice(0, 120)}" generated on Cloudflare Workers without an LLM. Review steps, then run on Node/Containers when agents are available.`,
    humanApprovalGates: ['before kol-outreach send'],
    estimatedCostUsdCents: 0,
    estimatedDurationMinutes: 5,
    stub: true,
    runtime: 'workers',
  };
}

function estimateStubPlan(plan) {
  const steps = plan?.steps?.length || 0;
  return { totalUsdCents: plan?.estimatedCostUsdCents || 0, totalQuotaUnits: steps };
}

function formatConductorPlanSummary(row) {
  if (!row) return row;
  return {
    id: row.id,
    goal: row.goal,
    status: row.status,
    created_at: row.created_at,
    approved_at: row.approved_at,
    completed_at: row.completed_at,
    created_by: row.created_by,
  };
}

function formatConductorPlanDetail(row) {
  if (!row) return row;
  const planObj = parseMaybeJson(row.plan) || { steps: [] };
  return {
    ...row,
    plan: planObj,
    estimate: estimateStubPlan(planObj),
  };
}

/**
 * Attachment check for soft-archive:
 * - active build/run statuses count as jobs
 * - stepResults / runIds in plan JSON count as runs
 */
function conductorAttachmentCounts(row) {
  const status = row?.status || '';
  const active = status === 'running' || status === 'building' ? 1 : 0;
  const planObj = parseMaybeJson(row?.plan) || {};
  const stepResults = Array.isArray(planObj.stepResults) ? planObj.stepResults : [];
  const runIds = stepResults.map((s) => s?.runId).filter(Boolean);
  return {
    jobs: active,
    runs: Math.max(stepResults.length, runIds.length),
    status,
  };
}

async function softArchiveConductorPlan(db, planId, workspaceId) {
  const existing = await db.prepare(
    `SELECT id, status, plan FROM conductor_plans WHERE id = ? AND workspace_id = ?`
  ).bind(planId, workspaceId).first();
  if (!existing) return { error: json({ error: 'Plan not found' }, 404) };
  if (existing.status === 'archived') {
    return { ok: json({ success: true, status: 'archived', id: planId }) };
  }
  const counts = conductorAttachmentCounts(existing);
  if (counts.jobs > 0 || counts.runs > 0) {
    return {
      error: json({
        error: 'Cannot archive plan while runs or jobs are still attached',
        code: 'CONDUCTOR_HAS_ATTACHMENTS',
        runs: counts.runs,
        jobs: counts.jobs,
        status: counts.status,
      }, 409),
    };
  }
  await db.prepare(
    `UPDATE conductor_plans SET status = 'archived' WHERE id = ? AND workspace_id = ?`
  ).bind(planId, workspaceId).run();
  return { ok: json({ success: true, status: 'archived', id: planId }) };
}

/** Hard-delete a conductor plan. Same attachment guard as soft-archive. */
async function hardDeleteConductorPlan(db, planId, workspaceId) {
  const existing = await db.prepare(
    `SELECT id, status, plan FROM conductor_plans WHERE id = ? AND workspace_id = ?`
  ).bind(planId, workspaceId).first();
  if (!existing) return { error: json({ error: 'Plan not found' }, 404) };
  const counts = conductorAttachmentCounts(existing);
  if (counts.jobs > 0 || counts.runs > 0) {
    return {
      error: json({
        error: 'Cannot delete plan while runs or jobs are still attached',
        code: 'CONDUCTOR_HAS_ATTACHMENTS',
        runs: counts.runs,
        jobs: counts.jobs,
        status: counts.status,
      }, 409),
    };
  }
  const result = await db.prepare(
    `DELETE FROM conductor_plans WHERE id = ? AND workspace_id = ?`
  ).bind(planId, workspaceId).run();
  if (!result.meta?.changes) return { error: json({ error: 'Plan not found' }, 404) };
  return { ok: json({ success: true, deleted: true, id: planId }) };
}

async function persistConductorPlan(env, { workspace, user, goal, status = 'pending_approval', plan = null }) {
  const planObj = plan || stubConductorPlan(goal);
  const planId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO conductor_plans (id, workspace_id, goal, plan, status, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).bind(planId, workspace.id, goal, JSON.stringify(planObj), status, user.id).run();
  try {
    await env.DB.prepare(
      `INSERT INTO agent_runs (id, workspace_id, agent_id, user_id, input, status, cost_usd_cents, input_tokens, output_tokens, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`
    ).bind(
      crypto.randomUUID(),
      workspace.id,
      'conductor',
      user.id,
      JSON.stringify({ goal, stub: true, planId }),
      'complete',
      0,
      0,
      0
    ).run();
  } catch { /* ignore */ }
  return {
    planId,
    plan: planObj,
    estimate: estimateStubPlan(planObj),
    cost: { usdCents: 0, inputTokens: 0, outputTokens: 0, stub: true },
  };
}

/**
 * @returns {Promise<Response|null>} null if not handled
 */
export async function handleAppApi(request, env, path) {
  const method = request.method.toUpperCase();

  // ---- Auth permissions / roles (SPA gating) ----
  if (method === 'GET' && path === '/api/auth/permissions') {
    return withAuth(env, request, null, async ({ role }) => {
      const permissions = ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.viewer;
      return json({ role, permissions });
    });
  }

  if (method === 'GET' && path === '/api/auth/roles') {
    return json({ roles: ['admin', 'editor', 'viewer'] });
  }

  // ---- Workspaces list / current ----
  if (method === 'GET' && path === '/api/workspaces') {
    return withAuth(env, request, null, async ({ user }) => {
      const { results } = await env.DB.prepare(
        `SELECT w.id, w.name, w.slug, w.plan, wm.role
         FROM workspace_members wm
         JOIN workspaces w ON w.id = wm.workspace_id
         WHERE wm.user_id = ?
         ORDER BY wm.joined_at ASC`
      ).bind(user.id).all();
      return json({ workspaces: results || [] });
    });
  }

  if (method === 'GET' && path === '/api/workspaces/current') {
    return withAuth(env, request, null, async ({ workspace, role }) => {
      return json({ workspace, role });
    });
  }

  // ---- Campaigns ----
  // Soft-archive via POST …/archive; hard DELETE removes the row. Both block on contacts/jobs.

  if (method === 'GET' && path === '/api/campaigns') {
    return withAuth(env, request, 'campaign.read', async ({ workspace }) => {
      const url = new URL(request.url);
      const statusFilter = (url.searchParams.get('status') || '').toLowerCase();
      let sql = `SELECT * FROM campaigns WHERE workspace_id = ?`;
      const binds = [workspace.id];
      if (statusFilter === 'archived') {
        sql += ` AND status = 'archived'`;
      } else if (statusFilter === 'active' || statusFilter === 'open') {
        sql += ` AND (status IS NULL OR status != 'archived')`;
      }
      sql += ` ORDER BY created_at DESC`;
      const { results } = await env.DB.prepare(sql).bind(...binds).all();
      const statsMap = await loadCampaignKolStats(env.DB, workspace.id);
      const rows = (results || []).map((c) => formatCampaign(c, statsMap.get(c.id)));
      return json(rows);
    });
  }

  if (method === 'POST' && path === '/api/campaigns') {
    return withAuth(env, request, 'campaign.create', async ({ workspace }) => {
      const body = await readJson(request);
      const name = (body.name || '').trim();
      if (!name) return json({ error: 'name is required' }, 400);
      const id = newId('camp');
      const now = new Date().toISOString();
      const platforms = body.platforms || body.target_platforms || [];
      const description = body.description ?? body.brief ?? body.product_desc ?? null;
      const startDate = body.start_date || body.startDate || null;
      const endDate = body.end_date || body.endDate || null;
      await env.DB.prepare(
        `INSERT INTO campaigns (
           id, workspace_id, name, description, platforms, daily_target, filter_criteria,
           budget, status, product_name, product_desc, target_platforms,
           start_date, end_date, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        id,
        workspace.id,
        name,
        description,
        JSON.stringify(platforms),
        body.daily_target ?? 10,
        JSON.stringify(body.filter_criteria || {}),
        body.budget ?? 0,
        body.status || 'active',
        body.product_name || null,
        body.product_desc || null,
        JSON.stringify(platforms),
        startDate,
        endDate,
        now,
        now
      ).run();
      const row = await env.DB.prepare(
        `SELECT * FROM campaigns WHERE id = ? AND workspace_id = ?`
      ).bind(id, workspace.id).first();
      return json(formatCampaign(row, { total: 0, approved: 0 }), 201);
    });
  }

  const campaignArchiveMatch = path.match(/^\/api\/campaigns\/([^/]+)\/archive$/);
  if (campaignArchiveMatch && method === 'POST') {
    const campaignId = decodeURIComponent(campaignArchiveMatch[1]);
    return withAuth(env, request, 'campaign.delete', async ({ workspace }) => {
      const result = await softArchiveCampaign(env.DB, campaignId, workspace.id);
      return result.error || result.ok;
    });
  }

  const campaignMatch = path.match(/^\/api\/campaigns\/([^/]+)$/);
  if (campaignMatch) {
    const campaignId = decodeURIComponent(campaignMatch[1]);
    if (method === 'GET') {
      return withAuth(env, request, 'campaign.read', async ({ workspace }) => {
        const row = await env.DB.prepare(
          `SELECT * FROM campaigns WHERE id = ? AND workspace_id = ?`
        ).bind(campaignId, workspace.id).first();
        if (!row) return json({ error: 'Campaign not found' }, 404);
        const statsMap = await loadCampaignKolStats(env.DB, workspace.id);
        return json(formatCampaign(row, statsMap.get(row.id)));
      });
    }
    if (method === 'PUT' || method === 'PATCH') {
      return withAuth(env, request, 'campaign.update', async ({ workspace }) => {
        const body = await readJson(request);
        const existing = await env.DB.prepare(
          `SELECT id, status FROM campaigns WHERE id = ? AND workspace_id = ?`
        ).bind(campaignId, workspace.id).first();
        if (!existing) return json({ error: 'Campaign not found' }, 404);

        // Soft-archive via status field uses the same attachment guard.
        if (body.status === 'archived' && existing.status !== 'archived') {
          const result = await softArchiveCampaign(env.DB, campaignId, workspace.id);
          if (result.error) return result.error;
        }

        const platformsJson = body.platforms != null || body.target_platforms != null
          ? JSON.stringify(body.platforms || body.target_platforms)
          : null;
        const description = body.description !== undefined
          ? body.description
          : (body.brief !== undefined ? body.brief : null);
        const startDate = body.start_date !== undefined
          ? body.start_date
          : (body.startDate !== undefined ? body.startDate : null);
        const endDate = body.end_date !== undefined
          ? body.end_date
          : (body.endDate !== undefined ? body.endDate : null);
        // Empty string clears dates; null means leave unchanged (COALESCE).
        const startBind = startDate === '' ? '' : startDate;
        const endBind = endDate === '' ? '' : endDate;

        await env.DB.prepare(
          `UPDATE campaigns SET
             name = COALESCE(?, name),
             description = COALESCE(?, description),
             platforms = COALESCE(?, platforms),
             daily_target = COALESCE(?, daily_target),
             filter_criteria = COALESCE(?, filter_criteria),
             product_name = COALESCE(?, product_name),
             product_desc = COALESCE(?, product_desc),
             target_platforms = COALESCE(?, target_platforms),
             budget = COALESCE(?, budget),
             status = COALESCE(?, status),
             start_date = CASE WHEN ? IS NOT NULL THEN ? ELSE start_date END,
             end_date = CASE WHEN ? IS NOT NULL THEN ? ELSE end_date END,
             updated_at = ?
           WHERE id = ? AND workspace_id = ?`
        ).bind(
          body.name ?? null,
          description,
          platformsJson,
          body.daily_target ?? null,
          body.filter_criteria != null ? JSON.stringify(body.filter_criteria) : null,
          body.product_name ?? null,
          body.product_desc ?? null,
          platformsJson,
          body.budget ?? null,
          body.status === 'archived' ? 'archived' : (body.status ?? null),
          startBind,
          startBind === '' ? null : startBind,
          endBind,
          endBind === '' ? null : endBind,
          new Date().toISOString(),
          campaignId,
          workspace.id
        ).run();
        const row = await env.DB.prepare(
          `SELECT * FROM campaigns WHERE id = ? AND workspace_id = ?`
        ).bind(campaignId, workspace.id).first();
        const statsMap = await loadCampaignKolStats(env.DB, workspace.id);
        return json(formatCampaign(row, statsMap.get(row?.id)));
      });
    }
    if (method === 'DELETE') {
      return withAuth(env, request, 'campaign.delete', async ({ workspace }) => {
        const result = await hardDeleteCampaign(env.DB, campaignId, workspace.id);
        return result.error || result.ok;
      });
    }
  }

  // ---- Pipeline jobs ----
  if (method === 'GET' && path === '/api/pipeline/jobs') {
    return withAuth(env, request, 'contact.read', async ({ workspace }) => {
      const { results } = await env.DB.prepare(
        `SELECT pj.*, kd.display_name, kd.avatar_url, kd.followers, kd.engagement_rate, kd.avg_views, kd.category
         FROM pipeline_jobs pj
         LEFT JOIN kol_database kd ON pj.kol_database_id = kd.id
         WHERE pj.workspace_id = ?
         ORDER BY pj.created_at DESC`
      ).bind(workspace.id).all();
      return json(results || []);
    });
  }

  const pipelineJobMatch = path.match(/^\/api\/pipeline\/jobs\/([^/]+)$/);
  if (pipelineJobMatch && method === 'GET') {
    const jobId = decodeURIComponent(pipelineJobMatch[1]);
    return withAuth(env, request, 'contact.read', async ({ workspace }) => {
      const job = await env.DB.prepare(
        `SELECT pj.*, kd.display_name, kd.avatar_url, kd.followers, kd.engagement_rate, kd.avg_views, kd.category, kd.bio, kd.email as kol_email
         FROM pipeline_jobs pj
         LEFT JOIN kol_database kd ON pj.kol_database_id = kd.id
         WHERE pj.id = ? AND pj.workspace_id = ?`
      ).bind(jobId, workspace.id).first();
      if (!job) return json({ error: 'Job not found' }, 404);
      if (job.scrape_result) job.scrape_result = parseMaybeJson(job.scrape_result);
      return json(job);
    });
  }

  // ---- Discovery ----
  if (method === 'GET' && path === '/api/discovery/platforms') {
    return withAuth(env, request, 'data.read', async () => {
      return json({
        platforms: [
          { id: 'youtube', configured: false, requires: 'YOUTUBE_API_KEY' },
          { id: 'instagram', configured: false, requires: 'APIFY_TOKEN' },
          { id: 'tiktok', configured: false, requires: 'APIFY_TOKEN' },
        ],
      });
    });
  }

  if (method === 'GET' && path === '/api/discovery/jobs') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      const { results } = await env.DB.prepare(
        `SELECT * FROM discovery_jobs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50`
      ).bind(workspace.id).all();
      return json(results || []);
    });
  }

  if (method === 'POST' && path === '/api/discovery/search') {
    return withAuth(env, request, 'data.write', async () => {
      return json({
        error: 'Discovery search requires scrapers/Apify — not available on Workers',
        code: 'WORKERS_UNSUPPORTED',
        hint: 'Run discovery on Node/Cloud Run or Containers',
      }, 501);
    });
  }

  // ---- Email queue stats (no BullMQ on Workers — empty-safe) ----
  if (method === 'GET' && path === '/api/email-queue/stats') {
    return withAuth(env, request, 'contact.read', async () => {
      return json({
        waiting: 0,
        active: 0,
        completed: 0,
        failed: 0,
        delayed: 0,
        paused: 0,
        runtime: 'workers',
        note: 'In-process/BullMQ queue not available on Workers',
      });
    });
  }

  // ---- Outreach tasks ----
  if (method === 'GET' && path === '/api/outreach/tasks') {
    return withAuth(env, request, 'contact.read', async ({ workspace }) => {
      try {
        const pending = await env.DB.prepare(
          `SELECT c.id, c.status, c.send_error, c.bounce_reason, c.sent_at, c.delivered_at,
                  c.last_opened_at, c.reply_at, c.send_attempts, c.email_subject,
                  c.last_send_attempt_at, c.campaign_id,
                  k.display_name, k.username, k.email as kol_email, k.platform, k.avatar_url,
                  cam.name as campaign_name
           FROM contacts c
           JOIN kols k ON c.kol_id = k.id AND k.workspace_id = c.workspace_id
           LEFT JOIN campaigns cam ON c.campaign_id = cam.id
           WHERE c.workspace_id = ?
             AND c.status IN ('pending', 'sending', 'failed', 'bounced')
           ORDER BY c.created_at DESC
           LIMIT 100`
        ).bind(workspace.id).all();
        const scheduled = await env.DB.prepare(
          `SELECT c.id, c.status, c.email_subject, c.scheduled_send_at, c.campaign_id,
                  k.display_name, k.username, k.email as kol_email, k.platform, k.avatar_url,
                  cam.name as campaign_name
           FROM contacts c
           JOIN kols k ON c.kol_id = k.id AND k.workspace_id = c.workspace_id
           LEFT JOIN campaigns cam ON c.campaign_id = cam.id
           WHERE c.workspace_id = ?
             AND c.scheduled_send_at IS NOT NULL
             AND c.sent_at IS NULL
           ORDER BY c.scheduled_send_at ASC
           LIMIT 100`
        ).bind(workspace.id).all();
        const recent = await env.DB.prepare(
          `SELECT c.id, c.status, c.sent_at, c.delivered_at, c.first_opened_at, c.last_opened_at,
                  c.reply_at, c.email_subject, c.campaign_id,
                  k.display_name, k.username, k.email as kol_email, k.platform, k.avatar_url,
                  cam.name as campaign_name
           FROM contacts c
           JOIN kols k ON c.kol_id = k.id AND k.workspace_id = c.workspace_id
           LEFT JOIN campaigns cam ON c.campaign_id = cam.id
           WHERE c.workspace_id = ?
             AND c.status IN ('sent', 'delivered', 'opened')
           ORDER BY c.created_at DESC
           LIMIT 30`
        ).bind(workspace.id).all();
        return json({
          pending: pending.results || [],
          scheduled: scheduled.results || [],
          recent: recent.results || [],
        });
      } catch (e) {
        // Tables/columns may still be incomplete — return empty boards so SPA loads
        return json({ pending: [], scheduled: [], recent: [], warning: String(e?.message || e) });
      }
    });
  }

  // ---- Contacts / KOLs (list) ----
  if (method === 'GET' && path === '/api/contacts') {
    return withAuth(env, request, 'contact.read', async ({ workspace }) => {
      const { results } = await env.DB.prepare(
        `SELECT c.*, k.display_name, k.username, k.email as kol_email, k.platform, k.avatar_url
         FROM contacts c
         LEFT JOIN kols k ON c.kol_id = k.id AND k.workspace_id = c.workspace_id
         WHERE c.workspace_id = ?
         ORDER BY c.created_at DESC
         LIMIT 200`
      ).bind(workspace.id).all();
      return json(results || []);
    });
  }

  if (method === 'GET' && path === '/api/kols') {
    return withAuth(env, request, 'kol.read', async ({ workspace }) => {
      const { results } = await env.DB.prepare(
        `SELECT * FROM kols WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 200`
      ).bind(workspace.id).all();
      return json(results || []);
    });
  }

  if (method === 'GET' && path === '/api/kol-database') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      const { results } = await env.DB.prepare(
        `SELECT * FROM kol_database WHERE workspace_id = ? ORDER BY followers DESC LIMIT 200`
      ).bind(workspace.id).all();
      return json(results || []);
    });
  }

  if (method === 'GET' && path === '/api/kol-database/api-status') {
    return withAuth(env, request, 'data.read', async () => {
      return json({
        youtube: { configured: false },
        apify: { configured: false },
        hunter: { configured: false },
        runtime: 'workers',
        note: 'Scrapers unavailable on Workers',
      });
    });
  }

  // Campaign-scoped KOLs / contacts
  const campaignKolsMatch = path.match(/^\/api\/campaigns\/([^/]+)\/kols$/);
  if (campaignKolsMatch && method === 'GET') {
    const campaignId = decodeURIComponent(campaignKolsMatch[1]);
    return withAuth(env, request, 'kol.read', async ({ workspace }) => {
      const { results } = await env.DB.prepare(
        `SELECT * FROM kols WHERE workspace_id = ? AND campaign_id = ? ORDER BY collected_at DESC`
      ).bind(workspace.id, campaignId).all();
      const kols = (results || []).map((k) => ({
        ...k,
        contact_info: parseMaybeJson(k.contact_info) || {},
      }));
      return json(kols);
    });
  }

  const campaignRoiMatch = path.match(/^\/api\/campaigns\/([^/]+)\/roi$/);
  if (campaignRoiMatch && method === 'GET') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      const campaignId = decodeURIComponent(campaignRoiMatch[1]);
      const campaign = await env.DB.prepare(
        `SELECT id, name, status, budget FROM campaigns WHERE id = ? AND workspace_id = ?`
      ).bind(campaignId, workspace.id).first();
      if (!campaign) return json({ error: 'Campaign not found' }, 404);

      const asNum = (v) => parseInt(v, 10) || 0;
      const rate = (num, denom) => (denom > 0 ? ((num / denom) * 100).toFixed(1) : '0.0');

      // Prefer real D1 aggregates; fall back to zeros if tables/cols missing.
      let funnelRow = {};
      let kolByStatus = {};
      let contentPerf = {};
      let timeline = [];
      try {
        funnelRow = await env.DB.prepare(
          `SELECT
             COUNT(*) as total,
             SUM(CASE WHEN status='draft' THEN 1 ELSE 0 END) as drafts,
             SUM(CASE WHEN scheduled_send_at IS NOT NULL AND sent_at IS NULL THEN 1 ELSE 0 END) as scheduled,
             SUM(CASE WHEN status IN ('sent','delivered','opened','replied','bounced','failed') THEN 1 ELSE 0 END) as sent,
             SUM(CASE WHEN status IN ('delivered','opened','replied') THEN 1 ELSE 0 END) as delivered,
             SUM(CASE WHEN status IN ('opened','replied') THEN 1 ELSE 0 END) as opened,
             SUM(CASE WHEN status='replied' THEN 1 ELSE 0 END) as replied,
             SUM(CASE WHEN status IN ('bounced','failed') THEN 1 ELSE 0 END) as bounced_or_failed,
             SUM(CASE WHEN contract_status='signed' THEN 1 ELSE 0 END) as signed,
             SUM(CASE WHEN content_status='published' OR content_status='approved' THEN 1 ELSE 0 END) as content_done,
             SUM(CASE WHEN payment_status='paid' THEN 1 ELSE 0 END) as paid,
             COALESCE(SUM(payment_amount), 0) as total_spent
           FROM contacts WHERE campaign_id = ? AND workspace_id = ?`
        ).bind(campaignId, workspace.id).first() || {};
      } catch { /* zero funnel */ }

      try {
        const { results: kolRows } = await env.DB.prepare(
          `SELECT status, COUNT(*) as count, AVG(ai_score) as avg_score,
                  SUM(followers) as total_followers, AVG(engagement_rate) as avg_engagement,
                  SUM(avg_views) as total_avg_views, AVG(estimated_cpm) as avg_cpm
           FROM kols WHERE campaign_id = ? AND workspace_id = ? GROUP BY status`
        ).bind(campaignId, workspace.id).all();
        for (const r of kolRows || []) {
          kolByStatus[r.status] = {
            count: asNum(r.count),
            avgScore: r.avg_score != null ? Number(r.avg_score).toFixed(1) : null,
            totalFollowers: asNum(r.total_followers),
            avgEngagement: r.avg_engagement != null ? Number(r.avg_engagement).toFixed(2) : null,
            totalAvgViews: asNum(r.total_avg_views),
            avgCpm: r.avg_cpm != null ? Number(r.avg_cpm).toFixed(2) : null,
          };
        }
      } catch { /* empty kols */ }

      try {
        contentPerf = await env.DB.prepare(
          `SELECT
             COUNT(*) as count,
             COALESCE(SUM(views), 0) as total_views,
             COALESCE(SUM(likes), 0) as total_likes,
             COALESCE(SUM(comments), 0) as total_comments,
             COALESCE(SUM(shares), 0) as total_shares
           FROM content_data WHERE workspace_id = ? AND content_url IN (
             SELECT content_url FROM contacts
             WHERE campaign_id = ? AND workspace_id = ? AND content_url IS NOT NULL
           )`
        ).bind(workspace.id, campaignId, workspace.id).first() || {};
      } catch { /* zero content */ }

      try {
        const cutoff30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
          .toISOString().slice(0, 19).replace('T', ' ');
        const { results: tlRows } = await env.DB.prepare(
          `SELECT date(sent_at) as day, 'sent' as kind, COUNT(*) as n
           FROM contacts
           WHERE campaign_id = ? AND workspace_id = ? AND sent_at IS NOT NULL AND sent_at >= ?
           GROUP BY date(sent_at)
           UNION ALL
           SELECT date(reply_at) as day, 'replied' as kind, COUNT(*) as n
           FROM contacts
           WHERE campaign_id = ? AND workspace_id = ? AND reply_at IS NOT NULL AND reply_at >= ?
           GROUP BY date(reply_at)`
        ).bind(campaignId, workspace.id, cutoff30d, campaignId, workspace.id, cutoff30d).all();
        const timelineMap = {};
        for (const r of tlRows || []) {
          if (!r.day) continue;
          if (!timelineMap[r.day]) timelineMap[r.day] = { day: r.day, sent: 0, delivered: 0, opened: 0, replied: 0, failed: 0 };
          const k = r.kind === 'bounced' ? 'failed' : r.kind;
          timelineMap[r.day][k] = (timelineMap[r.day][k] || 0) + asNum(r.n);
        }
        timeline = Object.values(timelineMap).sort((a, b) => String(a.day).localeCompare(String(b.day)));
      } catch { /* empty timeline */ }

      const totalContacts = asNum(funnelRow.total);
      const sent = asNum(funnelRow.sent);
      const delivered = asNum(funnelRow.delivered);
      const opened = asNum(funnelRow.opened);
      const replied = asNum(funnelRow.replied);
      const bouncedOrFailed = asNum(funnelRow.bounced_or_failed);
      const signed = asNum(funnelRow.signed);
      const contentDone = asNum(funnelRow.content_done);
      const paid = asNum(funnelRow.paid);
      const totalSpent = Number(funnelRow.total_spent) || 0;
      const budget = Number(campaign.budget) || 0;
      const totalViews = asNum(contentPerf.total_views);
      const totalEngagement =
        asNum(contentPerf.total_likes) + asNum(contentPerf.total_comments) + asNum(contentPerf.total_shares);
      const effectiveCpm = totalViews > 0 && totalSpent > 0
        ? ((totalSpent / totalViews) * 1000).toFixed(2)
        : null;

      // Express getCampaignRoi shape — every nested field the SPA reads.
      return json({
        campaign: {
          id: campaign.id,
          name: campaign.name,
          status: campaign.status || 'active',
          budget,
          budget_spent: totalSpent,
          budget_remaining: Math.max(0, budget - totalSpent),
          budget_utilization: budget > 0 ? ((totalSpent / budget) * 100).toFixed(1) : null,
        },
        kols: {
          byStatus: kolByStatus,
          total: Object.values(kolByStatus).reduce((s, x) => s + (x.count || 0), 0),
        },
        funnel: {
          total_contacts: totalContacts,
          drafts: asNum(funnelRow.drafts),
          scheduled: asNum(funnelRow.scheduled),
          sent_or_beyond: sent,
          delivered,
          opened,
          replied,
          bounced_or_failed: bouncedOrFailed,
          signed_contracts: signed,
          content_done: contentDone,
          paid,
          rates: {
            delivery_rate: rate(delivered, sent),
            open_rate: rate(opened, delivered),
            reply_rate: rate(replied, sent),
            bounce_rate: rate(bouncedOrFailed, sent),
            contract_rate: rate(signed, replied),
            completion_rate: rate(contentDone, signed),
            payment_rate: rate(paid, contentDone),
          },
        },
        content_performance: {
          content_count: asNum(contentPerf.count),
          total_views: totalViews,
          total_likes: asNum(contentPerf.total_likes),
          total_comments: asNum(contentPerf.total_comments),
          total_shares: asNum(contentPerf.total_shares),
          total_engagement: totalEngagement,
          engagement_rate: totalViews > 0 ? ((totalEngagement / totalViews) * 100).toFixed(2) : '0.00',
        },
        roi: {
          total_spent: totalSpent,
          cost_per_signed_contract: signed > 0 ? (totalSpent / signed).toFixed(2) : null,
          cost_per_completed: contentDone > 0 ? (totalSpent / contentDone).toFixed(2) : null,
          effective_cpm: effectiveCpm,
        },
        email_timeline: timeline,
      });
    });
  }

  const campaignContactsMatch = path.match(/^\/api\/campaigns\/([^/]+)\/contacts$/);
  if (campaignContactsMatch && method === 'GET') {
    const campaignId = decodeURIComponent(campaignContactsMatch[1]);
    return withAuth(env, request, 'contact.read', async ({ workspace }) => {
      const { results } = await env.DB.prepare(
        `SELECT c.*, k.display_name, k.username, k.email as kol_email, k.platform, k.avatar_url
         FROM contacts c
         LEFT JOIN kols k ON c.kol_id = k.id AND k.workspace_id = c.workspace_id
         WHERE c.workspace_id = ? AND c.campaign_id = ?
         ORDER BY c.created_at DESC`
      ).bind(workspace.id, campaignId).all();
      return json(results || []);
    });
  }

  if (method === 'GET' && path === '/api/data/content') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT * FROM content_data WHERE workspace_id = ? ORDER BY publish_date DESC LIMIT 200`
        ).bind(workspace.id).all();
        return json(results || []);
      } catch {
        return json([]);
      }
    });
  }

  if (method === 'GET' && path === '/api/mailboxes') {
    return withAuth(env, request, 'data.read', async () => {
      return json({
        items: [],
        envFallback: { hasResend: false, hasSmtp: false, fromEmail: null },
      });
    });
  }

  if (method === 'GET' && path === '/api/mailboxes/oauth/gmail/status') {
    return withAuth(env, request, 'data.read', async () => {
      return json({ configured: false });
    });
  }

  if (method === 'POST' && path === '/api/mailboxes/oauth/gmail/init') {
    return withAuth(env, request, 'mailbox.manage', async () => {
      return json({
        error: 'Gmail OAuth not configured on Workers deployment',
        code: 'WORKERS_UNSUPPORTED',
      }, 501);
    });
  }

  if (method === 'GET' && path === '/api/agents/runs') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT * FROM agent_runs WHERE workspace_id = ? ORDER BY started_at DESC LIMIT 50`
        ).bind(workspace.id).all();
        return json({ runs: results || [] });
      } catch {
        return json({ runs: [] });
      }
    });
  }

  // ---- Conductor plans CRUD ----
  // List/create/edit/soft-archive (POST …/archive) + hard DELETE without LLM.
  // Build Plan (/plan, /plan/start) still persists a Workers stub (full LLM not available).
  // Agent step execution stays stubbed; true LLM agent run remains 501 elsewhere.

  if (method === 'GET' && path === '/api/conductor/plans') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const url = new URL(request.url);
        const statusFilter = (url.searchParams.get('status') || '').toLowerCase();
        let sql = `SELECT id, goal, status, created_at, approved_at, completed_at, created_by
                   FROM conductor_plans WHERE workspace_id = ?`;
        const binds = [workspace.id];
        if (statusFilter === 'archived') {
          sql += ` AND status = 'archived'`;
        } else if (statusFilter === 'active' || statusFilter === 'open') {
          sql += ` AND (status IS NULL OR status != 'archived')`;
        } else if (!statusFilter) {
          // Default list hides archived (campaign CRUD pattern).
          sql += ` AND (status IS NULL OR status != 'archived')`;
        }
        sql += ` ORDER BY created_at DESC LIMIT 50`;
        const { results } = await env.DB.prepare(sql).bind(...binds).all();
        return json({ plans: (results || []).map(formatConductorPlanSummary) });
      } catch {
        return json({ plans: [] });
      }
    });
  }

  // Explicit CRUD create (draft/stub plan — no LLM).
  if (method === 'POST' && path === '/api/conductor/plans') {
    return withAuth(env, request, 'agent.run', async ({ workspace, user }) => {
      const body = await readJson(request);
      const goal = String(body.goal || '').trim();
      if (!goal) return json({ error: 'goal is required' }, 400);
      try {
        const status = body.status === 'draft' ? 'draft' : 'pending_approval';
        let planObj = null;
        if (body.plan && typeof body.plan === 'object') {
          planObj = body.plan;
        } else if (body.rationale || body.notes) {
          planObj = stubConductorPlan(goal);
          if (body.rationale) planObj.rationale = String(body.rationale);
          if (body.notes) planObj.notes = String(body.notes);
        }
        const saved = await persistConductorPlan(env, {
          workspace,
          user,
          goal,
          status,
          plan: planObj,
        });
        const row = await env.DB.prepare(
          `SELECT * FROM conductor_plans WHERE id = ? AND workspace_id = ?`
        ).bind(saved.planId, workspace.id).first();
        return json({
          ...formatConductorPlanDetail(row),
          planId: saved.planId,
          cost: saved.cost,
          estimate: saved.estimate,
        }, 201);
      } catch (e) {
        return json({ error: String(e?.message || e) }, 500);
      }
    });
  }

  // Build Plan (SSE start) — persist stub immediately so poll fallback succeeds.
  if (method === 'POST' && path === '/api/conductor/plan/start') {
    return withAuth(env, request, 'agent.run', async ({ workspace, user }) => {
      const body = await readJson(request);
      const goal = String(body.goal || '').trim();
      if (!goal) return json({ error: 'goal is required' }, 400);
      try {
        const saved = await persistConductorPlan(env, { workspace, user, goal, status: 'pending_approval' });
        return json({ planId: saved.planId, status: 'building', stub: true });
      } catch (e) {
        return json({ error: String(e?.message || e) }, 500);
      }
    });
  }

  // Build Plan (blocking fallback) — Workers stub, not full LLM.
  if (method === 'POST' && path === '/api/conductor/plan') {
    return withAuth(env, request, 'agent.run', async ({ workspace, user }) => {
      const body = await readJson(request);
      const goal = String(body.goal || '').trim();
      if (!goal) return json({ error: 'goal is required' }, 400);
      try {
        const saved = await persistConductorPlan(env, { workspace, user, goal });
        return json({
          planId: saved.planId,
          plan: saved.plan,
          cost: saved.cost,
          estimate: saved.estimate,
          stub: true,
        });
      } catch (e) {
        return json({ error: String(e?.message || e) }, 500);
      }
    });
  }

  const conductorArchiveMatch = path.match(/^\/api\/conductor\/plans\/([^/]+)\/archive$/);
  if (conductorArchiveMatch && method === 'POST') {
    const planId = decodeURIComponent(conductorArchiveMatch[1]);
    return withAuth(env, request, 'agent.run', async ({ workspace }) => {
      const result = await softArchiveConductorPlan(env.DB, planId, workspace.id);
      return result.error || result.ok;
    });
  }

  const conductorPlanMatch = path.match(/^\/api\/conductor\/plans\/([^/]+)$/);
  if (conductorPlanMatch) {
    const planId = decodeURIComponent(conductorPlanMatch[1]);
    if (method === 'GET') {
      return withAuth(env, request, 'data.read', async ({ workspace }) => {
        const row = await env.DB.prepare(
          `SELECT * FROM conductor_plans WHERE id = ? AND workspace_id = ?`
        ).bind(planId, workspace.id).first();
        if (!row) return json({ error: 'Plan not found' }, 404);
        return json(formatConductorPlanDetail(row));
      });
    }
    if (method === 'PUT' || method === 'PATCH') {
      return withAuth(env, request, 'agent.run', async ({ workspace }) => {
        const body = await readJson(request);
        const existing = await env.DB.prepare(
          `SELECT * FROM conductor_plans WHERE id = ? AND workspace_id = ?`
        ).bind(planId, workspace.id).first();
        if (!existing) return json({ error: 'Plan not found' }, 404);
        if (existing.status === 'archived') {
          return json({ error: 'Archived plans cannot be edited', code: 'CONDUCTOR_ARCHIVED' }, 409);
        }

        if (body.status === 'archived' && existing.status !== 'archived') {
          const result = await softArchiveConductorPlan(env.DB, planId, workspace.id);
          if (result.error) return result.error;
        }

        const nextGoal = body.goal != null ? String(body.goal).trim() : null;
        if (nextGoal !== null && !nextGoal) return json({ error: 'goal is required' }, 400);

        let nextPlanJson = null;
        if (body.plan && typeof body.plan === 'object') {
          nextPlanJson = JSON.stringify(body.plan);
        } else if (body.rationale != null || body.notes != null) {
          const planObj = parseMaybeJson(existing.plan) || stubConductorPlan(nextGoal || existing.goal);
          if (body.rationale != null) planObj.rationale = String(body.rationale);
          if (body.notes != null) planObj.notes = String(body.notes);
          nextPlanJson = JSON.stringify(planObj);
        }

        const nextStatus = body.status === 'archived'
          ? 'archived'
          : (body.status != null ? String(body.status) : null);

        await env.DB.prepare(
          `UPDATE conductor_plans SET
             goal = COALESCE(?, goal),
             plan = COALESCE(?, plan),
             status = COALESCE(?, status)
           WHERE id = ? AND workspace_id = ?`
        ).bind(
          nextGoal,
          nextPlanJson,
          nextStatus,
          planId,
          workspace.id
        ).run();

        const row = await env.DB.prepare(
          `SELECT * FROM conductor_plans WHERE id = ? AND workspace_id = ?`
        ).bind(planId, workspace.id).first();
        return json(formatConductorPlanDetail(row));
      });
    }
    if (method === 'DELETE') {
      return withAuth(env, request, 'agent.run', async ({ workspace }) => {
        const result = await hardDeleteConductorPlan(env.DB, planId, workspace.id);
        return result.error || result.ok;
      });
    }
  }

  if (method === 'POST' && path.match(/^\/api\/conductor\/plans\/[^/]+\/run$/)) {
    return withAuth(env, request, 'agent.run', async ({ workspace }) => {
      const planId = decodeURIComponent(path.split('/')[4]);
      const row = await env.DB.prepare(
        `SELECT id, status FROM conductor_plans WHERE id = ? AND workspace_id = ?`
      ).bind(planId, workspace.id).first();
      if (!row) return json({ error: 'Plan not found' }, 404);
      if (row.status === 'archived') {
        return json({ error: 'Archived plans cannot be run', code: 'CONDUCTOR_ARCHIVED' }, 409);
      }
      // Mark approved but do not execute agents on Workers.
      await env.DB.prepare(
        `UPDATE conductor_plans SET status='approved', approved_at=CURRENT_TIMESTAMP WHERE id=? AND workspace_id=?`
      ).bind(planId, workspace.id).run();
      return json({
        success: true,
        planId,
        status: 'approved',
        note: 'Plan approved on Workers; agent step execution requires Node/Containers',
        stub: true,
      });
    });
  }

  // SSE not supported as a durable stream on this cut — return 204-ish empty
  // so EventSource errors and client falls back to polling.
  if (method === 'GET' && path.match(/^\/api\/conductor\/plans\/[^/]+\/stream$/)) {
    return withAuth(env, request, 'data.read', async () => {
      return new Response('', {
        status: 204,
        headers: { 'cache-control': 'no-store' },
      });
    });
  }

  // ---- Global search ----
  if (method === 'GET' && path === '/api/search') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      const url = new URL(request.url);
      const q = String(url.searchParams.get('q') || '').trim();
      if (!q) return json({ kols: [], contacts: [], campaigns: [] });
      const like = `%${q.replace(/[%_]/g, '')}%`;
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '5', 10) || 5, 20);

      const [kols, contacts, campaigns] = await Promise.all([
        env.DB.prepare(
          `SELECT id, platform, username, display_name, followers
           FROM kol_database
           WHERE workspace_id = ?
             AND (LOWER(IFNULL(username,'')) LIKE LOWER(?) OR LOWER(IFNULL(display_name,'')) LIKE LOWER(?))
           ORDER BY followers DESC
           LIMIT ?`
        ).bind(workspace.id, like, like, limit).all().then((r) => r.results || []).catch(() => []),
        env.DB.prepare(
          `SELECT c.id, c.kol_id, k.username AS kol_username, k.email AS kol_email, c.status, c.campaign_id
           FROM contacts c
           JOIN kols k ON k.id = c.kol_id AND k.workspace_id = c.workspace_id
           WHERE c.workspace_id = ?
             AND (LOWER(IFNULL(k.username,'')) LIKE LOWER(?) OR LOWER(IFNULL(k.email,'')) LIKE LOWER(?) OR LOWER(IFNULL(k.display_name,'')) LIKE LOWER(?))
           ORDER BY c.created_at DESC
           LIMIT ?`
        ).bind(workspace.id, like, like, like, limit).all().then((r) => r.results || []).catch(() => []),
        env.DB.prepare(
          `SELECT id, name, status
           FROM campaigns
           WHERE workspace_id = ? AND LOWER(IFNULL(name,'')) LIKE LOWER(?)
           ORDER BY created_at DESC
           LIMIT ?`
        ).bind(workspace.id, like, limit).all().then((r) => r.results || []).catch(() => []),
      ]);

      return json({ kols, contacts, campaigns });
    });
  }

  // ---- Agents (catalog + cost; no execution) ----
  if (method === 'GET' && path === '/api/agents') {
    return withAuth(env, request, 'data.read', async () => {
      return json({ agents: AGENT_CATALOG });
    });
  }

  if (method === 'GET' && path === '/api/agents/cost') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const dayStart = new Date();
        dayStart.setUTCHours(0, 0, 0, 0);
        const dayEnd = new Date(dayStart);
        dayEnd.setUTCDate(dayEnd.getUTCDate() + 1);
        const all = await env.DB.prepare(
          `SELECT COUNT(*) as runs, COALESCE(SUM(cost_usd_cents),0) as cents,
                  COALESCE(SUM(input_tokens),0) as in_t, COALESCE(SUM(output_tokens),0) as out_t
           FROM agent_runs WHERE workspace_id = ?`
        ).bind(workspace.id).first();
        const todayRow = await env.DB.prepare(
          `SELECT COUNT(*) as runs, COALESCE(SUM(cost_usd_cents),0) as cents
           FROM agent_runs WHERE workspace_id = ? AND started_at >= ? AND started_at < ?`
        ).bind(workspace.id, dayStart.toISOString(), dayEnd.toISOString()).first();
        const byAgent = await env.DB.prepare(
          `SELECT agent_id, COUNT(*) as runs, COALESCE(SUM(cost_usd_cents),0) as cents
           FROM agent_runs WHERE workspace_id = ? GROUP BY agent_id ORDER BY cents DESC`
        ).bind(workspace.id).all();
        return json({
          lifetime: {
            runs: parseInt(all?.runs, 10) || 0,
            usdCents: parseInt(all?.cents, 10) || 0,
            inputTokens: parseInt(all?.in_t, 10) || 0,
            outputTokens: parseInt(all?.out_t, 10) || 0,
          },
          today: {
            runs: parseInt(todayRow?.runs, 10) || 0,
            usdCents: parseInt(todayRow?.cents, 10) || 0,
          },
          byAgent: (byAgent.results || []).map((r) => ({
            agent_id: r.agent_id,
            runs: parseInt(r.runs, 10) || 0,
            usdCents: parseInt(r.cents, 10) || 0,
          })),
          llmStats: { note: 'LLM stats unavailable on Workers cut' },
        });
      } catch {
        return json({
          lifetime: { runs: 0, usdCents: 0, inputTokens: 0, outputTokens: 0 },
          today: { runs: 0, usdCents: 0 },
          byAgent: [],
          llmStats: {},
        });
      }
    });
  }

  if (method === 'POST' && path.match(/^\/api\/agents\/[^/]+\/run$/)) {
    return withAuth(env, request, 'agent.run', async () => {
      return json({
        error: 'Agent execution requires Node runtime (LLM + scrapers)',
        code: 'WORKERS_UNSUPPORTED',
      }, 501);
    });
  }

  // ---- Analytics + usage ledger (Analytics page) ----
  if (method === 'GET' && path === '/api/analytics/agents') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT agent_id,
                  COUNT(*) as total_runs,
                  SUM(CASE WHEN status = 'complete' THEN 1 ELSE 0 END) as complete_runs,
                  SUM(CASE WHEN status = 'error' THEN 1 ELSE 0 END) as error_runs,
                  COALESCE(SUM(cost_usd_cents), 0) as total_cents,
                  COALESCE(SUM(input_tokens), 0) as input_tokens,
                  COALESCE(SUM(output_tokens), 0) as output_tokens,
                  COALESCE(AVG(duration_ms), 0) as avg_duration_ms
           FROM agent_runs
           WHERE workspace_id = ?
           GROUP BY agent_id
           ORDER BY total_runs DESC`
        ).bind(workspace.id).all();
        const byAgent = (results || []).map((r) => {
          const total = parseInt(r.total_runs, 10) || 0;
          const complete = parseInt(r.complete_runs, 10) || 0;
          return {
            agent_id: r.agent_id,
            total_runs: total,
            complete_runs: complete,
            error_runs: parseInt(r.error_runs, 10) || 0,
            total_usd_cents: parseInt(r.total_cents, 10) || 0,
            input_tokens: parseInt(r.input_tokens, 10) || 0,
            output_tokens: parseInt(r.output_tokens, 10) || 0,
            avg_duration_ms: Math.round(parseFloat(r.avg_duration_ms) || 0),
            success_rate: total > 0 ? complete / total : 0,
          };
        });
        return json({ byAgent });
      } catch {
        return json({ byAgent: [] });
      }
    });
  }

  if (method === 'GET' && path === '/api/analytics/platforms') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT platforms, status FROM scheduled_publishes WHERE workspace_id = ?`
        ).bind(workspace.id).all();
        const perPlatform = {};
        for (const row of results || []) {
          let list = [];
          try { list = JSON.parse(row.platforms); } catch { list = []; }
          if (!Array.isArray(list)) list = [];
          for (const p of list) {
            perPlatform[p] = perPlatform[p] || { complete: 0, error: 0, pending: 0, cancelled: 0, running: 0 };
            perPlatform[p][row.status] = (perPlatform[p][row.status] || 0) + 1;
          }
        }
        const byPlatform = Object.entries(perPlatform).map(([platform, counts]) => {
          const total = Object.values(counts).reduce((a, b) => a + b, 0);
          return {
            platform,
            ...counts,
            total,
            successRate: counts.complete / Math.max(1, total),
          };
        });
        return json({ byPlatform });
      } catch {
        return json({ byPlatform: [] });
      }
    });
  }

  if (method === 'GET' && path === '/api/analytics/presets') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT id, name, type, agent_id, use_count, created_at
           FROM prompt_presets WHERE workspace_id = ?
           ORDER BY use_count DESC, created_at DESC`
        ).bind(workspace.id).all();
        return json({ presets: results || [] });
      } catch {
        return json({ presets: [] });
      }
    });
  }

  if (method === 'GET' && path === '/api/analytics/content') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT type, status, COUNT(*) as c
           FROM content_pieces WHERE workspace_id = ?
           GROUP BY type, status`
        ).bind(workspace.id).all();
        const byType = {};
        for (const r of results || []) {
          byType[r.type] = byType[r.type] || {};
          byType[r.type][r.status] = parseInt(r.c, 10) || 0;
        }
        return json({ byType });
      } catch {
        return json({ byType: {} });
      }
    });
  }

  if (method === 'GET' && path === '/api/usage') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      const url = new URL(request.url);
      let months = parseInt(url.searchParams.get('months') || '6', 10);
      if (!Number.isFinite(months) || months < 1) months = 6;
      if (months > 24) months = 24;
      const agentId = url.searchParams.get('agent') || null;

      const now = new Date();
      const monthList = [];
      for (let i = months - 1; i >= 0; i--) {
        const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
        monthList.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
      }
      const cutoffDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (months - 1), 1));
      const cutoff = cutoffDate.toISOString().slice(0, 19).replace('T', ' ');

      const emptyBucket = (extra = {}) => ({
        runs: 0, input_tokens: 0, output_tokens: 0, usd_cents: 0, ...extra,
      });

      try {
        let sql = `SELECT agent_id, started_at, cost_usd_cents, input_tokens, output_tokens
                   FROM agent_runs WHERE workspace_id = ? AND started_at >= ?`;
        const binds = [workspace.id, cutoff];
        if (agentId) {
          sql += ' AND agent_id = ?';
          binds.push(agentId);
        }
        sql += ' ORDER BY started_at DESC LIMIT 5000';
        const { results } = await env.DB.prepare(sql).bind(...binds).all();
        const raw = results || [];

        const cells = new Map();
        const byMonthMap = new Map();
        const byAgentMap = new Map();
        const total = emptyBucket();
        const asInt = (v) => {
          const n = parseInt(v, 10);
          return Number.isFinite(n) ? n : 0;
        };
        const add = (b, row) => {
          b.runs += 1;
          b.input_tokens += asInt(row.input_tokens);
          b.output_tokens += asInt(row.output_tokens);
          b.usd_cents += asInt(row.cost_usd_cents);
        };

        for (const row of raw) {
          const m = String(row.started_at || '').match(/^(\d{4})-(\d{2})/);
          if (!m) continue;
          const month = `${m[1]}-${m[2]}`;
          const agent = row.agent_id || 'unknown';
          const cellKey = `${month}\0${agent}`;
          if (!cells.has(cellKey)) cells.set(cellKey, emptyBucket({ month, agent_id: agent }));
          add(cells.get(cellKey), row);
          if (!byMonthMap.has(month)) byMonthMap.set(month, emptyBucket({ month }));
          add(byMonthMap.get(month), row);
          if (!byAgentMap.has(agent)) byAgentMap.set(agent, emptyBucket({ agent_id: agent }));
          add(byAgentMap.get(agent), row);
          add(total, row);
        }

        return json({
          workspace_id: workspace.id,
          window: { months, from: cutoff, agent_id: agentId },
          truncated: raw.length >= 5000,
          months: monthList,
          rows: [...cells.values()].sort(
            (a, b) => a.month.localeCompare(b.month) || b.usd_cents - a.usd_cents || a.agent_id.localeCompare(b.agent_id)
          ),
          byMonth: monthList.map((m) => byMonthMap.get(m) || emptyBucket({ month: m })),
          byAgent: [...byAgentMap.values()].sort(
            (a, b) => b.usd_cents - a.usd_cents || b.runs - a.runs || a.agent_id.localeCompare(b.agent_id)
          ),
          total,
        });
      } catch {
        return json({
          workspace_id: workspace.id,
          window: { months, from: cutoff, agent_id: agentId },
          truncated: false,
          months: monthList,
          rows: [],
          byMonth: monthList.map((m) => emptyBucket({ month: m })),
          byAgent: [],
          total: emptyBucket(),
        });
      }
    });
  }

  // ---- Publish platforms (Connections page) ----
  if (method === 'GET' && path === '/api/publish/platforms') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      let connectedMap = {};
      try {
        const { results } = await env.DB.prepare(
          `SELECT * FROM platform_connections WHERE workspace_id = ?`
        ).bind(workspace.id).all();
        for (const row of results || []) {
          connectedMap[row.platform] = sanitizePlatformConnection(row);
        }
      } catch {
        connectedMap = {};
      }
      return json({
        platforms: PUBLISH_PLATFORM_CATALOG.map((p) => ({
          ...p,
          connection: connectedMap[p.id] || null,
        })),
      });
    });
  }

  if (method === 'DELETE' && path.match(/^\/api\/publish\/platforms\/[^/]+$/)) {
    const platform = decodeURIComponent(path.split('/').pop());
    return withAuth(env, request, 'connection.manage', async ({ workspace }) => {
      try {
        const result = await env.DB.prepare(
          `DELETE FROM platform_connections WHERE workspace_id = ? AND platform = ?`
        ).bind(workspace.id, platform).run();
        if (!result.meta?.changes) return json({ error: 'Not connected' }, 404);
        return json({ success: true });
      } catch (e) {
        return json({ error: String(e?.message || e) }, 500);
      }
    });
  }

  if (method === 'POST' && path.match(/^\/api\/publish\/oauth\/[^/]+\/init$/)) {
    return withAuth(env, request, 'connection.manage', async () => {
      return json({
        error: 'Social OAuth connect is not configured on Workers (missing client credentials / callback host)',
        code: 'WORKERS_UNSUPPORTED',
      }, 501);
    });
  }

  if (method === 'POST' && path.match(/^\/api\/publish\/connect\/[^/]+$/)) {
    return withAuth(env, request, 'connection.manage', async () => {
      return json({
        error: 'API-key platform connect needs encrypted credential storage — not wired on Workers cut yet',
        code: 'WORKERS_UNSUPPORTED',
      }, 501);
    });
  }

  if (method === 'POST' && path.match(/^\/api\/publish\/direct\/[^/]+$/)) {
    return withAuth(env, request, 'content.create', async () => {
      return json({
        error: 'Direct publish requires platform credentials + Node publish adapters',
        code: 'WORKERS_UNSUPPORTED',
      }, 501);
    });
  }

  // ---- Scheduled publishes (Calendar page: GET /api/scheduled-publishes) ----
  if (method === 'GET' && path === '/api/scheduled-publishes') {
    return withAuth(env, request, 'content.read', async ({ workspace }) => {
      const url = new URL(request.url);
      const status = url.searchParams.get('status');
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '100', 10) || 100, 500);
      try {
        let sql = 'SELECT * FROM scheduled_publishes WHERE workspace_id = ?';
        const binds = [workspace.id];
        if (status) {
          sql += ' AND status = ?';
          binds.push(status);
        }
        sql += ' ORDER BY scheduled_at DESC LIMIT ?';
        binds.push(limit);
        const { results } = await env.DB.prepare(sql).bind(...binds).all();
        const items = (results || []).map((r) => ({
          ...r,
          platforms: parseMaybeJson(r.platforms) || [],
          content_snapshot: parseMaybeJson(r.content_snapshot) || {},
          result: r.result ? parseMaybeJson(r.result) : null,
        }));
        return json({ items });
      } catch (e) {
        // Table missing → empty calendar so SPA loads
        return json({ items: [], warning: String(e?.message || e) });
      }
    });
  }

  if (method === 'DELETE' && path.match(/^\/api\/scheduled-publishes\/[^/]+$/)) {
    const id = decodeURIComponent(path.split('/').pop());
    return withAuth(env, request, 'content.delete', async ({ workspace }) => {
      try {
        const result = await env.DB.prepare(
          `UPDATE scheduled_publishes SET status='cancelled'
           WHERE id = ? AND workspace_id = ? AND status = 'pending'`
        ).bind(id, workspace.id).run();
        if (!result.meta?.changes) {
          return json({ error: 'Not found or not cancellable' }, 404);
        }
        return json({ success: true });
      } catch (e) {
        return json({ error: String(e?.message || e) }, 500);
      }
    });
  }

  if (method === 'POST' && path === '/api/scheduled-publishes') {
    return withAuth(env, request, 'content.create', async ({ workspace, user }) => {
      const body = await readJson(request);
      const platforms = body.platforms;
      if (!Array.isArray(platforms) || platforms.length === 0) {
        return json({ error: 'platforms[] is required' }, 400);
      }
      if (!body.scheduled_at) return json({ error: 'scheduled_at is required (ISO)' }, 400);
      const when = new Date(body.scheduled_at);
      if (Number.isNaN(when.getTime())) return json({ error: 'Invalid scheduled_at' }, 400);

      let snapshot = body.content || null;
      if (!snapshot && body.content_piece_id) {
        const piece = await env.DB.prepare(
          `SELECT * FROM content_pieces WHERE id = ? AND workspace_id = ?`
        ).bind(body.content_piece_id, workspace.id).first();
        if (!piece) return json({ error: 'content_piece not found in this workspace' }, 404);
        snapshot = {
          title: piece.title,
          body: piece.body,
          type: piece.type,
          metadata: parseMaybeJson(piece.metadata) || {},
        };
      }
      if (!snapshot) return json({ error: 'Provide either content_piece_id or inline content' }, 400);

      const id = newId('spub');
      try {
        await env.DB.prepare(
          `INSERT INTO scheduled_publishes
             (id, workspace_id, content_piece_id, platforms, content_snapshot, scheduled_at, mode, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id,
          workspace.id,
          body.content_piece_id || null,
          JSON.stringify(platforms),
          JSON.stringify(snapshot),
          when.toISOString(),
          body.mode || 'intent',
          user.id || null
        ).run();
        return json({ id, scheduled_at: when.toISOString() }, 201);
      } catch (e) {
        return json({
          error: 'Scheduled publish write failed (table/runtime)',
          detail: String(e?.message || e),
          code: 'WORKERS_UNSUPPORTED',
        }, 501);
      }
    });
  }

  if (method === 'POST' && path === '/api/scheduled-publishes/tick') {
    return withAuth(env, request, 'content.read', async () => {
      return json({
        error: 'Publish tick needs Node schedulers / Queues',
        code: 'WORKERS_UNSUPPORTED',
      }, 501);
    });
  }

  // ---- Content / brand voices / inbox empty-safe stubs ----
  if (method === 'GET' && path === '/api/content-pieces') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT * FROM content_pieces WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 100`
        ).bind(workspace.id).all();
        return json(results || []);
      } catch {
        return json([]);
      }
    });
  }

  if (method === 'GET' && path === '/api/brand-voices') {
    return withAuth(env, request, 'data.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT * FROM brand_voices WHERE workspace_id = ? ORDER BY created_at DESC`
        ).bind(workspace.id).all();
        return json(results || []);
      } catch {
        return json([]);
      }
    });
  }

  // Legacy alias — SPA uses /api/inbox-messages (below).
  if (method === 'GET' && path === '/api/inbox') {
    return withAuth(env, request, 'contact.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT id, platform, kind, external_id, thread_id, author_handle, author_name,
                  author_avatar_url, text, url, sentiment, priority, status, assignee_user_id,
                  draft_reply, replied_at, occurred_at, fetched_at, tags
           FROM inbox_messages WHERE workspace_id = ?
           ORDER BY COALESCE(occurred_at, fetched_at) DESC LIMIT 100`
        ).bind(workspace.id).all();
        return json({
          messages: (results || []).map(mapInboxRow),
          count: (results || []).length,
          by_status: {},
        });
      } catch {
        return json({ messages: [], count: 0, by_status: {} });
      }
    });
  }

  function mapInboxRow(r) {
    let tags = [];
    try {
      tags = typeof r.tags === 'string' ? JSON.parse(r.tags || '[]') : (r.tags || []);
    } catch { tags = []; }
    return {
      id: r.id,
      platform: r.platform || '',
      kind: r.kind || 'comment',
      external_id: r.external_id || null,
      thread_id: r.thread_id || null,
      author_handle: r.author_handle || r.author || '',
      author_name: r.author_name || '',
      author_avatar_url: r.author_avatar_url || '',
      text: r.text || r.body || '',
      url: r.url || '',
      sentiment: r.sentiment || null,
      priority: r.priority || 'normal',
      status: r.status || 'open',
      assignee_user_id: r.assignee_user_id || null,
      draft_reply: r.draft_reply || '',
      replied_at: r.replied_at || null,
      occurred_at: r.occurred_at || null,
      fetched_at: r.fetched_at || null,
      tags: Array.isArray(tags) ? tags : [],
    };
  }

  // Community Inbox — list + status chips (empty OK; Apify sync / agent run stay 501)
  if (method === 'GET' && path === '/api/inbox-messages') {
    return withAuth(env, request, 'contact.read', async ({ workspace }) => {
      const url = new URL(request.url);
      const clauses = ['workspace_id = ?'];
      const params = [workspace.id];
      for (const col of ['status', 'platform', 'priority', 'sentiment']) {
        const v = (url.searchParams.get(col) || '').trim();
        if (v) { clauses.push(`${col} = ?`); params.push(v); }
      }
      const limitRaw = parseInt(url.searchParams.get('limit') || '50', 10);
      const offsetRaw = parseInt(url.searchParams.get('offset') || '0', 10);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 50;
      const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;

      try {
        const listParams = [...params, limit, offset];
        const { results } = await env.DB.prepare(
          `SELECT id, platform, kind, external_id, thread_id, author_handle, author_name,
                  author_avatar_url, text, url, sentiment, priority, status, assignee_user_id,
                  draft_reply, replied_at, occurred_at, fetched_at, tags
           FROM inbox_messages
           WHERE ${clauses.join(' AND ')}
           ORDER BY COALESCE(occurred_at, fetched_at) DESC
           LIMIT ? OFFSET ?`
        ).bind(...listParams).all();

        const { results: countRows } = await env.DB.prepare(
          `SELECT status, COUNT(*) AS c FROM inbox_messages WHERE workspace_id = ? GROUP BY status`
        ).bind(workspace.id).all();
        const byStatus = {};
        for (const row of countRows || []) {
          byStatus[row.status || 'open'] = parseInt(row.c, 10) || 0;
        }

        const messages = (results || []).map(mapInboxRow);
        return json({ messages, count: messages.length, by_status: byStatus });
      } catch {
        return json({ messages: [], count: 0, by_status: {} });
      }
    });
  }

  const inboxPatchMatch = path.match(/^\/api\/inbox-messages\/([^/]+)$/);
  if (inboxPatchMatch && method === 'PATCH') {
    return withAuth(env, request, 'contact.update', async ({ workspace }) => {
      const id = decodeURIComponent(inboxPatchMatch[1]);
      const body = await readJson(request);
      const allowed = ['status', 'priority', 'assignee_user_id', 'draft_reply', 'sentiment'];
      const sets = [];
      const params = [];
      for (const col of allowed) {
        if (body[col] !== undefined) { sets.push(`${col} = ?`); params.push(body[col]); }
      }
      if (sets.length === 0) return json({ error: 'No updatable fields provided' }, 400);
      if (body.status === 'resolved' && body.mark_replied) {
        sets.push('replied_at = CURRENT_TIMESTAMP');
      }
      params.push(id, workspace.id);
      try {
        const result = await env.DB.prepare(
          `UPDATE inbox_messages SET ${sets.join(', ')} WHERE id = ? AND workspace_id = ?`
        ).bind(...params).run();
        if ((result.meta?.changes || 0) === 0) {
          return json({ error: 'inbox_message not found' }, 404);
        }
        return json({ success: true });
      } catch (e) {
        return json({ error: String(e?.message || e) }, 500);
      }
    });
  }

  if (method === 'POST' && path === '/api/inbox-messages/sync-apify') {
    return withAuth(env, request, 'data.read', async () => json({
      error: 'Inbox Apify sync needs Node/Containers (Apify actors)',
      code: 'WORKERS_UNSUPPORTED',
    }, 501));
  }

  if (method === 'GET' && (path === '/api/email-templates' || path === '/api/email-templates/all')) {
    return withAuth(env, request, 'contact.read', async ({ workspace }) => {
      try {
        const { results } = await env.DB.prepare(
          `SELECT * FROM email_templates WHERE workspace_id = ? OR is_builtin = 1 ORDER BY name ASC`
        ).bind(workspace.id).all();
        return json(results || []);
      } catch {
        return json([]);
      }
    });
  }

  // ---- Creator Marketplace (public-profile fields ONLY; no contact leak) ----
  function toPublicCreator(row) {
    if (!row) return null;
    return {
      id: row.id,
      platform: row.platform,
      username: row.username,
      display_name: row.display_name || row.username,
      avatar_url: row.avatar_url || '',
      profile_url: row.profile_url || '',
      followers: Number(row.followers) || 0,
      engagement_rate: Number(row.engagement_rate) || 0,
      category: row.category || '',
      source: row.source || 'public_profile',
      listed_at: row.contributed_at || row.created_at || null,
      is_sample: Number(row.is_sample) === 1,
    };
  }

  if (method === 'GET' && path === '/api/marketplace/creators') {
    return withAuth(env, request, 'kol.read', async () => {
      const url = new URL(request.url);
      const platform = (url.searchParams.get('platform') || '').trim();
      const category = (url.searchParams.get('category') || '').trim();
      const q = (url.searchParams.get('q') || '').trim();
      const minFollowers = parseInt(url.searchParams.get('min_followers') || '', 10);
      const sortKey = url.searchParams.get('sort') || 'followers';
      const limitRaw = parseInt(url.searchParams.get('limit') || '24', 10);
      const offsetRaw = parseInt(url.searchParams.get('offset') || '0', 10);
      const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 100) : 24;
      const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? offsetRaw : 0;
      const orderBy = ({
        followers: 'followers DESC, username ASC',
        engagement: 'engagement_rate DESC, username ASC',
        recent: 'contributed_at DESC, username ASC',
      })[sortKey] || 'followers DESC, username ASC';

      const clauses = [];
      const params = [];
      if (platform) {
        clauses.push('LOWER(platform) = ?');
        params.push(platform.toLowerCase());
      }
      if (category) {
        clauses.push('LOWER(category) = ?');
        params.push(category.toLowerCase());
      }
      if (Number.isFinite(minFollowers) && minFollowers > 0) {
        clauses.push('followers >= ?');
        params.push(minFollowers);
      }
      if (q) {
        const needle = `%${q.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        clauses.push("(LOWER(username) LIKE ? ESCAPE '\\' OR LOWER(display_name) LIKE ? ESCAPE '\\')");
        params.push(needle, needle);
      }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const projection =
        'SELECT id, platform, username, display_name, avatar_url, profile_url, ' +
        'followers, engagement_rate, category, source, contributed_at, is_sample';

      try {
        const listStmt = env.DB.prepare(
          `${projection} FROM creators_public ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`
        ).bind(...params, limit, offset);
        const countStmt = env.DB.prepare(
          `SELECT COUNT(*) as count FROM creators_public ${where}`
        ).bind(...params);
        const catsStmt = env.DB.prepare(
          "SELECT DISTINCT category FROM creators_public WHERE category IS NOT NULL AND category <> '' ORDER BY category LIMIT 60"
        );
        const sampleStmt = env.DB.prepare(
          'SELECT 1 as present FROM creators_public WHERE is_sample = 1 LIMIT 1'
        );

        const [page, countRow, cats, sampleRow] = await Promise.all([
          listStmt.all(),
          countStmt.first(),
          catsStmt.all(),
          sampleStmt.first(),
        ]);

        return json({
          items: (page.results || []).map(toPublicCreator),
          total: parseInt(countRow?.count, 10) || 0,
          limit,
          offset,
          categories: (cats.results || []).map((r) => r.category).filter(Boolean),
          has_sample: !!sampleRow,
        });
      } catch {
        // Empty catalog OK when table missing / not migrated yet.
        return json({ items: [], total: 0, limit, offset, categories: [], has_sample: false });
      }
    });
  }

  const marketplaceAddMatch = path.match(/^\/api\/marketplace\/creators\/([^/]+)\/add-to-campaign$/);
  if (marketplaceAddMatch && method === 'POST') {
    return withAuth(env, request, 'kol.create', async ({ workspace }) => {
      const creatorId = decodeURIComponent(marketplaceAddMatch[1]);
      const body = await readJson(request);
      const campaignId = body.campaign_id;
      if (!campaignId) return json({ error: 'campaign_id is required' }, 400);

      const creatorRow = await env.DB.prepare(
        `SELECT id, platform, username, display_name, avatar_url, profile_url, followers,
                engagement_rate, category, source, contributed_at, is_sample
         FROM creators_public WHERE id = ?`
      ).bind(creatorId).first();
      if (!creatorRow) return json({ error: 'Creator not found in the marketplace' }, 404);
      const creator = toPublicCreator(creatorRow);
      if (creator.is_sample) {
        return json({
          error: 'Sample creators are demo data and cannot be added to a campaign',
          code: 'SAMPLE_NOT_ADDABLE',
        }, 400);
      }

      const campaign = await env.DB.prepare(
        `SELECT id FROM campaigns WHERE id = ? AND workspace_id = ?`
      ).bind(campaignId, workspace.id).first();
      if (!campaign) return json({ error: 'Campaign not found' }, 404);

      const existing = await env.DB.prepare(
        `SELECT id FROM kols WHERE workspace_id = ? AND campaign_id = ? AND platform = ? AND username = ?`
      ).bind(workspace.id, campaignId, creator.platform, creator.username).first();
      if (existing) {
        return json({
          error: 'This creator is already in the campaign',
          code: 'ALREADY_IN_CAMPAIGN',
          id: existing.id,
        }, 409);
      }

      const kolId = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO kols (id, workspace_id, campaign_id, platform, username, display_name,
          avatar_url, followers, engagement_rate, category, profile_url, email, contact_info, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '{}', 'pending')`
      ).bind(
        kolId,
        workspace.id,
        campaignId,
        creator.platform,
        creator.username,
        creator.display_name || creator.username,
        creator.avatar_url || '',
        Number(creator.followers) || 0,
        Number(creator.engagement_rate) || 0,
        creator.category || '',
        creator.profile_url || ''
      ).run();

      return json({
        id: kolId,
        campaign_id: campaignId,
        platform: creator.platform,
        username: creator.username,
        status: 'pending',
      });
    });
  }

  if (method === 'POST' && path === '/api/marketplace/contribute') {
    return withAuth(env, request, null, async ({ user, workspace }) => {
      // Platform admin only (users.role), same gate as Express requirePlatformAdmin.
      if (user.role !== 'admin') {
        return json({ error: 'Platform admin required', code: 'FORBIDDEN' }, 403);
      }
      const body = await readJson(request);
      const limit = Math.min(parseInt(body?.limit, 10) || 500, 1000);
      let scraped = [];
      try {
        const { results } = await env.DB.prepare(
          `SELECT id, platform, username, display_name, avatar_url, profile_url,
                  followers, engagement_rate, category
           FROM kol_database
           WHERE workspace_id = ? AND scrape_status = 'complete'
             AND username IS NOT NULL AND username <> ''
           ORDER BY followers DESC LIMIT ?`
        ).bind(workspace.id, limit).all();
        scraped = results || [];
      } catch {
        scraped = [];
      }

      let contributed = 0;
      let refreshed = 0;
      let skipped = 0;
      for (const kol of scraped) {
        const platform = String(kol.platform || '').trim().toLowerCase();
        const username = String(kol.username || '').trim();
        if (!platform || !username) { skipped++; continue; }
        const displayName = kol.display_name || username;
        const avatarUrl = kol.avatar_url || '';
        const profileUrl = kol.profile_url || '';
        const followers = Number(kol.followers) || 0;
        const engagement = Number(kol.engagement_rate) || 0;
        const cat = kol.category || '';

        try {
          const upd = await env.DB.prepare(
            `UPDATE creators_public SET display_name = ?, avatar_url = ?, profile_url = ?,
             followers = ?, engagement_rate = ?, category = ?, contributed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
             WHERE platform = ? AND username = ? AND contributed_by_workspace_id = ? AND is_sample = 0`
          ).bind(
            displayName, avatarUrl, profileUrl, followers, engagement, cat,
            platform, username, workspace.id
          ).run();
          if ((upd.meta?.changes || 0) > 0) { refreshed++; continue; }
        } catch { /* fall through to insert */ }

        try {
          await env.DB.prepare(
            `INSERT INTO creators_public
               (id, platform, username, display_name, avatar_url, profile_url, followers,
                engagement_rate, category, source, contributed_by_workspace_id, is_sample)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'public_profile', ?, 0)`
          ).bind(
            crypto.randomUUID(), platform, username, displayName, avatarUrl, profileUrl,
            followers, engagement, cat, workspace.id
          ).run();
          contributed++;
        } catch {
          skipped++;
        }
      }

      return json({ contributed, refreshed, skipped, total: scraped.length });
    });
  }

  // ---- Platform-admin Apify runs (ops) ----
  // Matches Express: requirePlatformAdmin + list across all workspaces (intentional).
  // No live Apify API on Workers — D1-backed rows only; reap flips stuck running → timeout.
  // CRUD (create/edit/soft-archive/hard-delete) is Workers-side ops tooling; Express only had list+reap.

  const APIFY_STUCK_THRESHOLD_MINUTES = 60;
  const APIFY_RUN_STATUSES = new Set(['pending', 'running', 'succeeded', 'failed', 'timeout']);

  function formatApifyRun(row) {
    if (!row) return null;
    return {
      id: row.id,
      workspace_id: row.workspace_id || null,
      actor_id: row.actor_id,
      run_id: row.run_id || null,
      status: row.status,
      cost_usd: row.cost_usd != null ? Number(row.cost_usd) : 0,
      duration_ms: row.duration_ms != null ? Number(row.duration_ms) : null,
      error_message: row.error_message || null,
      started_at: row.started_at || null,
      finished_at: row.finished_at || null,
      archived: Number(row.archived) === 1,
    };
  }

  async function loadApifyRun(db, id) {
    return db.prepare(
      `SELECT id, workspace_id, actor_id, run_id, status, cost_usd, duration_ms,
              error_message, started_at, finished_at, archived
       FROM apify_runs WHERE id = ?`
    ).bind(id).first();
  }

  /** Soft-archive. Blocks while status is still running. */
  async function softArchiveApifyRun(db, id) {
    const existing = await loadApifyRun(db, id);
    if (!existing) return { error: json({ error: 'Apify run not found' }, 404) };
    if (Number(existing.archived) === 1) {
      return { ok: json(formatApifyRun(existing)) };
    }
    if (existing.status === 'running') {
      return {
        error: json({
          error: 'Cannot archive a still-running Apify run. Reap or wait for completion first.',
          code: 'APIFY_RUN_STILL_RUNNING',
        }, 409),
      };
    }
    await db.prepare(`UPDATE apify_runs SET archived = 1 WHERE id = ?`).bind(id).run();
    const updated = await loadApifyRun(db, id);
    return { ok: json(formatApifyRun(updated)) };
  }

  /** Hard-delete. Same running guard as soft-archive. */
  async function hardDeleteApifyRun(db, id) {
    const existing = await loadApifyRun(db, id);
    if (!existing) return { error: json({ error: 'Apify run not found' }, 404) };
    if (existing.status === 'running') {
      return {
        error: json({
          error: 'Cannot delete a still-running Apify run. Reap or wait for completion first.',
          code: 'APIFY_RUN_STILL_RUNNING',
        }, 409),
      };
    }
    await db.prepare(`DELETE FROM apify_runs WHERE id = ?`).bind(id).run();
    return { ok: json({ ok: true, id }) };
  }

  if (method === 'GET' && path === '/api/admin/apify-runs') {
    return withAuth(env, request, null, async ({ user }) => {
      if (user.role !== 'admin') {
        return json({ error: 'Only platform admins can perform this action' }, 403);
      }
      const url = new URL(request.url);
      const status = (url.searchParams.get('status') || '').trim() || null;
      // archived=0 (default) | 1 | all — soft-archive filter; distinct from run status.
      const archivedParam = (url.searchParams.get('archived') || '0').trim().toLowerCase();
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '100', 10) || 100, 500);
      try {
        let sql = `SELECT id, workspace_id, actor_id, run_id, status, cost_usd, duration_ms,
                          error_message, started_at, finished_at, archived
                   FROM apify_runs WHERE 1=1`;
        const binds = [];
        if (archivedParam === '1' || archivedParam === 'true') {
          sql += ` AND archived = 1`;
        } else if (archivedParam !== 'all') {
          sql += ` AND COALESCE(archived, 0) = 0`;
        }
        if (status) {
          sql += ` AND status = ?`;
          binds.push(status);
        }
        sql += ` ORDER BY started_at DESC LIMIT ?`;
        binds.push(limit);
        const { results } = await env.DB.prepare(sql).bind(...binds).all();
        return json({
          runs: (results || []).map(formatApifyRun),
          threshold_minutes: APIFY_STUCK_THRESHOLD_MINUTES,
        });
      } catch (e) {
        return json({
          runs: [],
          threshold_minutes: APIFY_STUCK_THRESHOLD_MINUTES,
          note: String(e?.message || e),
        });
      }
    });
  }

  if (method === 'POST' && path === '/api/admin/apify-runs/reap') {
    return withAuth(env, request, null, async ({ user }) => {
      if (user.role !== 'admin') {
        return json({ error: 'Only platform admins can perform this action' }, 403);
      }
      const cutoff = new Date(Date.now() - APIFY_STUCK_THRESHOLD_MINUTES * 60 * 1000).toISOString();
      let reaped = 0;
      try {
        const { results } = await env.DB.prepare(
          `SELECT id FROM apify_runs
           WHERE status = 'running' AND COALESCE(archived, 0) = 0 AND started_at < ?`
        ).bind(cutoff).all();
        for (const row of results || []) {
          await env.DB.prepare(
            `UPDATE apify_runs
             SET status = 'timeout',
                 error_message = ?,
                 finished_at = CURRENT_TIMESTAMP
             WHERE id = ?`
          ).bind(`Reaped by watchdog after ${APIFY_STUCK_THRESHOLD_MINUTES} min`, row.id).run();
          reaped++;
        }
      } catch (e) {
        return json({
          reaped: 0,
          cutoff,
          error: String(e?.message || e),
          stub: true,
        });
      }
      return json({ reaped, cutoff, stub: true });
    });
  }

  if (method === 'POST' && path === '/api/admin/apify-runs') {
    return withAuth(env, request, null, async ({ user, workspace }) => {
      if (user.role !== 'admin') {
        return json({ error: 'Only platform admins can perform this action' }, 403);
      }
      const body = await readJson(request);
      const actorId = String(body?.actor_id || '').trim();
      if (!actorId) {
        return json({ error: 'actor_id is required' }, 400);
      }
      let status = String(body?.status || 'pending').trim().toLowerCase();
      if (!APIFY_RUN_STATUSES.has(status)) status = 'pending';
      const id = crypto.randomUUID();
      const workspaceId = body?.workspace_id != null && String(body.workspace_id).trim()
        ? String(body.workspace_id).trim()
        : (workspace?.id || null);
      const runId = body?.run_id != null ? String(body.run_id).trim() || null : null;
      const errorMessage = body?.error_message != null ? String(body.error_message) : null;
      const costUsd = body?.cost_usd != null ? Number(body.cost_usd) || 0 : 0;
      const durationMs = body?.duration_ms != null && body.duration_ms !== ''
        ? parseInt(body.duration_ms, 10)
        : null;
      const finishedAt = (status === 'succeeded' || status === 'failed' || status === 'timeout')
        ? new Date().toISOString()
        : null;
      await env.DB.prepare(
        `INSERT INTO apify_runs
           (id, workspace_id, actor_id, run_id, status, cost_usd, duration_ms,
            error_message, started_at, finished_at, archived)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, 0)`
      ).bind(
        id,
        workspaceId,
        actorId,
        runId,
        status,
        costUsd,
        Number.isFinite(durationMs) ? durationMs : null,
        errorMessage,
        finishedAt
      ).run();
      const row = await loadApifyRun(env.DB, id);
      return json(formatApifyRun(row), 201);
    });
  }

  const apifyArchiveMatch = path.match(/^\/api\/admin\/apify-runs\/([^/]+)\/archive$/);
  if (method === 'POST' && apifyArchiveMatch) {
    const runId = decodeURIComponent(apifyArchiveMatch[1]);
    return withAuth(env, request, null, async ({ user }) => {
      if (user.role !== 'admin') {
        return json({ error: 'Only platform admins can perform this action' }, 403);
      }
      const result = await softArchiveApifyRun(env.DB, runId);
      return result.error || result.ok;
    });
  }

  const apifyRunMatch = path.match(/^\/api\/admin\/apify-runs\/([^/]+)$/);
  if (apifyRunMatch) {
    const runId = decodeURIComponent(apifyRunMatch[1]);

    if (method === 'GET') {
      return withAuth(env, request, null, async ({ user }) => {
        if (user.role !== 'admin') {
          return json({ error: 'Only platform admins can perform this action' }, 403);
        }
        const row = await loadApifyRun(env.DB, runId);
        if (!row) return json({ error: 'Apify run not found' }, 404);
        return json(formatApifyRun(row));
      });
    }

    if (method === 'PUT' || method === 'PATCH') {
      return withAuth(env, request, null, async ({ user }) => {
        if (user.role !== 'admin') {
          return json({ error: 'Only platform admins can perform this action' }, 403);
        }
        const existing = await loadApifyRun(env.DB, runId);
        if (!existing) return json({ error: 'Apify run not found' }, 404);
        const body = await readJson(request);

        const actorId = body?.actor_id != null
          ? String(body.actor_id).trim()
          : existing.actor_id;
        if (!actorId) return json({ error: 'actor_id is required' }, 400);

        let status = existing.status;
        if (body?.status != null) {
          const next = String(body.status).trim().toLowerCase();
          if (APIFY_RUN_STATUSES.has(next)) status = next;
        }

        const workspaceId = body?.workspace_id !== undefined
          ? (body.workspace_id == null || body.workspace_id === ''
            ? null
            : String(body.workspace_id).trim())
          : existing.workspace_id;

        const apifyRunId = body?.run_id !== undefined
          ? (body.run_id == null || body.run_id === '' ? null : String(body.run_id).trim())
          : existing.run_id;

        const errorMessage = body?.error_message !== undefined
          ? (body.error_message == null ? null : String(body.error_message))
          : existing.error_message;

        const costUsd = body?.cost_usd !== undefined
          ? Number(body.cost_usd) || 0
          : (existing.cost_usd != null ? Number(existing.cost_usd) : 0);

        let durationMs = existing.duration_ms;
        if (body?.duration_ms !== undefined) {
          if (body.duration_ms === null || body.duration_ms === '') durationMs = null;
          else {
            const n = parseInt(body.duration_ms, 10);
            durationMs = Number.isFinite(n) ? n : null;
          }
        }

        let finishedAt = existing.finished_at;
        if (status !== existing.status) {
          if (status === 'succeeded' || status === 'failed' || status === 'timeout') {
            finishedAt = new Date().toISOString();
          } else if (status === 'running' || status === 'pending') {
            finishedAt = null;
          }
        }

        if (body?.archived === true || body?.archived === 1) {
          const result = await softArchiveApifyRun(env.DB, runId);
          if (result.error) return result.error;
        }

        await env.DB.prepare(
          `UPDATE apify_runs
           SET workspace_id = ?, actor_id = ?, run_id = ?, status = ?,
               cost_usd = ?, duration_ms = ?, error_message = ?, finished_at = ?
           WHERE id = ?`
        ).bind(
          workspaceId,
          actorId,
          apifyRunId,
          status,
          costUsd,
          durationMs,
          errorMessage,
          finishedAt,
          runId
        ).run();

        const updated = await loadApifyRun(env.DB, runId);
        return json(formatApifyRun(updated));
      });
    }

    if (method === 'DELETE') {
      return withAuth(env, request, null, async ({ user }) => {
        if (user.role !== 'admin') {
          return json({ error: 'Only platform admins can perform this action' }, 403);
        }
        const result = await hardDeleteApifyRun(env.DB, runId);
        return result.error || result.ok;
      });
    }
  }

  // Explicit 501 for known write/side-effect routes that need Node
  const nodeOnly = [
    [/^\/api\/pipeline\/process/, 'Pipeline scrape/write needs Node'],
    [/^\/api\/pipeline\/jobs\/[^/]+\/approve/, 'Email send needs job queue'],
    [/^\/api\/contacts\/[^/]+\/send/, 'Email send needs job queue'],
    [/^\/api\/webhooks\//, 'Webhooks need durable Node workers'],
  ];
  for (const [re, msg] of nodeOnly) {
    if (re.test(path)) {
      return json({ error: msg, code: 'WORKERS_UNSUPPORTED' }, 501);
    }
  }

  return null;
}

export { hasPermission };
