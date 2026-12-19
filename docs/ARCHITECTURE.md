# Dialwise — System Architecture

## Topology (Hard $5/Month GCP Budget)
- **Compute**: Single Cloud Run service in `asia-south1` (`min-instances=0`, `max-instances=3`, `512Mi`, `--session-affinity`) running TypeScript Express + `ws` WebSockets + static React SPA.
- **Voice AI**: `gemini-4-live` (via `liveAi` `v1beta` WebSocket bridge, regional endpoint `us-central1`) for full-duplex speech-to-speech, paired with `gemini-4-hydrogen` (`ai.interactions.create`, `store: false`) for post-call summaries, RAG scoring, and evaluations.
- **Telephony**: Provider-agnostic `TelephonyProvider` adapters (`TwilioProvider`, `ExotelProvider`, `SipProvider`) with real-time μ-law 8 kHz ↔ PCM 16/24 kHz codec translation.
- **Data & Auth**: Firebase Firestore (`asia-south1`, Enterprise Free Tier) with strict tenant/owner rules (`firestore.rules`) and Firebase Authentication.
- **Security**: Dedicated least-privilege `dialwise-runtime` service account, Secret Manager for credentials, Zod input validation, Twilio HMAC signature verification, and server-side Tool Policy Gateway.
