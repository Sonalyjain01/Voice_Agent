# Dialwise — Provider Configuration

All private credentials live exclusively in server-side environment variables (`process.env`) or Google Cloud Secret Manager—never in browser bundles or Firestore documents.

| Provider | Environment Variables | Live Capability |
| :--- | :--- | :--- |
| **Gemini Live & Flash** | `GEMINI_API_KEY` | Real-time Voice Playground (`gemini-4-live`), RAG & Post-call Summaries (`gemini-4-hydrogen`), Automated Evals |
| **Twilio** | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `APP_URL` | Real outbound PSTN calls, Media Streams audio bridge, live transfer & hangup |
| **Exotel (India)** | `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_SID`, `EXOTEL_CALLER_ID` | India PSTN outbound calling adapter |
| **SIP Trunk** | `SIP_TRUNK_HOST`, `SIP_TRUNK_USERNAME`, `SIP_TRUNK_PASSWORD` | SIP gateway adapter |

Use the **Integrations** page (`GET /api/integrations/status` and `POST /api/integrations/test`) to inspect live credential status and test real connectivity without exposing secret values.
