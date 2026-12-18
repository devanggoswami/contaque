import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Search, MapPin, Tag, Globe, Hash, Sparkles, Zap, 
  CheckCircle2, Clock, ArrowRight, ShieldCheck, RefreshCw, 
  ExternalLink, Layers, Terminal, Compass, Building2, Flame,
  AlertTriangle, MessageCircle, X, Wallet
} from 'lucide-react';
import { API_URL } from '../config';
import { useAuth } from '../context/AuthContext';
import WalletRechargeModal from '../components/WalletRechargeModal';
import './GenerateData.css';

const PRESET_QUERIES = [
  { keyword: 'Real Estate Brokers', location: 'Dubai', source: 'whatsapp', count: 30 },
  { keyword: 'Software Companies', location: 'Bangalore', source: 'dorking', platform: 'linkedin.com', count: 50 },
  { keyword: 'Dental Clinics', location: 'New York', source: 'maps', count: 30 },
  { keyword: 'Digital Marketing Agencies', location: 'London', source: 'dorking', platform: 'linkedin.com', count: 40 },
  { keyword: 'Architects & Interior Designers', location: 'Mumbai', source: 'maps', count: 40 },
  { keyword: 'Auto Repair & Garage', location: 'Toronto', source: 'yellowpages', count: 30 }
];

const PLATFORM_PRESETS = [
  { id: 'linkedin.com', label: 'LinkedIn', icon: '💼' },
  { id: 'instagram.com', label: 'Instagram', icon: '📸' },
  { id: 'facebook.com', label: 'Facebook', icon: '👥' },
  { id: 'twitter.com', label: 'Twitter / X', icon: '🐦' },
  { id: 'youtube.com', label: 'YouTube', icon: '▶️' },
  { id: 'tiktok.com', label: 'TikTok', icon: '🎵' },
  { id: 'pinterest.com', label: 'Pinterest', icon: '📌' },
  { id: 'crunchbase.com', label: 'Crunchbase', icon: '🚀' },
  { id: 'github.com', label: 'GitHub', icon: '💻' },
  { id: 'custom', label: 'Custom URL / Domain', icon: '🌐' }
];

function GenerateData() {
  const navigate = useNavigate();
  const { user, wallet, walletBalance, walletRates, refreshWallet, authFetch } = useAuth();
  const isUSD = user?.currency_preference === 'USD' || wallet?.currency === 'USD';
  const currSymbol = isUSD ? '$' : '₹';
  const [source, setSource] = useState('maps');
  const [location, setLocation] = useState('');
  const [keyword, setKeyword] = useState('');
  const [targetCount, setTargetCount] = useState(20);
  const [platform, setPlatform] = useState('linkedin.com');
  const [customDomain, setCustomDomain] = useState('');
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [billing, setBilling] = useState(null);
  const [showRechargeModal, setShowRechargeModal] = useState(false);
  
  // Non-intrusive toast notification and button feedback
  const [successToast, setSuccessToast] = useState(null);
  const [justDispatched, setJustDispatched] = useState(false);

  // AI Mode State (AI Search is default first!)
  const [aiMode, setAiMode] = useState(true);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiTargetCount, setAiTargetCount] = useState(60);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiPlan, setAiPlan] = useState(null);

  const AI_EXAMPLE_PROMPTS = [
    { engine: 'Google Data', prompt: 'Dental clinics in Manhattan New York' },
    { engine: 'Multi-Area', prompt: 'Restaurants in Soho, Camden, Shoreditch London 300 leads' },
    { engine: 'WhatsApp Radar', prompt: 'Cafes in Downtown, Marina, JBR Dubai with WhatsApp numbers' },
    { engine: 'LinkedIn', prompt: 'LinkedIn software companies in Berlin Germany' },
    { engine: 'Instagram', prompt: 'Instagram beauty salons in Toronto Canada' },
    { engine: 'Yellow Pages', prompt: 'Yellow Pages auto repair garages in Sydney Australia' },
    { engine: 'Yandex', prompt: 'Restaurants and hotels in Moscow Russia on Yandex' }
  ];

  // Dynamic cost calculation
  const defaultRate = isUSD 
    ? (source === 'yellowpages' ? 0.005 : source === 'yandex' ? 0.014 : 0.010) 
    : (source === 'yellowpages' ? 0.50 : source === 'yandex' ? 1.30 : 1.00);
  const ratePerLead = (walletRates && walletRates[source]) !== undefined ? walletRates[source] : defaultRate;
  const countNum = parseInt(targetCount, 10) || 0;
  const estimatedCost = isUSD 
    ? parseFloat((countNum * ratePerLead).toFixed(4)) 
    : parseFloat((countNum * ratePerLead).toFixed(2));
  const hasSufficientBalance = walletBalance >= estimatedCost;
  const shortfall = Math.max(0, isUSD 
    ? parseFloat((estimatedCost - walletBalance).toFixed(4)) 
    : parseFloat((estimatedCost - walletBalance).toFixed(2)));

  const formatRatePerLead = (rate, isUSDMode) => {
    const num = Number(rate || 0);
    if (!isUSDMode) return `₹${num.toFixed(2)}`;
    const decimals = Math.max(3, (num.toString().split('.')[1] || '').length);
    return `$${num.toFixed(decimals)}`;
  };

  const formatCost = (val, isUSDMode) => {
    const num = Number(val || 0);
    if (!isUSDMode) return `₹${num.toFixed(2)}`;
    const str = num.toFixed(4).replace(/0+$/, '');
    const parts = str.split('.');
    const dec = parts[1] || '';
    if (dec.length < 2) return `$${num.toFixed(2)}`;
    return `$${str}`;
  };

  useEffect(() => {
    authFetch(`${API_URL}/api/billing`)
      .then(res => res.json())
      .then(data => setBilling(data))
      .catch(err => console.error("Billing fetch error:", err));
  }, [authFetch]);

  // Auto-dismiss toast after 6 seconds
  useEffect(() => {
    if (!successToast) return;
    const timer = setTimeout(() => {
      setSuccessToast(null);
    }, 6000);
    return () => clearTimeout(timer);
  }, [successToast]);

  const applyPreset = (preset) => {
    setKeyword(preset.keyword);
    setLocation(preset.location);
    setSource(preset.source);
    setTargetCount(preset.count);
    if (preset.platform) {
      setPlatform(preset.platform);
    }
  };

  const handleSearch = async (e) => {
    e.preventDefault();
    if (!keyword.trim() || !location.trim()) {
      setError("Please provide both a business keyword and target location.");
      return;
    }

    let targetPlatform = platform;
    if (source === 'dorking') {
      if (platform === 'custom') {
        if (!customDomain.trim()) {
          setError("Please enter your custom domain (e.g. clutch.co, medium.com).");
          return;
        }
        targetPlatform = customDomain.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
      }
    }

    setError(null);

    // Pre-flight balance check before dispatching
    if (!hasSufficientBalance) {
      setError(`Insufficient wallet balance. You need ${formatCost(shortfall, isUSD)} more to launch this batch.`);
      setShowRechargeModal(true);
      return;
    }

    setLoading(true);

    try {
      const response = await authFetch(`${API_URL}/api/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          source,
          location: location.trim(),
          keyword: keyword.trim(),
          targetCount: parseInt(targetCount, 10) || 20,
          platform: source === 'dorking' ? targetPlatform : undefined
        })
      });

      const data = await response.json();

      if (response.status === 402) {
        setError(data.error || "Insufficient wallet balance to launch job.");
        setShowRechargeModal(true);
        setLoading(false);
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || "Failed to launch scraping process");
      }

      // Refresh wallet balance immediately to reflect the held reservation
      refreshWallet();

      setLoading(false);
      setJustDispatched(true);
      setTimeout(() => setJustDispatched(false), 3000);

      setSuccessToast({
        jobId: data.jobId,
        keyword: keyword.trim(),
        location: location.trim(),
        count: parseInt(targetCount, 10) || 20
      });
    } catch (err) {
      setError(err.message || "Failed to connect to backend server.");
      setLoading(false);
    }
  };

  const handleAiSearch = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!aiPrompt.trim()) {
      setError('Please describe the leads you want (e.g. "I want restro data of Andheri Mumbai").');
      return;
    }

    setError(null);
    setAiPlan(null);
    setAiLoading(true);

    try {
      // 1. Parse natural language prompt using Groq AI
      const safePreferredCount = Math.max(10, Math.min(1000, parseInt(aiTargetCount, 10) || 60));
      const parseRes = await authFetch(`${API_URL}/api/ai-parse-query`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: aiPrompt.trim(),
          preferredCount: safePreferredCount
        })
      });
      const parseData = await parseRes.json();
      if (!parseRes.ok || !parseData.plan) {
        throw new Error(parseData.error || 'AI could not understand your request. Please include business type and city.');
      }

      const plan = parseData.plan;
      setAiPlan(plan);

      // 2. Dispatch either Multi-Area Sequential Pipeline OR Single-Area /api/generate
      const isMulti = Array.isArray(plan.locations) && plan.locations.length > 1;
      const endpoint = isMulti ? `${API_URL}/api/ai-generate-multi` : `${API_URL}/api/generate`;
      const payload = isMulti
        ? {
            source: plan.source,
            locations: plan.locations,
            keyword: plan.keyword,
            targetCount: plan.targetCount,
            platform: plan.source === 'dorking' ? (plan.platform || 'linkedin.com') : undefined
          }
        : {
            source: plan.source,
            location: plan.location,
            keyword: plan.keyword,
            targetCount: plan.targetCount,
            platform: plan.source === 'dorking' ? (plan.platform || 'linkedin.com') : undefined
          };

      const genRes = await authFetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const genData = await genRes.json();

      if (genRes.status === 402) {
        setError(genData.error || 'Insufficient wallet balance to launch job.');
        setShowRechargeModal(true);
        setAiLoading(false);
        return;
      }

      if (!genRes.ok) {
        throw new Error(genData.error || 'Failed to launch AI scraping job');
      }

      refreshWallet();
      setAiLoading(false);
      setSuccessToast({
        jobId: genData.jobId || genData.firstJobId,
        keyword: plan.keyword,
        location: isMulti ? `${plan.locations.length} areas (${plan.locations.join(', ')})` : plan.location,
        count: plan.targetCount
      });
    } catch (err) {
      setError(err.message || 'AI Search failed. Please try again.');
      setAiLoading(false);
    }
  };

  const getSourceDisplayName = (src) => {
    switch (src) {
      case 'maps': return 'Google Business Data';
      case 'dorking': return 'Business Index';
      case 'yellowpages': return 'Yellow Pages';
      case 'yandex': return 'Yandex';
      case 'whatsapp': return 'WhatsApp Radar';
      default: return src;
    }
  };

  // Dynamic Query Estimator
  const getSimulatedQuery = () => {
    const kw = keyword || 'Business';
    const loc = location || 'Location';
    const effectivePlatform = platform === 'custom' 
      ? (customDomain.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '') || 'customdomain.com')
      : platform;
    if (source === 'dorking') return `site:${effectivePlatform} ${kw} ${loc} email OR phone`;
    if (source === 'yellowpages') return `site:yellowpages.com ${kw} ${loc}`;
    if (source === 'yandex') return `${kw} ${loc}`;
    if (source === 'whatsapp') return `site:wa.me "${kw}" "${loc}" OR "api.whatsapp.com/send"`;
    return `textQuery: "${kw} in ${loc}" (Google Places API)`;
  };

  return (
    <div className="page-content generate-page animate-slide-up">
      <div className="generate-layout">
        {/* Left Form Card */}
        <div className="generate-card">
          <div className="generate-header generate-header-with-toggle">
            <div className="generate-header-left">
              <div className="header-icon-glow">
                <Sparkles size={22} />
              </div>
              <div>
                <h1>Generate Leads</h1>
                <p>
                  {aiMode
                    ? 'Just type what leads you want — AI auto-selects the best engine & extracts verified data'
                    : 'Deploy intelligent localized scrapers across multiple verified web engines'}
                </p>
              </div>
            </div>

            {/* Top AI / Manual Mode Toggle (AI Search first, Manual second) */}
            <div className="ai-mode-toggle-group" role="tablist" aria-label="Search Mode">
              <button
                type="button"
                className={`ai-mode-toggle-btn ai-btn ${aiMode ? 'active' : ''}`}
                onClick={() => { setAiMode(true); setError(null); }}
              >
                <Sparkles size={14} /> AI Search
              </button>
              <button
                type="button"
                className={`ai-mode-toggle-btn ${!aiMode ? 'active' : ''}`}
                onClick={() => { setAiMode(false); setError(null); }}
              >
                Manual
              </button>
            </div>
          </div>

          {aiMode ? (
            <div className="ai-search-stage animate-slide-up">
              <form className="ai-search-form" onSubmit={handleAiSearch}>
                <div className="ai-search-bar-shell">
                  <Sparkles size={20} className="ai-search-bar-icon" />
                  <input
                    type="text"
                    className="ai-search-input"
                    value={aiPrompt}
                    onChange={(e) => setAiPrompt(e.target.value)}
                    placeholder="e.g. I want restro data of Andheri Mumbai, or cafes in Palanpur Surat..."
                    disabled={aiLoading}
                    autoFocus
                  />
                  <div className="ai-count-inline-box" title="Total leads to extract (auto-batched in 60-lead waves)">
                    <span className="ai-count-inline-label">Leads</span>
                    <input
                      type="number"
                      min="10"
                      max="1000"
                      step="10"
                      className="ai-count-inline-input"
                      value={aiTargetCount}
                      onChange={(e) => setAiTargetCount(e.target.value)}
                      disabled={aiLoading}
                    />
                  </div>
                  <button
                    type="submit"
                    className="ai-search-submit-btn"
                    disabled={aiLoading || !aiPrompt.trim()}
                  >
                    {aiLoading ? (
                      <>
                        <RefreshCw size={16} className="spin" />
                        <span>AI Launching...</span>
                      </>
                    ) : (
                      <>
                        <Zap size={16} />
                        <span>Generate</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Quick Target Count Pills + Auto-Batch Info */}
                <div className="ai-count-presets-row">
                  <span className="ai-examples-label">Target Leads:</span>
                  {[20, 60, 120, 200, 500, 1000].map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      className={`ai-count-chip ${Number(aiTargetCount) === cnt ? 'active' : ''}`}
                      onClick={() => setAiTargetCount(cnt)}
                      disabled={aiLoading}
                    >
                      {cnt}
                    </button>
                  ))}
                  <span className="ai-batch-info-note">
                    ⚡ Auto-batches in <strong>60-lead waves</strong> until target or max available · Charged <strong>only for actual leads extracted</strong>
                  </span>
                </div>
              </form>

              <div className="ai-billing-warning-banner">
                <AlertTriangle size={16} className="ai-warning-icon" />
                <span>
                  <strong>Billing Notice:</strong> AI automatically selects the best data engine based on your prompt — charges will be applicable according to whichever engine AI selects.
                </span>
              </div>

              <div className="ai-examples-row">
                <span className="ai-examples-label">Try asking (Worldwide · All Engines):</span>
                {AI_EXAMPLE_PROMPTS.map((ex, idx) => (
                  <button
                    key={idx}
                    type="button"
                    className="ai-example-chip"
                    onClick={() => setAiPrompt(ex.prompt)}
                    disabled={aiLoading}
                  >
                    <span className="ai-example-engine-tag">{ex.engine}</span>
                    <span>&ldquo;{ex.prompt}&rdquo;</span>
                  </button>
                ))}
              </div>

              {aiPlan && (
                <div className="ai-plan-preview-card animate-slide-up">
                  <div className="ai-plan-header">
                    <Sparkles size={15} />
                    <span>AI Selected Plan</span>
                  </div>
                  <div className="ai-plan-pills">
                    <span className="ai-plan-pill">
                      Engine: <strong>{getSourceDisplayName(aiPlan.source)}{aiPlan.platform ? ` (${aiPlan.platform})` : ''}</strong>
                    </span>
                    <span className="ai-plan-pill">
                      Keyword: <strong>{aiPlan.keyword}</strong>
                    </span>
                    <span className="ai-plan-pill">
                      {aiPlan.locations && aiPlan.locations.length > 1 ? `Areas (${aiPlan.locations.length}): ` : 'Location: '}
                      <strong>
                        {aiPlan.locations && aiPlan.locations.length > 1
                          ? aiPlan.locations.join(' · ')
                          : aiPlan.location}
                      </strong>
                    </span>
                    <span className="ai-plan-pill">
                      Leads: <strong>{aiPlan.targetCount}</strong>
                      {aiPlan.targetCount > 60 ? ` (${Math.ceil(aiPlan.targetCount / 60)} × 60-lead waves)` : ''}
                    </span>
                  </div>
                  {aiPlan.reasoning && (
                    <p className="ai-plan-reasoning">{aiPlan.reasoning}</p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
          {/* Quick Presets Carousel / Chips */}
          <div className="presets-section">
            <div className="presets-label">
              <Flame size={14} />
              <span>POPULAR SEARCH PRESETS</span>
            </div>
            <div className="presets-chips">
              {PRESET_QUERIES.map((preset, index) => (
                <button
                  key={index}
                  type="button"
                  className="preset-chip"
                  onClick={() => applyPreset(preset)}
                >
                  <span className="preset-kw">{preset.keyword}</span>
                  <span className="preset-loc">in {preset.location}</span>
                </button>
              ))}
            </div>
          </div>
          
          <form className="search-form" onSubmit={handleSearch}>
            {/* Source Selection Cards Grid */}
            <div className="form-group">
              <label className="group-title">Select Data Engine</label>
              <div className="source-cards-grid">
                <div 
                  className={`source-card ${source === 'maps' ? 'active' : ''}`}
                  onClick={() => setSource('maps')}
                >
                  <div className="source-icon maps">
                    <MapPin size={20} />
                  </div>
                  <div className="source-details">
                    <h4>Google Business Data</h4>
                  </div>
                </div>

                <div 
                  className={`source-card ${source === 'dorking' ? 'active' : ''}`}
                  onClick={() => setSource('dorking')}
                >
                  <div className="source-icon dorking">
                    <Globe size={20} />
                  </div>
                  <div className="source-details">
                    <h4>Business Index</h4>
                  </div>
                </div>

                <div 
                  className={`source-card ${source === 'yellowpages' ? 'active' : ''}`}
                  onClick={() => setSource('yellowpages')}
                >
                  <div className="source-icon yellowpages">
                    <Search size={20} />
                  </div>
                  <div className="source-details">
                    <h4>Yellow Pages</h4>
                  </div>
                </div>

                <div 
                  className={`source-card ${source === 'yandex' ? 'active' : ''}`}
                  onClick={() => setSource('yandex')}
                >
                  <div className="source-icon yandex">
                    <Globe size={20} />
                  </div>
                  <div className="source-details">
                    <h4>Yandex</h4>
                  </div>
                </div>

                <div 
                  className={`source-card whatsapp-card ${source === 'whatsapp' ? 'active' : ''}`}
                  onClick={() => setSource('whatsapp')}
                >
                  <div className="source-icon whatsapp">
                    <MessageCircle size={20} />
                  </div>
                  <div className="source-details">
                    <h4>WhatsApp Radar <span className="source-badge-beta">BETA</span></h4>
                    <span className="source-tag-wa">100% Numbers</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Platform Selector when Business Index is active */}
            {source === 'dorking' && (
              <div className="form-group animate-slide-up">
                <label className="group-title">Target Social / Web Platform</label>
                <div className="platform-presets-grid">
                  {PLATFORM_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className={`platform-btn ${platform === p.id ? 'active' : ''}`}
                      onClick={() => setPlatform(p.id)}
                    >
                      <span>{p.icon}</span>
                      <span>{p.label}</span>
                    </button>
                  ))}
                </div>

                {platform === 'custom' && (
                  <div className="custom-url-box animate-slide-up">
                    <label htmlFor="customDomain">Enter Custom Website / Domain URL</label>
                    <div className="input-wrapper">
                      <Globe className="input-icon" size={18} />
                      <input 
                        type="text" 
                        id="customDomain" 
                        className="form-control" 
                        placeholder="e.g. clutch.co, medium.com, behance.net, dribbble.com" 
                        value={customDomain}
                        onChange={(e) => setCustomDomain(e.target.value)}
                        required={source === 'dorking' && platform === 'custom'}
                        autoFocus
                      />
                    </div>
                    <div className="custom-url-warning-badge">
                      <div className="warning-blink-icon">
                        <AlertTriangle size={16} />
                      </div>
                      <div className="warning-text-content">
                        <strong>Notice:</strong> If the target website actively blocks automated data mining (e.g. Cloudflare / Bot Protection / WAF), lead extraction may be limited or fallback search indexing will be utilized.
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="form-row">
              <div className="form-group flex-1">
                <label htmlFor="keyword">Industry / Business Type</label>
                <div className="input-wrapper">
                  <Tag className="input-icon" size={18} />
                  <input 
                    type="text" 
                    id="keyword" 
                    className="form-control" 
                    placeholder="e.g. Real Estate, Doctors, IT Companies" 
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="form-group flex-1">
                <label htmlFor="location">Target Area / City / Country</label>
                <div className="input-wrapper">
                  <MapPin className="input-icon" size={18} />
                  <input 
                    type="text" 
                    id="location" 
                    className="form-control" 
                    placeholder="e.g. Palanpur Surat, Andheri Mumbai, Dubai, New York" 
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    required
                  />
                </div>
                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)', marginTop: '4px', display: 'block' }}>
                  Tip: For a specific area, add the city name (e.g. <strong>Palanpur Surat</strong>) to avoid same-name areas in other cities.
                </span>
              </div>
            </div>

            <div className="form-row">
              <div className="form-group flex-1">
                <label htmlFor="targetCount">Target Lead Count ({targetCount})</label>
                <div className="range-selector-box">
                  <div className="input-wrapper">
                    <Hash className="input-icon" size={18} />
                    <input 
                      type="number" 
                      id="targetCount" 
                      className="form-control count-input" 
                      min="10" 
                      max="60" 
                      step="10"
                      value={targetCount}
                      onChange={(e) => setTargetCount(e.target.value)}
                      required
                    />
                  </div>
                  <input 
                    type="range"
                    min="10"
                    max="60"
                    step="10"
                    value={targetCount}
                    onChange={(e) => setTargetCount(e.target.value)}
                    className="dynamic-range-slider"
                  />
                </div>

                <div className="slider-dynamic-telemetry-grid animate-fade-in">
                  <div className="telemetry-pill">
                    <Clock size={12} />
                    <span>Est. Runtime: ~{Math.round(targetCount * 0.7)}s</span>
                  </div>
                  <div className="telemetry-pill">
                    <ShieldCheck size={12} />
                    <span>Verified: 96-99%</span>
                  </div>
                  <div className="telemetry-pill">
                    <Zap size={12} />
                    <span>Threads: {targetCount > 35 ? '8 Workers' : '4 Workers'}</span>
                  </div>
                  <div className="telemetry-pill highlight">
                    <Sparkles size={12} />
                    <span>Expected Yield: ~{Math.round(targetCount * 0.95)} Leads</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Dynamic Prepaid Cost & Hold Estimator */}
            <div className="lead-cost-summary-box animate-fade-in">
              <div className="cost-summary-header">
                <span className="cost-summary-title">Billing & Wallet Hold Estimate</span>
                <span className="cost-plan-badge">{(wallet.plan || 'starter').toUpperCase()} TIER</span>
              </div>
              <div className="cost-summary-details">
                <div className="cost-row">
                  <span>Rate per Unique Lead ({getSourceDisplayName(source)}):</span>
                  <strong>{formatRatePerLead(ratePerLead, isUSD)}</strong>
                </div>
                <div className="cost-row">
                  <span>Target Batch Size:</span>
                  <span>{targetCount} leads</span>
                </div>
                <div className="cost-row total-row">
                  <span>Estimated Total:</span>
                  <strong className="cost-total-val">{formatCost(estimatedCost, isUSD)}</strong>
                </div>
                <div className="cost-row wallet-row">
                  <span>Your Available Balance:</span>
                  <strong className={hasSufficientBalance ? 'bal-good' : 'bal-short'}>
                    {formatCost(walletBalance, isUSD)}
                  </strong>
                </div>
              </div>
              {!hasSufficientBalance && (
                <div className="shortfall-warning">
                  <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                  <span>You need {formatCost(shortfall, isUSD)} more to execute this batch.</span>
                </div>
              )}
            </div>

            {hasSufficientBalance ? (
              <button 
                type="submit" 
                className={`submit-button ${justDispatched ? 'dispatched' : ''}`} 
                disabled={loading}
              >
                {loading ? (
                  <>
                    <RefreshCw size={18} className="spin-icon" />
                    <span>Launching Worker Threads...</span>
                  </>
                ) : justDispatched ? (
                  <>
                    <CheckCircle2 size={18} />
                    <span>Engine Dispatched Successfully!</span>
                  </>
                ) : (
                  <>
                    <Zap size={18} />
                    <span>Execute Scrape Engine (Hold {formatCost(estimatedCost, isUSD)})</span>
                  </>
                )}
              </button>
            ) : (
              <button 
                type="button" 
                className="submit-button recharge-btn" 
                onClick={() => setShowRechargeModal(true)}
              >
                <Wallet size={18} />
                <span>Top Up Wallet (Shortfall: {formatCost(shortfall, isUSD)})</span>
              </button>
            )}
          </form>
            </>
          )}

          {error && (
            <div className="error-message-card animate-slide-up">
              {error}
            </div>
          )}
        </div>
      </div>

      {/* Floating Scrape Notification Toast (Non-intrusive, does not alter page layout) */}
      {successToast && (
        <div className="scrape-toast-notification animate-slide-up">
          <div className="toast-icon-wrapper">
            <CheckCircle2 size={20} />
          </div>
          <div className="toast-body">
            <h4>Extraction Job Dispatched</h4>
            <p>
              Targeting <strong>{successToast.keyword}</strong> in <strong>{successToast.location}</strong> ({successToast.count} records).
            </p>
          </div>
          <div className="toast-actions">
            <button 
              type="button" 
              className="toast-view-btn"
              onClick={() => navigate('/database')}
            >
              View in Database <ArrowRight size={14} />
            </button>
            <button 
              type="button" 
              className="toast-close-btn"
              onClick={() => setSuccessToast(null)}
              aria-label="Dismiss notification"
            >
              <X size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Wallet Recharge Modal */}
      <WalletRechargeModal 
        isOpen={showRechargeModal} 
        initialAmount={shortfall} 
        onClose={() => setShowRechargeModal(false)} 
        onSuccess={() => refreshWallet()} 
      />
    </div>
  );
}

export default GenerateData;
