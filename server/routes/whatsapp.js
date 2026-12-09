const express = require('express');
const router = express.Router();
const db = require('../db');
const { requireAuth } = require('../utils/auth');
const {
  ensureWhatsAppSchema,
  getEffectiveMuenzaConfig,
  normalizePhoneNumber,
  buildWebhookUrl,
  fetchMuenzaTemplates,
  sendMuenzaSingleTemplate,
  recalculateCampaignStats
} = require('../utils/muenza');

// ============================================================
// PUBLIC WEBHOOK CALLBACK FROM MUENZA BSP (No JWT Auth)
// Muenza POSTs: { messageId, to, status, error }
// ============================================================
router.post('/callback', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const body = req.body || {};
    const messageId = body.messageId || body.message_id || body.id || null;
    const toRaw = body.to || body.recipient || body.phone || null;
    const rawStatus = String(body.status || '').toUpperCase().trim();
    const errorMsg = body.error || body.error_message || null;

    if (!rawStatus) {
      return res.status(400).json({ error: 'Missing status in callback payload' });
    }

    let mappedStatus = rawStatus;
    if (rawStatus === 'DELIVERED') mappedStatus = 'DELIVERED';
    else if (rawStatus === 'READ') mappedStatus = 'READ';
    else if (rawStatus === 'FAILED' || rawStatus === 'UNDELIVERED' || rawStatus === 'ERROR') mappedStatus = 'FAILED';
    else if (rawStatus === 'SENT' || rawStatus === 'ACCEPTED' || rawStatus === 'QUEUED') mappedStatus = 'SENT';

    let targetRow = null;

    if (messageId) {
      const byId = await db.query(
        'SELECT id, campaign_id FROM whatsapp_messages WHERE muenza_message_id = $1 ORDER BY id DESC LIMIT 1',
        [String(messageId)]
      );
      if (byId.rows.length > 0) targetRow = byId.rows[0];
    }

    if (!targetRow && toRaw) {
      const normalizedTo = normalizePhoneNumber(toRaw);
      const digitsOnly = String(toRaw).replace(/\D/g, '');
      const byPhone = await db.query(
        `SELECT id, campaign_id FROM whatsapp_messages
         WHERE recipient_phone = $1 OR REGEXP_REPLACE(recipient_phone, '[^0-9]', '', 'g') = $2
         ORDER BY id DESC LIMIT 1`,
        [normalizedTo || String(toRaw), digitsOnly]
      );
      if (byPhone.rows.length > 0) targetRow = byPhone.rows[0];
    }

    if (targetRow) {
      await db.query(
        `UPDATE whatsapp_messages
         SET status = $1,
             error_msg = COALESCE($2, error_msg),
             muenza_message_id = COALESCE(muenza_message_id, $3),
             updated_at = NOW()
         WHERE id = $4`,
        [mappedStatus, errorMsg ? String(errorMsg) : null, messageId ? String(messageId) : null, targetRow.id]
      );

      if (targetRow.campaign_id) {
        await recalculateCampaignStats(targetRow.campaign_id);
      }
      console.log(`[Muenza Callback] Updated msg #${targetRow.id} (${messageId || toRaw}) -> ${mappedStatus}`);
    } else {
      console.log(`[Muenza Callback] Unmatched delivery webhook: messageId=${messageId}, to=${toRaw}, status=${mappedStatus}`);
    }

    return res.json({ received: true, matched: Boolean(targetRow) });
  } catch (err) {
    console.error('[Muenza Callback Error]:', err.message);
    return res.status(500).json({ error: err.message });
  }
});

// All routes below require user authentication
router.use(requireAuth);

// GET /api/whatsapp/settings - Check Muenza BSP connection status
router.get('/settings', async (req, res) => {
  try {
    const cfg = await getEffectiveMuenzaConfig(req.user.id);
    return res.json({
      configured: cfg.configured,
      source: cfg.source, // 'user' | 'env' | 'none'
      maskedKey: cfg.maskedKey,
      baseUrl: cfg.baseUrl,
      webhookUrl: buildWebhookUrl(req)
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/whatsapp/settings - Save or clear per-user Muenza API key
router.post('/settings', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const { muenza_api_key, base_url } = req.body;
    const cleanUrl = (base_url && String(base_url).trim())
      ? String(base_url).trim().replace(/\/+$/, '')
      : 'https://muenza.com';

    // Allow clearing personal key (falls back to env var if present)
    if (!muenza_api_key || !String(muenza_api_key).trim()) {
      await db.query('DELETE FROM whatsapp_settings WHERE user_id = $1', [req.user.id]);
      const cfg = await getEffectiveMuenzaConfig(req.user.id);
      return res.json({
        success: true,
        message: 'Personal Muenza API key removed.',
        configured: cfg.configured,
        source: cfg.source,
        maskedKey: cfg.maskedKey,
        baseUrl: cfg.baseUrl,
        webhookUrl: buildWebhookUrl(req)
      });
    }

    const cleanKey = String(muenza_api_key).trim();

    // Verify key against Muenza GET /api/v1/templates before saving
    const templates = await fetchMuenzaTemplates(cleanKey, cleanUrl);

    await db.query(
      `INSERT INTO whatsapp_settings (user_id, muenza_api_key, base_url, updated_at)
       VALUES ($1, $2, $3, NOW())
       ON CONFLICT (user_id)
       DO UPDATE SET muenza_api_key = EXCLUDED.muenza_api_key, base_url = EXCLUDED.base_url, updated_at = NOW()`,
      [req.user.id, cleanKey, cleanUrl]
    );

    const cfg = await getEffectiveMuenzaConfig(req.user.id);
    return res.json({
      success: true,
      message: `Muenza BSP connected! Found ${templates.length} approved template(s).`,
      templateCount: templates.length,
      configured: cfg.configured,
      source: cfg.source,
      maskedKey: cfg.maskedKey,
      baseUrl: cfg.baseUrl,
      webhookUrl: buildWebhookUrl(req)
    });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// GET /api/whatsapp/templates - List approved templates from connected Muenza WABA
router.get('/templates', async (req, res) => {
  try {
    const cfg = await getEffectiveMuenzaConfig(req.user.id);
    if (!cfg.configured) {
      return res.status(400).json({ error: 'Muenza API Key not configured. Connect your Muenza API Key first.' });
    }
    const templates = await fetchMuenzaTemplates(cfg.apiKey, cfg.baseUrl);
    return res.json({ templates, count: templates.length });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
});

// POST /api/whatsapp/send-single - Send WhatsApp template to a single lead
router.post('/send-single', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const {
      lead_id = null,
      business_name = '',
      category = '',
      city = '',
      to,
      template,
      language = 'en',
      variables = [],
      mediaUrl = '',
      mediaType = ''
    } = req.body;

    const normalizedTo = normalizePhoneNumber(to);
    if (!normalizedTo) {
      return res.status(400).json({ error: 'Valid phone/WhatsApp number is required.' });
    }
    if (!template || !String(template).trim()) {
      return res.status(400).json({ error: 'Please select an approved WhatsApp template.' });
    }

    const cfg = await getEffectiveMuenzaConfig(req.user.id);
    if (!cfg.configured) {
      return res.status(400).json({ error: 'Muenza API Key is not configured. Go to Campaigns -> WhatsApp Outreach -> Muenza BSP Settings.' });
    }

    const webhookUrl = buildWebhookUrl(req);
    const cleanVars = Array.isArray(variables) ? variables.map(v => String(v ?? '').trim()) : [];

    let sendResult;
    try {
      sendResult = await sendMuenzaSingleTemplate({
        apiKey: cfg.apiKey,
        baseUrl: cfg.baseUrl,
        to: normalizedTo,
        template: String(template).trim(),
        language: String(language || 'en').trim(),
        variables: cleanVars,
        mediaUrl,
        mediaType,
        webhookUrl
      });
    } catch (sendErr) {
      await db.query(
        `INSERT INTO whatsapp_messages
          (user_id, lead_id, business_name, category, city, recipient_phone, template_name, language, variables, media_url, media_type, status, error_msg)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, 'FAILED', $12)`,
        [
          req.user.id, lead_id, business_name, category, city, normalizedTo,
          String(template).trim(), String(language || 'en').trim(),
          JSON.stringify(cleanVars), mediaUrl || null, mediaType || null, sendErr.message
        ]
      );
      return res.status(400).json({ error: sendErr.message });
    }

    const insertRes = await db.query(
      `INSERT INTO whatsapp_messages
        (user_id, lead_id, business_name, category, city, recipient_phone, template_name, language, variables, media_url, media_type, muenza_message_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, 'SENT')
       RETURNING *`,
      [
        req.user.id, lead_id, business_name, category, city, normalizedTo,
        String(template).trim(), String(language || 'en').trim(),
        JSON.stringify(cleanVars), mediaUrl || null, mediaType || null, sendResult.messageId
      ]
    );

    return res.json({
      success: true,
      messageId: sendResult.messageId,
      record: insertRes.rows[0]
    });
  } catch (err) {
    console.error('[POST /api/whatsapp/send-single error]:', err);
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/whatsapp/lead-statuses - Fetch latest WhatsApp delivery statuses for a set of lead IDs
router.get('/lead-statuses', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const rawIds = String(req.query.leadIds || '').trim();
    if (!rawIds) return res.json({ statuses: {} });

    const leadIds = rawIds.split(',').map(n => parseInt(n.trim(), 10)).filter(n => !isNaN(n));
    if (leadIds.length === 0) return res.json({ statuses: {} });

    const rowsRes = await db.query(`
      SELECT DISTINCT ON (lead_id) lead_id, status, template_name, error_msg, updated_at
      FROM whatsapp_messages
      WHERE user_id = $1 AND lead_id = ANY($2::int[])
      ORDER BY lead_id, updated_at DESC, id DESC
    `, [req.user.id, leadIds]);

    const statuses = {};
    for (const r of rowsRes.rows) {
      statuses[r.lead_id] = {
        status: r.status,
        template_name: r.template_name,
        error_msg: r.error_msg,
        updated_at: r.updated_at
      };
    }
    return res.json({ statuses });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/whatsapp/campaigns - List user's WhatsApp campaigns
router.get('/campaigns', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const resRows = await db.query(
      `SELECT * FROM whatsapp_campaigns WHERE user_id = $1 ORDER BY id DESC`,
      [req.user.id]
    );
    return res.json(resRows.rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/whatsapp/campaigns/create - Create a bulk WhatsApp campaign from jobs, specific leads, or manual phones
router.post('/campaigns/create', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const {
      name,
      template,
      language = 'en',
      variables = [],
      mediaUrl = '',
      mediaType = '',
      target_mode = 'SPECIFIC', // 'SPECIFIC' (jobs) | 'LEADS' (particular/bunch of leads) | 'MANUAL'
      target_job_ids = [],
      target_lead_ids = [],
      manual_phones = '',
      pace_delay_seconds = 20,
      batch_size = 10,
      daily_cap = 50,
      auto_start = false
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ error: 'Campaign name is required.' });
    }
    if (!template || !String(template).trim()) {
      return res.status(400).json({ error: 'Please select an approved WhatsApp template.' });
    }

    const cfg = await getEffectiveMuenzaConfig(req.user.id);
    if (!cfg.configured) {
      return res.status(400).json({ error: 'Please connect your Muenza API Key first.' });
    }

    // Collect & deduplicate recipients
    const seenPhones = new Set();
    const recipientsList = [];

    if (target_mode === 'MANUAL') {
      const rawEntries = String(manual_phones || '')
        .split(/[\n,;]+/)
        .map(s => s.trim())
        .filter(Boolean);

      for (const entry of rawEntries) {
        const phone = normalizePhoneNumber(entry);
        if (phone && !seenPhones.has(phone)) {
          seenPhones.add(phone);
          recipientsList.push({
            lead_id: null,
            business_name: '',
            category: '',
            city: '',
            phone
          });
        }
      }
    } else if (target_mode === 'LEADS') {
      const leadIds = Array.isArray(target_lead_ids)
        ? target_lead_ids.map(id => parseInt(id, 10)).filter(n => !isNaN(n))
        : [];
      if (leadIds.length === 0) {
        return res.status(400).json({ error: 'Please select at least one lead.' });
      }

      const leadsRes = await db.query(`
        SELECT l.id, l.name, l.category, l.phone, l.mobile, l.whatsapp, l.address, j.location AS job_location
        FROM leads l
        JOIN jobs j ON l.job_id = j.id
        WHERE j.user_id = $1 AND l.id = ANY($2::int[])
        ORDER BY l.id ASC
      `, [req.user.id, leadIds]);

      for (const lead of leadsRes.rows) {
        const phone = normalizePhoneNumber(lead.whatsapp || lead.mobile || lead.phone);
        if (phone && !seenPhones.has(phone)) {
          seenPhones.add(phone);
          recipientsList.push({
            lead_id: lead.id,
            business_name: lead.name || '',
            category: lead.category || '',
            city: lead.job_location || lead.address || '',
            phone
          });
        }
      }
    } else {
      const jobIds = Array.isArray(target_job_ids)
        ? target_job_ids.map(id => parseInt(id, 10)).filter(n => !isNaN(n))
        : [];
      if (jobIds.length === 0) {
        return res.status(400).json({ error: 'Please select at least one scraping job.' });
      }

      // Fetch leads belonging to user's selected jobs
      const leadsRes = await db.query(`
        SELECT l.id, l.name, l.category, l.phone, l.mobile, l.whatsapp, l.address, j.location AS job_location
        FROM leads l
        JOIN jobs j ON l.job_id = j.id
        WHERE j.user_id = $1 AND l.job_id = ANY($2::int[])
        ORDER BY l.id ASC
      `, [req.user.id, jobIds]);

      for (const lead of leadsRes.rows) {
        const phone = normalizePhoneNumber(lead.whatsapp || lead.mobile || lead.phone);
        if (phone && !seenPhones.has(phone)) {
          seenPhones.add(phone);
          recipientsList.push({
            lead_id: lead.id,
            business_name: lead.name || '',
            category: lead.category || '',
            city: lead.job_location || lead.address || '',
            phone
          });
        }
      }
    }

    if (recipientsList.length === 0) {
      return res.status(400).json({ error: 'No valid phone/WhatsApp numbers found in the selected target.' });
    }

    const webhookUrl = buildWebhookUrl(req);
    const cleanVars = Array.isArray(variables) ? variables.map(v => String(v ?? '')) : [];
    const safeDelay = Math.max(5, Math.min(300, Number(pace_delay_seconds) || 20));
    const safeBatch = Math.max(1, Math.min(50, Number(batch_size) || 10));
    const safeDailyCap = Math.max(5, Math.min(1000, Number(daily_cap) || 50));
    const initialStatus = auto_start ? 'RUNNING' : 'DRAFT';

    const campInsert = await db.query(
      `INSERT INTO whatsapp_campaigns
        (user_id, name, template_name, language, variables_template, media_url, media_type, target_job_ids, is_manual, pace_delay_seconds, batch_size, daily_cap, webhook_url, status, total_leads)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING *`,
      [
        req.user.id,
        String(name).trim(),
        String(template).trim(),
        String(language || 'en').trim(),
        JSON.stringify(cleanVars),
        mediaUrl && String(mediaUrl).trim() ? String(mediaUrl).trim() : null,
        mediaType && String(mediaType).trim() ? String(mediaType).trim().toLowerCase() : null,
        target_mode === 'SPECIFIC' ? target_job_ids.join(',') : null,
        target_mode === 'MANUAL',
        safeDelay,
        safeBatch,
        safeDailyCap,
        webhookUrl,
        initialStatus,
        recipientsList.length
      ]
    );

    const campaign = campInsert.rows[0];

    // Queue all unique recipients as PENDING
    for (const r of recipientsList) {
      await db.query(
        `INSERT INTO whatsapp_messages
          (user_id, campaign_id, lead_id, business_name, category, city, recipient_phone, template_name, language, variables, media_url, media_type, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, 'PENDING')`,
        [
          req.user.id,
          campaign.id,
          r.lead_id,
          r.business_name,
          r.category,
          r.city,
          r.phone,
          campaign.template_name,
          campaign.language,
          JSON.stringify(cleanVars),
          campaign.media_url,
          campaign.media_type
        ]
      );
    }

    return res.json({
      success: true,
      campaign,
      queuedCount: recipientsList.length
    });
  } catch (err) {
    console.error('[POST /api/whatsapp/campaigns/create error]:', err);
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/whatsapp/campaigns/:id/toggle - Start / Pause campaign
router.post('/campaigns/:id/toggle', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const { status } = req.body;
    const nextStatus = status === 'RUNNING' ? 'RUNNING' : 'PAUSED';
    const upd = await db.query(
      `UPDATE whatsapp_campaigns SET status = $1 WHERE id = $2 AND user_id = $3 RETURNING *`,
      [nextStatus, req.params.id, req.user.id]
    );
    if (upd.rowCount === 0) return res.status(404).json({ error: 'Campaign not found' });
    return res.json(upd.rows[0]);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// POST /api/whatsapp/campaigns/:id/stop - Stop campaign and cancel remaining pending messages
router.post('/campaigns/:id/stop', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const upd = await db.query(
      `UPDATE whatsapp_campaigns SET status = 'PAUSED' WHERE id = $1 AND user_id = $2 RETURNING id`,
      [req.params.id, req.user.id]
    );
    if (upd.rowCount === 0) return res.status(404).json({ error: 'Campaign not found' });

    await db.query(
      `UPDATE whatsapp_messages SET status = 'CANCELLED', updated_at = NOW() WHERE campaign_id = $1 AND status = 'PENDING'`,
      [req.params.id]
    );
    await recalculateCampaignStats(req.params.id);
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// GET /api/whatsapp/campaigns/:id/messages - View delivery log for a WhatsApp campaign
router.get('/campaigns/:id/messages', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const msgs = await db.query(
      `SELECT id, lead_id, business_name, recipient_phone, status, muenza_message_id, error_msg, updated_at
       FROM whatsapp_messages
       WHERE campaign_id = $1 AND user_id = $2
       ORDER BY id ASC
       LIMIT 500`,
      [req.params.id, req.user.id]
    );
    return res.json(msgs.rows);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// DELETE /api/whatsapp/campaigns/:id - Delete a WhatsApp campaign
router.delete('/campaigns/:id', async (req, res) => {
  try {
    await ensureWhatsAppSchema();
    const del = await db.query(
      `DELETE FROM whatsapp_campaigns WHERE id = $1 AND user_id = $2 RETURNING id`,
      [req.params.id, req.user.id]
    );
    if (del.rowCount === 0) return res.status(404).json({ error: 'Campaign not found' });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
