import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/client';
import { useToast } from '../components/Toast';
import { useI18n } from '../i18n';
import Modal from '../components/Modal';
import FormField from '../components/FormField';
import ErrorCard from '../components/ErrorCard';

function emptyForm() {
  return {
    name: '',
    description: '',
    start_date: '',
    end_date: '',
    budget: 0,
  };
}

function formFromCampaign(c) {
  return {
    name: c.name || '',
    description: c.description || c.brief || '',
    start_date: (c.start_date || '').slice(0, 10),
    end_date: (c.end_date || '').slice(0, 10),
    budget: c.budget || 0,
  };
}

function formatDateRange(c, t) {
  const start = c.start_date ? String(c.start_date).slice(0, 10) : '';
  const end = c.end_date ? String(c.end_date).slice(0, 10) : '';
  if (!start && !end) return null;
  if (start && end) return t('campaigns.date_range', { start, end });
  if (start) return t('campaigns.date_from', { start });
  return t('campaigns.date_until', { end });
}

export default function CampaignList() {
  const { t } = useI18n();
  const [campaigns, setCampaigns] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState(null);
  const [tab, setTab] = useState('active');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [archivingId, setArchivingId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const navigate = useNavigate();
  const toast = useToast();

  const loadCampaigns = async () => {
    try {
      const data = await api.getCampaigns();
      setCampaigns(Array.isArray(data) ? data : []);
      setLoadError(null);
    } catch (e) {
      setLoadError(e);
    }
    setLoading(false);
  };

  useEffect(() => { loadCampaigns(); }, []);

  const visible = useMemo(() => {
    if (tab === 'archived') return campaigns.filter((c) => c.status === 'archived');
    return campaigns.filter((c) => c.status !== 'archived');
  }, [campaigns, tab]);

  const handleArchive = async (e, campaign) => {
    e.stopPropagation();
    if (!window.confirm(t('campaigns.confirm_archive', { name: campaign.name }))) return;
    setArchivingId(campaign.id);
    try {
      await api.archiveCampaign(campaign.id);
      toast.success(t('campaigns.archived'));
      await loadCampaigns();
    } catch (err) {
      toast.error(err.message || t('campaigns.archive_failed'));
    }
    setArchivingId(null);
  };

  const handleDelete = async (e, campaign) => {
    e.stopPropagation();
    if (!window.confirm(t('campaigns.confirm_delete', { name: campaign.name }))) return;
    setDeletingId(campaign.id);
    try {
      await api.deleteCampaign(campaign.id);
      toast.success(t('campaigns.deleted'));
      await loadCampaigns();
    } catch (err) {
      toast.error(err.message || t('campaigns.delete_failed'));
    }
    setDeletingId(null);
  };

  return (
    <div className="page-container fade-in">
      <div className="page-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h2>{t('campaigns.title')}</h2>
          <p>{t('campaigns.subtitle')}</p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="16" height="16"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          {t('campaigns.new_campaign')}
        </button>
      </div>

      <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
        <button
          type="button"
          className={`btn btn-sm ${tab === 'active' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setTab('active')}
        >
          {t('campaigns.tab_active')}
        </button>
        <button
          type="button"
          className={`btn btn-sm ${tab === 'archived' ? 'btn-primary' : 'btn-secondary'}`}
          onClick={() => setTab('archived')}
        >
          {t('campaigns.tab_archived')}
        </button>
      </div>

      {loading ? (
        <div className="empty-state"><p>{t('campaigns.loading')}</p></div>
      ) : loadError && campaigns.length === 0 ? (
        <ErrorCard error={loadError} onRetry={loadCampaigns} />
      ) : visible.length === 0 ? (
        <div className="empty-state">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
          <h4>{tab === 'archived' ? t('campaigns.no_archived') : t('campaigns.no_campaigns')}</h4>
          <p>{tab === 'archived' ? t('campaigns.no_archived_hint') : t('campaigns.no_campaigns_hint')}</p>
          {tab !== 'archived' && (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>{t('campaigns.create_campaign')}</button>
          )}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))', gap: '16px' }}>
          {visible.map(c => {
            const range = formatDateRange(c, t);
            return (
              <div
                key={c.id}
                className="card"
                style={{ cursor: c.status === 'archived' ? 'default' : 'pointer', opacity: c.status === 'archived' ? 0.85 : 1 }}
                role="button"
                tabIndex={0}
                aria-label={t('campaigns.open_campaign', { name: c.name })}
                onClick={() => {
                  if (c.status !== 'archived') navigate(`/campaigns/${c.id}`);
                }}
                onKeyDown={e => {
                  if (c.status === 'archived') return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    navigate(`/campaigns/${c.id}`);
                  }
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                  <div>
                    <h3 style={{ fontSize: '18px', fontWeight: '600', marginBottom: '4px' }}>{c.name}</h3>
                    <p style={{ fontSize: '13px', color: 'var(--text-secondary)', lineHeight: '1.4' }}>
                      {c.description || c.brief || t('campaigns.no_description')}
                    </p>
                    {range && (
                      <p style={{ fontSize: '12px', color: 'var(--text-tertiary)', marginTop: '6px' }}>{range}</p>
                    )}
                  </div>
                  <span className={`badge ${c.status === 'active' ? 'badge-green' : 'badge-gray'}`}>
                    {t(`campaigns.status_${c.status || 'active'}`)}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '16px', fontSize: '13px', color: 'var(--text-secondary)', flexWrap: 'wrap', marginBottom: '12px' }}>
                  <span>{t('campaigns.kols_total', { count: c.kol_total || 0 })}</span>
                  <span>{t('campaigns.kols_approved', { count: c.kol_approved || 0 })}</span>
                  {c.budget > 0 && <span>{t('campaigns.budget_label', { amount: Number(c.budget).toLocaleString() })}</span>}
                </div>
                <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }} onClick={e => e.stopPropagation()}>
                  {c.status !== 'archived' && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={(e) => { e.stopPropagation(); setEditing(c); }}
                      >
                        {t('campaigns.edit')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={archivingId === c.id || deletingId === c.id}
                        onClick={(e) => handleArchive(e, c)}
                      >
                        {archivingId === c.id ? t('campaigns.archiving') : t('campaigns.archive')}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={deletingId === c.id || archivingId === c.id}
                    onClick={(e) => handleDelete(e, c)}
                  >
                    {deletingId === c.id ? t('campaigns.deleting') : t('campaigns.delete')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCreate && (
        <CampaignFormModal
          mode="create"
          initial={emptyForm()}
          onClose={() => setShowCreate(false)}
          onSaved={() => { setShowCreate(false); loadCampaigns(); }}
        />
      )}
      {editing && (
        <CampaignFormModal
          mode="edit"
          campaignId={editing.id}
          initial={formFromCampaign(editing)}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); loadCampaigns(); }}
        />
      )}
    </div>
  );
}

function CampaignFormModal({ mode, campaignId, initial, onClose, onSaved }) {
  const { t } = useI18n();
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      description: form.description,
      brief: form.description,
      // Edit: empty string clears dates on Workers; create: omit empty as null.
      start_date: form.start_date || (mode === 'edit' ? '' : null),
      end_date: form.end_date || (mode === 'edit' ? '' : null),
      budget: Number(form.budget) || 0,
    };
    try {
      if (mode === 'edit') {
        await api.updateCampaign(campaignId, payload);
        toast.success(t('campaigns.updated'));
      } else {
        await api.createCampaign(payload);
        toast.success(t('campaigns.created'));
      }
      onSaved();
    } catch (err) {
      toast.error(err.message);
    }
    setSaving(false);
  };

  const titleId = mode === 'edit' ? 'campaign-edit-modal-title' : 'campaign-create-modal-title';

  return (
    <Modal onClose={onClose} labelledBy={titleId}>
      <div className="modal-header">
        <h3 id={titleId}>
          {mode === 'edit' ? t('campaigns.edit_modal_title') : t('campaigns.create_modal_title')}
        </h3>
        <button className="btn-icon" onClick={onClose} aria-label={t('common.close')} title={t('common.close')}>✕</button>
      </div>
      <form onSubmit={handleSubmit}>
        <div className="modal-body">
          <FormField label={t('campaigns.form_name')} required>
            <input
              className="form-input"
              placeholder={t('campaigns.form_name_placeholder')}
              value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
            />
          </FormField>
          <FormField label={t('campaigns.form_brief')}>
            <textarea
              className="form-textarea"
              placeholder={t('campaigns.form_brief_placeholder')}
              value={form.description}
              onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
              style={{ minHeight: '80px' }}
            />
          </FormField>
          <div className="form-row">
            <FormField label={t('campaigns.form_start_date')}>
              <input
                type="date"
                className="form-input"
                value={form.start_date}
                onChange={e => setForm(f => ({ ...f, start_date: e.target.value }))}
              />
            </FormField>
            <FormField label={t('campaigns.form_end_date')}>
              <input
                type="date"
                className="form-input"
                value={form.end_date}
                onChange={e => setForm(f => ({ ...f, end_date: e.target.value }))}
              />
            </FormField>
          </div>
          <FormField label={t('campaigns.form_budget')}>
            <input
              type="number"
              className="form-input"
              placeholder={t('campaigns.form_budget_placeholder')}
              value={form.budget || ''}
              onChange={e => setForm(f => ({ ...f, budget: parseFloat(e.target.value) || 0 }))}
              min="0"
            />
          </FormField>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving
              ? (mode === 'edit' ? t('campaigns.saving') : t('campaigns.creating'))
              : (mode === 'edit' ? t('campaigns.save_changes') : t('campaigns.create_campaign'))}
          </button>
        </div>
      </form>
    </Modal>
  );
}
