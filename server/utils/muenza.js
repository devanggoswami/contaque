const db = require('../db');

const DEFAULT_MUENZA_BASE_URL = (process.env.MUENZA_BASE_URL || 'https://muenza.com').replace(/\/+$/, '');

let schemaEnsured = false;

async function ensureWhatsAppSchema() {
  if (schemaEnsured) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_settings (
        id SERIAL PRIMARY KEY,
        user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        muenza_api_key TEXT,
        base_url VARCHAR(255) DEFAULT 'https://muenza.com',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_campaigns (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(255) NOT NULL,
        template_name VARCHAR(255) NOT NULL,
        language VARCHAR(32) DEFAULT 'en',
        variables_template JSONB DEFAULT '[]'::jsonb,
        media_url TEXT,
        media_type VARCHAR(32),
        target_job_ids TEXT,
        is_manual BOOLEAN DEFAULT false,
        pace_delay_seconds INTEGER DEFAULT 20,
        batch_size INTEGER DEFAULT 10,
        daily_cap INTEGER DEFAULT 50,
        webhook_url TEXT,
        status VARCHAR(32) DEFAULT 'DRAFT',
        total_leads INTEGER DEFAULT 0,
        sent_count INTEGER DEFAULT 0,
        delivered_count INTEGER DEFAULT 0,
        failed_count INTEGER DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        completed_at TIMESTAMP
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS whatsapp_messages (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        campaign_id INTEGER REFERENCES whatsapp_campaigns(id) ON DELETE CASCADE,
        lead_id INTEGER,
        business_name VARCHAR(255),
        category VARCHAR(255),
        city VARCHAR(255),
        recipient_phone VARCHAR(64) NOT NULL,
        template_name VARCHAR(255) NOT NULL,
        language VARCHAR(32) DEFAULT 'en',
        variables JSONB DEFAULT '[]'::jsonb,
        media_url TEXT,
        media_type VARCHAR(32),
        muenza_message_id VARCHAR(255),
        status VARCHAR(32) DEFAULT 'PENDING',
        error_msg TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await db.query(`CREATE INDEX IF NOT EXISTS idx_wa_msg_campaign_status ON whatsapp_messages(campaign_id, status);`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_wa_msg_muenza_id ON whatsapp_messages(muenza_message_id);`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_wa_msg_lead_id ON whatsapp_messages(lead_id);`);
    await db.query(`CREATE INDEX IF NOT EXISTS idx_wa_msg_phone ON whatsapp_messages(recipient_phone);`);

    schemaEnsured = true;
  } catch (err) {
    console.error('[Muenza] ensureWhatsAppSchema error:', err.message);
    throw err;
  }
}

function maskApiKey(key) {
  if (!key) return '';
  const s = String(key).trim();
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 6)}••••••${s.slice(-4)}`;
}

async function getEffectiveMuenzaConfig(userId) {
  await ensureWhatsAppSchema();
  let userKey = '';
  let baseUrl = DEFAULT_MUENZA_BASE_URL;

  if (userId) {
    const res = await db.query(
      'SELECT muenza_api_key, base_url FROM whatsapp_settings WHERE user_id = $1',
      [userId]
    );
    if (res.rows.length > 0) {
      userKey = (res.rows[0].muenza_api_key || '').trim();
      if (res.rows[0].base_url && res.rows[0].base_url.trim()) {
        baseUrl = res.rows[0].base_url.trim().replace(/\/+$/, '');
      }
    }
  }

  if (userKey) {
    return {
      apiKey: userKey,
      baseUrl,
      source: 'user',
      configured: true,
      maskedKey: maskApiKey(userKey)
    };
  }

  const envKey = (process.env.MUENZA_API_KEY || '').trim();
  if (envKey) {
    return {
      apiKey: envKey,
      baseUrl: DEFAULT_MUENZA_BASE_URL,
      source: 'env',
      configured: true,
      maskedKey: maskApiKey(envKey)
    };
  }

  return {
    apiKey: '',
    baseUrl,
    source: 'none',
    configured: false,
    maskedKey: ''
  };
}

/**
 * Normalize phone numbers from Contaqués leads (handles wa.me URLs, +27..., 098198..., etc.)
 */
function normalizePhoneNumber(raw) {
  if (!raw) return null;
  let str = String(raw).trim();
  if (!str || str === '-' || str.toLowerCase() === 'none' || str.toLowerCase() === 'null') return null;

  // Extract digits from wa.me/ or api.whatsapp.com/send?phone=
  const waMeMatch = str.match(/wa\.me\/(\+?\d+)/i);
  if (waMeMatch) {
    str = waMeMatch[1];
  } else {
    const waParamMatch = str.match(/[?&]phone=(\+?\d+)/i);
    if (waParamMatch) str = waParamMatch[1];
  }

  const hadPlus = str.startsWith('+');
  const digits = str.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 16) return null;

  // Preserve E.164 '+' if it was present or if number has international country code (>10 digits)
  if (hadPlus || (digits.length > 10 && !digits.startsWith('0'))) {
    return `+${digits}`;
  }
  return digits;
}

function buildWebhookUrl(req) {
  const configuredBase = (process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (configuredBase) {
    return `${configuredBase}/api/whatsapp/callback`;
  }
  if (req) {
    const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = req.headers['x-forwarded-host'] || req.get('host');
    if (host && !host.includes('localhost') && !host.includes('127.0.0.1')) {
      return `${proto}://${host}/api/whatsapp/callback`;
    }
  }
  return 'https://contaque.mooo.com/api/whatsapp/callback';
}

function parseTemplateObject(tpl) {
  const components = Array.isArray(tpl.components) ? tpl.components : [];
  const headerComp = components.find(c => String(c.type || '').toUpperCase() === 'HEADER');
  const bodyComp = components.find(c => String(c.type || '').toUpperCase() === 'BODY');
  const footerComp = components.find(c => String(c.type || '').toUpperCase() === 'FOOTER');
  const buttonsComp = components.find(c => String(c.type || '').toUpperCase() === 'BUTTONS');

  const headerFormat = headerComp
    ? String(headerComp.format || 'NONE').toUpperCase()
    : (tpl.headerFormat ? String(tpl.headerFormat).toUpperCase() : 'NONE');

  const bodyText = (bodyComp && bodyComp.text) || tpl.body || tpl.bodyText || '';
  const footerText = (footerComp && footerComp.text) || tpl.footer || '';
  const buttons = (buttonsComp && Array.isArray(buttonsComp.buttons))
    ? buttonsComp.buttons.map(b => b.text || b.type).filter(Boolean)
    : (Array.isArray(tpl.buttons) ? tpl.buttons : []);

  // Detect highest {{N}} placeholder in bodyText
  const matches = [...String(bodyText).matchAll(/\{\{(\d+)\}\}/g)];
  let maxVar = 0;
  for (const m of matches) {
    const num = parseInt(m[1], 10);
    if (num > maxVar) maxVar = num;
  }

  return {
    id: tpl.id || `${tpl.name}_${tpl.language || 'en'}`,
    name: tpl.name,
    language: typeof tpl.language === 'object' ? (tpl.language.code || 'en') : (tpl.language || 'en'),
    category: tpl.category || 'MARKETING',
    status: String(tpl.status || 'APPROVED').toUpperCase(),
    headerFormat,
    bodyText,
    footerText,
    buttons,
    variableCount: maxVar
  };
}

async function fetchMuenzaTemplates(apiKey, baseUrl = DEFAULT_MUENZA_BASE_URL) {
  if (!apiKey) {
    throw new Error('Muenza API Key is not configured. Please add your Muenza API Key in Settings.');
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/api/v1/templates`;
  const resp = await fetch(url, {
    method: 'GET',
    headers: {
      'x-api-key': apiKey,
      'accept': 'application/json'
    }
  });

  const rawText = await resp.text();
  let data;
  try {
    data = JSON.parse(rawText);
  } catch (_) {
    throw new Error(`Muenza API returned non-JSON response (HTTP ${resp.status})`);
  }

  if (!resp.ok) {
    throw new Error(data.error || data.message || `Muenza API error (HTTP ${resp.status})`);
  }

  const list = Array.isArray(data)
    ? data
    : (Array.isArray(data.templates) ? data.templates : (Array.isArray(data.data) ? data.data : []));

  const parsed = list.map(parseTemplateObject);
  // Return APPROVED templates first (or all if status wasn't provided)
  return parsed.filter(t => !t.status || t.status === 'APPROVED');
}

async function sendMuenzaSingleTemplate({
  apiKey,
  baseUrl = DEFAULT_MUENZA_BASE_URL,
  to,
  template,
  language = 'en',
  variables = [],
  mediaUrl = '',
  mediaType = '',
  webhookUrl = ''
}) {
  if (!apiKey) throw new Error('Muenza API Key is not configured.');

  const payload = {
    to,
    template,
    language,
    variables: Array.isArray(variables) ? variables.map(v => String(v ?? '')) : []
  };

  if (mediaUrl && String(mediaUrl).trim()) {
    payload.mediaUrl = String(mediaUrl).trim();
    if (mediaType && String(mediaType).trim()) {
      payload.mediaType = String(mediaType).trim().toLowerCase();
    }
  }
  if (webhookUrl) {
    payload.webhookUrl = webhookUrl;
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/api/v1/messages/send-template`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'content-type': 'application/json',
      'accept': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const rawText = await resp.text();
  let data;
  try {
    data = JSON.parse(rawText);
  } catch (_) {
    throw new Error(`Muenza send-template returned non-JSON response (HTTP ${resp.status})`);
  }

  if (!resp.ok || data.error) {
    throw new Error(data.error || data.message || `Muenza send-template failed (HTTP ${resp.status})`);
  }

  const messageId = data.messageId || data.message_id || data.id || data.messages?.[0]?.id || null;
  return { success: true, messageId, raw: data };
}

async function sendMuenzaCampaignBatch({
  apiKey,
  baseUrl = DEFAULT_MUENZA_BASE_URL,
  name,
  template,
  language = 'en',
  recipients = [],
  variables = [],
  mediaUrl = '',
  mediaType = '',
  webhookUrl = ''
}) {
  if (!apiKey) throw new Error('Muenza API Key is not configured.');

  const payload = {
    name,
    template,
    language,
    recipients,
    variables: Array.isArray(variables) ? variables.map(v => String(v ?? '')) : []
  };

  if (mediaUrl && String(mediaUrl).trim()) {
    payload.mediaUrl = String(mediaUrl).trim();
    if (mediaType && String(mediaType).trim()) {
      payload.mediaType = String(mediaType).trim().toLowerCase();
    }
  }
  if (webhookUrl) {
    payload.webhookUrl = webhookUrl;
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/api/v1/campaigns/send`;
  const resp = await fetch(url, {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'content-type': 'application/json',
      'accept': 'application/json'
    },
    body: JSON.stringify(payload)
  });

  const rawText = await resp.text();
  let data;
  try {
    data = JSON.parse(rawText);
  } catch (_) {
    throw new Error(`Muenza campaigns/send returned non-JSON response (HTTP ${resp.status})`);
  }

  if (!resp.ok || data.error) {
    throw new Error(data.error || data.message || `Muenza campaigns/send failed (HTTP ${resp.status})`);
  }

  return { success: true, raw: data };
}

function resolveVariablesForLead(variablesTemplate = [], lead = {}) {
  if (!Array.isArray(variablesTemplate)) return [];
  return variablesTemplate.map(slot => {
    let val = String(slot ?? '');
    val = val.replace(/\{\{Business Name\}\}/gi, lead.business_name || 'there');
    val = val.replace(/\{\{Category\}\}/gi, lead.category || 'business');
    val = val.replace(/\{\{City\}\}/gi, lead.city || '');
    return val.trim();
  });
}

function hasDynamicLeadPlaceholders(variablesTemplate = []) {
  if (!Array.isArray(variablesTemplate)) return false;
  return variablesTemplate.some(v => /\{\{(Business Name|Category|City)\}\}/i.test(String(v ?? '')));
}

async function recalculateCampaignStats(campaignId) {
  if (!campaignId) return;
  const statsRes = await db.query(`
    SELECT
      COUNT(*) FILTER (WHERE status IN ('SENT', 'DELIVERED', 'READ'))::int AS sent_count,
      COUNT(*) FILTER (WHERE status IN ('DELIVERED', 'READ'))::int AS delivered_count,
      COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed_count,
      COUNT(*) FILTER (WHERE status = 'PENDING')::int AS pending_count
    FROM whatsapp_messages
    WHERE campaign_id = $1
  `, [campaignId]);

  const s = statsRes.rows[0];
  if (!s) return;

  if (s.pending_count === 0) {
    await db.query(
      `UPDATE whatsapp_campaigns
       SET sent_count = $1, delivered_count = $2, failed_count = $3,
           status = CASE WHEN status = 'RUNNING' THEN 'COMPLETED' ELSE status END,
           completed_at = CASE WHEN status = 'RUNNING' THEN COALESCE(completed_at, NOW()) ELSE completed_at END
       WHERE id = $4`,
      [s.sent_count, s.delivered_count, s.failed_count, campaignId]
    );
  } else {
    await db.query(
      `UPDATE whatsapp_campaigns
       SET sent_count = $1, delivered_count = $2, failed_count = $3
       WHERE id = $4`,
      [s.sent_count, s.delivered_count, s.failed_count, campaignId]
    );
  }
}

// ============================================================
// PACED BACKGROUND WHATSAPP CAMPAIGN QUEUE WORKER
// Keeps cold WhatsApp outreach safe on Meta (20-50/day default)
// ============================================================
let waQueueProcessing = false;

async function processWhatsAppQueue() {
  if (waQueueProcessing) return;
  waQueueProcessing = true;

  try {
    await ensureWhatsAppSchema();

    // Find a RUNNING campaign that still has PENDING messages
    const campRes = await db.query(`
      SELECT wc.*
      FROM whatsapp_campaigns wc
      WHERE wc.status = 'RUNNING'
        AND EXISTS (
          SELECT 1 FROM whatsapp_messages wm
          WHERE wm.campaign_id = wc.id AND wm.status = 'PENDING'
        )
      ORDER BY wc.created_at ASC
      LIMIT 1
    `);

    if (campRes.rows.length === 0) {
      // Mark any RUNNING campaigns with 0 pending as COMPLETED
      await db.query(`
        UPDATE whatsapp_campaigns wc
        SET status = 'COMPLETED', completed_at = COALESCE(completed_at, NOW())
        WHERE wc.status = 'RUNNING'
          AND NOT EXISTS (
            SELECT 1 FROM whatsapp_messages wm
            WHERE wm.campaign_id = wc.id AND wm.status = 'PENDING'
          )
      `).catch(() => {});

      waQueueProcessing = false;
      setTimeout(processWhatsAppQueue, 8000);
      return;
    }

    const campaign = campRes.rows[0];
    const cfg = await getEffectiveMuenzaConfig(campaign.user_id);

    if (!cfg.configured) {
      console.warn(`[WA Queue] Campaign #${campaign.id} has no Muenza API key. Pausing.`);
      await db.query(`UPDATE whatsapp_campaigns SET status = 'PAUSED' WHERE id = $1`, [campaign.id]);
      waQueueProcessing = false;
      setTimeout(processWhatsAppQueue, 8000);
      return;
    }

    // Check daily cap for this campaign to protect Meta Quality Rating
    const dailyCap = Number(campaign.daily_cap) || 50;
    const sentTodayRes = await db.query(`
      SELECT COUNT(*)::int AS cnt
      FROM whatsapp_messages
      WHERE campaign_id = $1
        AND status IN ('SENT', 'DELIVERED', 'READ')
        AND updated_at >= CURRENT_DATE
    `, [campaign.id]);
    const sentToday = sentTodayRes.rows[0]?.cnt || 0;

    if (sentToday >= dailyCap) {
      console.log(`[WA Queue] Campaign #${campaign.id} reached daily safe cap (${sentToday}/${dailyCap}). Pausing until resumed/next day.`);
      await db.query(`UPDATE whatsapp_campaigns SET status = 'PAUSED' WHERE id = $1`, [campaign.id]);
      waQueueProcessing = false;
      setTimeout(processWhatsAppQueue, 10000);
      return;
    }

    const remainingToday = Math.max(1, dailyCap - sentToday);
    const varsTemplate = Array.isArray(campaign.variables_template) ? campaign.variables_template : [];
    const isDynamic = hasDynamicLeadPlaceholders(varsTemplate);
    const delayMs = Math.max(5, Number(campaign.pace_delay_seconds) || 20) * 1000;

    if (isDynamic) {
      // Personalized per-lead variables -> send 1 message via /api/v1/messages/send-template
      const msgRes = await db.query(`
        SELECT * FROM whatsapp_messages
        WHERE campaign_id = $1 AND status = 'PENDING'
        ORDER BY id ASC
        LIMIT 1
      `, [campaign.id]);

      if (msgRes.rows.length > 0) {
        const msg = msgRes.rows[0];
        const resolvedVars = resolveVariablesForLead(varsTemplate, msg);
        try {
          const result = await sendMuenzaSingleTemplate({
            apiKey: cfg.apiKey,
            baseUrl: cfg.baseUrl,
            to: msg.recipient_phone,
            template: campaign.template_name,
            language: campaign.language || 'en',
            variables: resolvedVars,
            mediaUrl: campaign.media_url,
            mediaType: campaign.media_type,
            webhookUrl: campaign.webhook_url
          });

          await db.query(
            `UPDATE whatsapp_messages
             SET status = 'SENT', muenza_message_id = $1, variables = $2::jsonb, error_msg = NULL, updated_at = NOW()
             WHERE id = $3`,
            [result.messageId, JSON.stringify(resolvedVars), msg.id]
          );
        } catch (sendErr) {
          console.error(`[WA Queue] Single send failed for ${msg.recipient_phone}:`, sendErr.message);
          await db.query(
            `UPDATE whatsapp_messages
             SET status = 'FAILED', error_msg = $1, updated_at = NOW()
             WHERE id = $2`,
            [sendErr.message, msg.id]
          );
        }
        await recalculateCampaignStats(campaign.id);
      }
    } else {
      // Static variables -> send safe batch via /api/v1/campaigns/send
      const batchLimit = Math.min(remainingToday, Math.max(1, Number(campaign.batch_size) || 10));
      const batchRes = await db.query(`
        SELECT * FROM whatsapp_messages
        WHERE campaign_id = $1 AND status = 'PENDING'
        ORDER BY id ASC
        LIMIT $2
      `, [campaign.id, batchLimit]);

      if (batchRes.rows.length > 0) {
        const rows = batchRes.rows;
        const recipients = rows.map(r => r.recipient_phone);
        const staticVars = varsTemplate.map(v => String(v ?? '').trim());

        try {
          const result = await sendMuenzaCampaignBatch({
            apiKey: cfg.apiKey,
            baseUrl: cfg.baseUrl,
            name: `${campaign.name} (Batch)`,
            template: campaign.template_name,
            language: campaign.language || 'en',
            recipients,
            variables: staticVars,
            mediaUrl: campaign.media_url,
            mediaType: campaign.media_type,
            webhookUrl: campaign.webhook_url
          });

          // Map returned message IDs if Muenza returns per-recipient results
          const resultsArr = Array.isArray(result.raw?.results)
            ? result.raw.results
            : (Array.isArray(result.raw?.messages) ? result.raw.messages : []);

          for (let i = 0; i < rows.length; i++) {
            const row = rows[i];
            const match = resultsArr.find(r => r && (r.to === row.recipient_phone || r.recipient === row.recipient_phone)) || resultsArr[i];
            const msgId = match?.messageId || match?.message_id || match?.id || null;
            const itemFailed = match && (match.status === 'failed' || match.error);

            if (itemFailed) {
              await db.query(
                `UPDATE whatsapp_messages SET status = 'FAILED', muenza_message_id = $1, error_msg = $2, updated_at = NOW() WHERE id = $3`,
                [msgId, String(match.error || 'Failed in batch'), row.id]
              );
            } else {
              await db.query(
                `UPDATE whatsapp_messages SET status = 'SENT', muenza_message_id = $1, variables = $2::jsonb, error_msg = NULL, updated_at = NOW() WHERE id = $3`,
                [msgId, JSON.stringify(staticVars), row.id]
              );
            }
          }
        } catch (batchErr) {
          console.error(`[WA Queue] Batch send failed for campaign #${campaign.id}:`, batchErr.message);
          const ids = rows.map(r => r.id);
          await db.query(
            `UPDATE whatsapp_messages SET status = 'FAILED', error_msg = $1, updated_at = NOW() WHERE id = ANY($2::int[])`,
            [batchErr.message, ids]
          );
        }
        await recalculateCampaignStats(campaign.id);
      }
    }

    waQueueProcessing = false;
    setTimeout(processWhatsAppQueue, delayMs);
  } catch (err) {
    console.error('[WA Queue] Critical loop error:', err.message);
    waQueueProcessing = false;
    setTimeout(processWhatsAppQueue, 15000);
  }
}

function startWhatsAppQueueWorker() {
  console.log('Starting Muenza WhatsApp Outreach Queue Engine...');
  setTimeout(processWhatsAppQueue, 4000);
}

module.exports = {
  ensureWhatsAppSchema,
  getEffectiveMuenzaConfig,
  normalizePhoneNumber,
  buildWebhookUrl,
  fetchMuenzaTemplates,
  sendMuenzaSingleTemplate,
  sendMuenzaCampaignBatch,
  resolveVariablesForLead,
  recalculateCampaignStats,
  startWhatsAppQueueWorker
};
