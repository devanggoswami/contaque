import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  MessageCircle, Send, Settings, Play, Pause, Trash2, RefreshCw,
  CheckCircle2, AlertCircle, Key, Eye, X, Copy, Check, ShieldCheck,
  Search, FileText, Image as ImageIcon, Layers
} from 'lucide-react';
import { API_URL } from '../config';
import { useAuth } from '../context/AuthContext';
import './WhatsAppOutreachPanel.css';

const PACE_PRESETS = {
  SAFE_SLOW: { label: 'Cold Lead Safe (Recommended · 30/day · 30s delay)', daily_cap: 30, pace_delay_seconds: 30, batch_size: 5 },
  MODERATE: { label: 'Moderate Pace (50/day · 20s delay)', daily_cap: 50, pace_delay_seconds: 20, batch_size: 10 },
  FAST: { label: 'Fast Broadcast (200/day · 10s delay)', daily_cap: 200, pace_delay_seconds: 10, batch_size: 20 }
};

function WhatsAppOutreachPanel({ jobs = [] }) {
  const { authFetch } = useAuth();
  const [subTab, setSubTab] = useState('COMPOSE'); // COMPOSE | DASHBOARD | SETTINGS

  // Muenza BSP Settings state
  const [settings, setSettings] = useState({ configured: false, source: 'none', maskedKey: '', baseUrl: 'https://muenza.com', webhookUrl: '' });
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [baseUrlInput, setBaseUrlInput] = useState('https://muenza.com');
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Templates state
  const [templates, setTemplates] = useState([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);
  const [templatesError, setTemplatesError] = useState('');

  // Campaigns state
  const [campaigns, setCampaigns] = useState([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(false);

  // Delivery Log Modal state
  const [logCampaign, setLogCampaign] = useState(null);
  const [logMessages, setLogMessages] = useState([]);
  const [loadingLog, setLoadingLog] = useState(false);

  // Compose Form state
  const [campName, setCampName] = useState('');
  const [selectedTplKey, setSelectedTplKey] = useState('');
  const [variables, setVariables] = useState([]);
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState('');
  const [targetMode, setTargetMode] = useState('SPECIFIC'); // SPECIFIC (jobs) | LEADS (particular/bunch) | MANUAL
  const [selectedJobIds, setSelectedJobIds] = useState([]);
  const [manualPhones, setManualPhones] = useState('');
  const [jobSearch, setJobSearch] = useState('');
  const [paceKey, setPaceKey] = useState('SAFE_SLOW');
  const [creating, setCreating] = useState(false);
  const [composeMsg, setComposeMsg] = useState(null);

  // Particular / Bunch of Leads Picker state
  const [leadPickerJobId, setLeadPickerJobId] = useState('');
  const [pickerLeads, setPickerLeads] = useState([]);
  const [loadingPickerLeads, setLoadingPickerLeads] = useState(false);
  const [leadPickerSearch, setLeadPickerSearch] = useState('');
  const [selectedLeadIds, setSelectedLeadIds] = useState([]);

  const selectedTemplate = templates.find(t => `${t.name}__${t.language}` === selectedTplKey) || null;

  const fetchSettings = useCallback(async () => {
    try {
      const res = await authFetch(`${API_URL}/api/whatsapp/settings`);
      if (res.ok) {
        const data = await res.json();
        setSettings(data);
        if (data.baseUrl) setBaseUrlInput(data.baseUrl);
      }
    } catch (e) {}
  }, [authFetch]);

  const fetchTemplates = useCallback(async () => {
    setLoadingTemplates(true);
    setTemplatesError('');
    try {
      const res = await authFetch(`${API_URL}/api/whatsapp/templates`);
      const data = await res.json();
      if (!res.ok) {
        setTemplates([]);
        setTemplatesError(data.error || 'Could not load templates from Muenza.');
      } else {
        setTemplates(data.templates || []);
      }
    } catch (e) {
      setTemplatesError('Network error fetching templates from Muenza.');
    }
    setLoadingTemplates(false);
  }, [authFetch]);

  const fetchCampaigns = useCallback(async () => {
    setLoadingCampaigns(true);
    try {
      const res = await authFetch(`${API_URL}/api/whatsapp/campaigns`);
      if (res.ok) {
        const data = await res.json();
        setCampaigns(Array.isArray(data) ? data : []);
      }
    } catch (e) {}
    setLoadingCampaigns(false);
  }, [authFetch]);

  useEffect(() => {
    fetchSettings();
    fetchCampaigns();
  }, [fetchSettings, fetchCampaigns]);

  useEffect(() => {
    if (settings.configured) {
      fetchTemplates();
    }
  }, [settings.configured, fetchTemplates]);

  // Auto-refresh WhatsApp campaigns every 6s when viewing dashboard
  useEffect(() => {
    if (subTab !== 'DASHBOARD') return;
    const id = setInterval(fetchCampaigns, 6000);
    return () => clearInterval(id);
  }, [subTab, fetchCampaigns]);

  // When template changes, initialize variable slots & mediaType
  const handleSelectTemplate = (key) => {
    setSelectedTplKey(key);
    const tpl = templates.find(t => `${t.name}__${t.language}` === key);
    if (!tpl) {
      setVariables([]);
      setMediaType('');
      setMediaUrl('');
      return;
    }
    const count = tpl.variableCount || 0;
    const defaults = Array.from({ length: count }, (_, idx) => {
      if (idx === 0) return '{{Business Name}}';
      if (idx === 1) return '{{City}}';
      return '';
    });
    setVariables(defaults);
    if (tpl.headerFormat === 'IMAGE') setMediaType('image');
    else if (tpl.headerFormat === 'DOCUMENT') setMediaType('document');
    else if (tpl.headerFormat === 'VIDEO') setMediaType('video');
    else {
      setMediaType('');
      setMediaUrl('');
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      const res = await authFetch(`${API_URL}/api/whatsapp/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          muenza_api_key: apiKeyInput.trim(),
          base_url: baseUrlInput.trim() || 'https://muenza.com'
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setSettingsMsg({ type: 'error', text: data.error || 'Failed to verify Muenza API key.' });
      } else {
        setSettingsMsg({ type: 'success', text: data.message || 'Muenza BSP connected!' });
        setApiKeyInput('');
        setSettings({
          configured: data.configured,
          source: data.source,
          maskedKey: data.maskedKey,
          baseUrl: data.baseUrl,
          webhookUrl: data.webhookUrl
        });
        if (data.configured) fetchTemplates();
      }
    } catch (err) {
      setSettingsMsg({ type: 'error', text: 'Network error saving Muenza settings.' });
    }
    setSavingSettings(false);
  };

  const handleDisconnectPersonalKey = async () => {
    if (!window.confirm('Remove your saved Muenza API key?')) return;
    setSavingSettings(true);
    setSettingsMsg(null);
    try {
      const res = await authFetch(`${API_URL}/api/whatsapp/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ muenza_api_key: '' })
      });
      const data = await res.json();
      if (res.ok) {
        setSettings(data);
        setSettingsMsg({ type: 'success', text: 'Personal Muenza API key removed.' });
        if (!data.configured) setTemplates([]);
      }
    } catch (e) {}
    setSavingSettings(false);
  };

  const loadLeadsForPicker = useCallback(async (jobId) => {
    setLeadPickerJobId(jobId);
    if (!jobId) {
      setPickerLeads([]);
      return;
    }
    setLoadingPickerLeads(true);
    try {
      const res = await authFetch(`${API_URL}/api/jobs/${jobId}/leads`);
      if (res.ok) {
        const data = await res.json();
        const withPhone = (Array.isArray(data) ? data : []).filter(l => {
          const p = l.whatsapp || l.mobile || l.phone || '';
          const digits = String(p).replace(/\D/g, '');
          return digits.length >= 7;
        });
        setPickerLeads(withPhone);
      }
    } catch (e) {}
    setLoadingPickerLeads(false);
  }, [authFetch]);

  const handleCreateCampaign = async (e, autoStart = false) => {
    if (e && e.preventDefault) e.preventDefault();
    setComposeMsg(null);

    if (!settings.configured) {
      setComposeMsg({ type: 'error', text: 'Connect your Muenza API Key in Muenza BSP Settings first.' });
      return;
    }
    if (!campName.trim()) {
      setComposeMsg({ type: 'error', text: 'Please enter a campaign name.' });
      return;
    }
    if (!selectedTemplate) {
      setComposeMsg({ type: 'error', text: 'Please select an approved WhatsApp template.' });
      return;
    }
    if (targetMode === 'SPECIFIC' && selectedJobIds.length === 0) {
      setComposeMsg({ type: 'error', text: 'Please select at least one scraping job.' });
      return;
    }
    if (targetMode === 'LEADS' && selectedLeadIds.length === 0) {
      setComposeMsg({ type: 'error', text: 'Please select at least one lead from the lead picker.' });
      return;
    }
    if (targetMode === 'MANUAL' && !manualPhones.trim()) {
      setComposeMsg({ type: 'error', text: 'Please enter at least one phone number.' });
      return;
    }
    if (['IMAGE', 'DOCUMENT', 'VIDEO'].includes(selectedTemplate.headerFormat) && !mediaUrl.trim()) {
      setComposeMsg({ type: 'error', text: `This template requires an https:// ${selectedTemplate.headerFormat.toLowerCase()} mediaUrl.` });
      return;
    }

    const pace = PACE_PRESETS[paceKey] || PACE_PRESETS.SAFE_SLOW;
    setCreating(true);
    try {
      const res = await authFetch(`${API_URL}/api/whatsapp/campaigns/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: campName.trim(),
          template: selectedTemplate.name,
          language: selectedTemplate.language,
          variables,
          mediaUrl: mediaUrl.trim(),
          mediaType,
          target_mode: targetMode,
          target_job_ids: selectedJobIds,
          target_lead_ids: selectedLeadIds,
          manual_phones: manualPhones,
          pace_delay_seconds: pace.pace_delay_seconds,
          batch_size: pace.batch_size,
          daily_cap: pace.daily_cap,
          auto_start: autoStart
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setComposeMsg({ type: 'error', text: data.error || 'Failed to create WhatsApp campaign.' });
      } else {
        setComposeMsg({
          type: 'success',
          text: autoStart
            ? `WhatsApp campaign started! Sending to ${data.queuedCount} unique phone numbers at safe Meta pace.`
            : `WhatsApp campaign saved as draft with ${data.queuedCount} unique phone numbers.`
        });
        setCampName('');
        setSelectedJobIds([]);
        setSelectedLeadIds([]);
        setManualPhones('');
        fetchCampaigns();
        setSubTab('DASHBOARD');
      }
    } catch (err) {
      setComposeMsg({ type: 'error', text: 'Network error creating campaign.' });
    }
    setCreating(false);
  };

  const handleToggleCampaign = async (id, currentStatus) => {
    const nextStatus = currentStatus === 'RUNNING' ? 'PAUSED' : 'RUNNING';
    try {
      await authFetch(`${API_URL}/api/whatsapp/campaigns/${id}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus })
      });
      fetchCampaigns();
    } catch (e) {}
  };

  const handleStopCampaign = async (id) => {
    if (!window.confirm('Stop this WhatsApp campaign and cancel remaining pending messages?')) return;
    try {
      await authFetch(`${API_URL}/api/whatsapp/campaigns/${id}/stop`, { method: 'POST' });
      fetchCampaigns();
    } catch (e) {}
  };

  const handleDeleteCampaign = async (id) => {
    if (!window.confirm('Delete this WhatsApp campaign and its message logs?')) return;
    try {
      await authFetch(`${API_URL}/api/whatsapp/campaigns/${id}`, { method: 'DELETE' });
      fetchCampaigns();
    } catch (e) {}
  };

  const openDeliveryLog = async (camp) => {
    setLogCampaign(camp);
    setLoadingLog(true);
    try {
      const res = await authFetch(`${API_URL}/api/whatsapp/campaigns/${camp.id}/messages`);
      if (res.ok) {
        const data = await res.json();
        setLogMessages(Array.isArray(data) ? data : []);
      }
    } catch (e) {}
    setLoadingLog(false);
  };

  const renderTemplatePreview = () => {
    if (!selectedTemplate) return null;
    let preview = selectedTemplate.bodyText || '';
    variables.forEach((val, idx) => {
      const placeholder = `{{${idx + 1}}}`;
      preview = preview.split(placeholder).join(val || placeholder);
    });
    return (
      <div className="wa-template-preview-card">
        <div className="wa-preview-header">
          <span className="wa-preview-badge">{selectedTemplate.category}</span>
          <span className="wa-preview-lang">{selectedTemplate.language}</span>
          {selectedTemplate.headerFormat !== 'NONE' && (
            <span className="wa-preview-media-tag">
              {selectedTemplate.headerFormat === 'IMAGE' ? <ImageIcon size={12} /> : <FileText size={12} />}
              {selectedTemplate.headerFormat} Header
            </span>
          )}
        </div>
        <div className="wa-bubble-preview">
          <div className="wa-bubble-text">{preview || '(No body text)'}</div>
          {selectedTemplate.footerText && (
            <div className="wa-bubble-footer">{selectedTemplate.footerText}</div>
          )}
          {selectedTemplate.buttons && selectedTemplate.buttons.length > 0 && (
            <div className="wa-bubble-buttons">
              {selectedTemplate.buttons.map((b, i) => (
                <div key={i} className="wa-bubble-btn-item">{b}</div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  const filteredJobs = jobs.filter(j => {
    const q = jobSearch.toLowerCase();
    if (!q) return true;
    return (
      String(j.id).includes(q) ||
      (j.keyword || '').toLowerCase().includes(q) ||
      (j.location || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="wa-bsp-wrapper">
      {/* Top Status & Sub-tabs */}
      <div className="wa-subtabs-bar">
        <div className="wa-subtabs-left">
          <button
            type="button"
            className={`wa-subtab-btn ${subTab === 'COMPOSE' ? 'active' : ''}`}
            onClick={() => setSubTab('COMPOSE')}
          >
            <Send size={14} /> Compose WA Campaign
          </button>
          <button
            type="button"
            className={`wa-subtab-btn ${subTab === 'DASHBOARD' ? 'active' : ''}`}
            onClick={() => setSubTab('DASHBOARD')}
          >
            <Layers size={14} /> WA Campaigns ({campaigns.length})
          </button>
          <button
            type="button"
            className={`wa-subtab-btn ${subTab === 'SETTINGS' ? 'active' : ''}`}
            onClick={() => setSubTab('SETTINGS')}
          >
            <Key size={14} /> Muenza BSP Settings
          </button>
        </div>

        <div
          className={`wa-conn-pill ${settings.configured ? 'connected' : 'disconnected'}`}
          onClick={() => setSubTab('SETTINGS')}
          title="Click to manage Muenza BSP API Key"
        >
          <span className="wa-conn-dot"></span>
          <span>
            {settings.configured
              ? `Muenza Connected (${settings.source === 'user' ? 'Personal Key' : 'Workspace Key'})`
              : 'Muenza Not Connected'}
          </span>
        </div>
      </div>

      {/* SUB-TAB 1: COMPOSE WHATSAPP CAMPAIGN */}
      {subTab === 'COMPOSE' && (
        <div className="card">
          <div className="card-header-flex">
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <MessageCircle size={20} color="#16a34a" /> Create WhatsApp Outreach Campaign (Muenza BSP)
            </h2>
            {settings.configured && (
              <button
                type="button"
                className="btn-refresh-clean"
                onClick={fetchTemplates}
                disabled={loadingTemplates}
              >
                <RefreshCw size={13} className={loadingTemplates ? 'spinning' : ''} /> Refresh Templates
              </button>
            )}
          </div>

          {!settings.configured && (
            <div className="wa-alert-banner warning">
              <AlertCircle size={17} style={{ flexShrink: 0 }} />
              <div>
                <strong>Connect Muenza BSP first:</strong> Add your <code>MUENZA_API_KEY</code> (from Muenza &rarr; API &amp; Docs) in{' '}
                <button type="button" className="btn-link-subtle" onClick={() => setSubTab('SETTINGS')}>
                  Muenza BSP Settings &rarr;
                </button>{' '}
                to load your approved WhatsApp templates.
              </div>
            </div>
          )}

          {composeMsg && (
            <div className={`account-status-banner ${composeMsg.type}`}>
              {composeMsg.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{composeMsg.text}</span>
            </div>
          )}

          <form onSubmit={(e) => handleCreateCampaign(e, true)}>
            <div className="wa-form-two-col">
              <div className="form-group">
                <label>Campaign Name <strong style={{ color: '#ef4444' }}>*</strong></label>
                <input
                  type="text"
                  className="form-input"
                  required
                  value={campName}
                  onChange={e => setCampName(e.target.value)}
                  placeholder="e.g., Global Cafes WhatsApp Offer"
                />
              </div>

              <div className="form-group">
                <label>Approved Muenza Template <strong style={{ color: '#ef4444' }}>*</strong></label>
                <select
                  className="form-input"
                  required
                  value={selectedTplKey}
                  onChange={e => handleSelectTemplate(e.target.value)}
                  disabled={!settings.configured || loadingTemplates}
                >
                  <option value="">
                    {loadingTemplates
                      ? 'Loading approved templates...'
                      : templates.length === 0
                      ? '-- No approved templates found --'
                      : '-- Select Approved WhatsApp Template --'}
                  </option>
                  {templates.map(t => (
                    <option key={`${t.name}__${t.language}`} value={`${t.name}__${t.language}`}>
                      {t.name} ({t.language} · {t.category})
                    </option>
                  ))}
                </select>
                {templatesError && <span className="help-text" style={{ color: '#dc2626' }}>{templatesError}</span>}
              </div>
            </div>

            {/* Live Template Preview */}
            {renderTemplatePreview()}

            {/* Template Variables */}
            {selectedTemplate && selectedTemplate.variableCount > 0 && (
              <div className="wa-vars-box">
                <label className="wa-section-title">
                  Template Variables ({selectedTemplate.variableCount} slots)
                </label>
                <p className="help-text" style={{ marginBottom: '10px' }}>
                  Use dynamic tokens <code>{'{{Business Name}}'}</code>, <code>{'{{Category}}'}</code>, <code>{'{{City}}'}</code> to personalize per lead, or enter fixed text.
                </p>
                <div className="wa-vars-grid">
                  {variables.map((val, idx) => (
                    <div key={idx} className="form-group" style={{ marginBottom: 0 }}>
                      <label>Variable {`{{${idx + 1}}}`}</label>
                      <input
                        type="text"
                        className="form-input"
                        value={val}
                        onChange={e => {
                          const next = [...variables];
                          next[idx] = e.target.value;
                          setVariables(next);
                        }}
                        placeholder={`Value for {{${idx + 1}}}`}
                      />
                      <div className="wa-var-chips">
                        {['{{Business Name}}', '{{Category}}', '{{City}}'].map(tok => (
                          <button
                            key={tok}
                            type="button"
                            className="wa-var-chip"
                            onClick={() => {
                              const next = [...variables];
                              next[idx] = tok;
                              setVariables(next);
                            }}
                          >
                            {tok}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Media Header URL if template uses IMAGE/DOCUMENT/VIDEO */}
            {selectedTemplate && ['IMAGE', 'DOCUMENT', 'VIDEO'].includes(selectedTemplate.headerFormat) && (
              <div className="wa-media-box">
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>
                    {selectedTemplate.headerFormat} Header URL (<code>https://</code>) <strong style={{ color: '#ef4444' }}>*</strong>
                  </label>
                  <input
                    type="url"
                    className="form-input"
                    required
                    value={mediaUrl}
                    onChange={e => setMediaUrl(e.target.value)}
                    placeholder={
                      selectedTemplate.headerFormat === 'DOCUMENT'
                        ? 'https://yourdomain.com/brochure.pdf'
                        : 'https://yourdomain.com/offer-banner.jpg'
                    }
                  />
                </div>
              </div>
            )}

            {/* Target Recipients Mode */}
            <div className="form-group" style={{ marginTop: '16px' }}>
              <label>Target Recipients (Choose Job Data, Particular/Bunch of Leads, or Manual Phones)</label>
              <div className="wa-target-toggle">
                <button
                  type="button"
                  className={`provider-pill-btn ${targetMode === 'SPECIFIC' ? 'active' : ''}`}
                  onClick={() => setTargetMode('SPECIFIC')}
                >
                  Full Job(s) Data {selectedJobIds.length > 0 ? `(${selectedJobIds.length})` : ''}
                </button>
                <button
                  type="button"
                  className={`provider-pill-btn ${targetMode === 'LEADS' ? 'active' : ''}`}
                  onClick={() => {
                    setTargetMode('LEADS');
                    if (!leadPickerJobId && jobs.length > 0) {
                      loadLeadsForPicker(String(jobs[0].id));
                    }
                  }}
                >
                  Particular / Bunch of Leads {selectedLeadIds.length > 0 ? `(${selectedLeadIds.length})` : ''}
                </button>
                <button
                  type="button"
                  className={`provider-pill-btn ${targetMode === 'MANUAL' ? 'active' : ''}`}
                  onClick={() => setTargetMode('MANUAL')}
                >
                  Manual Phone List
                </button>
              </div>
            </div>

            {targetMode === 'SPECIFIC' ? (
              <div className="form-group">
                <div className="wa-job-search-box">
                  <Search size={14} />
                  <input
                    type="text"
                    placeholder="Search jobs by keyword, city, or ID..."
                    value={jobSearch}
                    onChange={e => setJobSearch(e.target.value)}
                  />
                </div>
                <div className="wa-jobs-checklist">
                  {filteredJobs.length === 0 ? (
                    <div className="wa-empty-jobs">No matching scraping jobs found.</div>
                  ) : filteredJobs.map(j => {
                    const checked = selectedJobIds.includes(j.id);
                    const phoneCnt = j.valid_phones_count ?? j.fetched_count ?? 0;
                    return (
                      <label key={j.id} className={`wa-job-check-item ${checked ? 'checked' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setSelectedJobIds(prev =>
                              prev.includes(j.id) ? prev.filter(id => id !== j.id) : [...prev, j.id]
                            );
                          }}
                        />
                        <span>
                          <strong>Job #{j.id}:</strong> {j.keyword} in {j.location}
                        </span>
                        <span className="wa-phone-count-pill">{phoneCnt} phones</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : targetMode === 'LEADS' ? (
              <div className="wa-lead-picker-box">
                <div className="wa-lead-picker-top">
                  <div className="form-group" style={{ marginBottom: 0, flex: 1 }}>
                    <label>Browse Leads From Job</label>
                    <select
                      className="form-input"
                      value={leadPickerJobId}
                      onChange={e => loadLeadsForPicker(e.target.value)}
                    >
                      <option value="">-- Select a Job to Pick Leads --</option>
                      {jobs.map(j => (
                        <option key={j.id} value={j.id}>
                          Job #{j.id}: {j.keyword} in {j.location} ({j.valid_phones_count ?? j.fetched_count ?? 0} phones)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="wa-selected-leads-counter">
                    <strong>{selectedLeadIds.length}</strong> lead(s) selected
                    {selectedLeadIds.length > 0 && (
                      <button
                        type="button"
                        className="btn-link-subtle"
                        style={{ color: '#dc2626', marginLeft: '8px' }}
                        onClick={() => setSelectedLeadIds([])}
                      >
                        Clear All
                      </button>
                    )}
                  </div>
                </div>

                {leadPickerJobId && (
                  <>
                    <div className="wa-lead-picker-toolbar">
                      <div className="wa-job-search-box" style={{ marginBottom: 0, flex: 1 }}>
                        <Search size={14} />
                        <input
                          type="text"
                          placeholder="Search lead by business name, phone, or address..."
                          value={leadPickerSearch}
                          onChange={e => setLeadPickerSearch(e.target.value)}
                        />
                      </div>
                      <div className="wa-quick-select-btns">
                        <button
                          type="button"
                          className="wa-var-chip"
                          onClick={() => {
                            const visibleIds = pickerLeads
                              .filter(l => {
                                const q = leadPickerSearch.toLowerCase();
                                return !q || (l.name || '').toLowerCase().includes(q) || (l.phone || '').includes(q) || (l.address || '').toLowerCase().includes(q);
                              })
                              .slice(0, 20)
                              .map(l => l.id);
                            setSelectedLeadIds(prev => Array.from(new Set([...prev, ...visibleIds])));
                          }}
                        >
                          + First 20
                        </button>
                        <button
                          type="button"
                          className="wa-var-chip"
                          onClick={() => {
                            const visibleIds = pickerLeads
                              .filter(l => {
                                const q = leadPickerSearch.toLowerCase();
                                return !q || (l.name || '').toLowerCase().includes(q) || (l.phone || '').includes(q) || (l.address || '').toLowerCase().includes(q);
                              })
                              .slice(0, 50)
                              .map(l => l.id);
                            setSelectedLeadIds(prev => Array.from(new Set([...prev, ...visibleIds])));
                          }}
                        >
                          + First 50
                        </button>
                        <button
                          type="button"
                          className="wa-var-chip"
                          onClick={() => {
                            const allIds = pickerLeads.map(l => l.id);
                            setSelectedLeadIds(prev => Array.from(new Set([...prev, ...allIds])));
                          }}
                        >
                          Select All ({pickerLeads.length})
                        </button>
                      </div>
                    </div>

                    <div className="wa-jobs-checklist" style={{ maxHeight: '260px' }}>
                      {loadingPickerLeads ? (
                        <div className="wa-empty-jobs">Loading leads with phone numbers...</div>
                      ) : pickerLeads.length === 0 ? (
                        <div className="wa-empty-jobs">No leads with valid phone numbers in this job.</div>
                      ) : (
                        pickerLeads
                          .filter(l => {
                            const q = leadPickerSearch.toLowerCase();
                            if (!q) return true;
                            return (
                              (l.name || '').toLowerCase().includes(q) ||
                              (l.phone || '').toLowerCase().includes(q) ||
                              (l.mobile || '').toLowerCase().includes(q) ||
                              (l.address || '').toLowerCase().includes(q)
                            );
                          })
                          .map(lead => {
                            const checked = selectedLeadIds.includes(lead.id);
                            const displayPhone = lead.whatsapp
                              ? lead.whatsapp.replace(/.*wa\.me\//i, '+')
                              : (lead.mobile || lead.phone);
                            return (
                              <label key={lead.id} className={`wa-job-check-item ${checked ? 'checked' : ''}`}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => {
                                    setSelectedLeadIds(prev =>
                                      prev.includes(lead.id) ? prev.filter(id => id !== lead.id) : [...prev, lead.id]
                                    );
                                  }}
                                />
                                <div className="wa-picker-lead-info">
                                  <strong>{lead.name || 'Unnamed Business'}</strong>
                                  <span className="wa-picker-lead-sub">
                                    <code>{displayPhone}</code>
                                    {lead.category ? ` · ${lead.category}` : ''}
                                  </span>
                                </div>
                              </label>
                            );
                          })
                      )}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="form-group">
                <label>Manual Phone Numbers (with country code, one per line or comma separated)</label>
                <textarea
                  className="form-input"
                  rows={4}
                  value={manualPhones}
                  onChange={e => setManualPhones(e.target.value)}
                  placeholder="+27615851598&#10;+919876543210&#10;+972505886939"
                />
              </div>
            )}

            {/* Meta Cold Outreach Safe Pace */}
            <div className="form-group">
              <label>Meta Safe Delivery Pace</label>
              <select
                className="form-input"
                value={paceKey}
                onChange={e => setPaceKey(e.target.value)}
              >
                {Object.entries(PACE_PRESETS).map(([k, p]) => (
                  <option key={k} value={k}>{p.label}</option>
                ))}
              </select>
              <span className="help-text">
                <ShieldCheck size={13} style={{ verticalAlign: 'middle', marginRight: '4px', color: '#16a34a' }} />
                Meta Cold Outreach Safety: Empty numbers &amp; duplicates are automatically removed. Starting at 20–50 leads/day keeps your WhatsApp Quality Rating Green.
              </span>
            </div>

            <div className="wa-submit-actions-row">
              <button
                type="submit"
                className="btn-primary wa-launch-btn"
                disabled={creating || !settings.configured}
              >
                <Play size={15} /> {creating ? 'Starting Campaign...' : 'Launch & Start WhatsApp Campaign'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={creating || !settings.configured}
                onClick={(e) => handleCreateCampaign(e, false)}
                style={{ padding: '10px 16px', fontWeight: 600 }}
              >
                Save as Draft
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SUB-TAB 2: WHATSAPP CAMPAIGNS DASHBOARD */}
      {subTab === 'DASHBOARD' && (
        <div className="card">
          <div className="campaigns-tab-header">
            <h2>WhatsApp Campaigns ({campaigns.length})</h2>
            <button type="button" className="btn-refresh-clean" onClick={fetchCampaigns} disabled={loadingCampaigns}>
              <RefreshCw size={13} className={loadingCampaigns ? 'spinning' : ''} /> Refresh
            </button>
          </div>

          {campaigns.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--text-muted)' }}>
              <MessageCircle size={32} style={{ color: '#22c55e', margin: '0 auto 8px', display: 'block' }} />
              <p style={{ margin: '0 0 6px 0', fontWeight: 600 }}>No WhatsApp campaigns created yet.</p>
              <span style={{ fontSize: '12.5px' }}>Switch to <strong>Compose WA Campaign</strong> to start Muenza WhatsApp outreach!</span>
            </div>
          ) : (
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Campaign &amp; Template</th>
                    <th>Status</th>
                    <th>Delivery Tracking</th>
                    <th>Pace / Cap</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map(c => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.name}</strong>
                        <div style={{ fontSize: '12px', color: '#64748b' }}>
                          Template: <code>{c.template_name}</code> ({c.language})
                        </div>
                      </td>
                      <td>
                        <span className={`badge ${(c.status || 'draft').toLowerCase()}`}>{c.status}</span>
                      </td>
                      <td>
                        <div className="wa-delivery-stats">
                          <span className="wa-stat sent">Sent: <strong>{c.sent_count || 0}</strong>/{c.total_leads || 0}</span>
                          <span className="wa-stat delivered">Delivered: <strong>{c.delivered_count || 0}</strong></span>
                          {(c.failed_count || 0) > 0 && (
                            <span className="wa-stat failed">Failed: <strong>{c.failed_count}</strong></span>
                          )}
                        </div>
                      </td>
                      <td style={{ fontSize: '12px', color: '#64748b' }}>
                        {c.daily_cap || 50}/day · {c.pace_delay_seconds || 20}s
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {c.status !== 'COMPLETED' && (
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ padding: '6px 10px', fontSize: '12px' }}
                              onClick={() => handleToggleCampaign(c.id, c.status)}
                            >
                              {c.status === 'RUNNING' ? <><Pause size={12} /> Pause</> : <><Play size={12} /> Start</>}
                            </button>
                          )}
                          {c.status === 'RUNNING' && (
                            <button
                              type="button"
                              className="btn-stop-campaign"
                              onClick={() => handleStopCampaign(c.id)}
                            >
                              Stop
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '6px 10px', fontSize: '12px' }}
                            onClick={() => openDeliveryLog(c)}
                            title="View Per-Lead Delivery Log"
                          >
                            <Eye size={13} /> Log
                          </button>
                          <button
                            type="button"
                            className="btn-danger"
                            onClick={() => handleDeleteCampaign(c.id)}
                            title="Delete Campaign"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: MUENZA BSP SETTINGS */}
      {subTab === 'SETTINGS' && (
        <div className="card">
          <div className="card-header-flex">
            <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Key size={19} color="#16a34a" /> Muenza WhatsApp BSP Integration
            </h2>
            <span className={`badge ${settings.configured ? 'active' : 'paused'}`}>
              {settings.configured ? `Connected (${settings.maskedKey})` : 'Not Connected'}
            </span>
          </div>

          {settingsMsg && (
            <div className={`account-status-banner ${settingsMsg.type}`}>
              {settingsMsg.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
              <span>{settingsMsg.text}</span>
            </div>
          )}

          <form onSubmit={handleSaveSettings} className="account-form-stacked">
            <div className="wa-form-two-col">
              <div className="form-group">
                <label>Muenza API Key (<code>x-api-key</code>)</label>
                <input
                  type="password"
                  className="form-input"
                  required
                  value={apiKeyInput}
                  onChange={e => setApiKeyInput(e.target.value)}
                  placeholder="Paste your API Key from Muenza -> API & Docs"
                />
              </div>
              <div className="form-group">
                <label>Muenza API Base URL</label>
                <input
                  type="url"
                  className="form-input"
                  value={baseUrlInput}
                  onChange={e => setBaseUrlInput(e.target.value)}
                  placeholder="https://muenza.com"
                />
              </div>
            </div>

            <div className="account-form-actions">
              {settings.source === 'user' && (
                <button
                  type="button"
                  className="btn-danger"
                  onClick={handleDisconnectPersonalKey}
                  disabled={savingSettings}
                >
                  Disconnect Key
                </button>
              )}
              <button type="submit" className="btn-primary account-submit-btn" disabled={savingSettings}>
                <CheckCircle2 size={15} /> {savingSettings ? 'Verifying with Muenza...' : 'Verify & Save Muenza Key'}
              </button>
            </div>
          </form>

          {/* Delivery Callback URL Info */}
          <div className="wa-webhook-box">
            <div className="wa-webhook-title">Delivery Tracking Webhook URL (Auto-sent with every message)</div>
            <div className="wa-webhook-row">
              <code>{settings.webhookUrl || 'https://contaque.mooo.com/api/whatsapp/callback'}</code>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '5px 10px', fontSize: '12px' }}
                onClick={() => {
                  navigator.clipboard.writeText(settings.webhookUrl || 'https://contaque.mooo.com/api/whatsapp/callback');
                  setCopiedWebhook(true);
                  setTimeout(() => setCopiedWebhook(false), 2000);
                }}
              >
                {copiedWebhook ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy</>}
              </button>
            </div>
            <span className="help-text">
              Contaqués automatically passes this callback URL as <code>webhookUrl</code> to Muenza so delivery statuses (<code>Sent</code> &rarr; <code>Delivered</code> / <code>Failed</code>) update live.
            </span>
          </div>
        </div>
      )}

      {/* Delivery Log Modal */}
      {logCampaign && createPortal(
        <div className="campaign-confirm-overlay" onClick={() => setLogCampaign(null)}>
          <div className="campaign-confirm-modal wa-log-modal" onClick={e => e.stopPropagation()}>
            <div className="confirm-modal-header">
              <h3><MessageCircle size={18} color="#16a34a" /> Delivery Log: {logCampaign.name}</h3>
              <button type="button" onClick={() => setLogCampaign(null)} style={{ background: 'none', border: 'none', cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <div className="confirm-modal-body" style={{ maxHeight: '65vh', overflowY: 'auto' }}>
              {loadingLog ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>Loading message delivery statuses...</div>
              ) : logMessages.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>No messages found.</div>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Business</th>
                      <th>Phone</th>
                      <th>Status</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {logMessages.map(m => (
                      <tr key={m.id}>
                        <td>{m.business_name || '-'}</td>
                        <td><code>{m.recipient_phone}</code></td>
                        <td>
                          <span className={`wa-msg-status-pill status-${(m.status || 'pending').toLowerCase()}`}>
                            {m.status}
                          </span>
                        </td>
                        <td style={{ fontSize: '11.5px', color: m.error_msg ? '#dc2626' : '#64748b' }}>
                          {m.error_msg || (m.muenza_message_id ? `ID: ${m.muenza_message_id.slice(0, 18)}...` : '-')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

export default WhatsAppOutreachPanel;
