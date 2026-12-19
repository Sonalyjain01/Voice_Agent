# Dialwise — Real-Time Voice AI Pipeline

## End-to-End Bidirectional Flow
1. **Browser Playground (`/ws/playground`)**: Captures 16 kHz mono PCM16 audio via Web Audio API → streams Base64 PCM chunks over WebSocket → Express server forwards to `liveAi.live.connect({ model: "gemini-4-live" })` → streams 24 kHz PCM16 responses back to client for gapless scheduled playback via `AudioBufferSourceNode`.
2. **Twilio Media Streams (`/ws/twilio-stream`)**: Twilio opens bidirectional WebSocket delivering 8 kHz G.711 μ-law frames → server decodes μ-law to linear PCM16 and upsamples 8 kHz → 16 kHz for `gemini-4-live` → server downsamples 24 kHz PCM16 model audio to 8 kHz μ-law and streams `media` frames back to Twilio.
3. **Barge-In & Interruption**: When `serverContent.interrupted === true` arrives from Gemini Live, the server immediately emits `{ type: "interrupted" }` to the browser (flushing queued `AudioBufferSourceNode` instances) and sends `{ event: "clear", streamSid }` to Twilio to halt PSTN playback instantaneously.
4. **Live Tool Execution**: `toolCall.functionCalls` events pass through `ToolPolicyGateway` (Zod schema validation, agent allow-list, approval threshold check, tenant isolation) before returning structured `sendToolResponse` results to the active voice session.
5. **Multilingual Support**: Supports `en-IN`, `hi-IN`, `hinglish`, and `en-US` via explicit system instructions and Gemini Live native audio conditioning.
