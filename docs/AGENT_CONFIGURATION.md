# Dialwise — AI Agent Configuration & Studio Guide

Each Voice Agent in AI Agent Studio is configured across 7 tabs:
1. **Overview**: Agent name, template (`property_lead`, `retail_order`, `vendor_followup`, `customer_feedback`, `custom`), business name, segment, objective.
2. **Voice**: Preset Gemini Live voice (`Zephyr`, `Kore`, `Puck`, `Charon`, `Fenrir`, `Aoede`), language (`en-IN`, `hi-IN`, `hinglish`, `en-US`), personality, speaking speed.
3. **Instructions**: Transparent AI greeting (must disclose AI identity), dynamic conversation instructions, qualification goals, closing behavior.
4. **Knowledge**: Upload FAQ, catalog, pricing, policy, or property documents; automatically chunked and indexed for grounded retrieval.
5. **Tools**: Granular allow-list, restricted tools, and tools requiring human approval (e.g. high-value orders, discounts, price increases).
6. **Policies**: Unknown-answer fallback statement, max call duration, silence timeout, prohibited claims, immediate opt-out enforcement.
7. **Testing**: Launch live microphone test in AI Playground and run the 7-dimension + prompt-injection evaluation suite. Campaigns require a validated agent (`validated: true`).
