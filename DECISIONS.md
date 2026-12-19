# Dialwise — Architecture & Engineering Decisions (`DECISIONS.md`)

## 1. TypeScript Express + Firestore Free Tier vs. FastAPI + Cloud SQL + Redis
- **Decision**: Single-container TypeScript Express + WebSocket server backed by Firestore Enterprise Free Tier and Firebase Authentication.
- **Rationale**: Enforces the hard **$5/month GCP cap**. Always-on Cloud SQL (~$30+/mo) and Memorystore Redis (~$35+/mo) would exceed the budget immediately, whereas Cloud Run (`min-instances=0`) + Firestore free tier keeps idle GCP cost at $0/month and works natively in the live preview runtime.
- **Trade-Off**: Relational workflows (Orders, Site Visits, Purchase Orders, Approvals) are modeled via indexed Firestore collections with explicit `ownerId` / `callId` links and strict `firestore.rules`.

## 2. Region Split (`asia-south1` App/Data + `us-central1` Gemini Live API)
- **Decision**: Host Cloud Run, Firestore, Cloud Storage, and Artifact Registry in Mumbai (`asia-south1`) while connecting Gemini Live API sessions to `us-central1`.
- **Rationale**: Keeps Indian customer PII, compliance logs, and web latency close to Indian users while honoring Gemini Live API regional availability (Live API does not support `global`).

## 3. Native Speech-to-Speech (`gemini-4-live`) + Flash (`gemini-4-hydrogen`)
- **Decision**: Use `gemini-4-live` for low-latency bidirectional audio + barge-in, `gemini-4-hydrogen` via `ai.interactions.create()` (`store: false`) for post-call structured summaries, RAG scoring, and automated rubric evals, and `gemini-embedding-2` for semantic document retrieval.
- **Rationale**: Eliminates multi-vendor cascaded latency and per-minute STT/TTS stack charges while preserving native Hindi/English/Hinglish code-switching and built-in interruption signals.

## 4. Strict Real vs. Demo Separation & Honest Credential Reporting
- **Decision**: Real PSTN calls execute exclusively when server-side telephony credentials (`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`) are configured and pass live validation. Every call record carries an immutable `mode` field (`real` | `demo`).
- **Rationale**: Prevents deceptive mock connections and protects analytics integrity.

## 5. Server-Validated Tool Policy Gateway & Human Approval Queue
- **Decision**: All AI tool calls are validated on the server with Zod schemas, agent allow-lists, tenant ownership checks, and business thresholds (orders above ₹50,000, discounts, or price increases automatically route to the `approvals` collection).
- **Rationale**: Prevents LLM hallucination or prompt injection from causing unauthorized business commitments or direct database corruption.
