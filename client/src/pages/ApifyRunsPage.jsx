import React, { useState, useEffect, useMemo } from 'react';
import { api } from '../api/client';
import { useAuth } from '../AuthContext';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';
import Modal from '../components/Modal';
import FormField from '../components/FormField';

// Platform-admin only. Lists recent Apify actor invocations from the
// apify_runs table — start time, duration, status, error. CRUD is D1-backed
// on Workers (no live Apify start); soft-archive + hard delete mirror campaigns.

function emptyForm() {
  return {
    actor_id: '',
    workspace_id: '',
    run_id: '',
    status: 'pending',
    cost_usd: 0,
    duration_ms: '',
    error_message: '',
  };
}

function formFromRun(r) {
  return {
    actor_id: r.actor_id || '',
    workspace_id: r.workspace_id || '',
    run_id: r.run_id || '',
    status: r.status || 'pending',
    cost_usd: r.cost_usd || 0,
    duration_ms: r.duration_ms != null ? String(r.duration_ms) : '',
    error_message: r.error_message || '',
  };
}

export default function ApifyRunsPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const toast = useToast();

  const [runs, setRuns] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [tab, setTab] = useState('active');
  const [reaping, setReaping] = useState(false);
  const [thresholdMin, setThresholdMin] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState(null);
  const [archivingId, setArchivingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [openMenuId, setOpenMenuId] = useState(null);

  const isPlatformAdmin = user?.role === 'admin';

  useEffect(() => { if (isPlatformAdmin) loadRuns(); }, [isPlatformAdmin, statusFilter, tab]);

  useEffect(() => {
    if (!openMenuId) return undefined;
    const onDoc = (e) => {
      if (e.target?.closest?.(`[data-row-actions="${openMenuId}"]`)) return;
      setOpenMenuId(null);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpenMenuId(null); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenuId]);

  async function loadRuns() {
    setLoading(true);
    try {
      const params = { limit: 100, archived: tab === 'archived' ? '1' : '0' };
      if (statusFilter) params.status = statusFilter;
      const r = await api.listApifyRuns(params);
      setRuns(r.runs || []);
      if (r.threshold_minutes) setThresholdMin(r.threshold_minutes);
    } catch (e) {
      toast.error(e.message);
    }
    setLoading(false);
  }

  async function handleReap() {
    setReaping(true);
    try {
      const r = await api.reapApifyRuns();
      toast.success(t('apify.reaped', { count: r.reaped || 0 }));
      loadRuns();
    } catch (e) { toast.error(e.message); }
    setReaping(false);
  }

  async function handleArchive(r) {
    if (!window.confirm(t('apify.confirm_archive', { actor: r.actor_id }))) return;
    setArchivingId(r.id);
    try {
      await api.archiveApifyRun(r.id);
      toast.success(t('apify.archived'));
      await loadRuns();
    } catch (e) {
      toast.error(e.message || t('apify.archive_failed'));
    }
    setArchivingId(null);
  }

  async function handleDelete(r) {
    if (!window.confirm(t('apify.confirm_delete', { actor: r.actor_id }))) return;
    setDeletingId(r.id);
    try {
      await api.deleteApifyRun(r.id);
      toast.success(t('apify.deleted'));
      await loadRuns();
    } catch (e) {
      toast.error(e.message || t('apify.delete_failed'));
    }
    setDeletingId(null);
  }

  const summary = useMemo(() => {
    const out = { running: 0, succeeded: 0, failed: 0, timeout: 0, total: runs.length };
    for (const r of runs) {
      if (out[r.status] != null) out[r.status]++;
    }
    return out;
  }, [runs]);

  if (!isPlatformAdmin) {
    return (
      <div className="page-container fade-in">
        <div className="page-header"><h2>{t('apify.runs_title')}</h2></div>
        <div className="empty-state">
          <h4>{t('invite_codes.admin_required_title')}</h4>
          <p>{t('invite_codes.admin_required_hint')}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container fade-in">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h2>{t('apify.runs_title')}</h2>
          <p>{t('apify.runs_subtitle')}{thresholdMin ? ` · ${t('apify.threshold_label', { min: thresholdMin })}` : ''}</p>
        </div>
        <div className="btn-group" role="group" aria-label={t('apify.col_actions')}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={loadRuns} disabled={loading}>
            {t('common.refresh')}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleReap} disabled={reaping}>
            {reaping ? t('common.loading') : t('apify.reap_now')}
          </button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowCreate(true)}>
            {t('apify.new_run')}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <button
          type="button"
          className={`btn btn-sm ${tab === 'active' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setTab('active')}
        >
          {t('apify.tab_active')}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${tab === 'archived' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setTab('archived')}
        >
          {t('apify.tab_archived')}
        </button>
      </div>

      <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
        <div className="stat-card">
          <div className="stat-icon purple">∑</div>
          <div><div className="stat-value">{summary.total}</div><div className="stat-label">{t('apify.total_runs')}</div></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon blue">▶</div>
          <div><div className="stat-value">{summary.running}</div><div className="stat-label">{t('apify.status_running')}</div></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon green">✓</div>
          <div><div className="stat-value">{summary.succeeded}</div><div className="stat-label">{t('apify.status_succeeded')}</div></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon red">✗</div>
          <div><div className="stat-value">{summary.failed}</div><div className="stat-label">{t('apify.status_failed')}</div></div>
        </div>
        <div className="stat-card">
          <div className="stat-icon orange">⏱</div>
          <div><div className="stat-value">{summary.timeout}</div><div className="stat-label">{t('apify.status_timeout')}</div></div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center' }}>
          <label className="form-label" htmlFor="apify-status-filter" style={{ marginBottom: 0 }}>{t('apify.col_status')}:</label>
          <select
            id="apify-status-filter"
            className="form-input"
            style={{ width: 160 }}
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
          >
            <option value="">{t('apify.filter_all')}</option>
            <option value="running">{t('apify.status_running')}</option>
            <option value="succeeded">{t('apify.status_succeeded')}</option>
            <option value="failed">{t('apify.status_failed')}</option>
            <option value="timeout">{t('apify.status_timeout')}</option>
            <option value="pending">{t('apify.status_pending')}</option>
          </select>
        </div>

        {loading ? (
          <div className="empty-state"><p>{t('common.loading')}</p></div>
        ) : runs.length === 0 ? (
          <div className="empty-state"><p>{t('apify.no_runs')}</p></div>
        ) : (
          <div className="table-container">
            <table>
              <thead>
                <tr>
                  <th>{t('apify.col_actor')}</th>
                  <th>{t('apify.col_status')}</th>
                  <th>{t('apify.col_workspace')}</th>
                  <th>{t('apify.col_duration')}</th>
                  <th>{t('apify.col_started')}</th>
                  <th>{t('apify.col_error')}</th>
                  <th>{t('apify.col_actions')}</th>
                </tr>
              </thead>
              <tbody>
                {runs.map(r => (
                  <tr key={r.id}>
                    <td style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12 }}>{r.actor_id}</td>
                    <td>
                      <span className={`badge ${
                        r.status === 'succeeded' ? 'badge-green'
                        : r.status === 'failed' ? 'badge-red'
                        : r.status === 'timeout' ? 'badge-orange'
                        : r.status === 'running' ? 'badge-blue'
                        : 'badge-gray'
                      }`}>
                        {t(`apify.status_${r.status}`) || r.status}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {r.workspace_id ? r.workspace_id.slice(0, 8) + '…' : '—'}
                    </td>
                    <td style={{ fontSize: 12 }}>{r.duration_ms ? `${(r.duration_ms / 1000).toFixed(1)}s` : '—'}</td>
                    <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                      {r.started_at ? new Date(r.started_at).toLocaleString() : '—'}
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--danger)', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.error_message || ''}>
                      {r.error_message || '—'}
                    </td>
                    <td>
                      <div className="row-actions" data-row-actions={r.id}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          aria-haspopup="menu"
                          aria-expanded={openMenuId === r.id}
                          aria-label={t('apify.actions_menu_label', { actor: r.actor_id })}
                          onClick={() => setOpenMenuId(openMenuId === r.id ? null : r.id)}
                        >
                          {t('apify.col_actions')}
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="14" height="14" aria-hidden="true" style={{ marginLeft: 6, opacity: 0.7 }}>
                            <polyline points="6 9 12 15 18 9" />
                          </svg>
                        </button>
                        {openMenuId === r.id && (
                          <div className="row-actions-menu" role="menu">
                            <button
                              type="button"
                              role="menuitem"
                              className="row-actions-menu-item"
                              onClick={() => { setOpenMenuId(null); setShowCreate(true); }}
                            >
                              {t('apify.new_run')}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="row-actions-menu-item"
                              onClick={() => { setOpenMenuId(null); setEditing(r); }}
                            >
                              {t('apify.edit')}
                            </button>
                            {tab === 'active' && (
                              <button
                                type="button"
                                role="menuitem"
                                className="row-actions-menu-item"
                                disabled={archivingId === r.id || deletingId === r.id}
                                onClick={() => { setOpenMenuId(null); handleArchive(r); }}
                              >
                                {archivingId === r.id ? t('apify.archiving') : t('apify.archive')}
                              </button>
                            )}
                            <button
                              type="button"
                              role="menuitem"
                              className="row-actions-menu-item"
                              disabled={deletingId === r.id || archivingId === r.id}
                              onClick={() => { setOpenMenuId(null); handleDelete(r); }}
                            >
                              {deletingId === r.id ? t('apify.deleting') : t('apify.delete')}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="row-actions-menu-item"
                              disabled={reaping}
                              onClick={() => { setOpenMenuId(null); handleReap(); }}
                            >
                              {reaping ? t('common.loading') : t('apify.reap_now')}
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showCreate && (
        <ApifyRunFormModal
          mode="create"
          initial={emptyForm()}
          onClose={() => setShowCreate(false)}
          onSaved={() => { setShowCreate(false); loadRuns(); }}
        />
      )}
      {editing && (
        <ApifyRunFormModal
          mode="edit"
          runId={editing.id}
          initial={formFromRun(editing)}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); loadRuns(); }}
        />
      )}
    </div>
  );
}

function ApifyRunFormModal({ mode, runId, initial, onClose, onSaved }) {
  const { t } = useI18n();
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.actor_id.trim()) return;
    setSaving(true);
    const payload = {
      actor_id: form.actor_id.trim(),
      workspace_id: form.workspace_id.trim() || null,
      run_id: form.run_id.trim() || null,
      status: form.status || 'pending',
      cost_usd: Number(form.cost_usd) || 0,
      duration_ms: form.duration_ms === '' ? null : parseInt(form.duration_ms, 10),
      error_message: form.error_message.trim() || null,
    };
    try {
      if (mode === 'edit') {
        await api.updateApifyRun(runId, payload);
        toast.success(t('apify.updated'));
      } else {
        await api.createApifyRun(payload);
        toast.success(t('apify.created'));
      }
      onSaved();
    } catch (err) {
      toast.error(err.message);
    }
    setSaving(false);
  };

  const titleId = mode === 'edit' ? 'apify-edit-modal-title' : 'apify-create-modal-title';

  return (
    <Modal onClose={onClose} labelledBy={titleId}>
      <div className="modal-header">
        <h3 id={titleId}>
          {mode === 'edit' ? t('apify.edit_modal_title') : t('apify.create_modal_title')}
        </h3>
        <button className="btn-icon" onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>✕</button>
      </div>
      <form onSubmit={handleSubmit}>
        <div className="modal-body">
          <FormField label={t('apify.form_actor')} required>
            <input
              className="form-input"
              placeholder={t('apify.form_actor_placeholder')}
              value={form.actor_id}
              onChange={e => setForm(f => ({ ...f, actor_id: e.target.value }))}
            />
          </FormField>
          <FormField label={t('apify.form_workspace')}>
            <input
              className="form-input"
              placeholder={t('apify.form_workspace_placeholder')}
              value={form.workspace_id}
              onChange={e => setForm(f => ({ ...f, workspace_id: e.target.value }))}
            />
          </FormField>
          <FormField label={t('apify.form_run_id')}>
            <input
              className="form-input"
              placeholder={t('apify.form_run_id_placeholder')}
              value={form.run_id}
              onChange={e => setForm(f => ({ ...f, run_id: e.target.value }))}
            />
          </FormField>
          <FormField label={t('apify.col_status')}>
            <select
              className="form-input"
              value={form.status}
              onChange={e => setForm(f => ({ ...f, status: e.target.value }))}
            >
              <option value="pending">{t('apify.status_pending')}</option>
              <option value="running">{t('apify.status_running')}</option>
              <option value="succeeded">{t('apify.status_succeeded')}</option>
              <option value="failed">{t('apify.status_failed')}</option>
              <option value="timeout">{t('apify.status_timeout')}</option>
            </select>
          </FormField>
          <div className="form-row">
            <FormField label={t('apify.form_cost')}>
              <input
                type="number"
                step="0.001"
                min="0"
                className="form-input"
                value={form.cost_usd}
                onChange={e => setForm(f => ({ ...f, cost_usd: e.target.value }))}
              />
            </FormField>
            <FormField label={t('apify.form_duration_ms')}>
              <input
                type="number"
                min="0"
                className="form-input"
                value={form.duration_ms}
                onChange={e => setForm(f => ({ ...f, duration_ms: e.target.value }))}
              />
            </FormField>
          </div>
          <FormField label={t('apify.col_error')}>
            <textarea
              className="form-textarea"
              value={form.error_message}
              onChange={e => setForm(f => ({ ...f, error_message: e.target.value }))}
              style={{ minHeight: 64 }}
            />
          </FormField>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving
              ? (mode === 'edit' ? t('apify.saving') : t('apify.creating'))
              : (mode === 'edit' ? t('apify.save_changes') : t('apify.create_run'))}
          </button>
        </div>
      </form>
    </Modal>
  );
}
