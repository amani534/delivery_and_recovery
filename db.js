import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
const file=process.env.DATABASE_PATH||'./data/dellivery.sqlite';
fs.mkdirSync(path.dirname(file),{recursive:true});
export const db=new Database(file);
db.pragma('journal_mode = WAL');
db.exec(`
CREATE TABLE IF NOT EXISTS shipments(awb TEXT PRIMARY KEY, customer_name TEXT, phone TEXT, language TEXT, reason TEXT, status TEXT DEFAULT 'open', address TEXT, pincode TEXT, landmark TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, awb TEXT NOT NULL, state TEXT DEFAULT 'active', outcome TEXT, opted_out INTEGER DEFAULT 0, human_takeover INTEGER DEFAULT 0, last_customer_at TEXT, reminder_sent INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT, sender TEXT, body TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS timeline(id INTEGER PRIMARY KEY AUTOINCREMENT, awb TEXT, event_type TEXT, detail TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS writebacks(idempotency_key TEXT PRIMARY KEY, awb TEXT, action TEXT, payload TEXT, status TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS reminders(conversation_id TEXT PRIMARY KEY, due_at TEXT, sent INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS brand_config(brand TEXT PRIMARY KEY, tone TEXT DEFAULT 'helpful', languages TEXT DEFAULT 'en,hi,hinglish,ta', allowed_actions TEXT DEFAULT 'reschedule,address_update,landmark,prepaid,rto');
`);
export function timeline(awb,type,detail){db.prepare('INSERT INTO timeline(awb,event_type,detail,created_at) VALUES(?,?,?,?)').run(awb,type,JSON.stringify(detail),new Date().toISOString());}
