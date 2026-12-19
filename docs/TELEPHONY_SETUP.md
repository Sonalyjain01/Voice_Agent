# Dialwise — Telephony Setup Guide

## Twilio Media Streams (Primary Real Calling Mode)
1. Provision a Twilio Voice-capable phone number.
2. Configure server secrets (never expose to client):
   - `TWILIO_ACCOUNT_SID`
   - `TWILIO_AUTH_TOKEN`
   - `TWILIO_PHONE_NUMBER`
   - `APP_URL` (public HTTPS URL of your Cloud Run service)
3. Outbound initiation calls `POST /api/telephony/call`, which validates compliance and requests Twilio REST `/Calls.json` pointing `Url` to `${APP_URL}/api/telephony/twilio/twiml` and `StatusCallback` to `${APP_URL}/api/telephony/twilio/status`.
4. TwiML responds with `<Connect><Stream url="wss://${host}/ws/twilio-stream" /></Connect>` to start full-duplex audio streaming.
5. Webhook authenticity is verified using `X-Twilio-Signature` HMAC-SHA1 validation when `TWILIO_AUTH_TOKEN` is set.

## Exotel (India PSTN) & SIP Adapters
- **Exotel**: Configure `EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_SID`, `EXOTEL_CALLER_ID`, and TRAI DLT Entity ID in Settings.
- **SIP Trunking**: Configure `SIP_TRUNK_HOST`, `SIP_TRUNK_USERNAME`, `SIP_TRUNK_PASSWORD` for compatible SIP-to-WebSocket gateways.
- If telephony credentials are absent, Dialwise keeps telephony in explicitly labeled **Demo Mode** and reports exact missing variables in the Integrations view.
