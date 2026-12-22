
import 'dotenv/config';

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { db, timeline } from './db.js';
import { TMSClient } from './tms.js';
import {
  startConversation,
  handleCustomerMessage,
  addMessage
} from './agent.js';
import { maskPII } from './privacy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const app = express();

app.use(helmet({ crossOriginResourcePolicy: false }));
app.use(cors());
app.use(express.json({ limit: '1mb' }));

app.use(
  '/api',
  rateLimit({
    windowMs: 60000,
    limit: 120
  })
);

const tms = new TMSClient();

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'dellivery-ndr-agent'
  });
});

// Get shipments
app.get('/api/shipments', (req, res) => {
  const { status, reason, q } = req.query;

  let sql = 'SELECT * FROM shipments WHERE 1=1';
  const params = [];

  if (status) {
    sql += ' AND status=?';
    params.push(status);
  }

  if (reason) {
    sql += ' AND reason LIKE ?';
    params.push(`%${reason}%`);
  }

  if (q) {
    sql += ' AND (awb LIKE ? OR customer_name LIKE ?)';
    params.push(`%${q}%`, `%${q}%`);
  }

  const shipments = db
    .prepare(sql + ' ORDER BY updated_at DESC LIMIT 500')
    .all(...params);

  res.json(shipments);
});

// Get shipment details
app.get('/api/shipments/:awb', (req, res) => {
  const shipment = db
    .prepare('SELECT * FROM shipments WHERE awb=?')
    .get(req.params.awb);

  if (!shipment) {
    return res.status(404).json({ error: 'not found' });
  }

  const shipmentTimeline = db
    .prepare('SELECT * FROM timeline WHERE awb=? ORDER BY id')
    .all(req.params.awb);

  const conversations = db
    .prepare('SELECT * FROM conversations WHERE awb=?')
    .all(req.params.awb);

  res.json({
    shipment,
    timeline: shipmentTimeline,
    conversations
  });
});

// Get conversation details
app.get('/api/conversations/:id', (req, res) => {
  const conversation = db
    .prepare('SELECT * FROM conversations WHERE id=?')
    .get(req.params.id);

  if (!conversation) {
    return res.status(404).json({ error: 'not found' });
  }

  const messages = db
    .prepare(
      'SELECT * FROM messages WHERE conversation_id=? ORDER BY id'
    )
    .all(req.params.id);

  res.json({
    conversation,
    messages
  });
});

// Customer messages
app.post('/api/conversations/:id/messages', async (req, res) => {
  try {
    const replies = await handleCustomerMessage(
      req.params.id,
      String(req.body.text || ''),
      tms
    );

    res.json({ messages: replies });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Human takeover
app.post('/api/conversations/:id/takeover', (req, res) => {
  db.prepare(
    'UPDATE conversations SET human_takeover=1 WHERE id=?'
  ).run(req.params.id);

  const conversation = db
    .prepare('SELECT awb FROM conversations WHERE id=?')
    .get(req.params.id);

  if (conversation) {
    timeline(conversation.awb, 'human_takeover', {});
  }

  res.json({ ok: true });
});

// Release human takeover
app.post('/api/conversations/:id/release', (req, res) => {
  db.prepare(
    'UPDATE conversations SET human_takeover=0 WHERE id=?'
  ).run(req.params.id);

  res.json({ ok: true });
});

// Dashboard metrics
app.get('/api/metrics', (req, res) => {
  const total = db
    .prepare('SELECT COUNT(*) n FROM conversations')
    .get().n;

  const contacted = db
    .prepare(
      "SELECT COUNT(*) n FROM conversations WHERE state IN ('active','closed')"
    )
    .get().n;

  const resolved = db
    .prepare(
      "SELECT COUNT(*) n FROM conversations WHERE outcome IS NOT NULL AND outcome!='rto_confirmed'"
    )
    .get().n;

  const rescued = db
    .prepare(
      "SELECT COUNT(*) n FROM shipments WHERE status IN ('reattempt_scheduled','address_updated','landmark_added','prepaid_requested')"
    )
    .get().n;

  const avg = db
    .prepare(
      "SELECT AVG((julianday(updated_at)-julianday(created_at))*86400) n FROM conversations WHERE state='closed'"
    )
    .get().n || 0;

  res.json({
    total,
    contacted,
    resolved,
    rescued,
    rescued_percent: total
      ? Math.round((rescued / total) * 100)
      : 0,
    avg_resolution_seconds: Math.round(avg)
  });
});

// Sync NDR events
app.post('/api/sync', async (req, res) => {
  try {
    let count = 0;

    for await (const ndr of tms.allNdr()) {
      startConversation(ndr);
      count++;
    }

    res.json({ synced: count });
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

// Evaluation conversation hook
app.post('/api/eval/conversations', async (req, res) => {
  if (process.env.ENABLE_EVAL_HOOKS !== 'true') {
    return res.sendStatus(404);
  }

  try {
    const key = req.body.tms_api_key;
    const awb = req.body.awb;

    if (!key || !awb) {
      return res.status(400).json({
        error: 'awb and tms_api_key required'
      });
    }

    const record = await new TMSClient(key).getNdrByAwb(awb);
    const id = startConversation(record);

    const messages = db
      .prepare(
        'SELECT body AS text FROM messages WHERE conversation_id=? ORDER BY id'
      )
      .all(id);

    res.json({
      conversation_id: id,
      messages
    });
  } catch (error) {
    res.status(502).json({ error: error.message });
  }
});

// Evaluation message hook
app.post('/api/eval/conversations/:id/messages', async (req, res) => {
  if (process.env.ENABLE_EVAL_HOOKS !== 'true') {
    return res.sendStatus(404);
  }

  try {
    const replies = await handleCustomerMessage(
      req.params.id,
      String(req.body.text || ''),
      tms
    );

    res.json({ messages: replies });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Reminders
app.post('/api/reminders/run', (req, res) => {
  const due = db.prepare(`
    SELECT c.id, c.awb, s.language
    FROM conversations c
    JOIN shipments s ON s.awb = c.awb
    WHERE c.state='active'
      AND c.opted_out=0
      AND c.last_customer_at IS NULL
      AND c.reminder_sent=0
  `).all();

  for (const conversation of due) {
    const message =
      'Just checking in: would you still like help arranging your delivery? Reply STOP to opt out.';

    addMessage(conversation.id, 'agent', message);

    db.prepare(
      'UPDATE conversations SET reminder_sent=1, updated_at=? WHERE id=?'
    ).run(new Date().toISOString(), conversation.id);

    timeline(conversation.awb, 'reminder_sent', {});
  }

  res.json({ sent: due.length });
});

// Privacy preview
app.get('/api/privacy-preview', (req, res) => {
  res.json({
    masked: maskPII(req.query.text || '')
  });
});

// Serve frontend
const frontendPath = path.join(__dirname, 'dist');

app.use(express.static(frontendPath));

app.get('/', (req, res) => {
  res.sendFile(path.join(frontendPath, 'index.html'));
});

// Start server
const port = Number(process.env.PORT || 3000);

app.listen(port, '0.0.0.0', () => {
  console.log(`Dellivery API listening on port ${port}`);
});
