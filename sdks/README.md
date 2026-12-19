# Dialwise SDK Monorepo (`v0.1.0` — Local Unpublished Packages)

> **Publication Notice:** All packages in `/sdks/` are complete, versioned local libraries ready for registry name checks and release approval. None have been published to npm, PyPI, pub.dev, Maven Central, or SwiftPM yet.

## Packages

| Package | Target | Auth Model | Status |
| --- | --- | --- | --- |
| `@dialwise/web` | Browsers, Vanilla JS, Vue, Angular | Short-lived backend-minted session token | Local (`v0.1.0`) |
| `@dialwise/react` | React 18+, Next.js | Short-lived backend-minted session token | Local (`v0.1.0`) |
| `@dialwise/node` | Node.js 20+, TypeScript backends | Server-side `sk_test_` / `sk_live_` key | Local (`v0.1.0`) |
| `dialwise` | Python 3.10+ backends | Server-side `sk_test_` / `sk_live_` key | Local (`v0.1.0`) |
| `@dialwise/react-native` | React Native mobile apps | Short-lived backend-minted session token | Local (`v0.1.0`) |
| `dialwise_flutter` | Flutter mobile apps | Short-lived backend-minted session token | Local (`v0.1.0`) |
| `ai.dialwise.sdk` | Android Kotlin | Short-lived backend-minted session token | Local (`v0.1.0`) |
| `DialwiseVoiceClient` | iOS Swift | Short-lived backend-minted session token | Local (`v0.1.0`) |

## Security Rules
- **Never** embed `sk_live_...`, `sk_test_...`, Twilio/Exotel credentials, or `GEMINI_API_KEY` in frontend or mobile builds.
- Always mint short-lived session tokens on your backend via `POST /api/v1/voice/sessions`.
- Verify incoming webhook events with `X-Dialwise-Signature` (HMAC-SHA256 + timestamp replay window).
