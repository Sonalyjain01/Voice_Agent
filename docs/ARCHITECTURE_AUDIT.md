# Dialwise — Workspace & Architecture Audit

## 1. Initial Repository State
When the transformation brief was received, the workspace consisted of a fresh React 19 + Vite 8 + Tailwind CSS v4 + TypeScript + Express starter template (`src/App.tsx` was empty, with no prior Dialwise backend, database, telephony layer, or simulation engine) plus 243 official Google Agent Skills installed in `.agents/skills/`.

## 2. Existing Capabilities Preserved
- Modern Vite + React 19 + TypeScript build pipeline on port 3000.
- Server-side `@google/genai` SDK capability (`MAJOR_CAPABILITY_SERVER_SIDE_GEMINI_API`).
- Installed Google Cloud Agent Skills catalog (`skills-lock.json` and `.agents/skills/`).

## 3. Target Architecture Built
- **Persistence & Auth**: Firebase Firestore Enterprise Free Tier (`asia-south1`) + Firebase Auth (Google Sign-In) with Eight-Pillar `firestore.rules` across 16 collections.
- **Real-Time Voice Engine**: Server-side `gemini-4-live` WebSocket session manager (`/ws/playground`, `/ws/twilio-stream`) supporting 16 kHz PCM mic capture, 24 kHz gapless audio playback, native barge-in (`interrupted: true`), live transcripts, and server-validated tool calls.
- **Telephony Abstraction**: `TelephonyProvider` interface with `TwilioProvider` (Media Streams + μ-law/PCM transcoding + webhook verification), `ExotelProvider` (India PSTN), and `SipProvider` adapters, plus explicit Demo Mode when provider credentials are absent.
- **18-Module Dark Enterprise SaaS Console**: Complete operational workspace covering Dashboard, Contacts, Campaigns, AI Agents, AI Playground, Live Calls, Call History, Orders, Site Visits, Vendors, Purchase Orders, Approvals, Analytics, Compliance, Audit Logs, Team, Integrations, and Settings.
