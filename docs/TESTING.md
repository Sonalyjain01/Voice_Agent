# Dialwise — Testing & Evaluation Guide

## Running Automated Tests
```bash
npm test
tsx --test firestore.rules.test.ts
```

## Covered Test Scenarios (`tests/dialwise.test.ts`)
- Pre-call compliance gate: consent missing, DNC suppression, outside calling hours, invalid phone, unvalidated agent, unconfigured real telephony provider, authorized call pass.
- Call state machine transitions & invalid transition rejection.
- Opt-out intent detection across English and Hinglish phrases.
- μ-law 8 kHz ↔ PCM16 16 kHz/24 kHz audio codec round-trip integrity.
- Server-side Tool Policy Gateway: Zod validation, restricted tool blocking, high-value order automatic routing to human approval, unknown-answer follow-up task generation.
- Knowledge chunking and grounded retrieval ranking.
- Twilio HMAC-SHA1 webhook signature verification.
- 15-case adversarial & functional agent evaluation dataset (pricing accuracy, unknown-answer refusal, prompt-injection defense, opt-out compliance, Hinglish handling, human escalation, tool parameter extraction).
- Firestore Eight-Pillar rules invariants (`firestore.rules.test.ts`).
