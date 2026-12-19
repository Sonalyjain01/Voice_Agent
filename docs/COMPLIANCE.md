# Dialwise — Compliance & Calling Safety

## Mandatory Pre-Call Checks (`ComplianceService.validateOutboundCall`)
Every outbound call must pass ALL 8 checks before initiation:
1. Valid E.164/numeric phone format.
2. Contact consent status is `granted` (blocks `pending` and `revoked`).
3. Contact is not flagged `suppressed` and phone is absent from `suppression_list` (DNC).
4. Current time in organization timezone (`Asia/Kolkata` default) falls inside allowed calling hours (e.g., `09:00–21:00` per India TRAI rules).
5. Campaign is authorized and active (not paused/completed) and within daily call cap.
6. Assigned AI agent is validated (`validated === true`).
7. Organization AI disclosure text is configured (no human impersonation).
8. For `mode === "real"`, the selected telephony provider has valid server credentials.

## In-Call Safety & Regulatory Notes (India TRAI / Global TCPA)
- **Transparent AI Disclosure**: Greeting always identifies the caller as an AI assistant representing the business.
- **Immediate Opt-Out**: Phrases like "stop calling", "do not call", "remove my number", or "mat call karo" trigger immediate call termination, suppression list insertion, and an immutable `compliance_events` entry.
- **Telecom Registration**: For production Indian commercial calls, register Principal Entity ID and Header/Template IDs on a TRAI DLT portal and record your DLT Entity ID in Settings.
