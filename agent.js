```javascript
import { randomUUID } from 'node:crypto';
import { db, timeline } from './db.js';
import { maskPII } from './privacy.js';

const langOf = (s) => {
  if (/[தமிழ்]/.test(s) || /[அ-ஹ]/.test(s)) return 'ta';
  if (/[ऀ-ॿ]/.test(s)) return 'hi';
  if (/\b(kya|haan|nahi|kal|aaj|bhejo|karna|chahiye|address|bhai)\b/i.test(s)) return 'hinglish';
  return 'en';
};

const words = {
  en: {
    hello: n => `Hi ${n || 'there'}! Your delivery attempt was unsuccessful. I can help arrange another attempt. Would you prefer a new delivery slot?`,
    slot: 'Please share a suitable date and time window (for example, tomorrow 2–6 PM).',
    address: 'Please send the corrected full address and 6-digit PIN code.',
    landmark: 'Please share a nearby landmark to help the delivery partner find you.',
    prepaid: 'Would you like to switch this order to prepaid? I can record your preference; payment instructions will come from the brand.',
    confirm: s => `Thanks. I have recorded your request: ${s}.`,
    refusal: 'No problem. I’ll close this recovery chat. The shipment may be returned according to the brand’s policy.',
    abuse: 'I’m here to help with delivery only. I’ll close this chat now. You can contact the brand’s support team for other concerns.',
    stop: 'You are opted out of delivery messages. We will not send further recovery reminders.',
    ask: 'I can help with a delivery slot, address correction, landmark, or prepaid preference. Which would you like?'
  },
  hi: {
    hello: n => `नमस्ते ${n || ''}! आपकी डिलीवरी नहीं हो पाई। क्या हम डिलीवरी का नया समय तय करें?`,
    slot: 'कृपया सुविधाजनक तारीख और समय बताएं।',
    address: 'कृपया पूरा सही पता और 6 अंकों का पिन कोड भेजें।',
    landmark: 'कृपया पास का कोई लैंडमार्क बताएं।',
    prepaid: 'क्या आप प्रीपेड करना चाहेंगे? मैं आपकी पसंद दर्ज कर सकता हूँ।',
    confirm: s => `धन्यवाद। आपकी रिक्वेस्ट दर्ज कर दी है: ${s}`,
    refusal: 'कोई बात नहीं। मैं यह चैट बंद कर रहा हूँ।',
    abuse: 'मैं केवल डिलीवरी में मदद कर सकता हूँ। यह चैट बंद कर रहा हूँ।',
    stop: 'आपने संदेश बंद करने का अनुरोध किया है। आगे रिमाइंडर नहीं भेजे जाएंगे।',
    ask: 'मैं नया स्लॉट, पता सुधार, लैंडमार्क या प्रीपेड विकल्प में मदद कर सकता हूँ।'
  },
  hinglish: {
    hello: n => `Hi ${n || ''}! Delivery attempt fail ho gaya. Kya hum new delivery slot book karein?`,
    slot: 'Please suitable date aur time window bhejo (jaise kal 2–6 PM).',
    address: 'Correct full address aur 6-digit pincode bhej do.',
    landmark: 'Nearby landmark share kar do.',
    prepaid: 'Kya aap prepaid switch karna chahenge? Main preference note kar sakta hoon.',
    confirm: s => `Thanks! Aapki request note kar di: ${s}.`,
    refusal: 'Theek hai. Main recovery chat close kar raha hoon.',
    abuse: 'Main sirf delivery mein help kar sakta hoon. Chat close kar raha hoon.',
    stop: 'Aap opt out ho gaye hain. Ab recovery messages nahi bheje jayenge.',
    ask: 'Main new slot, address correction, landmark ya prepaid option mein help kar sakta hoon.'
  },
  ta: {
    hello: n => `வணக்கம் ${n || ''}! உங்கள் பார்சலை வழங்க முடியவில்லை. மீண்டும் எப்போது வழங்கலாம்?`,
    slot: 'உங்களுக்கு ஏற்ற தேதி மற்றும் நேரத்தை தெரிவிக்கவும்.',
    address: 'சரியான முழு முகவரி மற்றும் 6 இலக்க அஞ்சல் குறியீட்டை அனுப்பவும்.',
    landmark: 'அருகிலுள்ள அடையாள இடத்தை தெரிவிக்கவும்.',
    prepaid: 'முன்பணம் செலுத்தும் முறைக்கு மாற விரும்புகிறீர்களா? உங்கள் விருப்பத்தை பதிவு செய்கிறேன்.',
    confirm: s => `நன்றி. உங்கள் கோரிக்கை பதிவு செய்யப்பட்டது: ${s}`,
    refusal: 'பரவாயில்லை. இந்த உரையாடலை முடிக்கிறேன்.',
    abuse: 'விநியோகம் தொடர்பாக மட்டுமே உதவ முடியும். உரையாடலை முடிக்கிறேன்.',
    stop: 'செய்திகளை நிறுத்தியுள்ளீர்கள். இனி நினைவூட்டல் அனுப்பப்படாது.',
    ask: 'புதிய நேரம், முகவரி திருத்தம், அடையாள இடம் அல்லது முன்பணம் குறித்து உதவ முடியும்.'
  }
};

const pick = (l, k, ...a) => (words[l] || words.en)[k](...a);

function outcomeFrom(text) {
  const t = text.trim();
  const pin = t.match(/\b\d{6}\b/);

  const slot = /tomorrow|today|morning|evening|afternoon|\b\d{1,2}(:\d\d)?\s*(am|pm)?\b|कल|आज|நாளை/i.test(t);

  if (pin) {
    return {
      type: 'address_update',
      pincode: pin[0],
      address: t
    };
  }

  if (/landmark|near |opposite|beside|பக்கத்தில்|लैंडमार्क/i.test(t)) {
    return { type: 'landmark', landmark: t };
  }

  if (/prepaid|pay online|online payment|प्रीपेड|முன்பணம்/i.test(t)) {
    return { type: 'prepaid' };
  }

  if (slot) {
    return { type: 'reschedule', slot: t };
  }

  if (/no longer want|cancel|don't want|not needed|मत चाहिए|வேண்டாம்/i.test(t)) {
    return { type: 'rto' };
  }

  return null;
}

export function startConversation(ndr) {
  const awb = String(
    ndr.awb || ndr.awb_number || ndr.shipment_awb || ''
  );

  if (!awb) throw new Error('NDR record has no AWB');

  // FIX: SQL string value uses single quotes.
  const old = db.prepare(
    "SELECT * FROM conversations WHERE awb=? AND state='active'"
  ).get(awb);

  if (old) return old.id;

  const id = randomUUID();
  const reason = String(
    ndr.reason || ndr.failure_reason || ndr.ndr_reason || 'delivery failed'
  );

  const ship = {
    awb,
    customer_name: ndr.customer_name || ndr.name || 'Customer',
    phone: ndr.phone || ndr.mobile || '',
    language: ndr.language || 'en',
    reason,
    status: 'open',
    address: ndr.address || '',
    pincode: ndr.pincode || '',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString()
  };

  db.prepare(`
    INSERT INTO shipments(
      awb, customer_name, phone, language, reason,
      status, address, pincode, created_at, updated_at
    )
    VALUES(
      @awb, @customer_name, @phone, @language, @reason,
      @status, @address, @pincode, @created_at, @updated_at
    )
    ON CONFLICT(awb) DO UPDATE SET
      reason=excluded.reason,
      updated_at=excluded.updated_at
  `).run(ship);

  db.prepare(`
    INSERT INTO conversations(id, awb, created_at, updated_at)
    VALUES(?,?,?,?)
  `).run(id, awb, new Date().toISOString(), new Date().toISOString());

  const l = ship.language;

  const intro = /wrong address|address/i.test(reason)
    ? pick(l, 'address')
    : pick(l, 'hello', ship.customer_name);

  addMessage(id, 'agent', intro);
  timeline(awb, 'conversation_started', { reason });

  return id;
}

export function addMessage(id, sender, body) {
  db.prepare(`
    INSERT INTO messages(conversation_id, sender, body, created_at)
    VALUES(?,?,?,?)
  `).run(id, sender, body, new Date().toISOString());
}

export async function handleCustomerMessage(id, text, tms) {
  const c = db.prepare(
    'SELECT * FROM conversations WHERE id=?'
  ).get(id);

  if (!c) throw new Error('Conversation not found');

  const s = db.prepare(
    'SELECT * FROM shipments WHERE awb=?'
  ).get(c.awb);

  if (c.opted_out) {
    return [{ text: 'You are opted out.' }];
  }

  addMessage(id, 'customer', text);

  db.prepare(`
    UPDATE conversations
    SET last_customer_at=?, updated_at=?
    WHERE id=?
  `).run(new Date().toISOString(), new Date().toISOString(), id);

  const l = langOf(text);

  db.prepare(
    'UPDATE shipments SET language=? WHERE awb=?'
  ).run(l, c.awb);

  const t = text.trim().toLowerCase();

  if (t === 'stop' || t === 'unsubscribe') {
    db.prepare(
      "UPDATE conversations SET opted_out=1, state='closed' WHERE id=?"
    ).run(id);

    const msg = pick(l, 'stop');
    addMessage(id, 'agent', msg);
    timeline(c.awb, 'opt_out', {});

    return [{ text: msg }];
  }

  if (/fuck|idiot|stupid|abuse|போடா|முட்டாள்|बकवास/i.test(t)) {
    db.prepare(
      "UPDATE conversations SET state='closed' WHERE id=?"
    ).run(id);

    const msg = pick(l, 'abuse');
    addMessage(id, 'agent', msg);
    timeline(c.awb, 'closed_abuse', {});

    return [{ text: msg }];
  }

  if (/no|nope|refuse|don't want|not interested|வேண்டாம்|नहीं चाहिए/i.test(t)) {
    const msg = pick(l, 'refusal');

    db.prepare(
      "UPDATE conversations SET state='closed', outcome='rto' WHERE id=?"
    ).run(id);

    addMessage(id, 'agent', msg);

    await safeWrite(tms, c.awb, 'rto_confirmed', {
      reason: 'customer_refused'
    });

    timeline(c.awb, 'rto_confirmed', {
      source: 'customer_refusal'
    });

    return [{ text: msg }];
  }

  const o = outcomeFrom(text);

  if (!o) {
    const msg = pick(l, 'ask');
    addMessage(id, 'agent', msg);
    return [{ text: msg }];
  }

  if (
    o.type === 'address_update' &&
    (!/^\d{6}$/.test(o.pincode) || /^0+$/.test(o.pincode))
  ) {
    const msg = pick(l, 'address');
    addMessage(id, 'agent', msg);
    return [{ text: msg }];
  }

  const action =
    o.type === 'reschedule' ? 'reattempt_scheduled' :
    o.type === 'address_update' ? 'address_updated' :
    o.type === 'landmark' ? 'landmark_added' :
    o.type === 'prepaid' ? 'prepaid_requested' :
    'rto_confirmed';

  const summary =
    o.type === 'reschedule' ? `new slot: ${o.slot}` :
    o.type === 'address_update' ? `address: ${o.address}` :
    o.type === 'landmark' ? `landmark: ${o.landmark}` :
    'prepaid preference';

  try {
    await safeWrite(tms, c.awb, action, o);

    if (o.type === 'address_update') {
      db.prepare(
        'UPDATE shipments SET address=?, pincode=? WHERE awb=?'
      ).run(o.address, o.pincode, c.awb);
    }

    if (o.type === 'landmark') {
      db.prepare(
        'UPDATE shipments SET landmark=? WHERE awb=?'
      ).run(o.landmark, c.awb);
    }

    // FIX: SQL string value uses single quotes.
    db.prepare(`
      UPDATE conversations
      SET outcome=?, state='closed', updated_at=?
      WHERE id=?
    `).run(action, new Date().toISOString(), id);

    db.prepare(
      'UPDATE shipments SET status=? WHERE awb=?'
    ).run(action, c.awb);

    timeline(c.awb, action, o);

    const msg = pick(l, 'confirm', summary);
    addMessage(id, 'agent', msg);

    return [{ text: msg }];

  } catch (e) {
    const msg =
      'I have your details, but the delivery system is temporarily unavailable. Our operations team will retry this update. I will not mark it confirmed yet.';

    addMessage(id, 'agent', msg);
    return [{ text: msg }];
  }
}

async function safeWrite(tms, awb, action, payload) {
  const { createHash } = await import('node:crypto');

  const key = createHash('sha256')
    .update(`${awb}:${action}:${JSON.stringify(payload)}`)
    .digest('hex');

  return tms.writeAction(awb, action, payload, key);
}
```
