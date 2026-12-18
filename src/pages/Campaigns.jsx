import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { 
  Mail, Send, Settings, UserPlus, Play, Pause, Trash2, 
  Activity, Download, FileSpreadsheet, FileText, CheckCircle2, 
  Search, Filter, Globe, Phone, Share2, Sparkles, Check, X, RefreshCw,
  Info, Clock, AlertCircle, MessageCircle
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { API_URL } from '../config';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import LockedFeatureGate from '../components/LockedFeatureGate';
import WhatsAppOutreachPanel from '../components/WhatsAppOutreachPanel';
import './Campaigns.css';

// DD/MM/YYYY hh:mm AM/PM Formatter
const formatDateTime = (dateStr) => {
  if (!dateStr) return 'N/A';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return 'N/A';
  
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? String(hours).padStart(2, '0') : '12';
  
  return `${day}/${month}/${year} ${hours}:${minutes} ${ampm}`;
};

const EMAIL_PROVIDER_PRESETS = {
  gmail: {
    label: 'Gmail',
    shortLabel: 'Gmail',
    smtp_host: 'smtp.gmail.com',
    smtp_port: 465,
    smtp_secure: true,
    imap_host: 'imap.gmail.com',
    imap_port: 993,
    emailPlaceholder: 'you@gmail.com',
    passLabel: '16-Digit App Password',
    passPlaceholder: 'abcd efgh ijkl mnop'
  },
  zoho_in: {
    label: 'Zoho Mail (India)',
    shortLabel: 'Zoho IN',
    smtp_host: 'smtp.zoho.in',
    smtp_port: 465,
    smtp_secure: true,
    imap_host: 'imap.zoho.in',
    imap_port: 993,
    emailPlaceholder: 'you@yourdomain.com or you@zohomail.in',
    passLabel: 'Zoho App Password',
    passPlaceholder: 'Your Zoho App-Specific Password'
  },
  zoho_com: {
    label: 'Zoho Mail (Global)',
    shortLabel: 'Zoho Global',
    smtp_host: 'smtp.zoho.com',
    smtp_port: 465,
    smtp_secure: true,
    imap_host: 'imap.zoho.com',
    imap_port: 993,
    emailPlaceholder: 'you@yourdomain.com or you@zohomail.com',
    passLabel: 'Zoho App Password',
    passPlaceholder: 'Your Zoho App-Specific Password'
  },
  outlook: {
    label: 'Outlook / 365',
    shortLabel: 'Outlook',
    smtp_host: 'smtp.office365.com',
    smtp_port: 587,
    smtp_secure: false,
    imap_host: 'outlook.office365.com',
    imap_port: 993,
    emailPlaceholder: 'you@outlook.com or you@yourdomain.com',
    passLabel: 'App Password / Password',
    passPlaceholder: 'Your Outlook SMTP Password'
  },
  custom: {
    label: 'Custom SMTP',
    shortLabel: 'Custom SMTP',
    smtp_host: '',
    smtp_port: 465,
    smtp_secure: true,
    imap_host: '',
    imap_port: 993,
    emailPlaceholder: 'sales@yourdomain.com',
    passLabel: 'SMTP Password / App Password',
    passPlaceholder: 'Your mailbox SMTP password'
  }
};

const getProviderBadgeLabel = (provider) => {
  const key = (provider || 'gmail').toLowerCase();
  return EMAIL_PROVIDER_PRESETS[key]?.shortLabel || 'Custom SMTP';
};

// Client-side image optimizer: dynamically shrinks high-res screenshots/photos
// so they stay under 500KB, preventing HTTP 413 and speeding up delivery.
async function compressImageIfNeeded(file) {
  if (!file || !file.type || !file.type.startsWith('image/')) return file;
  if (file.type === 'image/gif' || file.type === 'image/svg+xml') return file;

  return new Promise((resolve) => {
    try {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          try {
            let width = img.width;
            let height = img.height;
            const maxDim = 1600;

            if (file.size < 600 * 1024 && width <= maxDim && height <= maxDim) {
              return resolve(file);
            }

            if (width > height && width > maxDim) {
              height = Math.round((height * maxDim) / width);
              width = maxDim;
            } else if (height > maxDim) {
              width = Math.round((width * maxDim) / height);
              height = maxDim;
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            canvas.toBlob(
              (blob) => {
                if (!blob || blob.size >= file.size) {
                  return resolve(file);
                }
                const cleanName = (file.name || 'image').replace(/\.[^.]+$/, '.jpg');
                const compressedFile = new File([blob], cleanName, {
                  type: 'image/jpeg',
                  lastModified: Date.now()
                });
                resolve(compressedFile);
              },
              'image/jpeg',
              0.82
            );
          } catch (err) {
            resolve(file);
          }
        };
        img.onerror = () => resolve(file);
        img.src = e.target.result;
      };
      reader.onerror = () => resolve(file);
      reader.readAsDataURL(file);
    } catch (e) {
      resolve(file);
    }
  });
}

function Campaigns() {
  const { authFetch, userPlan, user } = useAuth();
  const hasAccess = userPlan === 'plus' || userPlan === 'pack' || user?.role === 'Administrator' || user?.isAdmin;
  const [activeTab, setActiveTab] = useState('STUDIO'); // STUDIO, DASHBOARD, ACCOUNTS
  
  // Data
  const [accounts, setAccounts] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [limits, setLimits] = useState({
    plan: userPlan || 'free',
    planName: userPlan === 'pack' ? 'Value Pack' : (userPlan === 'plus' ? 'Value Plus' : 'Free Plan'),
    maxAccounts: userPlan === 'pack' ? 4 : (userPlan === 'plus' ? 1 : 0),
    dailyEmailLimit: userPlan === 'pack' ? 1600 : (userPlan === 'plus' ? 400 : 0),
    dailySentToday: 0,
    canAddAccount: userPlan === 'pack' || userPlan === 'plus',
    accountLimitReached: false,
    entitlementLabel: userPlan === 'pack' ? '4 Gmail accounts · 1,600 emails/day' : (userPlan === 'plus' ? '1 Gmail account · 400 emails/day' : '0 Gmail accounts · 0 emails/day'),
    usageLabel: '0 emails used today'
  });
  
  // Form States
  const [newAccount, setNewAccount] = useState({
    provider: 'gmail',
    email: '',
    app_password: '',
    sender_name: '',
    smtp_host: 'smtp.gmail.com',
    smtp_port: 465,
    smtp_secure: true,
    imap_host: 'imap.gmail.com',
    imap_port: 993
  });
  const [showAdvancedSmtp, setShowAdvancedSmtp] = useState(false);
  const [testingConnection, setTestingConnection] = useState(false);
  const [accountStatusMsg, setAccountStatusMsg] = useState(null);
  const [newCampaign, setNewCampaign] = useState({ 
    name: '', 
    subject: '', 
    body_html: '', 
    target_mode: 'SPECIFIC', 
    target_job_ids: [], 
    manual_emails: '', 
    image_link: '',
    sender_account_id: ''
  });
  const [attachmentFile, setAttachmentFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [jobSearch, setJobSearch] = useState('');
  const [gmailOnly, setGmailOnly] = useState(true);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [accRes, campRes, jobRes, limRes] = await Promise.all([
        authFetch(`${API_URL}/api/campaigns/accounts`),
        authFetch(`${API_URL}/api/campaigns/list`),
        authFetch(`${API_URL}/api/jobs`),
        authFetch(`${API_URL}/api/campaigns/limits`)
      ]);
      const accData = await accRes.json();
      const campData = await campRes.json();
      const jobData = await jobRes.json();
      if (limRes.ok) {
        const limData = await limRes.json();
        setLimits(limData);
      }
      setAccounts(Array.isArray(accData) ? accData : []);
      setCampaigns(Array.isArray(campData) ? campData : []);
      setJobs(Array.isArray(jobData) ? jobData : []);
    } catch (e) {
      console.error(e);
    }
  }, [authFetch]);

  useEffect(() => {
    if (!hasAccess) return;
    fetchData();
    const int = setInterval(fetchData, 10000);
    return () => clearInterval(int);
  }, [hasAccess, fetchData]);

  // Auto-bind first active sending account if none selected
  useEffect(() => {
    if (accounts.length > 0 && !newCampaign.sender_account_id) {
      const firstActive = accounts.find(a => a.status === 'ACTIVE') || accounts[0];
      if (firstActive) {
        setNewCampaign(prev => ({ ...prev, sender_account_id: String(firstActive.id) }));
      }
    }
  }, [accounts, newCampaign.sender_account_id]);

  // Robust Text Sanitizer to eliminate crashed / mojibake characters and unwanted domain slugs
  const sanitizeText = (text) => {
    if (!text) return '';
    let str = String(text);
    // Remove control characters & non-printable bytes
    str = str.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\uFFFD\uFEFF]/g, '');
    // Remove any word/token containing mojibake markers (þ, ð, ÿ, etc.)
    str = str.replace(/[^\s]*[þðÿ\u00FE\u00DE\u00F0\u00FF][^\s]*/gi, '');
    // Remove corrupted high-byte garbage sequences (e.g. þÿþÛ þÈţ þ› etc.)
    str = str.replace(/[\u00FE\u00FF\u00FD\u00DE\u00DF\u00C0-\u00C6\u00D0-\u00D6\u00D8-\u00DF\u00E0-\u00E6\u00F0-\u00F6\u00F8-\u00FD]{2,}/g, ' ');
    // Remove isolated symbols/bullets/macrons leftover from mojibake
    str = str.replace(/[\u2022\u00AF\u00B8\u017E\u017D\u20AC\^|~]+/g, ' ');
    // Remove specific Yahoo artifact sequences
    str = str.replace(/Ø<[A-Za-z0-9\s&þ®ð›·]+/gi, ' ');
    str = str.replace(/[þÿ·ð®]+/gi, ' ');
    str = str.replace(/Â|â€¢|â€“|â€”|â€™|â€œ|â€/g, ' ');
    // Remove non-latin complex scripts (Arabic, etc.) that cannot be rendered by jsPDF standard helvetica
    str = str.replace(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g, '');
    // Normalize spaces
    str = str.replace(/\s+/g, ' ').trim();
    return str;
  };

  const cleanBusinessName = (name) => {
    if (!name) return 'Business Contact';
    let str = sanitizeText(name);
    // Strip site domain prefixes like Facebookhttps://secure.facebook.com...
    str = str.replace(/^(?:Facebook|LinkedIn|Instagram|Twitter|YouTube|Crunchbase|GitHub)?(?:https?:\/\/[^\s]+)?/i, '');
    // Remove duplicated lowercase slug prefix concatenated with uppercase name
    const match = str.match(/^([a-z0-9_-]{4,20})([A-Z].*)$/);
    if (match && match[2] && match[2].length > 3) {
      str = match[2];
    }
    // Remove trailing site suffixes
    str = str.split(' | ')[0].split(' - Facebook')[0].split(' - LinkedIn')[0].split(' - Instagram')[0].trim();
    return str || 'Business Contact';
  };

  const cleanAddress = (addr, defaultLoc) => {
    if (!addr) return defaultLoc || 'Location';
    let str = sanitizeText(addr);
    str = str.replace(/^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},?\s+\d{4}\s*[·•-]?\s*/i, '');
    str = str.replace(/^Posts\s+/i, '');
    // Remove isolated numbers between hyphens left over from stripped Arabic address chunks (e.g. ' - 407 - 1 - ')
    str = str.replace(/\s*[-–—]\s*\d+(?:\s*[-–—]\s*\d+)*\s*[-–—]\s*/g, ' - ');
    str = str.replace(/\s*[-–—]\s*[-–—\s]*/g, ' - ');
    str = str.replace(/\s*,\s*,\s*/g, ', ');
    str = str.replace(/\s+/g, ' ').trim();
    str = str.replace(/^[\s,.\-–—]+|[\s,.\-–—]+$/g, '');
    if (str.length < 3) return defaultLoc || 'Location';
    return str.substring(0, 240);
  };

  const formatDisplayUrl = (url) => {
    if (!url || url === '-') return '-';
    try {
      let clean = url.replace(/^https?:\/\/(www\.)?/i, '');
      clean = clean.split('?')[0].split('#')[0];
      if (clean.length > 32) {
        clean = clean.substring(0, 30) + '...';
      }
      return clean.replace(/\/$/, '') || '-';
    } catch {
      return String(url).substring(0, 30);
    }
  };

  const formatSourceLabel = (url) => {
    if (!url || url === '-') return '-';
    if (url.includes('maps.google.com') || url.includes('google.com/maps') || url.includes('google.')) {
      return 'Listed Profile';
    }
    if (url.includes('facebook.com')) {
      return 'Facebook Profile';
    }
    if (url.includes('instagram.com')) {
      return 'Instagram Profile';
    }
    if (url.includes('linkedin.com')) {
      return 'LinkedIn Profile';
    }
    if (url.includes('yellowpages.com') || url.includes('yell.com')) {
      return 'YellowPages Listing';
    }
    return formatDisplayUrl(url);
  };

  const cleanStr = (str) => {
    if (!str || str === 'undefined' || str === 'null') return '-';
    return String(str).trim();
  };

  const handleProviderSelect = (providerKey) => {
    const preset = EMAIL_PROVIDER_PRESETS[providerKey] || EMAIL_PROVIDER_PRESETS.gmail;
    setAccountStatusMsg(null);
    setNewAccount(prev => ({
      ...prev,
      provider: providerKey,
      smtp_host: preset.smtp_host,
      smtp_port: preset.smtp_port,
      smtp_secure: preset.smtp_secure,
      imap_host: preset.imap_host,
      imap_port: preset.imap_port
    }));
    if (providerKey === 'custom') {
      setShowAdvancedSmtp(true);
    } else {
      setShowAdvancedSmtp(false);
    }
  };

  const handleTestAccountConnection = async () => {
    if (!newAccount.email.trim() || !newAccount.app_password.trim()) {
      setAccountStatusMsg({ type: 'error', text: 'Please enter both email address and password first.' });
      return;
    }
    if (newAccount.provider === 'custom' && !newAccount.smtp_host.trim()) {
      setAccountStatusMsg({ type: 'error', text: 'Please enter the SMTP Host for your custom email.' });
      return;
    }
    setTestingConnection(true);
    setAccountStatusMsg(null);
    try {
      const res = await authFetch(`${API_URL}/api/campaigns/accounts/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newAccount)
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setAccountStatusMsg({ type: 'error', text: data.error || 'SMTP connection failed.' });
      } else {
        setAccountStatusMsg({ type: 'success', text: data.message || 'SMTP connection verified successfully!' });
      }
    } catch (e) {
      setAccountStatusMsg({ type: 'error', text: 'Network error while testing SMTP connection.' });
    }
    setTestingConnection(false);
  };

  const handleAddAccount = async (e) => {
    e.preventDefault();
    if (limits && !limits.canAddAccount) {
      alert(limits.accountLimitReached 
        ? "You've reached the email account limit for your current plan." 
        : "Please upgrade your plan to add sending accounts.");
      return;
    }
    setLoading(true);
    setAccountStatusMsg(null);
    try {
      const res = await authFetch(`${API_URL}/api/campaigns/accounts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newAccount)
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        setAccountStatusMsg({ type: 'error', text: data.error || "Error adding account" });
      } else {
        const preset = EMAIL_PROVIDER_PRESETS[newAccount.provider] || EMAIL_PROVIDER_PRESETS.gmail;
        setNewAccount({
          provider: newAccount.provider,
          email: '',
          app_password: '',
          sender_name: '',
          smtp_host: preset.smtp_host,
          smtp_port: preset.smtp_port,
          smtp_secure: preset.smtp_secure,
          imap_host: preset.imap_host,
          imap_port: preset.imap_port
        });
        setAccountStatusMsg({ type: 'success', text: `Connected ${data.email} successfully!` });
        if (data && data.id) {
          setNewCampaign(prev => ({ ...prev, sender_account_id: String(data.id) }));
        }
        fetchData();
      }
    } catch (e) {
      setAccountStatusMsg({ type: 'error', text: "Error adding account" });
    }
    setLoading(false);
  };

  const handleDeleteAccount = async (id) => {
    if(!confirm("Delete this email account?")) return;
    try {
      await authFetch(`${API_URL}/api/campaigns/accounts/${id}`, { method: 'DELETE' });
      if (String(newCampaign.sender_account_id) === String(id)) {
        setNewCampaign(prev => ({ ...prev, sender_account_id: '' }));
      }
      fetchData();
    } catch (e) {}
  };

  // Pre-submit validation and opening the confirmation modal
  const handlePreSubmit = (e) => {
    e.preventDefault();
    if (!newCampaign.name.trim()) {
      alert("Please enter a campaign name.");
      return;
    }
    if (!newCampaign.sender_account_id) {
      alert("Please select a Gmail sending account. If you haven't added one, please go to the Sending Accounts tab.");
      return;
    }
    if (newCampaign.target_mode === 'SPECIFIC' && (!newCampaign.target_job_ids || newCampaign.target_job_ids.length === 0)) {
      alert("Please select at least one job for targeting.");
      return;
    }
    if (newCampaign.target_mode === 'MANUAL' && (!newCampaign.manual_emails || !newCampaign.manual_emails.trim())) {
      alert("Please enter at least one manual email recipient.");
      return;
    }
    setShowConfirmModal(true);
  };

  const executeCreateCampaign = async () => {
    setShowConfirmModal(false);
    setLoading(true);
    try {
      let attachment_filename = null;
      let attachment_type = null;

      if (attachmentFile) {
        if (attachmentFile.size > 25 * 1024 * 1024) {
          alert('Attachment file is too large. Please select a file under 25MB.');
          setLoading(false);
          return;
        }

        // Optimize high-res screenshots/photos to lightweight JPEG under 500KB
        const fileToUpload = await compressImageIfNeeded(attachmentFile);

        const formData = new FormData();
        formData.append('attachment', fileToUpload);
        const uploadRes = await authFetch(`${API_URL}/api/campaigns/upload`, {
          method: 'POST',
          body: formData
        });
        
        let uploadData = {};
        const uploadContentType = uploadRes.headers.get('content-type') || '';
        if (uploadContentType.includes('application/json')) {
          uploadData = await uploadRes.json().catch(() => ({}));
        } else {
          const text = await uploadRes.text().catch(() => '');
          if (uploadRes.status === 413) {
            alert('The uploaded file exceeds the web server payload limit (HTTP 413). Please choose a smaller file or compress your PDF before uploading.');
            setLoading(false);
            return;
          }
          throw new Error(text.includes('Error') 
            ? `Attachment upload failed: Server returned ${uploadRes.status}` 
            : `Upload server returned unexpected response (${uploadRes.status})`);
        }

        if (uploadRes.ok && uploadData.success) {
          attachment_filename = uploadData.filename;
          attachment_type = uploadData.type;
        } else {
          alert(uploadData.error || 'Failed to upload attachment file');
          setLoading(false);
          return;
        }
      }

      const payload = {
        ...newCampaign,
        attachment_filename,
        attachment_type
      };

      const res = await authFetch(`${API_URL}/api/campaigns/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      
      let data = {};
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        data = await res.json().catch(() => ({}));
      } else {
        const text = await res.text().catch(() => '');
        throw new Error(text.includes('Cannot') || text.includes('Error') 
          ? `Server returned HTTP ${res.status}. Please make sure you are accessing via https://contaque.mooo.com.` 
          : `Server returned non-JSON response (${res.status})`);
      }

      if (!res.ok || data.error) {
        alert(data.error || `Server error (${res.status}): ${res.statusText || 'Unable to create campaign'}`);
      } else {
        alert(`Campaign created successfully!\n\n• Sending from: ${data.senderEmail || 'Selected Gmail'}\n• Queued: ${data.queuedCount} unique recipients\n\nYou can start outreach from the Live Dashboard.`);
        setNewCampaign({ 
          name: '', 
          subject: '', 
          body_html: '', 
          target_mode: 'SPECIFIC', 
          target_job_ids: [], 
          manual_emails: '', 
          image_link: '',
          sender_account_id: String(newCampaign.sender_account_id || (accounts.length > 0 ? accounts[0].id : ''))
        });
        setAttachmentFile(null);
        setActiveTab('DASHBOARD');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        fetchData();
      }
    } catch (e) {
      console.error('[Create Campaign Error]:', e);
      alert(e.message || "Error creating campaign");
    }
    setLoading(false);
  };

  const handleToggleStatus = async (id, currentStatus) => {
    const newStatus = currentStatus === 'RUNNING' ? 'PAUSED' : 'RUNNING';
    try {
      const res = await authFetch(`${API_URL}/api/campaigns/${id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: newStatus })
      });
      const data = await res.json();
      if (data.error) {
        alert(data.error);
      }
      fetchData();
    } catch(e) {
      alert("Error updating campaign status");
    }
  };

  const handleStopCampaign = async (id) => {
    if (!window.confirm("Stop this campaign? This will pause outreach and cancel all remaining pending emails in the queue so they will never send.")) return;
    try {
      const res = await authFetch(`${API_URL}/api/campaigns/${id}/status`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'STOPPED' })
      });
      const data = await res.json();
      if (data.error) {
        alert(data.error);
      }
      fetchData();
    } catch(e) {
      alert("Error stopping campaign");
    }
  };

  const handleDeleteCampaign = async (id) => {
    if (!window.confirm("Are you sure you want to delete this campaign? This will also remove all pending emails for this campaign from the queue.")) return;
    try {
      await authFetch(`${API_URL}/api/campaigns/${id}`, {
        method: 'DELETE'
      });
      fetchData();
    } catch(e) {
      alert("Error deleting campaign");
    }
  };

  return (
    <LockedFeatureGate
      featureTitle="Campaign Studio"
      featureTagline="Automated Cold Email Outreach Engine"
      featureIcon={Mail}
      bullets={[
        "Multi-account Gmail & Google Workspace rotating sender engine",
        "Smart anti-spam rate limiting & automated background queue",
        "Rich personalized template editor with dynamic lead data merge",
        "Lowest extraction rates across all data mining engines"
      ]}
    >
      <div className="page-content animate-slide-up">
      <div className="campaigns-header">
        <div className="campaigns-title-group">
          <h1>Campaign Studio</h1>
          <p>Automate your cold email outreach using Gmail, Zoho Mail, Outlook, or Custom SMTP accounts.</p>
        </div>

        {/* Rotating Border Live Toggle for Gmail Accounts Only */}
        <div 
          className={`gmail-rotating-badge-container ${!gmailOnly ? 'is-disabled' : ''}`}
          onClick={() => setGmailOnly(!gmailOnly)}
          title="Toggle Strict Gmail Accounts Mode"
        >
          <div className="gmail-rotating-badge-inner">
            <span className={`gmail-blink-dot ${!gmailOnly ? 'paused' : ''}`}></span>
            
            <div className="gmail-icon-badge">
              <svg width="15" height="15" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"/>
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"/>
              </svg>
            </div>

            <div className="gmail-text-group">
              <span className="gmail-title">Only Gmail Accounts Only</span>
              <span className="gmail-status-sub">{gmailOnly ? 'Active (Strict Filter)' : 'Disabled (All Domains)'}</span>
            </div>

            <div className={`gmail-toggle-track ${!gmailOnly ? 'off' : ''}`}>
              <div className="gmail-toggle-thumb"></div>
            </div>
          </div>
        </div>
      </div>

      <div className="tabs-container">
        <button className={`tab-btn ${activeTab === 'STUDIO' ? 'active' : ''}`} onClick={() => setActiveTab('STUDIO')}>
          <Send size={15} /> 
          <span className="tab-text-desktop">Compose Campaign</span>
          <span className="tab-text-mobile">Compose</span>
        </button>
        <button className={`tab-btn ${activeTab === 'DASHBOARD' ? 'active' : ''}`} onClick={() => setActiveTab('DASHBOARD')}>
          <Activity size={15} /> 
          <span className="tab-text-desktop">Live Dashboard</span>
          <span className="tab-text-mobile">Dashboard</span>
        </button>
        <button className={`tab-btn ${activeTab === 'ACCOUNTS' ? 'active' : ''}`} onClick={() => setActiveTab('ACCOUNTS')}>
          <Settings size={15} /> 
          <span className="tab-text-desktop">Sending Accounts ({accounts.length})</span>
          <span className="tab-text-mobile">Accounts ({accounts.length})</span>
        </button>
        <button className={`tab-btn ${activeTab === 'WHATSAPP' ? 'active' : ''}`} onClick={() => setActiveTab('WHATSAPP')}>
          <MessageCircle size={15} />
          <span className="tab-text-desktop">WhatsApp (Muenza BSP)</span>
          <span className="tab-text-mobile">WhatsApp</span>
        </button>
      </div>

      {activeTab === 'WHATSAPP' && (
        <WhatsAppOutreachPanel jobs={jobs} />
      )}

      {activeTab === 'STUDIO' && (
        <div className="card">
          <h2>Create New Campaign</h2>
          <form onSubmit={handlePreSubmit}>
            {/* 1. Explicit Sender Account Selector */}
            <div className="form-group">
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>Send From Email Account <strong style={{color: '#ef4444'}}>*</strong></span>
                <span 
                  onClick={() => setActiveTab('ACCOUNTS')} 
                  style={{ fontSize: '12px', color: 'var(--primary)', cursor: 'pointer', fontWeight: 600, textDecoration: 'underline' }}
                >
                  Manage Accounts ({accounts.length}) ↗
                </span>
              </label>

              {accounts.length === 0 ? (
                <div style={{ background: 'rgba(234, 179, 8, 0.08)', border: '1px solid rgba(234, 179, 8, 0.3)', borderRadius: '8px', padding: '12px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#b45309', fontSize: '13px' }}>
                    <AlertCircle size={16} />
                    <span>No sending email account connected yet.</span>
                  </div>
                  <button type="button" className="btn-primary" style={{ padding: '4px 10px', fontSize: '12px' }} onClick={() => setActiveTab('ACCOUNTS')}>
                    + Add Email Account
                  </button>
                </div>
              ) : (
                <select 
                  className="form-input" 
                  required 
                  value={newCampaign.sender_account_id} 
                  onChange={e => setNewCampaign({ ...newCampaign, sender_account_id: e.target.value })}
                >
                  <option value="">-- Select Your Connected Email Account --</option>
                  {accounts.map(acc => (
                    <option key={acc.id} value={acc.id} disabled={acc.status !== 'ACTIVE'}>
                      {acc.email} [{getProviderBadgeLabel(acc.provider)}] {acc.status !== 'ACTIVE' ? `(${acc.status})` : `(${acc.daily_sent_count || 0}/400 safe limit)`}
                    </option>
                  ))}
                </select>
              )}
              <span className="help-text">Every email in this campaign will strictly be sent from this account. No silent rotation to other accounts.</span>
            </div>

            {/* 2. Campaign Name */}
            <div className="form-group">
              <label>Campaign Internal Name <strong style={{color: '#ef4444'}}>*</strong></label>
              <input type="text" className="form-input" required value={newCampaign.name} onChange={e => setNewCampaign({...newCampaign, name: e.target.value})} placeholder="e.g., Q3 Software Companies Outreach" />
            </div>

            {/* 3. Explicit Target Audience Selection (ALL removed; explicit selection required) */}
            <div className="form-group">
              <label>Target Audience Source <strong style={{color: '#ef4444'}}>*</strong></label>
              
              <div className="target-mode-options">
                <label className="target-mode-label">
                  <input type="radio" name="targetMode" value="SPECIFIC" checked={newCampaign.target_mode === 'SPECIFIC'} onChange={() => setNewCampaign({...newCampaign, target_mode: 'SPECIFIC'})} />
                  <span>Specific Scraped Jobs</span>
                </label>
                <label className="target-mode-label">
                  <input type="radio" name="targetMode" value="MANUAL" checked={newCampaign.target_mode === 'MANUAL'} onChange={() => setNewCampaign({...newCampaign, target_mode: 'MANUAL', target_job_ids: []})} />
                  <span>Manual Email List</span>
                </label>
              </div>

              {newCampaign.target_mode === 'SPECIFIC' && (
                <div style={{ border: '1px solid var(--border-color)', borderRadius: '8px', padding: '12px', background: 'var(--bg-card)' }}>
                  <div className="job-selection-header">
                    <label style={{display: 'flex', alignItems: 'center', gap: '6px', cursor: 'pointer', margin: 0, fontSize: '13px', fontWeight: '600'}}>
                      <input 
                        type="checkbox" 
                        checked={newCampaign.target_job_ids.length === jobs.length && jobs.length > 0}
                        onChange={e => {
                          if (e.target.checked) {
                            setNewCampaign({...newCampaign, target_job_ids: jobs.map(j => j.id)});
                          } else {
                            setNewCampaign({...newCampaign, target_job_ids: []});
                          }
                        }}
                      />
                      <span>Select All Jobs</span>
                    </label>
                    <input 
                      type="text" 
                      className="form-input job-search-input" 
                      placeholder="Search jobs..." 
                      value={jobSearch}
                      onChange={e => setJobSearch(e.target.value)}
                    />
                  </div>
                  
                  <div style={{ maxHeight: '200px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {jobs.filter(j => 
                      j.keyword?.toLowerCase().includes(jobSearch.toLowerCase()) || 
                      j.location?.toLowerCase().includes(jobSearch.toLowerCase()) ||
                      j.id?.toString().includes(jobSearch)
                    ).map(j => (
                      <label key={j.id} style={{display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: 'normal'}}>
                        <input 
                          type="checkbox" 
                          checked={newCampaign.target_job_ids.includes(j.id)}
                          onChange={e => {
                            let ids = [...newCampaign.target_job_ids];
                            if (e.target.checked) ids.push(j.id);
                            else ids = ids.filter(id => id !== j.id);
                            setNewCampaign({...newCampaign, target_job_ids: ids});
                          }}
                        />
                        Job #{j.id}: {j.keyword} in {j.location} <span style={{color: 'var(--text-muted)', fontSize: '12px'}}>({j.valid_emails_count || 0} valid emails)</span>
                      </label>
                    ))}
                  </div>

                  <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px' }}>
                    <span style={{ color: 'var(--text-muted)' }}>
                      Selected Jobs: <strong>{newCampaign.target_job_ids.length}</strong>
                    </span>
                    <span style={{ fontWeight: 'bold', color: 'var(--primary)' }}>
                      Total Selected Emails: {
                        jobs.filter(j => newCampaign.target_job_ids.includes(j.id)).reduce((acc, curr) => acc + parseInt(curr.valid_emails_count || 0), 0)
                      }
                    </span>
                  </div>
                </div>
              )}

              {newCampaign.target_mode === 'MANUAL' && (
                <div style={{ marginTop: '10px' }}>
                  <label>Enter Email Addresses (comma separated)</label>
                  <textarea 
                    className="form-textarea" 
                    value={newCampaign.manual_emails}
                    onChange={e => setNewCampaign({...newCampaign, manual_emails: e.target.value})}
                    placeholder="john@example.com, alice@company.com"
                    style={{ minHeight: '70px' }}
                  />
                  <span className="help-text">Duplicate email addresses are automatically deduplicated before sending.</span>
                </div>
              )}
            </div>

            <div className="form-group">
              <label>Email Subject <strong style={{color: '#ef4444'}}>*</strong></label>
              <input type="text" className="form-input" required value={newCampaign.subject} onChange={e => setNewCampaign({...newCampaign, subject: e.target.value})} placeholder="Exclusive partnership with {{Business Name}}" />
            </div>

            <div className="form-group">
              <label>Email Body (Optional if Image/PDF Attached)</label>
              <span className="help-text" style={{marginBottom: '8px'}}>Available variables: {`{{Business Name}}, {{Category}}, {{Website}}, {{Address}}`}</span>
              <textarea 
                className="form-textarea" 
                value={newCampaign.body_html} 
                onChange={e => setNewCampaign({...newCampaign, body_html: e.target.value})}
                placeholder={`Hi team at {{Business Name}},\n\n(Optional - You can leave this blank to send ONLY your Image or PDF brochure)`}
              />
            </div>

            <div className="form-group" style={{ display: 'flex', gap: '20px', alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <label>Attachment (Image / PDF)</label>
                <input 
                  type="file" 
                  className="form-input" 
                  accept=".jpg,.jpeg,.png,.pdf"
                  onChange={e => setAttachmentFile(e.target.files[0])} 
                />
                <span className="help-text">If you upload an image, it will be embedded in the email.</span>
              </div>
              
              {attachmentFile && attachmentFile.type.startsWith('image/') && (
                <div style={{ flex: 1 }}>
                  <label>Image Redirect Link (Optional)</label>
                  <input 
                    type="url" 
                    className="form-input" 
                    value={newCampaign.image_link}
                    onChange={e => setNewCampaign({...newCampaign, image_link: e.target.value})}
                    placeholder="https://your-website.com" 
                  />
                  <span className="help-text">When users click the image, they will go here.</span>
                </div>
              )}
            </div>

            <button type="submit" className="btn-primary" disabled={loading || accounts.length === 0}>
              <Send size={16} /> {loading ? 'Processing...' : 'Review & Launch Campaign'}
            </button>
          </form>
        </div>
      )}

      {activeTab === 'ACCOUNTS' && (
        <div className="grid-layout">
          {/* Plan Entitlement & Daily Quota Banner */}
          <div className="campaign-entitlement-grid">
            <div className="entitlement-stat-box">
              <div className="entitlement-box-label">PLAN ALLOCATION</div>
              <div className="entitlement-box-main">
                <span className="entitlement-count">{limits?.maxAccounts !== undefined ? limits.maxAccounts : (userPlan === 'pack' ? 4 : (userPlan === 'plus' ? 1 : 0))}</span>
                <span className="entitlement-entity">Gmail {(limits?.maxAccounts === 1 || (limits?.maxAccounts === undefined && userPlan === 'plus')) ? 'Account' : 'Accounts'}</span>
              </div>
              <div className="entitlement-box-pill">
                ⚡ <strong>{Number(limits?.dailyEmailLimit !== undefined ? limits.dailyEmailLimit : (userPlan === 'pack' ? 1600 : (userPlan === 'plus' ? 400 : 0))).toLocaleString('en-IN')}</strong> emails/day
              </div>
            </div>

            <div className={`entitlement-stat-box quota-box ${limits?.dailyLimitReached ? 'quota-exhausted' : ''}`}>
              <div className="entitlement-box-label">TODAY'S USAGE</div>
              <div className="entitlement-box-main">
                <span className="entitlement-count quota-num">{Number(limits?.dailySentToday || 0).toLocaleString('en-IN')}</span>
                <span className="entitlement-entity">/ {Number(limits?.dailyEmailLimit !== undefined ? limits.dailyEmailLimit : (userPlan === 'pack' ? 1600 : (userPlan === 'plus' ? 400 : 0))).toLocaleString('en-IN')}</span>
              </div>
              <div className={`entitlement-box-pill ${limits?.dailyLimitReached ? 'pill-alert' : 'pill-active'}`}>
                {limits?.dailyLimitReached ? '⚠️ Quota limit reached' : '✓ emails sent today'}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header-flex">
              <h2 style={{margin: 0}}>Add Sending Account</h2>
              <span className="badge" style={{background: limits?.accountLimitReached ? 'rgba(239, 68, 68, 0.15)' : 'rgba(34, 197, 94, 0.15)', color: limits?.accountLimitReached ? '#ef4444' : '#22c55e', border: 'none', padding: '4px 10px'}}>
                {accounts.length} / {limits?.maxAccounts || 1} Accounts Used
              </span>
            </div>

            {limits?.accountLimitReached && (
              <div style={{background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.25)', borderRadius: '8px', padding: '12px', marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '10px', color: '#ef4444', fontSize: '13px'}}>
                <AlertCircle size={16} style={{flexShrink: 0}} />
                <span>You've reached the email account limit for your current plan.</span>
              </div>
            )}

            {/* Email Provider Selector Pills */}
            <div className="provider-selector-section">
              <label className="provider-selector-label">Choose Email Provider</label>
              <div className="provider-pills-row">
                {Object.entries(EMAIL_PROVIDER_PRESETS).map(([key, cfg]) => (
                  <button
                    key={key}
                    type="button"
                    className={`provider-pill-btn ${newAccount.provider === key ? 'active' : ''}`}
                    onClick={() => handleProviderSelect(key)}
                    disabled={limits?.accountLimitReached || loading || testingConnection}
                  >
                    {cfg.label}
                  </button>
                ))}
              </div>
            </div>

            {accountStatusMsg && (
              <div className={`account-status-banner ${accountStatusMsg.type}`}>
                {accountStatusMsg.type === 'success' ? <CheckCircle2 size={16} style={{flexShrink: 0}} /> : <AlertCircle size={16} style={{flexShrink: 0}} />}
                <span>{accountStatusMsg.text}</span>
              </div>
            )}

            <form onSubmit={handleAddAccount} className="account-form-stacked">
              <div className="account-form-row">
                <div className="form-group account-form-group">
                  <label>Email Address</label>
                  <input 
                    type="email" 
                    className="form-input" 
                    required 
                    disabled={limits?.accountLimitReached || loading || testingConnection}
                    value={newAccount.email} 
                    onChange={e => setNewAccount({...newAccount, email: e.target.value})} 
                    placeholder={EMAIL_PROVIDER_PRESETS[newAccount.provider]?.emailPlaceholder || 'you@yourdomain.com'} 
                  />
                </div>
                <div className="form-group account-form-group">
                  <label>{EMAIL_PROVIDER_PRESETS[newAccount.provider]?.passLabel || 'App Password / SMTP Password'}</label>
                  <input 
                    type="password" 
                    className="form-input" 
                    required 
                    disabled={limits?.accountLimitReached || loading || testingConnection}
                    value={newAccount.app_password} 
                    onChange={e => setNewAccount({...newAccount, app_password: e.target.value})} 
                    placeholder={EMAIL_PROVIDER_PRESETS[newAccount.provider]?.passPlaceholder || 'Password'} 
                  />
                </div>
                <div className="form-group account-form-group">
                  <label>Sender Name <span style={{fontWeight: 400, color: 'var(--text-muted)'}}>(Optional)</span></label>
                  <input 
                    type="text" 
                    className="form-input" 
                    disabled={limits?.accountLimitReached || loading || testingConnection}
                    value={newAccount.sender_name} 
                    onChange={e => setNewAccount({...newAccount, sender_name: e.target.value})} 
                    placeholder="e.g. Devang Goswami" 
                  />
                </div>
              </div>

              {/* Toggle for Advanced SMTP/IMAP on preset providers */}
              {newAccount.provider !== 'custom' && (
                <div className="advanced-smtp-toggle-row">
                  <button
                    type="button"
                    className="btn-link-subtle"
                    onClick={() => setShowAdvancedSmtp(!showAdvancedSmtp)}
                  >
                    <Settings size={13} />
                    <span>{showAdvancedSmtp ? 'Hide' : 'Show'} SMTP / IMAP Server Settings ({newAccount.smtp_host}:{newAccount.smtp_port})</span>
                  </button>
                </div>
              )}

              {/* Custom / Advanced SMTP & IMAP Configuration */}
              {(newAccount.provider === 'custom' || showAdvancedSmtp) && (
                <div className="smtp-advanced-grid">
                  <div className="form-group">
                    <label>SMTP Host <strong style={{color: '#ef4444'}}>*</strong></label>
                    <input
                      type="text"
                      className="form-input"
                      required={newAccount.provider === 'custom'}
                      disabled={limits?.accountLimitReached || loading || testingConnection}
                      value={newAccount.smtp_host}
                      onChange={e => setNewAccount({...newAccount, smtp_host: e.target.value})}
                      placeholder="e.g. smtp.zoho.in or smtp.hostinger.com"
                    />
                  </div>
                  <div className="form-group">
                    <label>SMTP Port</label>
                    <select
                      className="form-input"
                      disabled={limits?.accountLimitReached || loading || testingConnection}
                      value={newAccount.smtp_port}
                      onChange={e => {
                        const port = Number(e.target.value);
                        setNewAccount({...newAccount, smtp_port: port, smtp_secure: port === 465});
                      }}
                    >
                      <option value={465}>465 (SSL/TLS - Recommended)</option>
                      <option value={587}>587 (STARTTLS)</option>
                      <option value={25}>25 (Standard)</option>
                    </select>
                  </div>
                  <div className="form-group">
                    <label>IMAP Host <span style={{fontWeight: 400, color: 'var(--text-muted)'}}>(Optional, for Inbox Sync)</span></label>
                    <input
                      type="text"
                      className="form-input"
                      disabled={limits?.accountLimitReached || loading || testingConnection}
                      value={newAccount.imap_host}
                      onChange={e => setNewAccount({...newAccount, imap_host: e.target.value})}
                      placeholder="e.g. imap.zoho.in or imap.hostinger.com"
                    />
                  </div>
                  <div className="form-group">
                    <label>IMAP Port</label>
                    <input
                      type="number"
                      className="form-input"
                      disabled={limits?.accountLimitReached || loading || testingConnection}
                      value={newAccount.imap_port}
                      onChange={e => setNewAccount({...newAccount, imap_port: Number(e.target.value) || 993})}
                      placeholder="993"
                    />
                  </div>
                </div>
              )}

              <div className="account-form-actions">
                <button
                  type="button"
                  className="btn-secondary account-test-btn"
                  onClick={handleTestAccountConnection}
                  disabled={loading || testingConnection || limits?.accountLimitReached}
                >
                  <Activity size={15} /> {testingConnection ? 'Testing SMTP...' : 'Test Connection'}
                </button>
                <button 
                  type="submit" 
                  className="btn-primary account-submit-btn" 
                  disabled={loading || testingConnection || limits?.accountLimitReached}
                  title={limits?.accountLimitReached ? "Account limit reached" : ""}
                >
                  <UserPlus size={16} /> {loading ? 'Verifying & Saving...' : 'Verify & Add Account'}
                </button>
              </div>
            </form>

            {/* Provider-specific Setup Hint */}
            {newAccount.provider === 'gmail' && (
              <span className="help-text" style={{marginTop: '12px', display: 'block', lineHeight: '1.6'}}>
                <strong>Gmail Setup:</strong> Enable 2-Step Verification on your Google Account and generate a 16-digit App Password: <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" style={{color: 'var(--primary)', fontWeight: 700, textDecoration: 'underline'}}>Generate Google App Password ↗</a>.
              </span>
            )}
            {(newAccount.provider === 'zoho_in' || newAccount.provider === 'zoho_com') && (
              <span className="help-text" style={{marginTop: '12px', display: 'block', lineHeight: '1.6'}}>
                <strong>Zoho Mail Setup ({newAccount.provider === 'zoho_in' ? 'India – smtp.zoho.in' : 'Global – smtp.zoho.com'}):</strong> Works with both <code>@zohomail</code> and custom domain emails hosted on Zoho. Make sure <strong>IMAP/SMTP Access</strong> is enabled in Zoho Mail Settings, and if 2FA is enabled, generate an App-Specific Password here: <a href={newAccount.provider === 'zoho_in' ? 'https://accounts.zoho.in/home#security/security_pwd' : 'https://accounts.zoho.com/home#security/security_pwd'} target="_blank" rel="noreferrer" style={{color: 'var(--primary)', fontWeight: 700, textDecoration: 'underline'}}>Zoho App Passwords ↗</a>. (If India fails, try Global <code>.com</code> or vice versa.)
              </span>
            )}
            {newAccount.provider === 'outlook' && (
              <span className="help-text" style={{marginTop: '12px', display: 'block', lineHeight: '1.6'}}>
                <strong>Outlook / Microsoft 365 Setup:</strong> Uses <code>smtp.office365.com</code> (Port 587 STARTTLS). Ensure Authenticated SMTP is enabled for your mailbox in Microsoft 365 Admin Center.
              </span>
            )}
            {newAccount.provider === 'custom' && (
              <span className="help-text" style={{marginTop: '12px', display: 'block', lineHeight: '1.6'}}>
                <strong>Custom SMTP / IMAP:</strong> Connect Hostinger, GoDaddy, Titan, cPanel, or any custom domain email. Enter your provider&apos;s SMTP Host &amp; Port (usually <code>465</code> SSL or <code>587</code> TLS). Add IMAP Host to also sync replies in the Inbox tab.
              </span>
            )}

            <span className="help-text" style={{marginTop: '8px', display: 'block', lineHeight: '1.6', color: 'var(--text-muted)'}}>
              💬 Stuck or need assistance adding your account? Please <Link to="/help" style={{color: 'var(--primary)', fontWeight: 700, textDecoration: 'underline'}}>raise a support ticket</Link> and our team will help you set it up.
            </span>
          </div>

          <div className="card">
            <h2>Active Sending Accounts</h2>
            
            {/* Desktop Table View */}
            <div className="desktop-table-view table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Email Address</th>
                    <th>Provider</th>
                    <th>Status</th>
                    <th>Sent Today</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.length === 0 ? (
                    <tr><td colSpan="5">No accounts added yet.</td></tr>
                  ) : accounts.map(acc => (
                    <tr key={acc.id}>
                      <td>
                        <strong>{acc.email}</strong>
                        {acc.sender_name && <div style={{fontSize: '11.5px', color: '#64748b'}}>{acc.sender_name}</div>}
                      </td>
                      <td>
                        <span className={`provider-badge provider-${(acc.provider || 'gmail').toLowerCase()}`}>
                          {getProviderBadgeLabel(acc.provider)}
                        </span>
                      </td>
                      <td><span className={`badge ${acc.status.toLowerCase()}`}>{acc.status}</span></td>
                      <td>{acc.daily_sent_count} / 400 <span style={{fontSize: '10px', color: '#94a3b8'}}>(Safe Limit)</span></td>
                      <td>
                        <button className="btn-danger" onClick={() => handleDeleteAccount(acc.id)}><Trash2 size={14}/></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards View */}
            <div className="mobile-cards-view">
              {accounts.length === 0 ? (
                <div style={{textAlign: 'center', padding: '24px 10px', color: 'var(--text-muted)'}}>No accounts added yet.</div>
              ) : accounts.map(acc => (
                <div key={acc.id} className="mobile-account-card">
                  <div className="mobile-acc-top">
                    <div className="mobile-acc-email">
                      {acc.email}
                      <span className={`provider-badge provider-${(acc.provider || 'gmail').toLowerCase()}`} style={{marginLeft: '6px'}}>
                        {getProviderBadgeLabel(acc.provider)}
                      </span>
                    </div>
                    <span className={`badge ${acc.status.toLowerCase()}`}>{acc.status}</span>
                  </div>
                  <div className="mobile-acc-bottom">
                    <div className="mobile-acc-quota">
                      Sent Today: <strong>{acc.daily_sent_count} / 400</strong>
                    </div>
                    <button className="btn-danger" style={{padding: '6px 12px', fontSize: '11.5px'}} onClick={() => handleDeleteAccount(acc.id)}>
                      <Trash2 size={13} style={{marginRight: '4px'}}/> Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'DASHBOARD' && (
        <div className="card">
          <div className="campaigns-tab-header">
            <h2>Live Campaigns ({campaigns.length})</h2>
            <button className="btn-refresh-clean" onClick={fetchData} title="Refresh Campaigns">
              <RefreshCw size={13} /> Refresh
            </button>
          </div>

          {campaigns.length === 0 ? (
            <div style={{textAlign: 'center', padding: '36px 16px', color: 'var(--text-muted)'}}>
              <Mail size={32} style={{color: '#94a3b8', margin: '0 auto 8px', display: 'block'}} />
              <p style={{margin: '0 0 6px 0', fontWeight: 600}}>No campaigns queued yet.</p>
              <span style={{fontSize: '12.5px'}}>Switch to <strong>Compose Campaign</strong> to launch outreach!</span>
            </div>
          ) : (
            <>
              {/* Desktop Table View */}
              <div className="desktop-table-view table-wrapper">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Campaign Name</th>
                      <th>Target</th>
                      <th>Status</th>
                      <th>Progress (Sent / Failed / Total)</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {campaigns.map(camp => (
                      <tr key={camp.id}>
                        <td>
                          <strong>{camp.name}</strong><br/>
                          <span style={{fontSize:'12px', color:'#64748b'}}>{camp.subject}</span>
                          {camp.sender_email && (
                            <div style={{ marginTop: '4px' }}>
                              <span className="sender-pill">✉️ {camp.sender_email}</span>
                            </div>
                          )}
                        </td>
                        <td>
                          {(() => {
                            if (camp.is_manual) return 'Manual Upload';
                            if (!camp.target_job_id) return 'Specific Leads';
                            const ids = camp.target_job_id.toString().split(',');
                            if (ids.length <= 3) return `Job #${ids.join(', ')}`;
                            return <span title={`Jobs: ${camp.target_job_id}`} style={{ cursor: 'help', borderBottom: '1px dotted #94a3b8' }}>{ids.length} Jobs Selected</span>;
                          })()}
                        </td>
                        <td>
                          <div className="status-badge-container">
                            <span className={`badge ${camp.status.toLowerCase()}`}>{camp.status}</span>
                            <div className="status-info-wrapper">
                              <button 
                                type="button" 
                                className="btn-status-info" 
                                title="View campaign timeline"
                                aria-label="View campaign timeline"
                              >
                                <Info size={12} />
                              </button>
                              <div className="status-info-popover">
                                <div className="popover-header">
                                  <Clock size={11} />
                                  <span>Timeline Details</span>
                                </div>
                                <div className="popover-row">
                                  <span className="popover-label">Started:</span>
                                  <span className="popover-val">{formatDateTime(camp.created_at)}</span>
                                </div>
                                <div className="popover-row">
                                  <span className="popover-label">Ended:</span>
                                  <span className="popover-val">
                                    {camp.status === 'COMPLETED'
                                      ? formatDateTime(camp.completed_at || camp.created_at)
                                      : camp.status === 'PAUSED'
                                      ? '⏸ Paused'
                                      : '⚡ In Progress...'}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div style={{display: 'flex', alignItems: 'center', gap: '8px'}}>
                            <div style={{flex: 1, background: '#e2e8f0', height: '6px', borderRadius: '3px', overflow: 'hidden'}}>
                               <div style={{width: `${((camp.sent_count + camp.failed_count) / (camp.total_leads || 1)) * 100}%`, background: '#4f46e5', height: '100%'}}></div>
                            </div>
                            <span style={{fontSize: '13px', fontWeight: 600}}>{camp.sent_count} <span style={{color: '#ef4444'}}>({camp.failed_count})</span> / {camp.total_leads}</span>
                          </div>
                        </td>
                        <td>
                          <div style={{display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap'}}>
                            {camp.status !== 'COMPLETED' && (
                              <button 
                                className="btn-primary" 
                                style={{padding: '6px 12px'}}
                                onClick={() => handleToggleStatus(camp.id, camp.status)}
                              >
                                {camp.status === 'RUNNING' ? <><Pause size={14}/> Pause</> : <><Play size={14}/> Start</>}
                              </button>
                            )}
                            {camp.status === 'RUNNING' && (
                              <button 
                                className="btn-stop-campaign"
                                onClick={() => handleStopCampaign(camp.id)}
                                title="Stop outreach and cancel remaining pending queue items"
                              >
                                Stop
                              </button>
                            )}
                            <button 
                              className="btn-danger" 
                              style={{padding: '6px 12px'}}
                              onClick={() => handleDeleteCampaign(camp.id)}
                              title="Delete Campaign"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Cards View */}
              <div className="mobile-cards-view">
                {campaigns.map(camp => {
                  const progressPct = Math.min(100, Math.round(((camp.sent_count + camp.failed_count) / (camp.total_leads || 1)) * 100));
                  return (
                    <div key={camp.id} className="mobile-campaign-card">
                      {/* Top Bar: Name + Status */}
                      <div className="mobile-camp-header">
                        <div className="mobile-camp-title-wrap">
                          <h3 className="mobile-camp-title">{camp.name}</h3>
                          <span className="mobile-camp-subject">{camp.subject}</span>
                        </div>
                        <div className="status-badge-container">
                          <span className={`badge ${camp.status.toLowerCase()}`}>{camp.status}</span>
                          <div className="status-info-wrapper">
                            <button 
                              type="button" 
                              className="btn-status-info" 
                              title="View campaign timeline"
                              aria-label="View campaign timeline"
                            >
                              <Info size={11} />
                            </button>
                            <div className="status-info-popover">
                              <div className="popover-header">
                                <Clock size={11} />
                                <span>Timeline Details</span>
                              </div>
                              <div className="popover-row">
                                <span className="popover-label">Started:</span>
                                <span className="popover-val">{formatDateTime(camp.created_at)}</span>
                              </div>
                              <div className="popover-row">
                                <span className="popover-label">Ended:</span>
                                <span className="popover-val">
                                  {camp.status === 'COMPLETED'
                                    ? formatDateTime(camp.completed_at || camp.created_at)
                                    : camp.status === 'PAUSED'
                                    ? '⏸ Paused'
                                    : '⚡ In Progress...'}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Meta Details Row */}
                      <div className="mobile-camp-meta-row">
                        <div className="mobile-meta-badge">
                          <span className="meta-lbl">Target:</span>
                          <span className="meta-val">
                            {(() => {
                              if (camp.is_manual) return 'Manual Upload';
                              if (!camp.target_job_id) return 'Specific Leads';
                              const ids = camp.target_job_id.toString().split(',');
                              if (ids.length <= 3) return `Job #${ids.join(', ')}`;
                              return `${ids.length} Jobs Selected`;
                            })()}
                          </span>
                        </div>
                        <div className="mobile-meta-badge">
                          <span className="meta-lbl">Sent:</span>
                          <span className="meta-val"><strong>{camp.sent_count}</strong> / {camp.total_leads}</span>
                        </div>
                      </div>

                      {camp.sender_email && (
                        <div style={{ marginTop: '4px' }}>
                          <span className="sender-pill">✉️ {camp.sender_email}</span>
                        </div>
                      )}

                      {/* Progress Bar */}
                      <div className="mobile-camp-progress-section">
                        <div className="mobile-progress-label-row">
                          <span>Outreach Progress</span>
                          <span style={{fontWeight: 700, color: 'var(--primary)'}}>{progressPct}%</span>
                        </div>
                        <div className="mobile-progress-track">
                          <div 
                            className="mobile-progress-fill" 
                            style={{width: `${progressPct}%`}}
                          />
                        </div>
                        {camp.failed_count > 0 && (
                          <div className="mobile-failed-count">
                            ⚠️ {camp.failed_count} failed deliveries
                          </div>
                        )}
                      </div>

                      {/* Actions */}
                      <div className="mobile-camp-actions-row">
                        {camp.status !== 'COMPLETED' && (
                          <button 
                            className="btn-primary mobile-action-btn"
                            onClick={() => handleToggleStatus(camp.id, camp.status)}
                          >
                            {camp.status === 'RUNNING' ? <><Pause size={13}/> Pause Outreach</> : <><Play size={13}/> Start Outreach</>}
                          </button>
                        )}
                        {camp.status === 'RUNNING' && (
                          <button 
                            className="btn-stop-campaign mobile-action-btn"
                            onClick={() => handleStopCampaign(camp.id)}
                          >
                            Stop Outreach
                          </button>
                        )}
                        <button 
                          className="btn-danger mobile-action-btn delete-btn"
                          onClick={() => handleDeleteCampaign(camp.id)}
                          title="Delete Campaign"
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Confirmation Modal Before Launching Campaign */}
      {showConfirmModal && createPortal(
        <div className="campaign-confirm-overlay" onClick={() => setShowConfirmModal(false)}>
          <div className="campaign-confirm-modal" onClick={e => e.stopPropagation()}>
            <div className="confirm-modal-header">
              <h3><Mail size={18} style={{ color: 'var(--primary)' }} /> Review Campaign Outreach</h3>
              <button 
                type="button" 
                onClick={() => setShowConfirmModal(false)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="confirm-modal-body">
              <div className="confirm-details-list">
                <div className="confirm-detail-row">
                  <span className="detail-label">Campaign Name:</span>
                  <span className="detail-value">{newCampaign.name}</span>
                </div>

                <div className="confirm-detail-row">
                  <span className="detail-label">Sending Account:</span>
                  <span className="detail-value" style={{ color: '#2563eb' }}>
                    {accounts.find(a => String(a.id) === String(newCampaign.sender_account_id))?.email || 'None selected'}
                  </span>
                </div>

                <div className="confirm-detail-row">
                  <span className="detail-label">Target Audience:</span>
                  <span className="detail-value">
                    {newCampaign.target_mode === 'MANUAL' 
                      ? `Manual List (${newCampaign.manual_emails.split(',').filter(e => e.trim()).length} recipients)`
                      : `${newCampaign.target_job_ids.length} Jobs selected (${jobs.filter(j => newCampaign.target_job_ids.includes(j.id)).reduce((acc, curr) => acc + parseInt(curr.valid_emails_count || 0), 0)} leads)`
                    }
                  </span>
                </div>

                <div className="confirm-detail-row">
                  <span className="detail-label">Daily Quota Left:</span>
                  <span className="detail-value">
                    {Math.max(0, (limits?.dailyEmailLimit || 400) - (limits?.dailySentToday || 0)).toLocaleString('en-IN')} emails remaining
                  </span>
                </div>
              </div>

              <div className="confirm-warning-box">
                <AlertCircle size={18} style={{ flexShrink: 0, marginTop: '2px' }} />
                <div>
                  <strong>Strict Safe Delivery:</strong> Emails will only be sent from the selected Gmail account at human-like 45–90 second intervals. Unrelated leads will not be touched, and duplicates are automatically filtered out.
                </div>
              </div>
            </div>

            <div className="confirm-modal-footer">
              <button 
                type="button" 
                className="btn-secondary" 
                onClick={() => setShowConfirmModal(false)}
                disabled={loading}
              >
                Cancel / Edit
              </button>
              <button 
                type="button" 
                className="btn-primary" 
                onClick={executeCreateCampaign}
                disabled={loading}
              >
                <Play size={15} /> {loading ? 'Queueing Leads...' : 'Confirm & Launch Campaign'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
    </LockedFeatureGate>
  );
}

export default Campaigns;
