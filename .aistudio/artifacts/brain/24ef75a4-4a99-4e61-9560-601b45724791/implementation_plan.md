# Dialwise — Autonomous AI Phone Calling Platform (Phase 1 Design & Implementation Plan)

Dialwise is a compliance-first autonomous AI voice calling platform that conducts real-time, natural outbound business phone conversations with live interruption handling, knowledge-grounded answers, and backend-validated workflow execution—architected on Google Cloud to stay within a hard $5/month infrastructure cap.

## User Review & Critical Decisions

> [!IMPORTANT]
> Your Phase 1 clarifications have been locked into this blueprint. Please review and approve to begin execution (starting with Firebase provisioning, core backend/voice engine, and the full Dialwise workspace + GCP infrastructure scripts).

- **Confirmed — Backend & Database Stack**: TypeScript Express (serving APIs, WebSockets, and Vite/React frontend on a single Cloud Run container) + **Firestore free tier** + Firebase Auth (fits under the $5/mo GCP cap and runs live in this preview).
- **Confirmed — Primary Telephony & Voice**: **Twilio Media Streams** (real PSTN audio bridge with μ-law 8 kHz ↔ PCM 16/24 kHz transcoding) alongside a **real-microphone Gemini Live API Voice Playground** (`gemini-4-live`), using provider-agnostic interfaces so Exotel (India PSTN) and SIP adapters plug in cleanly.
- **Confirmed — Region Topology**: Primary app, Firestore, Cloud Storage, and Artifact Registry in **India (`asia-south1`, Mumbai)**; Gemini Live API regional endpoint in **`us-central1`** (nearest GA Live API region since Live API does not support `global`).
- **Confirmed — Build Cadence**: Full Dialwise application + production Google Cloud infrastructure, CI/CD, and teardown scripts delivered phase by phase.
- **Open Input (Needed Before Live Cloud Run Deploy)**: Provide your target **GCP Project ID** when ready to run the Phase 2/5 `gcloud` deployment scripts (in-app development and Firebase provisioning will proceed immediately once approved).

---

## 1. Overview & Core Concept

- **What It Does**: Enables businesses to configure specialized AI voice agents (Property Lead Qualification, Retail Order Collection, Vendor Follow-Up, Customer Feedback), ground them in uploaded company knowledge, validate contact consent/DNC/calling-hour compliance, test them live via microphone with real-time barge-in and automated rubric evaluation, launch outbound calling campaigns (Real Twilio mode or clearly labeled Demo mode), monitor active calls with live transcripts and human takeover, and manage resulting business records (orders, site visits, vendor POs, approvals) with full audit trails.
- **Target Audience / Persona**: Operations managers, real estate sales leads, B2B retail distribution teams, vendor procurement coordinators, and compliance admins operating across India (English, Hindi, Hinglish) and global markets.
- **Chosen Build Type**: **Agentic Real-Time Voice Application** — selected because outbound business calls require low-latency full-duplex speech-to-speech dialogue, dynamic intent/objection handling, mid-call RAG retrieval, and multi-step tool execution validated by server-side business policies.
- **Non-Goals & Hard Guardrails**:
  - Never impersonate a human (agents transparently introduce themselves as AI assistants).
  - Never fabricate prices, inventory, or commitments; unknown questions trigger an honest fallback plus a follow-up task.
  - Never fake PSTN connectivity or mix Demo and Real Calling metrics (every call carries an explicit `mode: "real" | "demo"` field).
  - Never permit the LLM to write directly to the database; every tool call passes schema, permission, business-rule, and tenant-isolation checks on the server.
  - Immediately halt promotional speech and update the suppression list on any recipient opt-out.

---

## 2. User Experience & Visual Design

### Visual Identity & Theme
- **Aesthetic Direction**: Refined dark enterprise operations console inspired by high-density mission-control tooling—disciplined flat elevation, crisp hairline dividers, zero ornamental clutter, zero static pill badge sandwiches, and zero fake telemetry tickers.
- **Color Palette & Mood** (Tailwind v4 semantic tokens, dark default):
  - Canvas (`--background`): Deep navy charcoal (`#0B1120`) — 60% visual field.
  - Structural Surfaces (`--card`, `--sidebar`): Elevated slate (`#111827` / `#162032`) with crisp 1px borders (`#1F2937` / `#263349`) — 30% visual field.
  - Primary Accent (`--primary`): Focused teal (`#0D9488` / `#14B8A6`) strictly on primary CTAs, active navigation indicators, and live voice controls — 10% accent budget.
  - Secondary Accent (`--accent`): Indigo (`#6366F1`) for secondary analytical series and AI agent actions.
  - Semantic Status (always paired with explicit text labels/icons, never hue-only): Active/Nominal Emerald (`#16A34A`), Warning/Pending Amber (`#D97706`), Alert/Opt-Out/Failed Crimson (`#DC2626`).
- **Typography & Hierarchy**:
  - Display & Navigation: `Plus Jakarta Sans` (SemiBold 600–700, `text-wrap: balance`, clean sentence/title case—no all-caps shouting).
  - Body & Dense Tables: `DM Sans` (Regular 400 / Medium 500, 13px–15px).
  - Metrics, Phone Numbers, Call Durations, Timestamps & Logs: `JetBrains Mono` with strict `tabular-nums` alignment.
- **Component Styling & Layout**:
  - Full 1440px desktop workspace with a collapsible 252px left navigation sidebar, a clean 3-zone top bar (`Breadcrumb trail` — `Mode indicator / active tenant context` — `Primary action button`), and a fluid main viewport.
  - Consistent shadcn/ui-aligned primitives (data tables, slide-over drawers, confirmation dialogs, tabs, toast notifications, loading skeletons, empty states).
  - Unboxed inline metadata separated by subtle typographic dividers (`·`) rather than pill clutter.

### Complete 18-Module Navigation & Key User Flows
1. **Dashboard**: Real Firestore-backed KPIs (Total Calls, Live Calls, Answer Rate, Completion Rate, Avg Duration, AI Resolution Rate, Human Takeover Rate, Active Campaigns, Leads Qualified, Orders, Visits, Pending Approvals), Recharts analytics (volume, outcomes, campaign performance, segment distribution, conversion funnel), live call preview, pending follow-ups, and compliance warnings—strictly filterable by `Real` vs `Demo` mode.
2. **Contacts**: Segmented directory (Property Leads, Retailers, Vendors, Customers) with CSV upload, phone validation, duplicate detection, consent status, suppression/DNC flag, preferences, call history drawer, search, filters, bulk actions, and CSV export.
3. **Campaigns**: Multi-step campaign builder (type → contacts → validated AI agent → objective → schedule/calling hours → retry & call limits → compliance check → preview → launch), pause/resume controls, and real-time outcome breakdown.
4. **AI Agents (Agent Studio)**: Pre-built customizable templates (Property Lead, Retail Order, Vendor Follow-Up, Customer Feedback) with 7 configuration tabs: *Overview, Voice, Instructions, Knowledge, Tools, Policies, Testing* + RAG document upload/chunking/versioning + readiness gate (campaigns require a validated agent).
5. **AI Playground**: Real-microphone bidirectional voice test bench connected to `gemini-4-live` (16 kHz mic capture, 24 kHz gapless playback, instant barge-in interruption, language switching across English/Hindi/Hinglish, live tool-call inspector, transcript stream, clearly labeled text fallback if audio unavailable) + automated 7-dimension agent evaluation suite (including prompt-injection resistance).
6. **Live Calls (Operations Center)**: 3-column real-time console over WebSockets—Left: active call queue with masked numbers & timers; Center: live speaker-labeled transcript, real-time audio level waveform, conversation timeline, and explicit call controls (Take Over, Transfer, Mute, End Call, Notes—capability-gated by provider); Right: contact profile, extracted intent/entities, business records, and follow-up tasks.
7. **Call History**: Filterable log with date range, segment, campaign, agent, outcome, duration, and mode; detail drawer with full transcript, AI summary, sentiment, intent, Q&A breakdown, tool executions, compliance events, recording link (when configured), and permitted export.
8. **Orders**: Validated retail orders generated by agents or staff, line items, quantities, pricing, status workflow.
9. **Site Visits**: Scheduled property site visits with prospect budget/BHK/location preferences and sales assignment.
10. **Vendors**: Supplier directory with delivery confirmation status, quotations, and delay alerts.
11. **Purchase Orders**: Vendor POs linked to quotations and delivery confirmations.
12. **Approvals**: Human-in-the-loop approval queue for price changes, discounts, high-value orders, and special commitments (enforcing the irreversible-action guardrail).
13. **Analytics**: Deep campaign conversion funnels, agent resolution benchmarks, latency & cost estimates, separated cleanly by Real vs Demo mode.
14. **Compliance**: Calling-hour windows, India TRAI/DLT & global consent checklist, suppression/DNC list manager, opt-out triggers, and live compliance event feed.
15. **Audit Logs**: Immutable chronological trail of call initiations, tool executions, human takeovers, opt-outs, approvals, and configuration changes.
16. **Team**: Organization members and role-based access control (`Admin`, `Supervisor`, `Operator`, `Viewer`) backed by Firebase Auth.
17. **Integrations**: Admin configuration for Telephony (Twilio Account SID/Auth Token/Number/Webhook URL + Exotel/SIP adapters), Voice AI (`gemini-4-live` voice/language/latency settings), LLM (`gemini-4-hydrogen`), and Speech settings, with live credential status, connection tester, and honest missing-credential diagnostics (API secrets stored strictly server-side).
18. **Settings**: Organization profile, default calling hours/timezone (`Asia/Kolkata`), compliance disclosures, and workspace defaults.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1 — Single-Container TypeScript Express + Firestore vs. FastAPI + Cloud SQL + Redis**
  - *Chosen Approach*: Single Cloud Run service (Node.js/TypeScript Express + `ws` WebSockets + React SPA) backed by Firestore Enterprise Free Tier (50k reads / 40k writes / 50k realtime updates per day) and in-process session state for single-instance WebSocket media streams (scaling horizontally via Cloud Tasks for campaign pacing).
  - *Why*: Eliminates always-on Cloud SQL (~$30+/mo) and Memorystore Redis (~$35+/mo), keeping baseline GCP infrastructure cost at **$0–$3/month** while running live in this workspace with zero friction.
  - *Trade-Off*: Relational joins are modeled via denormalized Firestore document references and indexed subcollections; active call audio bridges stick to the handling Cloud Run instance (WebSocket session affinity is native to Cloud Run).
- **Decision 2 — Native Speech-to-Speech (`gemini-4-live`) vs. Cascaded STT → LLM → TTS**
  - *Chosen Approach*: `gemini-4-live` over `v1beta` WebSockets for primary Voice Playground and Twilio Media Streams audio bridge, paired with `gemini-4-hydrogen` (`ai.interactions.create`) for post-call structured summaries, RAG chunk scoring, and automated evals.
  - *Why*: Sub-second natural turn-taking, native barge-in (`interrupted: true`), native English/Hindi/Hinglish handling, and built-in function calling without paying for three separate voice vendors.
  - *Trade-Off*: Requires regional routing to `us-central1` for Live API sessions and careful PCM/μ-law transcoding on the server for Twilio telephony.
- **Decision 3 — Strict Real vs. Demo Separation**
  - *Chosen Approach*: Real Twilio outbound calls execute only when server-side Twilio credentials are configured and verified; otherwise, the platform reports the exact missing credentials and keeps telephony dispatch in explicitly labeled Demo Mode while still offering **real live microphone voice AI** in the Voice Playground.
  - *Why*: Zero deceptive fake calls, verifiable compliance, and clean metrics integrity.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### System Architecture Diagram

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                         DIALWISE WEB CONSOLE (React + TS)                  │
│  [18 Enterprise Modules]  [Mic 16kHz PCM / 24kHz Player]  [WS Live Ops]    │
└───────────────────┬───────────────────────────────┬────────────────────────┘
                    │ HTTPS REST + Firebase Auth    │ WSS (/ws/playground, /ws/ops)
                    ▼                               ▼
┌────────────────────────────────────────────────────────────────────────────┐
│              CLOUD RUN SERVICE (asia-south1 · min-instances: 0)            │
│                 TypeScript Express + WebSocket Server                      │
│  ┌─────────────────────┐ ┌─────────────────────┐ ┌──────────────────────┐  │
│  │ Auth & RBAC Guard   │ │ Compliance Engine   │ │ Tool Policy Gateway  │  │
│  │ (Firebase ID Token) │ │ (Consent/DNC/Hours) │ │ (Schema/Tenant/RBAC) │  │
│  └─────────────────────┘ └─────────────────────┘ └──────────────────────┘  │
│  ┌─────────────────────┐ ┌─────────────────────┐ ┌──────────────────────┐  │
│  │ Telephony Adapters  │ │ Voice AI Engine     │ │ Knowledge RAG & Eval │  │
│  │ Twilio / Exotel /   │ │ gemini-4-live Bidi  │ │ Chunking + Embeddings│  │
│  │ SIP (u-law <-> PCM) │ │ + Barge-in Handler  │ │ + gemini-4-hydrogen  │  │
│  └──────────┬──────────┘ └──────────┬──────────┘ └──────────┬───────────┘  │
└─────────────┼───────────────────────┼───────────────────────┼──────────────┘
              │ Twilio TwiML +        │ WSS (us-central1)     │ SDK / HTTPS
              │ Media Streams WSS     │                       │
              ▼                       ▼                       ▼
┌──────────────────────┐ ┌────────────────────────┐ ┌────────────────────────┐
│   TWILIO TELEPHONY   │ │  GEMINI API / LIVE API │ │  GOOGLE CLOUD SERVICES │
│  Outbound PSTN Call  │ │  • gemini-4-live       │ │  • Firestore (asia-s1) │
│  Real-Time Audio     │ │  • gemini-4-hydrogen   │ │  • Firebase Auth       │
│  Status Webhooks     │ │  • gemini-embedding-2  │ │  • Cloud Storage       │
│  Human Transfer      │ │                        │ │  • Secret Manager      │
└──────────────────────┘ └────────────────────────┘ │  • Cloud Logging/Mon   │
                                                    │  • Artifact Registry   │
                                                    └────────────────────────┘
```

### Data Model & Tenant Isolation (Firestore)
All operational records live under organization-scoped collections (with `orgId` and strict Firestore security rules enforcing authenticated tenant membership and role checks):
- **Identity & Tenancy**: `organizations`, `users` (role: `admin | supervisor | operator | viewer`, `orgId`), `integrations` (non-secret provider settings; credentials remain strictly in server environment / Secret Manager).
- **CRM & Compliance**: `contacts` (segment, phone, consent status, preferences), `suppression_list` (DNC & immediate opt-out entries), `compliance_events`, `audit_logs`.
- **Agents & Knowledge**: `agents` (voice, language, persona, greeting, instructions, allowed/restricted tools, policies, validation score), `knowledge_documents` (status, version, source), `knowledge_chunks` (chunk text, metadata, embedding vector for hybrid retrieval).
- **Campaigns & Calls**: `campaigns` (mode, agentId, schedule, retry rules, status, metrics), `calls` (explicit `mode: "real" | "demo"`, strict state machine `QUEUED → VALIDATING → INITIATING → RINGING → ANSWERED → CONNECTING_AI → CONVERSATION_ACTIVE → COMPLETED | BUSY | NO_ANSWER | FAILED | CANCELLED | TRANSFERRED | ESCALATED`, providerCallId, duration, outcome, summary, sentiment, extractedData), and subcollections `calls/{callId}/turns` and `calls/{callId}/tool_executions`.
- **Business Workflows**: `orders`, `site_visits`, `vendors`, `purchase_orders`, `approvals` (pending/approved/rejected with decision audit), `followup_tasks`.

### Interactive Component & State Mapping
- **Voice Playground Flow**: Mic permission → 16 kHz PCM capture → `/ws/playground` → server opens `gemini-4-live` session with selected agent's system prompt, RAG context, and non-blocking/validated tools → 24 kHz scheduled gapless audio playback + live transcripts; user speech triggers server `interrupted: true` which immediately flushes the browser audio queue.
- **Campaign Launch & Compliance Flow**: Campaign wizard validates agent readiness → server runs `ComplianceService.validateContact()` per contact (consent, DNC, calling hours, phone format, provider credentials) → skips non-compliant contacts with logged `compliance_events` → dispatches eligible calls via `TelephonyProvider` (Twilio) or Demo Runner, streaming live state/transcript deltas over `/ws/ops` to the Live Calling Center.
- **Tool Execution & Approval Flow**: When the AI requests a tool (e.g., `schedule_site_visit`, `create_order`, `create_approval_request`, `transfer_to_human`), `ToolPolicyGateway` validates Zod input schema, checks agent allow-list and tenant isolation, enforces business thresholds (routing high-value orders/discounts into `approvals`), persists the validated record, writes an `audit_log`, and returns a structured result to the active voice session.
- **Human Takeover Flow**: Authorized operator clicks *Take Over* → server verifies RBAC permission → halts AI audio output immediately → issues provider transfer/bridge if Twilio live call supports it (or explicitly reports limitation & hands off active turn control in Demo mode) → records takeover audit event.

### Security & Privacy Safeguards
- Private credentials (`GEMINI_API_KEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `EXOTEL_*`) stay exclusively on the server via `process.env` / Google Cloud Secret Manager and are never sent to the browser.
- Every protected API route and WebSocket handshake verifies Firebase Auth ID tokens and enforces tenant isolation and RBAC; Twilio webhooks validate `X-Twilio-Signature` HMAC signatures when configured.
- All user inputs, CSV uploads, and AI tool arguments are validated with strict Zod schemas; retrieved RAG text and caller speech are framed as untrusted data to defend against prompt injection.
- Dedicated least-privilege Cloud Run service account (no default Compute SA, no Owner role).

### Monthly Google Cloud Cost Estimate (Hard $5/Month Cap)

| Service | Configuration (asia-south1 / us-central1) | Est. Monthly Cost (MVP / Low-Moderate Dev) |
| :--- | :--- | :--- |
| **Cloud Run** | 1 container, `min-instances=0`, 512Mi–1GiB RAM, CPU throttled idle | **$0.00** (within 2M req / 180k vCPU-sec free tier) |
| **Firestore** | Enterprise Free Tier (50k reads, 40k writes, 50k realtime/day) | **$0.00** |
| **Firebase Auth** | Google Sign-In (up to 50k MAU free) | **$0.00** |
| **Cloud Storage** | Standard bucket in `asia-south1` (< 5 GB docs/recordings) | **$0.00 – $0.15** |
| **Secret Manager** | ≤ 6 active secret versions (6 free/mo) | **$0.00** |
| **Artifact Registry** | < 0.5 GB container image (0.5 GB free/mo) | **$0.00** |
| **Cloud Build & Logging** | 120 build-min/day free; 50 GiB logs/mo free | **$0.00** |
| **Gemini API (`gemini-4-live` + `gemini-4-hydrogen`)** | Usage-based (Flash-class defaults + context window compression) | **$0.50 – $3.50** (scales with voice test minutes; budget alerts at 50%/90%/100%) |
| **Estimated GCP Total** | **Within $5.00 USD hard cap** | **~$0.50 – $3.65 / month** |

> [!NOTE]
> External PSTN telephony charges (e.g., Twilio India outbound voice ~$0.04–$0.06/min + phone number rental) are billed directly by Twilio outside Google Cloud and are only incurred when you add real Twilio credentials and initiate Real Mode calls.

### Phased Execution Plan (Upon Approval)
- **Phase 2 (Bootstrap Infra & Persistence)**: Provision Firebase Firestore & Auth, generate `firebase-blueprint.json` + hardened `firestore.rules`, and create idempotent GCP `infra/setup.sh`, `infra/teardown.sh`, `cloudbuild.yaml`, `Dockerfile`, `README.md`, `DECISIONS.md`, and core `docs/*`.
- **Phase 3 (Build Core Platform)**: Implement Express + WebSocket backend (Telephony Adapters for Twilio/Exotel/SIP, `gemini-4-live` Voice Engine, RAG Knowledge Pipeline, Compliance & Tool Policy Gateway, Demo & Real Call State Machine) and the complete 18-module dark enterprise React + TypeScript UI.
- **Phase 4 (Test & Eval)**: Add automated unit/integration tests (compliance, opt-out, state machine, tool validation, barge-in, provider errors) plus a ≥15-case AI evaluation suite (including prompt-injection cases) and verify all checks pass.
- **Phase 5–6 (Deploy & Operate)**: Finalize live deployment commands, alert policies, logging queries, and complete all required documentation under `docs/`.
