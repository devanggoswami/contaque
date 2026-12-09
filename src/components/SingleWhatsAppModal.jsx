import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, Send, X, CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { API_URL } from '../config';
import { useAuth } from '../context/AuthContext';

function SingleWhatsAppModal({ lead, jobInfo, onClose, onSent }) {
  const { authFetch } = useAuth();
  const [templates, setTemplates] = useState([]);
  const [loadingTpls, setLoadingTpls] = useState(true);
  const [tplError, setTplError] = useState('');

  const [selectedTplKey, setSelectedTplKey] = useState('');
  const [variables, setVariables] = useState([]);
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaType, setMediaType] = useState('');
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  const targetPhone = lead?.whatsapp || lead?.mobile || lead?.phone || '';
  const selectedTemplate = templates.find(t => `${t.name}__${t.language}` === selectedTplKey) || null;

  useEffect(() => {
    let active = true;
    const loadTemplates = async () => {
      setLoadingTpls(true);
      setTplError('');
      try {
        const res = await authFetch(`${API_URL}/api/whatsapp/templates`);
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          setTplError(data.error || 'Connect your Muenza API Key in Campaigns -> WhatsApp (Muenza BSP) first.');
        } else {
          setTemplates(data.templates || []);
        }
      } catch (e) {
        if (active) setTplError('Network error loading Muenza templates.');
      }
      if (active) setLoadingTpls(false);
    };
    loadTemplates();
    return () => { active = false; };
  }, [authFetch]);

  const handleSelectTemplate = (key) => {
    setSelectedTplKey(key);
    setStatusMsg(null);
    const tpl = templates.find(t => `${t.name}__${t.language}` === key);
    if (!tpl) {
      setVariables([]);
      setMediaType('');
      setMediaUrl('');
      return;
    }
    const count = tpl.variableCount || 0;
    const autoVars = Array.from({ length: count }, (_, idx) => {
      if (idx === 0) return lead?.name || '';
      if (idx === 1) return jobInfo?.location || lead?.category || '';
      if (idx === 2) return lead?.category || jobInfo?.keyword || '';
      return '';
    });
    setVariables(autoVars);
    if (tpl.headerFormat === 'IMAGE') setMediaType('image');
    else if (tpl.headerFormat === 'DOCUMENT') setMediaType('document');
    else if (tpl.headerFormat === 'VIDEO') setMediaType('video');
    else {
      setMediaType('');
      setMediaUrl('');
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!selectedTemplate) return;
    setSending(true);
    setStatusMsg(null);
    try {
      const res = await authFetch(`${API_URL}/api/whatsapp/send-single`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lead_id: lead?.id || null,
          business_name: lead?.name || '',
          category: lead?.category || jobInfo?.keyword || '',
          city: jobInfo?.location || '',
          to: targetPhone,
          template: selectedTemplate.name,
          language: selectedTemplate.language,
          variables,
          mediaUrl: mediaUrl.trim(),
          mediaType
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setStatusMsg({ type: 'error', text: data.error || 'Failed to send WhatsApp template.' });
      } else {
        setStatusMsg({ type: 'success', text: `Template "${selectedTemplate.name}" sent to ${targetPhone}!` });
        if (onSent && lead?.id) {
          onSent(lead.id, { status: 'SENT', template_name: selectedTemplate.name });
        }
      }
    } catch (err) {
      setStatusMsg({ type: 'error', text: 'Network error sending WhatsApp template.' });
    }
    setSending(false);
  };

  const getPreviewText = () => {
    if (!selectedTemplate) return '';
    let preview = selectedTemplate.bodyText || '';
    variables.forEach((v, i) => {
      preview = preview.split(`{{${i + 1}}}`).join(v || `{{${i + 1}}}`);
    });
    return preview;
  };

  if (!lead) return null;

  return createPortal(
    <div
      style={{
        position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)',
        display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10050, padding: '16px'
      }}
      onClick={onClose}
    >
      <div
        style={{
          background: '#ffffff', borderRadius: '14px', width: '100%', maxWidth: '520px',
          boxShadow: '0 20px 50px rgba(0,0,0,0.25)', overflow: 'hidden', maxHeight: '90vh', display: 'flex', flexDirection: 'column'
        }}
        onClick={e => e.stopPropagation()}
      >
        <div style={{ padding: '16px 20px', borderBottom: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <MessageCircle size={19} color="#16a34a" />
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
              Send WhatsApp Template (Muenza BSP)
            </h3>
          </div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#64748b' }}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSend} style={{ padding: '18px 20px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '10px 12px', fontSize: '13px' }}>
            <div><strong>Lead:</strong> {lead.name || 'Unnamed Lead'}</div>
            <div style={{ marginTop: '3px', color: '#475569' }}><strong>Phone:</strong> <code>{targetPhone}</code></div>
          </div>

          {tplError && (
            <div style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.28)', color: '#dc2626', borderRadius: '8px', padding: '10px 12px', fontSize: '12.5px', display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
              <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '2px' }} />
              <span>{tplError}</span>
            </div>
          )}

          {statusMsg && (
            <div style={{
              background: statusMsg.type === 'success' ? 'rgba(22,163,74,0.1)' : 'rgba(239,68,68,0.08)',
              border: `1px solid ${statusMsg.type === 'success' ? 'rgba(22,163,74,0.3)' : 'rgba(239,68,68,0.28)'}`,
              color: statusMsg.type === 'success' ? '#15803d' : '#dc2626',
              borderRadius: '8px', padding: '10px 12px', fontSize: '12.5px', display: 'flex', gap: '8px', alignItems: 'flex-start'
            }}>
              {statusMsg.type === 'success' ? <CheckCircle2 size={15} /> : <AlertCircle size={15} />}
              <span>{statusMsg.text}</span>
            </div>
          )}

          <div>
            <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px', color: '#334155' }}>
              Approved Template
            </label>
            <select
              className="form-input"
              required
              disabled={loadingTpls || templates.length === 0}
              value={selectedTplKey}
              onChange={e => handleSelectTemplate(e.target.value)}
              style={{ width: '100%', padding: '9px 11px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '13px' }}
            >
              <option value="">
                {loadingTpls ? 'Loading Muenza templates...' : templates.length === 0 ? '-- No templates available --' : '-- Choose Template --'}
              </option>
              {templates.map(t => (
                <option key={`${t.name}__${t.language}`} value={`${t.name}__${t.language}`}>
                  {t.name} ({t.language} · {t.category})
                </option>
              ))}
            </select>
          </div>

          {selectedTemplate && (
            <>
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '10px 12px', fontSize: '12.5px', whiteSpace: 'pre-wrap', color: '#0f172a' }}>
                {getPreviewText()}
              </div>

              {selectedTemplate.variableCount > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  {variables.map((v, i) => (
                    <div key={i}>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                        Variable {`{{${i + 1}}}`}
                      </label>
                      <input
                        type="text"
                        value={v}
                        onChange={e => {
                          const next = [...variables];
                          next[i] = e.target.value;
                          setVariables(next);
                        }}
                        style={{ width: '100%', padding: '8px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                      />
                    </div>
                  ))}
                </div>
              )}

              {['IMAGE', 'DOCUMENT', 'VIDEO'].includes(selectedTemplate.headerFormat) && (
                <div>
                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 600, color: '#475569', marginBottom: '4px' }}>
                    {selectedTemplate.headerFormat} Media URL (https://)
                  </label>
                  <input
                    type="url"
                    required
                    value={mediaUrl}
                    onChange={e => setMediaUrl(e.target.value)}
                    placeholder="https://yourdomain.com/file.jpg"
                    style={{ width: '100%', padding: '8px 10px', borderRadius: '7px', border: '1px solid #cbd5e1', fontSize: '13px' }}
                  />
                </div>
              )}
            </>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', paddingTop: '6px', borderTop: '1px solid #f1f5f9' }}>
            <button
              type="button"
              onClick={onClose}
              style={{ padding: '8px 14px', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#ffffff', color: '#334155', fontWeight: 600, fontSize: '13px', cursor: 'pointer' }}
            >
              Close
            </button>
            <button
              type="submit"
              disabled={sending || !selectedTemplate}
              style={{
                padding: '8px 16px', borderRadius: '8px', border: 'none', background: '#16a34a', color: '#ffffff',
                fontWeight: 700, fontSize: '13px', cursor: sending || !selectedTemplate ? 'not-allowed' : 'pointer',
                opacity: sending || !selectedTemplate ? 0.6 : 1, display: 'inline-flex', alignItems: 'center', gap: '6px'
              }}
            >
              {sending ? <RefreshCw size={14} /> : <Send size={14} />}
              {sending ? 'Sending...' : 'Send via Muenza'}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}

export default SingleWhatsAppModal;
