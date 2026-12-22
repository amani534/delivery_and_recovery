# Dellivery NDR recovery — discovery note

## Users and jobs
- **Customer:** understands why a COD delivery failed and chooses a viable next step in their preferred language.
- **Delivery operations agent:** monitors failed attempts, takes over complex conversations, verifies outcomes and prevents avoidable RTO.
- **Brand operations lead:** configures tone, allowed actions and language coverage; tracks recovery performance.
- **TMS:** system of record for NDR events, shipment details and delivery actions.

## Current process
The carrier records a non-delivery report (NDR). Operations staff manually call the customer, interpret the reason, negotiate a new delivery slot or collect corrected address/landmark details, then update the transport system. Unreachable customers and incomplete updates create repeat failures and return-to-origin (RTO) cost.

## Success metrics
Baseline supplied in brief: approximately 18% of COD orders fail on first attempt; an RTO costs ₹150–₹200. Measure by brand, carrier, pincode and NDR reason:
1. **Contact rate:** unique NDR shipments with a customer reply / eligible NDR shipments.
2. **Resolution rate:** conversations ending in a valid structured outcome / conversations started.
3. **Rescue rate:** shipments with confirmed re-attempt or corrected delivery details that avoid RTO / eligible NDR shipments.
4. **Re-attempt success:** successful second delivery / re-attempts scheduled.
5. **RTO rate:** shipments returned to origin / eligible NDR shipments.
6. Median time to resolution, opt-out rate, human takeover rate, write-back failure rate, cost per rescued shipment.
Do not claim a rescue merely because a customer said “yes”; reconcile delivery outcome with the TMS.

## Scope
- Ingest NDRs through polling and expose an event-ingestion seam for webhooks.
- Start one conversation per AWB/NDR; use failure reason to guide the opening.
- Multilingual chat in English, Hindi, Hinglish and Tamil.
- Capture re-attempt slot, corrected address plus 6-digit PIN, landmark, prepaid preference, refusal.
- Confirm only after TMS write-back succeeds; maintain a shipment timeline.
- One reminder, STOP opt-out, abuse/refusal closure, PII masking, operations console and human takeover.

## Non-scope for the five-day pilot
- Real WhatsApp Business production onboarding/templates and paid messaging.
- Payment collection, refunds, discounts or promises about delivery guarantees.
- Autonomous address validation against a carrier serviceability database until an approved source is integrated.
- Voice calls, full multi-tenant RBAC, advanced workforce routing and production SLA guarantees.

## Risks and mitigations
- **TMS contract uncertainty:** verify routes, auth, pagination and action schema against `/` docs before deployment; keep route configuration isolated.
- **Lost write response / duplicate action:** use stable idempotency keys; retry the same key; reconcile pending/unknown writes by reading TMS state before any new mutation. Do not claim exactly-once without TMS support.
- **Wrong slot/address:** validate structured fields and PIN format; request missing details; human-review ambiguous corrections.
- **Language or intent errors:** deterministic intent rules first, LLM only as a constrained parser; test all four languages and abusive/off-topic examples.
- **PII exposure:** mask phone, email, identity numbers and PINs in model prompts/logs; restrict access to raw TMS fields.
- **Customer harm:** no refund/discount promises; STOP immediately suppresses reminders and outreach; escalate uncertain cases.
- **False success metrics:** distinguish customer intent, successful TMS write-back and actual delivered status.
