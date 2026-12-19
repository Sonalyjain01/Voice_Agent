# Dialwise — Autonomous AI Phone Calling Platform

Dialwise is a compliance-first autonomous AI voice calling platform built with TypeScript, Express, WebSockets, React, Firebase Firestore/Auth, Twilio Media Streams, and Gemini Live API (`gemini-4-live`) + Gemini Flash (`gemini-4-hydrogen`).

## Installed Agent Skills
All 243 official Google Agent Skills and 20 plugins from `Sonalyjain01/skills` are installed in `.agents/skills/` and locked in `skills-lock.json`.

## Architecture Highlights
- **Real-Time Voice Engine (`gemini-4-live`)**: Full-duplex 16 kHz PCM microphone input and 24 kHz gapless audio output over WebSockets (`/ws/playground`) with instant barge-in interruption, live input/output transcription, and server-validated tool calling.
- **Telephony Provider Abstraction**: Provider-independent interfaces (`TwilioProvider`, `ExotelProvider`, `SipProvider`) with real Twilio Media Streams μ-law 8 kHz ↔ PCM 16/24 kHz audio transcoding and HMAC webhook verification (`/api/telephony/twilio/*`).
- **Strict Real vs. Demo Mode**: Every call carries an explicit `mode: "real" | "demo"` flag. Real outbound PSTN calls only execute when verified server-side credentials exist; otherwise, Dialwise clearly reports missing credentials and keeps telephony in Demo Mode.
- **Compliance-First Guardrails**: Mandatory pre-call validation (consent, DNC suppression, calling-hour window, valid E.164 phone, provider readiness), immediate caller opt-out handling, transparent AI introduction, and human approval queues for high-value orders/discounts/commitments.
- **Sub-$5/Month Google Cloud Topology**: Cloud Run (`asia-south1`, `min-instances=0`), Firestore Enterprise Free Tier, Firebase Auth, Cloud Storage, Secret Manager, and Gemini Live API (`us-central1`).

## Local Setup & Run
1. Copy `.env.example` to `.env` and configure `GEMINI_API_KEY` (and optional `TWILIO_*` / `EXOTEL_*` variables for Real Calling Mode).
2. Install dependencies: `npm install`
3. Start full-stack dev server on port 3000: `npm run dev`
4. Run automated unit, compliance, tool-policy, and AI evaluation tests: `npm test`

## Google Cloud Deployment
```bash
bash infra/setup.sh
gcloud builds submit --config cloudbuild.yaml .
```
To tear down cloud resources:
```bash
bash infra/teardown.sh
```

## Documentation
See `DECISIONS.md` and `docs/` (`ARCHITECTURE_AUDIT.md`, `ARCHITECTURE.md`, `VOICE_AI_PIPELINE.md`, `TELEPHONY_SETUP.md`, `PROVIDER_CONFIGURATION.md`, `AGENT_CONFIGURATION.md`, `CAMPAIGNS.md`, `COMPLIANCE.md`, `DEPLOYMENT.md`, `API_DOCUMENTATION.md`, `TESTING.md`).
