# Dellivery NDR Recovery Agent

A five-day pilot implementation scaffold for multilingual NDR recovery. It includes an Express API, SQLite persistence, TMS adapter, evaluation hooks, React operations console, customer conversation endpoints, timeline, opt-out and discovery note.

## Run locally
1. Install Node.js 20+.
2. `cp .env.example .env` and set `TMS_API_KEY`.
3. `npm install`
4. `npm run dev`
5. Open `http://localhost:5173`; API is on `http://localhost:3000`.

## Evaluation hooks
Set `ENABLE_EVAL_HOOKS=true`.
- `POST /api/eval/conversations` JSON `{"awb":"...","tms_api_key":"..."}`
- `POST /api/eval/conversations/:id/messages` JSON `{"text":"..."}`

## TMS integration — verify before use
The brief gives the sandbox origin but not its endpoint schema in this repository. The adapter currently uses configurable defaults:
- `TMS_NDR_PATH=/v1/ndr`
- `TMS_ACTIONS_PATH=/v1/ndr/actions`
- `TMS_SHIPMENT_PATH=/v1/shipments`

Read the live docs at the sandbox root and update `server/tms.js` to match exact request/response schemas. Do not deploy against the sandbox until auth header, list pagination, NDR lookup and action payload are verified. A `POST /v1/sandbox/tenants` key creation call must be done by the operator; never commit the resulting key.

## Reliability notes
- API client applies a shared rolling-minute limiter, exponential backoff with jitter, timeouts and pagination.
- Writes reuse a deterministic `Idempotency-Key`. The sandbox must honor that header for safe retries. A lost response after a successful write is otherwise ambiguous; production should reconcile `unknown` writes by reading the TMS state before retrying.
- Local SQLite records pending/success/unknown write states and a per-AWB timeline.
- Reminder endpoint is `POST /api/reminders/run`; wire it to a scheduler in deployment. Do not run reminders without a real channel adapter and consent controls.
- The customer chat is a web-chat simulation, not a WhatsApp integration. Connect an approved WhatsApp/Twilio/Telegram transport for real outbound delivery.

## Safety and known pilot limitations
- Basic PII masking utility is included; use it before any model prompt and structured logging.
- Intent handling is deterministic for the pilot. The Gemini key is reserved for a future constrained intent parser; no unverified LLM output is trusted for TMS writes.
- PIN validation checks six-digit format only; actual serviceability requires an approved pincode API.
- Configure brand-specific policies before multi-brand rollout.
- Do not claim a shipment is rescued until the carrier confirms successful delivery.

## Deploy
Deploy the Node service and serve the built Vite `dist` directory from a static host or configure Express static hosting. Set environment variables in the host dashboard. Use persistent disk for SQLite or move to managed PostgreSQL before multi-instance production deployment. Configure a scheduler to call `/api/reminders/run`. Add TLS, auth/RBAC, tenant isolation, monitoring and secret rotation before real customer data is used.
