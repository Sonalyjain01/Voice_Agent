# Dialwise — Campaigns & Call Lifecycle

## Campaign Workflow
1. Select campaign type, segment/contacts, and a **validated** AI Agent.
2. Choose explicit execution mode (`demo` or `real` — `real` is gated on verified telephony provider credentials).
3. Configure calling hours, retry policy (0–5), daily limit, and campaign objective.
4. Review pre-launch compliance summary (consent-granted vs suppressed/pending contacts).
5. Launch, monitor live in **Live Calls**, pause/resume mid-flight, and inspect conversion outcomes.

## Authoritative Call State Machine
`QUEUED → VALIDATING → INITIATING → RINGING → ANSWERED → CONNECTING_AI → CONVERSATION_ACTIVE → COMPLETED`

Terminal & Branch States: `BUSY`, `NO_ANSWER`, `FAILED`, `CANCELLED`, `TRANSFERRED`, `ESCALATED`.
All Real Mode and Demo Mode metrics are isolated by the immutable `mode` field.
