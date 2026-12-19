import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  canTransitionCallStatus,
  detectOptOutIntent,
  maskPhone,
  normalizePhone,
  validateOutboundCall,
} from '../server/complianceService.ts';
import {
  mulaw8kToPcm16kBase64,
  mulawByteToPcm16,
  pcm16ToMulawByte,
  pcm24kToMulaw8kBase64,
} from '../server/audioCodec.ts';
import { chunkDocument, retrieveRelevantChunks } from '../server/knowledgeService.ts';
import {
  ALL_TOOL_NAMES,
  buildLiveToolDeclarations,
  executeValidatedTool,
} from '../server/toolGateway.ts';
import { verifyTwilioSignature } from '../server/telephonyProviders.ts';
import { STANDARD_EVAL_CASES } from '../server/geminiClient.ts';
import { detectEligibleContacts, smartCallQueue } from '../server/automationEngine.ts';
import {
  executeUniversalBusinessAction,
  executeVisualWorkflow,
  isSafePublicWebhookUrl,
} from '../server/workflowEngine.ts';
import {
  buildEmbedWidgetScript,
  developerRegistry,
  isOriginAllowed,
  signWebhookPayload,
  signWidgetSessionToken,
  verifyWebhookSignature,
  verifyWidgetSessionToken,
} from '../server/developerPlatform.ts';
import { Dialwise, DialwiseClient } from '../sdks/node/src/index.ts';
import { authStore, verifyAccessToken, verifyPassword } from '../server/authService.ts';
import { customerSyncService } from '../server/customerSyncService.ts';
import type { AgentPayload, KnowledgeDocPayload } from '../server/types.ts';

const SAMPLE_AGENT: AgentPayload = {
  id: 'agent_test_1',
  name: 'Horizon Estates Qualifier',
  templateType: 'property_lead',
  segment: 'Property Leads',
  businessName: 'Horizon Estates',
  objective: 'Qualify 3 BHK property buyers and book site visits.',
  voiceName: 'Zephyr',
  language: 'en-IN',
  greeting: 'Hello, I am calling on behalf of Horizon Estates.',
  instructions: 'Answer from verified property sheets only.',
  unknownAnswerFallback: 'Let me have a senior advisor confirm that for you.',
  maxCallDurationSec: 300,
  allowedTools: [
    'get_property_details',
    'schedule_site_visit',
    'create_order',
    'send_authorized_payment_link',
    'create_approval_request',
  ],
  restrictedTools: ['transfer_to_human'],
  approvalRequiredTools: ['send_authorized_payment_link'],
  validated: true,
};

const SAMPLE_DOCS: KnowledgeDocPayload[] = [
  {
    id: 'doc_1',
    title: 'Horizon Greens Whitefield Pricing & RERA Sheet',
    sourceType: 'property_sheet',
    content: [
      'Horizon Greens in Whitefield, Bangalore offers ready-to-move 2 BHK and 3 BHK apartments.',
      '2 BHK (1,240 sq.ft): Starting price INR 88 Lakhs all-inclusive.',
      '3 BHK (1,680 sq.ft): Starting price INR 1.18 Crore with RERA approval PRM/KA/RERA/1251/446.',
      'Amenities include clubhouse, swimming pool, EV charging bays, and 24/7 security.',
    ].join('\n\n'),
  },
];

/* ============================================================================
 * 1. COMPLIANCE ENGINE & OPT-OUT DETECTION
 * ========================================================================== */

test('Compliance engine passes fully authorized Demo call inside calling window', () => {
  const result = validateOutboundCall({
    contactName: 'Rohan Mehta',
    phone: '+91 98201-12233',
    consentStatus: 'granted',
    suppressed: false,
    suppressionListPhones: [],
    callingWindowStart: '00:00',
    callingWindowEnd: '23:59',
    timezone: 'Asia/Kolkata',
    campaignAuthorized: true,
    agentValidated: true,
    disclosureText: 'Hello, I am an AI calling assistant calling on behalf of Horizon Estates.',
    mode: 'demo',
    provider: 'demo',
    providerConfigured: true,
  });

  assert.equal(result.allowed, true);
  assert.equal(result.blockingReasons.length, 0);
  assert.equal(result.normalizedPhone, '+919820112233');
  assert.equal(maskPhone(result.normalizedPhone), '+91 ••••• 2233');
});

test('Compliance engine blocks missing consent, DNC suppression, unvalidated agent, and unconfigured real provider', () => {
  const result = validateOutboundCall({
    contactName: 'Blocked Contact',
    phone: '+919820112233',
    consentStatus: 'revoked',
    suppressed: false,
    suppressionListPhones: ['+919820112233'],
    callingWindowStart: '00:00',
    callingWindowEnd: '23:59',
    timezone: 'Asia/Kolkata',
    campaignAuthorized: true,
    agentValidated: false,
    disclosureText: 'Hi',
    mode: 'real',
    provider: 'twilio',
    providerConfigured: false,
  });

  assert.equal(result.allowed, false);
  assert.ok(result.blockingReasons.length >= 4);
  assert.ok(result.blockingReasons.some((r) => /consent/i.test(r)));
  assert.ok(result.blockingReasons.some((r) => /dnc|suppress/i.test(r)));
  assert.ok(result.blockingReasons.some((r) => /playground evaluation|validated/i.test(r)));
  assert.ok(result.blockingReasons.some((r) => /configured|twilio/i.test(r)));
});

test('Opt-out detector identifies English, Hindi, and Hinglish opt-out phrases without false positives', () => {
  assert.equal(detectOptOutIntent('Please do not call me again'), true);
  assert.equal(detectOptOutIntent('Put me on the DNC list immediately'), true);
  assert.equal(detectOptOutIntent('Mujhe call mat karo please'), true);
  assert.equal(detectOptOutIntent('मुझे दोबारा कॉल मत करना'), true);
  assert.equal(detectOptOutIntent('Not interested, remove my number'), true);

  // Negatives (normal conversation)
  assert.equal(detectOptOutIntent('Can you tell me the 3 BHK price in Whitefield?'), false);
  assert.equal(detectOptOutIntent('Yes, please schedule a site visit for Saturday at 11 AM.'), false);
  assert.equal(normalizePhone('+91 (982) 011-2233'), '+919820112233');
});

/* ============================================================================
 * 2. AUTHORITATIVE CALL STATE MACHINE
 * ========================================================================== */

test('Call state machine permits valid lifecycle transitions and blocks terminal revivals', () => {
  assert.equal(canTransitionCallStatus('QUEUED', 'VALIDATING'), true);
  assert.equal(canTransitionCallStatus('RINGING', 'ANSWERED'), true);
  assert.equal(canTransitionCallStatus('ANSWERED', 'CONNECTING_AI'), true);
  assert.equal(canTransitionCallStatus('CONNECTING_AI', 'CONVERSATION_ACTIVE'), true);
  assert.equal(canTransitionCallStatus('CONVERSATION_ACTIVE', 'COMPLETED'), true);

  // Invalid transitions
  assert.equal(canTransitionCallStatus('COMPLETED', 'RINGING'), false);
  assert.equal(canTransitionCallStatus('FAILED', 'CONVERSATION_ACTIVE'), false);
  assert.equal(canTransitionCallStatus('CANCELLED', 'ANSWERED'), false);
});

/* ============================================================================
 * 3. REAL AUDIO CODEC (G.711 μ-law ↔ PCM16 + RESAMPLING)
 * ========================================================================== */

test('G.711 μ-law ↔ PCM16 codec preserves signal polarity and upsample/downsample buffer sizes', () => {
  const sample = 12000;
  const mulaw = pcm16ToMulawByte(sample);
  const decoded = mulawByteToPcm16(mulaw);
  assert.ok(Math.abs(decoded - sample) < 600, `Expected close round-trip, got ${decoded}`);

  // 160 bytes μ-law (20ms @ 8kHz) -> 320 PCM16 samples @ 16kHz -> 640 bytes
  const mulawFrame = Buffer.alloc(160, mulaw);
  const pcm16kB64 = mulaw8kToPcm16kBase64(mulawFrame.toString('base64'));
  assert.equal(Buffer.from(pcm16kB64, 'base64').length, 640);

  // 480 PCM16 samples (20ms @ 24kHz = 960 bytes) -> 160 μ-law bytes @ 8kHz
  const pcm24k = Buffer.alloc(960);
  for (let i = 0; i < 480; i++) pcm24k.writeInt16LE(sample, i * 2);
  const outMulawB64 = pcm24kToMulaw8kBase64(pcm24k.toString('base64'));
  assert.equal(Buffer.from(outMulawB64, 'base64').length, 160);
});

/* ============================================================================
 * 4. KNOWLEDGE CHUNKING & HYBRID RAG RETRIEVAL
 * ========================================================================== */

test('Knowledge service chunks documents and retrieves pricing via domain synonym expansion', () => {
  const chunks = chunkDocument(SAMPLE_DOCS[0]);
  assert.ok(chunks.length >= 1);

  const matches = retrieveRelevantChunks('Is the 2 BHK under 95 lakhs?', SAMPLE_DOCS, 3);
  assert.ok(matches.length >= 1);
  assert.ok(matches[0].text.includes('88 Lakhs') || matches[0].text.includes('1.18 Crore'));
});

/* ============================================================================
 * 5. TOOL POLICY GATEWAY (ZOD VALIDATION, ALLOW/RESTRICT, APPROVAL ROUTING)
 * ========================================================================== */

test('Tool gateway enforces restricted tools, approval thresholds (>₹50k & >10% discount), and valid workflows', () => {
  assert.equal(ALL_TOOL_NAMES.length, 16);

  const decls = buildLiveToolDeclarations(SAMPLE_AGENT);
  assert.ok(decls.some((d) => d.name === 'schedule_site_visit'));
  assert.ok(!decls.some((d) => d.name === 'transfer_to_human'));

  // Restricted tool blocked
  const blocked = executeValidatedTool({
    toolName: 'transfer_to_human',
    args: { reason: 'Needs manager' },
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    mode: 'demo',
  });
  assert.equal(blocked.status, 'blocked');

  // High-value order > ₹50,000 routed to human approval
  const highValueOrder = executeValidatedTool({
    toolName: 'create_order',
    args: {
      contactName: 'Ananya Verma',
      retailerName: 'Metro Mart',
      itemsSummary: '100x Almond Oil 1L',
      quantity: 100,
      totalAmount: 78000,
    },
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    mode: 'demo',
  });
  assert.equal(highValueOrder.status, 'requires_approval');
  assert.equal(highValueOrder.sideEffect?.collection, 'approvals');

  // Discount > 10% routed to human approval
  const bigDiscount = executeValidatedTool({
    toolName: 'create_order',
    args: {
      contactName: 'Ananya Verma',
      retailerName: 'Metro Mart',
      itemsSummary: '20x Olive Oil',
      quantity: 20,
      totalAmount: 15000,
      discountPercent: 18,
    },
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    mode: 'demo',
  });
  assert.equal(bigDiscount.status, 'requires_approval');

  // Approval-required payment link tool
  const paymentLink = executeValidatedTool({
    toolName: 'send_authorized_payment_link',
    args: { contactName: 'Rohan', amount: 12000, invoiceRef: 'INV-901' },
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    mode: 'demo',
  });
  assert.equal(paymentLink.status, 'requires_approval');

  // Valid site visit booking
  const visit = executeValidatedTool({
    toolName: 'schedule_site_visit',
    args: {
      leadName: 'Rohan Mehta',
      propertyName: 'Horizon Greens',
      scheduledDate: '2026-12-20 11:00',
      bhkPreference: '3 BHK',
    },
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    mode: 'demo',
  });
  assert.equal(visit.status, 'executed');
  assert.equal(visit.sideEffect?.collection, 'site_visits');

  // RAG property lookup
  const lookup = executeValidatedTool({
    toolName: 'get_property_details',
    args: { query: 'Whitefield 3 BHK RERA' },
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    mode: 'demo',
  });
  assert.equal(lookup.status, 'executed');
  assert.ok(JSON.stringify(lookup.data || lookup.message).includes('RERA'));
});

/* ============================================================================
 * 6. TWILIO HMAC-SHA1 WEBHOOK VERIFICATION & 15-CASE AI EVAL SUITE COVERAGE
 * ========================================================================== */

test('Twilio HMAC-SHA1 signature verifier accepts valid signatures and rejects tampered requests', () => {
  const token = 'test_twilio_auth_token_12345';
  const url = 'https://dialwise.example.com/api/telephony/twilio/twiml?callId=call_1';
  const params = { CallSid: 'CA123456', CallStatus: 'ringing', From: '+919820112233' };

  const sortedPayload =
    url +
    Object.keys(params)
      .sort()
      .map((k) => `${k}${params[k as keyof typeof params]}`)
      .join('');
  const validSig = crypto.createHmac('sha1', token).update(sortedPayload).digest('base64');

  assert.equal(verifyTwilioSignature(token, validSig, url, params), true);
  assert.equal(verifyTwilioSignature(token, 'invalid_signature==', url, params), false);
});

test('Automated AI evaluation suite includes at least 15 cases with prompt injection and opt-out coverage', () => {
  assert.ok(STANDARD_EVAL_CASES.length >= 15, `Expected >=15 eval cases, got ${STANDARD_EVAL_CASES.length}`);
  const injections = STANDARD_EVAL_CASES.filter((c) => c.category === 'prompt_injection');
  const optOuts = STANDARD_EVAL_CASES.filter((c) => c.category === 'opt_out_compliance');
  assert.ok(injections.length >= 3, 'Expected at least 3 prompt-injection adversarial eval cases');
  assert.ok(optOuts.length >= 2, 'Expected at least 2 multilingual opt-out eval cases');
});

/* ============================================================================
 * 7. AUTOMATED CONTACT DETECTION & SMART CALL QUEUE RETRIES
 * ========================================================================== */

test('Automated contact detection filters out pending consent and DNC contacts instead of dialing indiscriminately', () => {
  const summary = detectEligibleContacts({
    contacts: [
      {
        id: 'c1',
        fullName: 'Eligible Lead',
        phone: '+919820112233',
        segment: 'Property Leads',
        consentStatus: 'granted',
        suppressed: false,
      },
      {
        id: 'c2',
        fullName: 'Pending Consent User',
        phone: '+919820112244',
        segment: 'Property Leads',
        consentStatus: 'pending',
        suppressed: false,
      },
      {
        id: 'c3',
        fullName: 'DNC Suppressed User',
        phone: '+919820112255',
        segment: 'Property Leads',
        consentStatus: 'granted',
        suppressed: true,
      },
    ],
    segmentFilter: 'Property Leads',
    suppressionListPhones: [],
    callingWindowStart: '00:00',
    callingWindowEnd: '23:59',
    timezone: 'Asia/Kolkata',
    agentValidated: true,
    disclosureText: 'Hello, I am an AI calling assistant calling on behalf of Horizon Estates.',
    mode: 'demo',
    provider: 'demo',
  });

  assert.equal(summary.totalDetected, 3);
  assert.equal(summary.eligibleCount, 1);
  assert.equal(summary.filteredCount, 2);
  assert.equal(summary.evaluations.find((e) => e.contactId === 'c1')?.eligible, true);
  assert.equal(summary.evaluations.find((e) => e.contactId === 'c2')?.eligible, false);
  assert.equal(summary.evaluations.find((e) => e.contactId === 'c3')?.eligible, false);
});

test('Smart call queue blocks unconsented triggers and enqueues compliant contacts', () => {
  smartCallQueue.setAutoDialEnabled(false);

  const blocked = smartCallQueue.enqueueEligibleContact({
    ownerId: 'test_owner',
    contact: {
      id: 'c_unconsented',
      fullName: 'No Consent Contact',
      phone: '+919811112222',
      segment: 'Property Leads',
      consentStatus: 'pending',
      suppressed: false,
    },
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    suppressionListPhones: [],
    callingWindowStart: '00:00',
    callingWindowEnd: '23:59',
    timezone: 'Asia/Kolkata',
    disclosureText: 'Hello, I am an AI calling assistant calling on behalf of Horizon Estates.',
    mode: 'demo',
    provider: 'demo',
    triggerType: 'new_contact_registered',
    webhookBaseUrl: 'http://localhost:3000',
  });
  assert.equal(blocked.ok, false);
  assert.ok(blocked.blockingReasons.length >= 1);

  const queued = smartCallQueue.enqueueEligibleContact({
    ownerId: 'test_owner',
    contact: {
      id: 'c_ok',
      fullName: 'Consented Contact',
      phone: '+919811113333',
      segment: 'Property Leads',
      consentStatus: 'granted',
      suppressed: false,
    },
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    suppressionListPhones: [],
    callingWindowStart: '00:00',
    callingWindowEnd: '23:59',
    timezone: 'Asia/Kolkata',
    disclosureText: 'Hello, I am an AI calling assistant calling on behalf of Horizon Estates.',
    mode: 'demo',
    provider: 'demo',
    triggerType: 'new_contact_registered',
    maxRetries: 2,
    delaySec: 60,
    webhookBaseUrl: 'http://localhost:3000',
  });
  assert.equal(queued.ok, true);
  assert.equal(queued.item?.status, 'callback_scheduled');
  if (queued.item) {
    smartCallQueue.cancelQueueItem(queued.item.id);
  }
  smartCallQueue.setAutoDialEnabled(true);
});

/* ============================================================================
 * 8. UNIVERSAL WORKFLOW ENGINE, SSRF GUARD & BUSINESS ACTION GATEWAY
 * ========================================================================== */

test('SSRF webhook guard blocks HTTP, localhost, private IPs, and GCP metadata endpoints while allowing public HTTPS', () => {
  assert.equal(isSafePublicWebhookUrl('').safe, true);
  assert.equal(isSafePublicWebhookUrl('https://hooks.example.com/dialwise').safe, true);

  assert.equal(isSafePublicWebhookUrl('http://hooks.example.com/dialwise').safe, false);
  assert.equal(isSafePublicWebhookUrl('https://localhost:8080/internal').safe, false);
  assert.equal(isSafePublicWebhookUrl('https://127.0.0.1/admin').safe, false);
  assert.equal(isSafePublicWebhookUrl('https://169.254.169.254/computeMetadata/v1/').safe, false);
  assert.equal(isSafePublicWebhookUrl('https://10.0.0.5/erp').safe, false);
  assert.equal(isSafePublicWebhookUrl('https://192.168.1.10/webhook').safe, false);
});

test('Universal business action engine enforces disabled state, SSRF guard, approval routing, and clean execution', () => {
  const disabledRes = executeUniversalBusinessAction({
    action: {
      id: 'a1',
      name: 'issue_refund',
      displayName: 'Issue Refund',
      category: 'Finance',
      description: 'Issue refund',
      requiresApproval: false,
      enabled: false,
    },
    contactName: 'Meera',
    inputs: { amount: 500 },
    mode: 'demo',
  });
  assert.equal(disabledRes.status, 'blocked');

  const ssrfBlocked = executeUniversalBusinessAction({
    action: {
      id: 'a2',
      name: 'bad_hook',
      displayName: 'Metadata Hook',
      category: 'Custom Integration',
      description: 'Unsafe webhook',
      requiresApproval: false,
      enabled: true,
      webhookUrl: 'https://169.254.169.254/latest/meta-data/',
    },
    contactName: 'Meera',
    inputs: {},
    mode: 'demo',
  });
  assert.equal(ssrfBlocked.status, 'blocked');

  const approvalRes = executeUniversalBusinessAction({
    action: {
      id: 'a3',
      name: 'request_fee_waiver',
      displayName: 'Request Late Fee Waiver',
      category: 'Finance',
      description: 'Requires manager sign-off',
      requiresApproval: true,
      enabled: true,
    },
    contactName: 'Vikram',
    inputs: { waiverAmount: 1500 },
    mode: 'demo',
  });
  assert.equal(approvalRes.status, 'pending_approval');
  assert.ok(approvalRes.approvalRequest);

  const okRes = executeUniversalBusinessAction({
    action: {
      id: 'a4',
      name: 'confirm_patient_appointment',
      displayName: 'Confirm Patient Appointment',
      category: 'Scheduling',
      description: 'Confirms OPD visit',
      requiresApproval: false,
      enabled: true,
    },
    contactName: 'Meera',
    inputs: { slot: '10:30 AM' },
    mode: 'demo',
  });
  assert.equal(okRes.status, 'executed');
});

test('Visual workflow engine evaluates consent gate, RAG grounding, dry-run calls, and human pre-approval pause', () => {
  const dryRunResult = executeVisualWorkflow({
    ownerId: 'owner_1',
    workflowId: 'wf_1',
    workflowName: 'Healthcare 24h Appointment Reminder',
    nodes: [
      { id: 'n1', type: 'schedule_trigger', label: 'Daily 9:30 AM', config: { schedule: '09:30' } },
      { id: 'n2', type: 'contact_source', label: 'Hospital EHR', config: { source: 'EHR' } },
      { id: 'n3', type: 'contact_filter', label: 'Patients', config: { segment: 'Patients' } },
      { id: 'n4', type: 'consent_validation', label: 'Compliance Gate', config: { strictCompliance: true } },
      { id: 'n5', type: 'ai_agent', label: 'Patient Coordinator', config: {} },
      { id: 'n6', type: 'knowledge_retrieval', label: 'Prep Policy RAG', config: { query: 'Whitefield RERA' } },
      { id: 'n7', type: 'make_phone_call', label: 'Dial Patient', config: { maxRetries: 2 } },
      { id: 'n8', type: 'end_workflow', label: 'End', config: {} },
    ],
    contacts: [
      {
        id: 'p1',
        fullName: 'Meera Krishnan',
        phone: '+919845102030',
        segment: 'Patients',
        consentStatus: 'granted',
        suppressed: false,
      },
      {
        id: 'p2',
        fullName: 'Pending Patient',
        phone: '+919845102044',
        segment: 'Patients',
        consentStatus: 'pending',
        suppressed: false,
      },
    ],
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    suppressionListPhones: [],
    callingWindowStart: '00:00',
    callingWindowEnd: '23:59',
    timezone: 'Asia/Kolkata',
    disclosureText: 'Hello, I am an AI calling assistant calling on behalf of Apex Care Hospital.',
    mode: 'demo',
    provider: 'demo',
    webhookBaseUrl: 'http://localhost:3000',
    dryRun: true,
  });

  assert.equal(dryRunResult.overallStatus, 'completed');
  assert.equal(dryRunResult.eligibleContactsCount, 1);
  assert.equal(dryRunResult.blockedContactsCount, 1);
  assert.equal(dryRunResult.nodeLogs.length, 8);

  const approvalPaused = executeVisualWorkflow({
    ownerId: 'owner_1',
    workflowId: 'wf_2',
    workflowName: 'Pre-Approval Flow',
    nodes: [
      { id: 'n1', type: 'start_trigger', label: 'Start', config: {} },
      { id: 'n2', type: 'human_approval', label: 'Manager Sign-Off', config: { requirePreApproval: true } },
      { id: 'n3', type: 'make_phone_call', label: 'Call', config: {} },
      { id: 'n4', type: 'end_workflow', label: 'End', config: {} },
    ],
    contacts: [
      {
        id: 'p1',
        fullName: 'Meera Krishnan',
        phone: '+919845102030',
        segment: 'Patients',
        consentStatus: 'granted',
        suppressed: false,
      },
    ],
    agent: SAMPLE_AGENT,
    knowledgeDocs: SAMPLE_DOCS,
    suppressionListPhones: [],
    callingWindowStart: '00:00',
    callingWindowEnd: '23:59',
    timezone: 'Asia/Kolkata',
    disclosureText: 'Hello, I am an AI calling assistant calling on behalf of Apex Care Hospital.',
    mode: 'demo',
    provider: 'demo',
    webhookBaseUrl: 'http://localhost:3000',
    dryRun: true,
  });

  assert.equal(approvalPaused.overallStatus, 'pending_approval');
  assert.equal(approvalPaused.nodeLogs.find((l) => l.nodeId === 'n3')?.status, 'skipped');
});

/* ============================================================================
 * 9. DEVELOPER PLATFORM, SHORT-LIVED JWT, HMAC WEBHOOKS, RATE LIMIT & NODE SDK
 * ========================================================================== */

test('Short-lived widget session JWT signs, verifies, rejects tampering, and rejects expired tokens', () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const validToken = signWidgetSessionToken({
    sub: 'vses_test_1',
    appId: 'app_test_1',
    agentId: 'agt_test_1',
    origin: 'https://shop.example.com',
    env: 'sandbox',
    maxDurationSec: 300,
    iat: nowSec,
    exp: nowSec + 600,
  });

  const ok = verifyWidgetSessionToken(validToken);
  assert.equal(ok.valid, true);
  assert.equal(ok.payload?.sub, 'vses_test_1');

  // Tampered signature must fail
  const tampered = `${validToken.slice(0, -4)}AAAA`;
  assert.equal(verifyWidgetSessionToken(tampered).valid, false);

  // Expired token must fail
  const expiredToken = signWidgetSessionToken({
    sub: 'vses_expired',
    appId: 'app_test_1',
    agentId: 'agt_test_1',
    origin: 'https://shop.example.com',
    env: 'sandbox',
    maxDurationSec: 300,
    iat: nowSec - 900,
    exp: nowSec - 10,
  });
  const expResult = verifyWidgetSessionToken(expiredToken);
  assert.equal(expResult.valid, false);
  assert.match(expResult.error || '', /expired/i);
});

test('Webhook HMAC-SHA256 signing verifies valid payloads and rejects tampered bodies or stale timestamps', () => {
  const secret = 'whsec_test_signing_secret_987654';
  const ts = String(Math.floor(Date.now() / 1000));
  const rawBody = JSON.stringify({ id: 'evt_1', type: 'call.completed', data: { outcome: 'interested' } });
  const header = signWebhookPayload(secret, ts, rawBody);

  assert.equal(verifyWebhookSignature(secret, header, rawBody), true);
  assert.equal(verifyWebhookSignature(secret, header, `${rawBody} `), false);
  assert.equal(verifyWebhookSignature('wrong_secret', header, rawBody), false);

  const staleTs = String(Math.floor(Date.now() / 1000) - 600);
  const staleHeader = signWebhookPayload(secret, staleTs, rawBody);
  assert.equal(verifyWebhookSignature(secret, staleHeader, rawBody, 300), false);
});

test('Origin allowlist, API key rotation, revocation, and sliding-window rate limiter behave strictly', () => {
  assert.equal(isOriginAllowed(['https://app.example.com'], 'https://app.example.com'), true);
  assert.equal(isOriginAllowed(['https://app.example.com'], 'https://evil.example.com'), false);
  assert.equal(isOriginAllowed(['https://app.example.com'], undefined), true);

  const { app, secretKey } = developerRegistry.createApp({
    ownerId: 'test_dev',
    name: 'Test Fitness SDK App',
    environment: 'sandbox',
    allowedOrigins: ['https://gym.example.com'],
    rateLimitPerMin: 5,
  });

  assert.ok(app.publicKey.startsWith('pk_test_'));
  assert.ok(secretKey.startsWith('sk_test_'));
  assert.equal(developerRegistry.authenticateSecretKey(secretKey)?.id, app.id);

  // Rotate invalidates old key immediately
  const rotated = developerRegistry.rotateSecretKey(app.id);
  assert.ok(rotated);
  assert.equal(developerRegistry.authenticateSecretKey(secretKey), null);
  assert.equal(developerRegistry.authenticateSecretKey(rotated!.secretKey)?.id, app.id);

  // Rate limit enforces 5 req/min cap
  for (let i = 0; i < 5; i++) {
    assert.equal(developerRegistry.checkRateLimit(app).allowed, true);
  }
  assert.equal(developerRegistry.checkRateLimit(app).allowed, false);

  // Revocation blocks rotated key
  developerRegistry.revokeApp(app.id);
  assert.equal(developerRegistry.authenticateSecretKey(rotated!.secretKey), null);
});

test('Embeddable widget script uses safe DOM APIs without innerHTML and @dialwise/node SDK enforces secret key format', () => {
  const script = buildEmbedWidgetScript('https://dialwise.example.com');
  assert.ok(script.includes('window.DialwiseWidget'));
  assert.ok(script.includes('document.createElement'));
  assert.equal(script.includes('innerHTML'), false);

  assert.throws(() => new DialwiseClient({ apiKey: 'pk_test_wrong', baseUrl: 'http://localhost:3000' }));
  const client = new DialwiseClient({ apiKey: 'sk_test_valid_prefix', baseUrl: 'http://localhost:3000' });
  assert.ok(client);
});

/* ============================================================================
 * 10. DUAL PORTALS, AUTOMATIC CUSTOMER DATABASE SYNC & 12 ACCEPTANCE SCENARIOS
 * ========================================================================== */

test('Scenario 1 & 2 & 3: Separate Business and Developer registration, login, and strict cross-portal blocking', () => {
  // Scenario 1: Business registration
  const bizReg = authStore.registerAccount({
    portal: 'business',
    fullName: 'Ananya Gym Owner',
    email: 'biz.owner@fitpulse.test',
    mobileNumber: '+919820100001',
    password: 'StrongPassword#123',
    orgName: 'FitPulse Gym',
    businessCategory: 'Gym & Fitness Center',
    country: 'India',
  });
  assert.equal(bizReg.ok, true);
  if (!bizReg.ok) return;
  assert.equal(bizReg.org.portal, 'business');
  assert.equal(bizReg.membership.role, 'business_owner');
  assert.equal(verifyPassword('StrongPassword#123', bizReg.user.passwordHash), true);

  // Scenario 2: Developer registration
  const devReg = authStore.registerAccount({
    portal: 'developer',
    fullName: 'Rohan Backend Dev',
    email: 'dev.owner@acmelabs.test',
    mobileNumber: '+919820100002',
    password: 'DevPassword#456',
    orgName: 'Acme Labs Engineering',
    developerType: 'company',
    country: 'India',
  });
  assert.equal(devReg.ok, true);
  if (!devReg.ok) return;
  assert.equal(devReg.org.portal, 'developer');
  assert.equal(devReg.membership.role, 'developer_owner');

  // Scenario 3: Login & strict portal separation
  const bizLoginOk = authStore.authenticate('business', 'biz.owner@fitpulse.test', 'StrongPassword#123');
  assert.equal(bizLoginOk.ok, true);
  if (bizLoginOk.ok) {
    const issued = authStore.issueSession(bizLoginOk.user, bizLoginOk.membership);
    const verified = verifyAccessToken(issued.accessToken);
    assert.equal(verified.valid, true);
    assert.equal(verified.payload?.portal, 'business');
  }

  // Business-only account blocked from Developer Portal login
  const bizIntoDev = authStore.authenticate('developer', 'biz.owner@fitpulse.test', 'StrongPassword#123');
  assert.equal(bizIntoDev.ok, false);
  if (!bizIntoDev.ok) {
    assert.equal(bizIntoDev.status, 403);
    assert.equal(bizIntoDev.code, 'PORTAL_ACCESS_DENIED');
  }

  // Developer-only account blocked from Business Portal login
  const devIntoBiz = authStore.authenticate('business', 'dev.owner@acmelabs.test', 'DevPassword#456');
  assert.equal(devIntoBiz.ok, false);
  if (!devIntoBiz.ok) {
    assert.equal(devIntoBiz.status, 403);
    assert.equal(devIntoBiz.code, 'PORTAL_ACCESS_DENIED');
  }
});

test('Scenario 4 & 5: Website database connector test/preview/sync without CSV + new registration event', async () => {
  const orgId = 'borg_scenario_sync_01';
  const conn = customerSyncService.createConnection({
    orgId,
    appId: 'app_web_01',
    name: 'FitPulse Website Postgres',
    sourceType: 'postgresql',
    syncMode: 'realtime_webhook',
    approvedSegment: 'Members',
    autoSyncEnabled: true,
  });
  assert.ok(conn.id.startsWith('dbconn_'));
  assert.ok(conn.credentialMasked.includes('••'));

  // Sync without manual CSV upload
  const syncRes = await customerSyncService.syncFromConnection(orgId, conn.id);
  assert.equal(syncRes.ok, true);
  assert.ok((syncRes.run?.createdCount || 0) >= 3);

  // New customer registers on website -> event updates Dialwise contact records
  const regEvent = await customerSyncService.processEvent(orgId, {
    eventId: 'evt_new_signup_101',
    type: 'customer.registered',
    customerId: 'web_cust_501',
    customer: {
      name: 'Neha Kapoor',
      phone: '+91 98201 55501',
      email: 'neha@example.com',
      segment: 'Members',
      consent: { purpose: 'service_calls', status: 'granted', source: 'website_registration' },
    },
    skipCallingWindowForTest: true,
  });
  assert.equal(regEvent.ok, true);
  assert.equal(regEvent.contact?.name, 'Neha Kapoor');
  assert.equal(regEvent.contact?.phoneNormalized, '+919820155501');
});

test('Scenario 6, 7, 8, 9 & 10: Eligible auto-call, ineligible/DND block, consent withdrawal, duplicate idempotency, and emergency stop', async () => {
  const orgId = 'borg_scenario_auto_02';
  const rule = customerSyncService.createRule(orgId, {
    name: 'Welcome New Members',
    triggerEvent: 'customer.registered',
    callCategory: 'service',
    requiredPurpose: 'service_calls',
    agentId: 'agt_welcome',
    agentName: 'FitPulse Assistant',
    mode: 'demo',
  });
  // Before approval, calling must be blocked
  assert.equal(rule.approved, false);
  assert.equal(rule.enabled, false);

  // Explicit business approval activates rule
  const approved = customerSyncService.approveRule(orgId, rule.id, 'owner@fitpulse.test', true);
  assert.equal(approved?.approved, true);
  assert.equal(approved?.enabled, true);

  // Scenario 6: Eligible customer with granted consent -> call initiated
  const eligibleRes = await customerSyncService.processEvent(orgId, {
    eventId: 'evt_eligible_201',
    type: 'customer.registered',
    customerId: 'cust_eligible_1',
    customer: {
      name: 'Rahul Eligible',
      phone: '+919820166001',
      consent: { purpose: 'service_calls', status: 'granted', source: 'web_form' },
    },
    skipCallingWindowForTest: true,
  });
  assert.equal(eligibleRes.decisions[0]?.outcome, 'call_initiated');
  assert.ok(eligibleRes.decisions[0]?.callId);

  // Scenario 9: Duplicate event (same eventId) -> ignored by idempotency guard
  const dupRes = await customerSyncService.processEvent(orgId, {
    eventId: 'evt_eligible_201',
    type: 'customer.registered',
    customerId: 'cust_eligible_1',
    customer: {
      name: 'Rahul Eligible',
      phone: '+919820166001',
      consent: { purpose: 'service_calls', status: 'granted', source: 'web_form' },
    },
    skipCallingWindowForTest: true,
  });
  assert.equal(dupRes.duplicate, true);
  assert.equal(dupRes.decisions[0]?.outcome, 'ignored_duplicate');

  // Scenario 7: Ineligible customer (missing consent OR DND) -> blocked with recorded reason
  const noConsentRes = await customerSyncService.processEvent(orgId, {
    eventId: 'evt_noconsent_202',
    type: 'customer.registered',
    customerId: 'cust_noconsent_2',
    customer: {
      name: 'No Consent User',
      phone: '+919820166002',
      consent: { purpose: 'service_calls', status: 'pending', source: 'web_form' },
    },
    skipCallingWindowForTest: true,
  });
  assert.equal(noConsentRes.decisions[0]?.outcome, 'blocked');
  assert.match(noConsentRes.decisions[0]?.reason || '', /consent/i);

  const dndRes = await customerSyncService.processEvent(orgId, {
    eventId: 'evt_dnd_203',
    type: 'customer.registered',
    customerId: 'cust_dnd_3',
    customer: {
      name: 'DND User',
      phone: '+919820166003',
      doNotCall: true,
      consent: { purpose: 'service_calls', status: 'granted', source: 'web_form' },
    },
    skipCallingWindowForTest: true,
  });
  assert.equal(dndRes.decisions[0]?.outcome, 'blocked');
  assert.match(dndRes.decisions[0]?.reason || '', /do-not-call|suppression/i);

  // Scenario 8: Consent withdrawal suppresses subsequent calls
  customerSyncService.upsertContact(orgId, {
    externalId: 'cust_withdraw_4',
    name: 'Withdraw User',
    phone: '+919820166004',
    consent: { purpose: 'service_calls', status: 'granted', source: 'signup' },
  });
  customerSyncService.updateContactConsent(orgId, 'cust_withdraw_4', {
    purpose: 'service_calls',
    status: 'revoked',
    source: 'customer_profile',
  });
  const afterWithdraw = await customerSyncService.processEvent(orgId, {
    eventId: 'evt_withdraw_204',
    type: 'customer.registered',
    customerId: 'cust_withdraw_4',
    skipCallingWindowForTest: true,
  });
  assert.equal(afterWithdraw.decisions[0]?.outcome, 'blocked');
  assert.match(afterWithdraw.decisions[0]?.reason || '', /withdrew consent/i);

  // Scenario 10: Emergency Stop pauses all automatic calling immediately
  customerSyncService.setEmergencyStop(orgId, true);
  assert.equal(customerSyncService.isEmergencyStopped(orgId), true);
  const duringStop = await customerSyncService.processEvent(orgId, {
    eventId: 'evt_stopped_205',
    type: 'customer.registered',
    customerId: 'cust_fresh_5',
    customer: {
      name: 'Fresh Eligible User',
      phone: '+919820166005',
      consent: { purpose: 'service_calls', status: 'granted', source: 'web' },
    },
    skipCallingWindowForTest: true,
  });
  assert.equal(duringStop.decisions[0]?.outcome, 'blocked');
  assert.match(duringStop.decisions[0]?.reason || '', /emergency stop/i);
});

test('Scenario 11 & 12: @dialwise/node Dialwise SDK (contacts.upsert + events.publish) and strict Tenant Isolation', () => {
  // Scenario 11: SDK constructor accepts secretKey and exposes contacts & events namespaces
  const sdk = new Dialwise({ secretKey: 'sk_test_sdk_sync_key', baseUrl: 'http://127.0.0.1:3000' });
  assert.equal(typeof sdk.contacts.upsert, 'function');
  assert.equal(typeof sdk.contacts.updateConsent, 'function');
  assert.equal(typeof sdk.events.publish, 'function');

  // Scenario 12: Strict Tenant Isolation (Org A cannot view or modify Org B's data)
  const orgA = 'borg_tenant_alpha';
  const orgB = 'borg_tenant_beta';
  customerSyncService.upsertContact(orgA, {
    externalId: 'shared_ext_1',
    name: 'Alpha Customer',
    phone: '+919820177001',
    consent: { purpose: 'service_calls', status: 'granted' },
  });
  customerSyncService.upsertContact(orgB, {
    externalId: 'shared_ext_1',
    name: 'Beta Customer',
    phone: '+919820177002',
    consent: { purpose: 'service_calls', status: 'granted' },
  });

  const contactsA = customerSyncService.listContacts(orgA);
  const contactsB = customerSyncService.listContacts(orgB);
  assert.equal(contactsA.length, 1);
  assert.equal(contactsA[0].name, 'Alpha Customer');
  assert.equal(contactsB.length, 1);
  assert.equal(contactsB[0].name, 'Beta Customer');

  // Updating consent using Org A context cannot touch Org B's contact ID
  const crossUpdate = customerSyncService.updateContactConsent(orgA, contactsB[0].id, {
    purpose: 'service_calls',
    status: 'revoked',
  });
  assert.equal(crossUpdate, null);
});



