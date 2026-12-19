# Dialwise — Backend API & WebSocket Reference

## REST Endpoints
- `GET /api/health` — Service health, runtime region, and WebSocket availability.
- `GET /api/integrations/status` — Non-secret server credential readiness for Gemini, Twilio, Exotel, and SIP.
- `POST /api/integrations/test` — Live connectivity verification for Gemini or configured telephony provider.
- `POST /api/compliance/validate` — Pre-call compliance gate (consent, DNC, calling window, phone, agent readiness, provider credentials).
- `POST /api/knowledge/chunk` — Chunks and indexes knowledge document text and runs hybrid RAG retrieval (`POST /api/knowledge/retrieve`).
- `POST /api/tools/execute` — Server-side Tool Policy Gateway validating Zod schemas, agent tool allow-lists, and approval thresholds.
- `POST /api/calls/summarize` — Generates structured post-call intelligence (summary, outcome, sentiment, intent, extracted details, follow-ups) using `gemini-4-hydrogen`.
- `POST /api/playground/evaluate` — Runs the 7-dimension + 15-case AI evaluation suite (including prompt-injection attempts) via `gemini-4-hydrogen`.
- `POST /api/playground/text-turn` — Clearly labeled text fallback turn when audio/mic is unavailable, grounded in agent knowledge and validated tools.
- `POST /api/telephony/call` — Initiates an outbound call through the active `TelephonyProvider` (Twilio/Exotel/SIP) after compliance validation.
- `POST /api/telephony/twilio/twiml` — Returns Twilio TwiML `<Connect><Stream>` XML with HMAC verification.
- `POST /api/telephony/twilio/status` — Receives Twilio call lifecycle webhooks and updates live call state.
- `POST /api/telephony/takeover` — Executes permission-checked human takeover or explicitly reports provider capability limits.
- `POST /api/telephony/hangup` — Terminates an active live call cleanly.

## WebSockets
- `WSS /ws/playground` — Full-duplex 16 kHz input / 24 kHz output PCM audio + barge-in + live transcripts + tool calls via `gemini-4-live`.
- `WSS /ws/twilio-stream` — Bidirectional Twilio Media Streams μ-law 8 kHz ↔ Gemini Live PCM bridge.
- `WSS /ws/ops` — Real-time Live Calling Center event stream (active call queue, state transitions, live transcripts, takeover events).
