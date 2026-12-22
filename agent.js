
import { randomUUID } from "node:crypto";
import { db, timeline } from "./db.js";
import { TMSClient } from "./tms.js";

// ------------------------------------
// Multilingual customer messages
// ------------------------------------

const words = {
  en: {
    hello: (n) =>
      "Hi " + (n || "there") + "! Your delivery attempt was unsuccessful. I can help arrange another attempt. Would you prefer a new delivery slot?",
    ask: "Please tell me your preferred delivery date and slot: morning, afternoon, or evening.",
    address: "Please share your corrected address, city and pincode.",
    landmark: "Please share a nearby landmark to help our delivery executive.",
    prepaid: "Would you like to switch to prepaid payment?",
    rto: "Would you like to cancel the delivery and return the shipment?",
    confirmed: "Thank you! Your request has been recorded.",
    stop: "You have been opted out of delivery messages. Thank you.",
    abuse: "I understand you're upset. I'll arrange for our support team to assist you.",
    refusal: "No problem. I won't make any changes to your delivery.",
    fallback: "Sorry, I couldn't understand that. Would you like to reschedule, update your address, or speak to support?"
  },

  hi: {
    hello: (n) =>
      "Namaste " + (n || "ji") + "! Aapka delivery attempt unsuccessful raha. Kya aap dobara delivery schedule karna chahenge?",
    ask: "Kripya delivery date aur slot batayein: morning, afternoon ya evening.",
    address: "Kripya apna sahi address, city aur pincode share karein.",
    landmark: "Kripya paas ka landmark batayein.",
    prepaid: "Kya aap prepaid payment karna chahenge?",
    rto: "Kya aap delivery cancel karke parcel return karna chahenge?",
    confirmed: "Dhanyavaad! Aapki request record kar li gayi hai.",
    stop: "Aapko delivery messages se opt out kar diya gaya hai.",
    abuse: "Main samajh sakta hoon. Hamari support team aapse contact karegi.",
    refusal: "Theek hai. Main delivery mein koi change nahi karunga.",
    fallback: "Maaf kijiye, mujhe samajh nahi aaya. Kya aap reschedule ya address update karna chahenge?"
  },

  hinglish: {
    hello: (n) =>
      "Hi " + (n || "there") + "! Aapka delivery attempt unsuccessful raha. Kya aap new delivery slot prefer karenge?",
    ask: "Please apni preferred delivery date aur slot bataiye: morning, afternoon ya evening.",
    address: "Please apna correct address, city aur pincode share kariye.",
    landmark: "Please nearby landmark share kariye.",
    prepaid: "Kya aap payment ko prepaid mein switch karna chahenge?",
    rto: "Kya aap delivery cancel karke parcel return karwana chahenge?",
    confirmed: "Thank you! Aapki request successfully record ho gayi hai.",
    stop: "Aapko delivery messages se opt out kar diya gaya hai.",
    abuse: "I understand. Hamari support team aapki help karegi.",
    refusal: "No problem. Delivery mein koi change nahi kiya jayega.",
    fallback: "Sorry, samajh nahi aaya. Reschedule, address update ya support mein se kya chahiye?"
  },

  ta: {
    hello: (n) =>
      "Vanakkam " + (n || "customer") + "! Ungal delivery attempt unsuccessful. Marubadiyum delivery arrange seyyalama?",
    ask: "Ungaluku vendiya delivery date matrum slot sollunga: morning, afternoon, evening.",
    address: "Ungal sariyana address, city matrum pincode share seyyunga.",
    landmark: "Arugil ulla landmark sollunga.",
    prepaid: "Prepaid payment-ku maatra virumbugireergala?",
    rto: "Delivery cancel seithu parcel return seiyya virumbugireergala?",
    confirmed: "Nandri! Ungal request record seiyappattathu.",
    stop: "Delivery messages niruthappattathu.",
    abuse: "Ungal pirachanai purigirathu. Support team ungalai thodarbu kollum.",
    refusal: "Paravaillai. Delivery-il maatram seiyyappadathu.",
    fallback: "Mannikkavum, puriyavillai. Reschedule allathu address update seiyya virumbugireergala?"
  }
};

function pick(language, key, ...args) {
  const lang = words[language] || words.en;
  const value = lang[key] ?? words.en[key];

  return typeof value === "function"
    ? value(...args)
    : value;
}

// ------------------------------------
// Utility functions
// ------------------------------------

function now() {
  return new Date().toISOString();
}

function normalizeLanguage(language) {
  const value = String(language || "en").toLowerCase();

  if (value.startsWith("hi")) return "hi";
  if (value.includes("hinglish")) return "hinglish";
  if (value.startsWith("ta")) return "ta";

  return "en";
}

function maskPII(value) {
  if (!value) return "";

  return String(value)
    .replace(
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      "[EMAIL]"
    )
    .replace(/\b\d{10}\b/g, "[PHONE]");
}

function addTimeline(awb, event, detail = {}) {
  try {
    timeline(awb, event, detail);
  } catch (error) {
    console.error("Timeline error:", error.message);
  }
}

function saveMessage(conversationId, sender, body) {
  const message = String(body || "");

  db.prepare(`
    INSERT INTO messages
    (conversation_id, sender, body, created_at)
    VALUES (?, ?, ?, ?)
  `).run(
    conversationId,
    sender,
    maskPII(message),
    now()
  );

  return {
    conversation_id: conversationId,
    sender,
    body: message,
    created_at: now()
  };
}

export function addMessage(conversationId, sender, body) {
  return saveMessage(conversationId, sender, body);
}

function getConversation(id) {
  return db.prepare(
    "SELECT * FROM conversations WHERE id = ?"
  ).get(id);
}

function getShipment(awb) {
  return db.prepare(
    "SELECT * FROM shipments WHERE awb = ?"
  ).get(awb);
}

function updateConversation(id, values) {
  const fields = Object.keys(values);

  if (!fields.length) return;

  const assignments = fields.map((field) => `${field} = ?`).join(", ");
  const params = fields.map((field) => values[field]);

  db.prepare(
    `UPDATE conversations SET ${assignments} WHERE id = ?`
  ).run(...params, id);
}

// ------------------------------------
// TMS integration
// ------------------------------------

async function writeTmsAction(awb, action, payload = {}) {
  try {
    const client = new TMSClient();

    if (typeof client.writeAction !== "function") {
      console.warn("TMS writeAction is unavailable.");
      return { success: false, error: "TMS write method unavailable" };
    }

    const idempotencyKey = randomUUID();

    const result = await client.writeAction(
      awb,
      action,
      payload,
      idempotencyKey
    );

    addTimeline(awb, "tms_writeback", {
      action,
      success: true
    });

    return { success: true, data: result };
  } catch (error) {
    console.error("TMS writeback failed:", error.message);

    addTimeline(awb, "tms_writeback_failed", {
      action,
      error: error.message
    });

    return { success: false, error: error.message };
  }
}

// ------------------------------------
// Start a conversation
// ------------------------------------

export async function startConversation(awb) {
  if (!awb) {
    throw new Error("AWB number is required");
  }

  let shipment = getShipment(awb);

  if (!shipment) {
    try {
      const client = new TMSClient();
      const tmsData = await client.getNdrByAwb(awb);

      if (tmsData) {
        const customer = tmsData.customer || {};

        shipment = {
          awb,
          customer_name:
            tmsData.customer_name ||
            customer.name ||
            "Customer",
          phone:
            tmsData.phone ||
            customer.phone ||
            "",
          language: normalizeLanguage(tmsData.language),
          reason:
            tmsData.reason ||
            tmsData.reason_code ||
            "delivery_failed",
          status: "open",
          address: tmsData.address || "",
          pincode: tmsData.pincode || "",
          landmark: tmsData.landmark || "",
          created_at: now(),
          updated_at: now()
        };

        db.prepare(`
          INSERT OR REPLACE INTO shipments
          (awb, customer_name, phone, language, reason, status,
           address, pincode, landmark, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          shipment.awb,
          shipment.customer_name,
          shipment.phone,
          shipment.language,
          shipment.reason,
          shipment.status,
          shipment.address,
          shipment.pincode,
          shipment.landmark,
          shipment.created_at,
          shipment.updated_at
        );
      }
    } catch (error) {
      console.error("Shipment lookup failed:", error.message);
    }
  }

  if (!shipment) {
    throw new Error("Shipment not found for AWB: " + awb);
  }

  const existing = db.prepare(`
    SELECT * FROM conversations
    WHERE awb = ? AND state = 'active'
    ORDER BY created_at DESC
    LIMIT 1
  `).get(awb);

  if (existing) {
    return {
      conversation_id: existing.id,
      awb,
      messages: db.prepare(`
        SELECT * FROM messages
        WHERE conversation_id = ?
        ORDER BY id ASC
      `).all(existing.id)
    };
  }

  const id = randomUUID();
  const createdAt = now();

  db.prepare(`
    INSERT INTO conversations
    (id, awb, state, opted_out, human_takeover,
     reminder_sent, created_at, updated_at)
    VALUES (?, ?, 'active', 0, 0, 0, ?, ?)
  `).run(id, awb, createdAt, createdAt);

  const language = normalizeLanguage(shipment.language);
  const greeting = pick(language, "hello", shipment.customer_name);

  saveMessage(id, "agent", greeting);

  addTimeline(awb, "conversation_started", {
    conversation_id: id
  });

  return {
    conversation_id: id,
    awb,
    messages: db.prepare(`
      SELECT * FROM messages
      WHERE conversation_id = ?
      ORDER BY id ASC
    `).all(id)
  };
}

// ------------------------------------
// Message intent detection
// ------------------------------------

function detectIntent(text) {
  const value = String(text || "").toLowerCase().trim();

  if (
    /^(stop|unsubscribe|quit|cancel messages)$/i.test(value) ||
    /\bstop messages\b/.test(value)
  ) {
    return "stop";
  }

  if (
    /\b(reschedule|new slot|delivery date|tomorrow|morning|afternoon|evening)\b/.test(value)
  ) {
    return "reschedule";
  }

  if (
    /\b(address|wrong address|change address|pincode|pin code)\b/.test(value)
  ) {
    return "address";
  }

  if (/\b(landmark|nearby place)\b/.test(value)) {
    return "landmark";
  }

  if (
    /\b(prepaid|pay online|online payment)\b/.test(value)
  ) {
    return "prepaid";
  }

  if (
    /\b(return|rto|cancel delivery|don't want|do not want)\b/.test(value)
  ) {
    return "rto";
  }

  if (
    /\b(agent|human|support|representative|call me)\b/.test(value)
  ) {
    return "human";
  }

  if (
    /\b(idiot|stupid|abuse|useless|worst service)\b/.test(value)
  ) {
    return "abuse";
  }

  if (/^(yes|yeah|ok|okay|sure|haan|ha|ama|ஆம்)$/i.test(value)) {
    return "yes";
  }

  if (/^(no|nope|nah|nahi|illa)$/i.test(value)) {
    return "no";
  }

  return "unknown";
}

// ------------------------------------
// Customer message handler
// ------------------------------------

export async function handleCustomerMessage(conversationId, text) {
  const conversation = getConversation(conversationId);

  if (!conversation) {
    throw new Error("Conversation not found");
  }

  if (conversation.state !== "active") {
    return {
      conversation_id: conversationId,
      reply: "This conversation is closed.",
      state: conversation.state
    };
  }

  const customerText = String(text || "").trim();

  if (!customerText) {
    throw new Error("Message cannot be empty");
  }

  saveMessage(conversationId, "customer", customerText);

  updateConversation(conversationId, {
    last_customer_at: now(),
    updated_at: now()
  });

  const shipment = getShipment(conversation.awb);
  const language = normalizeLanguage(shipment?.language);
  const intent = detectIntent(customerText);

  let reply = pick(language, "fallback");
  let outcome = null;

  // Customer opted out
  if (intent === "stop") {
    updateConversation(conversationId, {
      opted_out: 1,
      state: "closed",
      outcome: "opt_out",
      updated_at: now()
    });

    await writeTmsAction(conversation.awb, "opt_out", {});

    reply = pick(language, "stop");
    outcome = "opt_out";
  }

  // Customer requests human support
  else if (intent === "human" || intent === "abuse") {
    updateConversation(conversationId, {
      human_takeover: 1,
      updated_at: now()
    });

    addTimeline(conversation.awb, "human_takeover", {
      conversation_id: conversationId,
      reason: intent
    });

    reply = pick(language, intent === "abuse" ? "abuse" : "fallback");
    outcome = "human_takeover";
  }

  // Reschedule request
  else if (intent === "reschedule") {
    const dateMatch = customerText.match(
      /\b(20\d{2}-\d{2}-\d{2})\b/
    );

    const slotMatch = customerText.match(
      /\b(morning|afternoon|evening)\b/i
    );

    if (dateMatch && slotMatch) {
      const date = dateMatch[1];
      const slot = slotMatch[1].toLowerCase();

      const result = await writeTmsAction(
        conversation.awb,
        "reattempt",
        {
          date,
          slot,
          note: "Customer requested a new delivery attempt"
        }
      );

      if (result.success) {
        reply = pick(language, "confirmed");
        outcome = "rescheduled";
        updateConversation(conversationId, {
          state: "closed",
          outcome,
          updated_at: now()
        });
      } else {
        reply = pick(language, "ask");
      }
    } else {
      reply = pick(language, "ask");
    }
  }

  // Address update
  else if (intent === "address") {
    reply = pick(language, "address");
  }

  // Landmark update
  else if (intent === "landmark") {
    reply = pick(language, "landmark");
  }

  // Prepaid request
  else if (intent === "prepaid") {
    const result = await writeTmsAction(
      conversation.awb,
      "payment_mode",
      { mode: "prepaid" }
    );

    if (result.success) {
      reply = pick(language, "confirmed");
      outcome = "prepaid";
    } else {
      reply = pick(language, "prepaid");
    }
  }

  // RTO request
  else if (intent === "rto") {
    const result = await writeTmsAction(
      conversation.awb,
      "rto",
      { reason: "Customer requested return" }
    );

    if (result.success) {
      reply = pick(language, "confirmed");
      outcome = "rto";

      updateConversation(conversationId, {
        state: "closed",
        outcome: "rto",
        updated_at: now()
      });
    } else {
      reply = pick(language, "rto");
    }
  }

  // Yes / No
  else if (intent === "yes") {
    reply = pick(language, "ask");
  } else if (intent === "no") {
    reply = pick(language, "refusal");

    updateConversation(conversationId, {
      state: "closed",
      outcome: "declined",
      updated_at: now()
    });

    outcome = "declined";
  }

  saveMessage(conversationId, "agent", reply);

  addTimeline(conversation.awb, "customer_message_handled", {
    conversation_id: conversationId,
    intent,
    outcome
  });

  return {
    conversation_id: conversationId,
    awb: conversation.awb,
    intent,
    outcome,
    reply,
    state: getConversation(conversationId)?.state || "active"
  };
}
