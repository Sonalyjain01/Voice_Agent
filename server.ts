import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import {
  getProviderDiagnostics,
  telephonyRegistry,
  verifyTwilioSignature,
} from './server/telephonyProviders.ts';
import {
  detectOptOutIntent,
  maskPhone,
  validateOutboundCall,
} from './server/complianceService.ts';
import { chunkDocument, retrieveRelevantChunks } from './server/knowledgeService.ts';
import { executeValidatedTool } from './server/toolGateway.ts';
import {
  evaluateAgentSuite,
  getAiClient,
  hasGeminiApiKey,
  runPlaygroundTextTurn,
  summarizeCallTranscript,
} from './server/geminiClient.ts';
import { voiceSessionManager } from './server/voiceSessionManager.ts';
import { detectEligibleContacts, smartCallQueue } from './server/automationEngine.ts';
import {
  executeUniversalBusinessAction,
  executeVisualWorkflow,
  type UniversalBusinessActionDef,
  type WorkflowNode,
} from './server/workflowEngine.ts';
import { generateAiCampaignPlan } from './server/campaignAssistant.ts';
import { registerDeveloperPlatformRoutes } from './server/developerPlatform.ts';
import { registerAuthRoutes } from './server/authService.ts';
import { registerCustomerSyncRoutes } from './server/customerSyncService.ts';
import type {
  AgentPayload,
  AutomationTriggerType,
  KnowledgeDocPayload,
  LiveCallState,
  RegisteredContactInput,
  TelephonyProviderId,
} from './server/types.ts';

voiceSessionManager.setTerminalCallListener((call) => smartCallQueue.handleCallTerminalState(call));
voiceSessionManager.setQueueSnapshotProvider(() => smartCallQueue.getSnapshot());

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  // Health & runtime diagnostics
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'dialwise',
      region: process.env.GCP_REGION || 'asia-south1',
      geminiLiveRegion: process.env.GEMINI_LIVE_REGION || 'us-central1',
      geminiConfigured: hasGeminiApiKey(),
      timestamp: new Date().toISOString(),
    });
  });

  // Installed Google Agent Skills metadata from workspace skills-lock.json
  app.get('/api/skills-status', (_req, res) => {
    try {
      const lockPath = path.resolve(process.cwd(), 'skills-lock.json');
      if (!fs.existsSync(lockPath)) {
        res.json({ installed: false, totalSkills: 0, totalPlugins: 0 });
        return;
      }
      const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
      res.json({
        installed: true,
        repository: lock.repository,
        commitShort: lock.commitShort,
        totalSkills: lock.totalSkills,
        totalPlugins: lock.totalPlugins,
        installPath: lock.installPath,
      });
    } catch {
      res.json({ installed: false, totalSkills: 0, totalPlugins: 0 });
    }
  });

  // Provider configuration diagnostics (strictly non-secret)
  app.get('/api/integrations/status', (_req, res) => {
    res.json(getProviderDiagnostics());
  });

  // Live provider connection test
  app.post('/api/integrations/test', async (req, res) => {
    const schema = z.object({
      provider: z.enum(['gemini', 'twilio', 'exotel', 'sip']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid provider name.' });
      return;
    }

    const { provider } = parsed.data;
    if (provider === 'gemini') {
      const start = Date.now();
      if (!hasGeminiApiKey()) {
        res.json({
          ok: false,
          message: 'GEMINI_API_KEY is not set on the server.',
          latencyMs: Date.now() - start,
        });
        return;
      }
      try {
        const ai = getAiClient();
        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: 'Respond with exactly: OK',
          store: false,
          generation_config: { thinking_level: 'low' },
        });
        res.json({
          ok: true,
          message: `Gemini API connected (${interaction.output_text?.trim() || 'OK'})`,
          latencyMs: Date.now() - start,
        });
      } catch (err) {
        res.json({
          ok: false,
          message: err instanceof Error ? err.message : 'Gemini connectivity check failed.',
          latencyMs: Date.now() - start,
        });
      }
      return;
    }

    const adapter = telephonyRegistry[provider];
    const result = await adapter.testConnection();
    res.json(result);
  });

  // Pre-call compliance gate
  app.post('/api/compliance/validate', (req, res) => {
    const schema = z.object({
      contactName: z.string().min(1),
      phone: z.string().min(1),
      consentStatus: z.enum(['granted', 'pending', 'revoked']),
      suppressed: z.boolean(),
      suppressionListPhones: z.array(z.string()).default([]),
      callingWindowStart: z.string().default('09:00'),
      callingWindowEnd: z.string().default('21:00'),
      timezone: z.string().default('Asia/Kolkata'),
      campaignAuthorized: z.boolean().default(true),
      dailyCount: z.number().optional(),
      dailyLimit: z.number().optional(),
      agentValidated: z.boolean(),
      disclosureText: z.string(),
      mode: z.enum(['real', 'demo']),
      provider: z.enum(['twilio', 'exotel', 'sip', 'gemini_playground', 'demo']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid compliance check payload', details: parsed.error.issues });
      return;
    }

    const providerConfigured =
      parsed.data.provider === 'twilio'
        ? telephonyRegistry.twilio.isConfigured()
        : parsed.data.provider === 'exotel'
          ? telephonyRegistry.exotel.isConfigured()
          : parsed.data.provider === 'sip'
            ? telephonyRegistry.sip.isConfigured()
            : true;

    const result = validateOutboundCall({
      ...parsed.data,
      providerConfigured,
    });
    res.json(result);
  });

  // Knowledge chunking & retrieval
  app.post('/api/knowledge/chunk', (req, res) => {
    const schema = z.object({
      id: z.string().min(1),
      title: z.string().min(1),
      sourceType: z.string().min(1),
      content: z.string().min(1).max(60000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid document payload' });
      return;
    }
    const chunks = chunkDocument(parsed.data);
    res.json({ chunkCount: chunks.length, chunks });
  });

  app.post('/api/knowledge/retrieve', (req, res) => {
    const schema = z.object({
      query: z.string().min(1),
      docs: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          sourceType: z.string(),
          content: z.string(),
        })
      ),
      topK: z.number().int().min(1).max(10).default(4),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid retrieval payload' });
      return;
    }
    const matches = retrieveRelevantChunks(parsed.data.query, parsed.data.docs, parsed.data.topK);
    res.json({ matches });
  });

  // Server-side Tool Policy Gateway
  app.post('/api/tools/execute', (req, res) => {
    const schema = z.object({
      toolName: z.string().min(1),
      args: z.record(z.string(), z.unknown()),
      agent: z.any(),
      knowledgeDocs: z.array(z.any()).default([]),
      mode: z.enum(['real', 'demo']).default('demo'),
      callId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid tool execution request' });
      return;
    }
    const result = executeValidatedTool({
      toolName: parsed.data.toolName,
      args: parsed.data.args,
      agent: parsed.data.agent as AgentPayload,
      knowledgeDocs: parsed.data.knowledgeDocs as KnowledgeDocPayload[],
      mode: parsed.data.mode,
      callId: parsed.data.callId,
    });
    res.json(result);
  });

  // Universal Cross-Industry Business Action Execution (Policy + SSRF + Approval Gate)
  app.post('/api/tools/execute-universal', (req, res) => {
    const schema = z.object({
      action: z.object({
        id: z.string(),
        name: z.string().min(2).max(80),
        displayName: z.string().min(2).max(120),
        category: z.enum([
          'Customer Management',
          'Scheduling',
          'Sales & Marketing',
          'Finance',
          'Support',
          'HR',
          'Operations',
          'Custom Integration',
        ]),
        description: z.string().min(3).max(500),
        requiresApproval: z.boolean(),
        enabled: z.boolean(),
        webhookUrl: z.string().optional(),
        inputFields: z.array(z.string()).optional(),
      }),
      contactName: z.string().min(1).max(120),
      inputs: z.record(z.string(), z.unknown()).default({}),
      mode: z.enum(['real', 'demo']).default('demo'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid universal action payload', details: parsed.error.issues });
      return;
    }

    const result = executeUniversalBusinessAction({
      action: parsed.data.action as UniversalBusinessActionDef,
      contactName: parsed.data.contactName,
      inputs: parsed.data.inputs,
      mode: parsed.data.mode,
    });
    res.json(result);
  });

  // Visual No-Code Workflow Runner
  app.post('/api/workflows/execute', (req, res) => {
    const schema = z.object({
      ownerId: z.string().min(1),
      workflowId: z.string().min(1),
      workflowName: z.string().min(1),
      nodes: z.array(
        z.object({
          id: z.string(),
          type: z.string(),
          label: z.string(),
          config: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}),
        })
      ),
      contacts: z.array(
        z.object({
          id: z.string(),
          fullName: z.string(),
          phone: z.string(),
          segment: z.string(),
          consentStatus: z.enum(['granted', 'pending', 'revoked']),
          suppressed: z.boolean(),
        })
      ),
      agent: z.any().nullable(),
      knowledgeDocs: z.array(z.any()).default([]),
      suppressionListPhones: z.array(z.string()).default([]),
      callingWindowStart: z.string().default('09:00'),
      callingWindowEnd: z.string().default('21:00'),
      timezone: z.string().default('Asia/Kolkata'),
      disclosureText: z.string().default('Hello, I am an AI calling assistant calling on behalf of our organization.'),
      mode: z.enum(['real', 'demo']).default('demo'),
      provider: z.enum(['twilio', 'exotel', 'sip', 'demo']).default('demo'),
      dryRun: z.boolean().default(false),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid workflow execution payload', details: parsed.error.issues });
      return;
    }

    const d = parsed.data;
    const webhookBaseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const report = executeVisualWorkflow({
      ownerId: d.ownerId,
      workflowId: d.workflowId,
      workflowName: d.workflowName,
      nodes: d.nodes as WorkflowNode[],
      contacts: d.contacts as RegisteredContactInput[],
      agent: d.agent as AgentPayload | null,
      knowledgeDocs: d.knowledgeDocs as KnowledgeDocPayload[],
      suppressionListPhones: d.suppressionListPhones,
      callingWindowStart: d.callingWindowStart,
      callingWindowEnd: d.callingWindowEnd,
      timezone: d.timezone,
      disclosureText: d.disclosureText,
      mode: d.mode,
      provider: d.provider,
      webhookBaseUrl,
      dryRun: d.dryRun,
    });
    res.json({ report, automation: smartCallQueue.getSnapshot() });
  });

  // Playground text fallback turn (explicitly labeled simulation/text fallback)
  app.post('/api/playground/text-turn', async (req, res) => {
    try {
      const { agent, knowledgeDocs = [], history = [], userMessage, contactName } = req.body as {
        agent: AgentPayload;
        knowledgeDocs: KnowledgeDocPayload[];
        history: { role: 'user' | 'assistant'; text: string }[];
        userMessage: string;
        contactName?: string;
      };
      if (!agent || !userMessage?.trim()) {
        res.status(400).json({ error: 'agent and userMessage are required.' });
        return;
      }
      const turn = await runPlaygroundTextTurn({
        agent,
        knowledgeDocs,
        history,
        userMessage,
        contactName,
      });

      let toolOutcome = null;
      if (turn.suggestedToolCall) {
        toolOutcome = {
          toolName: turn.suggestedToolCall.toolName,
          args: turn.suggestedToolCall.args,
          ...executeValidatedTool({
            toolName: turn.suggestedToolCall.toolName,
            args: turn.suggestedToolCall.args,
            agent,
            knowledgeDocs,
            mode: 'demo',
          }),
        };
      }

      res.json({ ...turn, toolOutcome });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Text turn failed.',
      });
    }
  });

  // Automated 15-case Agent Evaluation Suite
  app.post('/api/playground/evaluate', async (req, res) => {
    try {
      const { agent, knowledgeDocs = [] } = req.body as {
        agent: AgentPayload;
        knowledgeDocs: KnowledgeDocPayload[];
      };
      if (!agent) {
        res.status(400).json({ error: 'agent payload is required.' });
        return;
      }
      const report = await evaluateAgentSuite({ agent, knowledgeDocs });
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Agent evaluation failed.',
      });
    }
  });

  // Post-call AI Intelligence Summary
  app.post('/api/calls/summarize', async (req, res) => {
    try {
      const { agent, contactName, transcript } = req.body;
      if (!agent || !Array.isArray(transcript)) {
        res.status(400).json({ error: 'agent and transcript array required.' });
        return;
      }
      const summary = await summarizeCallTranscript({
        agent,
        contactName: String(contactName || 'Caller'),
        transcript,
      });
      res.json(summary);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Call summarization failed.',
      });
    }
  });

  // Outbound Call Initiation (Real Twilio/Exotel OR Explicitly Labeled Demo Runner)
  app.post('/api/telephony/call', async (req, res) => {
    const schema = z.object({
      callId: z.string().min(1),
      ownerId: z.string().min(1),
      campaignId: z.string().optional(),
      campaignName: z.string().optional(),
      contactId: z.string().optional(),
      contactName: z.string().min(1),
      phone: z.string().min(7),
      segment: z.string().default('Customers'),
      consentStatus: z.enum(['granted', 'pending', 'revoked']),
      suppressed: z.boolean(),
      suppressionListPhones: z.array(z.string()).default([]),
      callingWindowStart: z.string().default('09:00'),
      callingWindowEnd: z.string().default('21:00'),
      timezone: z.string().default('Asia/Kolkata'),
      disclosureText: z.string().min(10),
      mode: z.enum(['real', 'demo']),
      provider: z.enum(['twilio', 'exotel', 'sip', 'demo']),
      agent: z.any(),
      knowledgeDocs: z.array(z.any()).default([]),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid call initiation payload', details: parsed.error.issues });
      return;
    }

    const d = parsed.data;
    const agent = d.agent as AgentPayload;
    const knowledgeDocs = d.knowledgeDocs as KnowledgeDocPayload[];

    const providerConfigured =
      d.provider === 'demo'
        ? true
        : telephonyRegistry[d.provider].isConfigured();

    const compliance = validateOutboundCall({
      contactName: d.contactName,
      phone: d.phone,
      consentStatus: d.consentStatus,
      suppressed: d.suppressed,
      suppressionListPhones: d.suppressionListPhones,
      callingWindowStart: d.callingWindowStart,
      callingWindowEnd: d.callingWindowEnd,
      timezone: d.timezone,
      campaignAuthorized: true,
      agentValidated: Boolean(agent?.validated),
      disclosureText: d.disclosureText,
      mode: d.mode,
      provider: d.provider as TelephonyProviderId,
      providerConfigured,
    });

    if (!compliance.allowed) {
      res.status(422).json({
        ok: false,
        compliance,
        error: `Call blocked by compliance engine: ${compliance.blockingReasons.join('; ')}`,
      });
      return;
    }

    const providerMeta =
      d.provider === 'demo' ? null : telephonyRegistry[d.provider];

    const liveCall: LiveCallState = {
      id: d.callId,
      ownerId: d.ownerId,
      campaignId: d.campaignId,
      campaignName: d.campaignName,
      contactId: d.contactId,
      contactName: d.contactName,
      contactPhoneMasked: maskPhone(d.phone),
      segment: d.segment,
      agentId: agent.id,
      agentName: agent.name,
      mode: d.mode,
      provider: d.mode === 'demo' ? 'demo' : (d.provider as TelephonyProviderId),
      status: 'QUEUED',
      startedAt: new Date().toISOString(),
      durationSec: 0,
      humanTakeover: false,
      supportsLiveTakeover: d.mode === 'demo' ? true : Boolean(providerMeta?.supportsHumanTakeover),
      takeoverLimitationReason:
        d.mode === 'real' && !providerMeta?.supportsHumanTakeover
          ? `${providerMeta?.displayName || d.provider} does not support live mid-call audio takeover.`
          : undefined,
      muted: false,
      optOutDetected: false,
      intent: 'Connecting...',
      extractedDetails: {},
      transcript: [],
      toolExecutions: [],
      operatorNotes: '',
    };

    voiceSessionManager.registerCallSession(liveCall, agent, knowledgeDocs);

    if (d.mode === 'demo') {
      voiceSessionManager.startDemoCallScenario(d.callId);
      res.json({ ok: true, mode: 'demo', call: voiceSessionManager.getCall(d.callId), compliance });
      return;
    }

    // Real Telephony Mode
    const webhookBaseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    voiceSessionManager.transitionCall(d.callId, 'VALIDATING');
    const adapter = telephonyRegistry[d.provider as 'twilio' | 'exotel' | 'sip'];
    const result = await adapter.initiateCall({
      to: compliance.normalizedPhone,
      callId: d.callId,
      agentId: agent.id,
      webhookBaseUrl,
    });

    if (!result.ok) {
      voiceSessionManager.transitionCall(d.callId, 'FAILED');
      res.status(502).json({ ok: false, error: result.error, compliance });
      return;
    }

    voiceSessionManager.transitionCall(d.callId, 'INITIATING', {
      providerCallId: result.providerCallId,
    });

    res.json({
      ok: true,
      mode: 'real',
      providerCallId: result.providerCallId,
      call: voiceSessionManager.getCall(d.callId),
      compliance,
    });
  });

  // Twilio TwiML webhook returning Media Streams <Connect><Stream>
  app.post('/api/telephony/twilio/twiml', (req, res) => {
    const authToken = process.env.TWILIO_AUTH_TOKEN || '';
    if (authToken) {
      const sig = req.header('X-Twilio-Signature') || '';
      const fullUrl = `${process.env.APP_URL || `${req.protocol}://${req.get('host')}`}${req.originalUrl}`;
      if (!verifyTwilioSignature(authToken, sig, fullUrl, req.body || {})) {
        res.status(403).send('Invalid Twilio signature');
        return;
      }
    }

    const callId = String(req.query.callId || 'unknown').replace(/[^a-zA-Z0-9_\-]/g, '');
    const host = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`)
      .replace(/^https?:\/\//, '')
      .replace(/\/$/, '');

    res.type('text/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="wss://${host}/ws/twilio-stream">
      <Parameter name="callId" value="${callId}" />
    </Stream>
  </Connect>
</Response>`
    );
  });

  // Twilio Call Status Callback webhook
  app.post('/api/telephony/twilio/status', (req, res) => {
    const authToken = process.env.TWILIO_AUTH_TOKEN || '';
    if (authToken) {
      const sig = req.header('X-Twilio-Signature') || '';
      const fullUrl = `${process.env.APP_URL || `${req.protocol}://${req.get('host')}`}${req.originalUrl}`;
      if (!verifyTwilioSignature(authToken, sig, fullUrl, req.body || {})) {
        res.status(403).send('Invalid Twilio signature');
        return;
      }
    }

    const callId = String(req.query.callId || '');
    const twilioStatus = String(req.body?.CallStatus || '').toLowerCase();
    const map: Record<string, LiveCallState['status']> = {
      queued: 'QUEUED',
      initiated: 'INITIATING',
      ringing: 'RINGING',
      'in-progress': 'ANSWERED',
      completed: 'COMPLETED',
      busy: 'BUSY',
      'no-answer': 'NO_ANSWER',
      failed: 'FAILED',
      canceled: 'CANCELLED',
    };
    if (callId && map[twilioStatus]) {
      voiceSessionManager.transitionCall(callId, map[twilioStatus], {
        providerCallId: String(req.body?.CallSid || ''),
      });
    }
    res.sendStatus(204);
  });

  // Exotel Call Status Callback webhook
  app.post('/api/telephony/exotel/status', (req, res) => {
    const callId = String(req.query.callId || '').replace(/[^a-zA-Z0-9_\-]/g, '');
    const exotelStatus = String(req.body?.Status || req.body?.CallStatus || '').toLowerCase();
    const map: Record<string, LiveCallState['status']> = {
      queued: 'QUEUED',
      ringing: 'RINGING',
      'in-progress': 'ANSWERED',
      completed: 'COMPLETED',
      busy: 'BUSY',
      'no-answer': 'NO_ANSWER',
      failed: 'FAILED',
      canceled: 'CANCELLED',
    };
    if (callId && map[exotelStatus]) {
      voiceSessionManager.transitionCall(callId, map[exotelStatus], {
        providerCallId: String(req.body?.CallSid || ''),
      });
    }
    res.sendStatus(204);
  });

  // Real Inbound Twilio Voice Webhook (receives calls and bridges to Gemini Live)
  app.post('/api/telephony/twilio/inbound', (req, res) => {
    const authToken = process.env.TWILIO_AUTH_TOKEN || '';
    if (authToken) {
      const sig = req.header('X-Twilio-Signature') || '';
      const fullUrl = `${process.env.APP_URL || `${req.protocol}://${req.get('host')}`}${req.originalUrl}`;
      if (!verifyTwilioSignature(authToken, sig, fullUrl, req.body || {})) {
        res.status(403).send('Invalid Twilio signature');
        return;
      }
    }

    const from = String(req.body?.From || 'Unknown Caller');
    const callSid = String(req.body?.CallSid || `inb_${Date.now()}`);
    const callId = `inb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const defaultAgent: AgentPayload = {
      id: 'inbound_default',
      name: 'Dialwise Inbound Receptionist',
      templateType: 'customer_feedback',
      businessName: 'Dialwise Business Desk',
      segment: 'Customers',
      objective: 'Answer inbound business calls, resolve enquiries accurately, and schedule callbacks or site visits.',
      voiceName: 'Zephyr',
      language: 'en-IN',
      greeting: 'Hello, thank you for calling. I am the Dialwise AI voice assistant. How may I assist you?',
      instructions: 'Be polite, answer clearly, and offer human handoff for complex or sensitive matters.',
      unknownAnswerFallback: 'Let me schedule a callback with a specialist to confirm that for you.',
      maxCallDurationSec: 300,
      allowedTools: ['schedule_site_visit', 'schedule_callback', 'create_followup_task', 'transfer_to_human'],
      validated: true,
    };

    voiceSessionManager.registerCallSession(
      {
        id: callId,
        ownerId: 'inbound_webhook',
        direction: 'inbound',
        triggerSource: 'inbound_twilio',
        contactName: `Inbound Caller (${maskPhone(from)})`,
        contactPhoneMasked: maskPhone(from),
        segment: 'Customers',
        agentId: defaultAgent.id,
        agentName: defaultAgent.name,
        mode: 'real',
        provider: 'twilio',
        providerCallId: callSid,
        status: 'RINGING',
        startedAt: new Date().toISOString(),
        durationSec: 0,
        humanTakeover: false,
        supportsLiveTakeover: true,
        muted: false,
        optOutDetected: false,
        intent: 'Inbound PSTN call received',
        extractedDetails: {},
        transcript: [],
        toolExecutions: [],
        operatorNotes: '',
      },
      defaultAgent,
      []
    );

    const host = (process.env.APP_URL || `${req.protocol}://${req.get('host')}`)
      .replace(/^https?:\/\//, '')
      .replace(/\/$/, '');

    res.type('text/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="wss://${host}/ws/twilio-stream">
      <Parameter name="callId" value="${callId}" />
    </Stream>
  </Connect>
</Response>`
    );
  });

  // Explicitly labeled Demo Inbound Call launcher
  app.post('/api/telephony/inbound-demo', (req, res) => {
    const schema = z.object({
      ownerId: z.string().min(1),
      contactName: z.string().min(1),
      phone: z.string().min(7),
      segment: z.string().default('Property Leads'),
      agent: z.any(),
      knowledgeDocs: z.array(z.any()).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid inbound demo payload' });
      return;
    }
    const d = parsed.data;
    const agent = d.agent as AgentPayload;
    const callId = `inb_demo_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    voiceSessionManager.registerCallSession(
      {
        id: callId,
        ownerId: d.ownerId,
        direction: 'inbound',
        triggerSource: 'inbound_demo',
        contactName: d.contactName,
        contactPhoneMasked: maskPhone(d.phone),
        segment: d.segment,
        agentId: agent.id,
        agentName: agent.name,
        mode: 'demo',
        provider: 'demo',
        status: 'QUEUED',
        startedAt: new Date().toISOString(),
        durationSec: 0,
        humanTakeover: false,
        supportsLiveTakeover: true,
        muted: false,
        optOutDetected: false,
        intent: 'Inbound customer call (Demo)',
        extractedDetails: {},
        transcript: [],
        toolExecutions: [],
        operatorNotes: '',
      },
      agent,
      d.knowledgeDocs as KnowledgeDocPayload[]
    );
    voiceSessionManager.startDemoInboundScenario(callId);
    res.json({ ok: true, call: voiceSessionManager.getCall(callId) });
  });

  // Automated Contact Detection & Smart Call Queue / Trigger Engine
  app.get('/api/automation/state', (_req, res) => {
    res.json(smartCallQueue.getSnapshot());
  });

  app.post('/api/automation/detect', (req, res) => {
    const schema = z.object({
      contacts: z.array(
        z.object({
          id: z.string(),
          fullName: z.string(),
          phone: z.string(),
          segment: z.string(),
          preferredLanguage: z.string().optional(),
          consentStatus: z.enum(['granted', 'pending', 'revoked']),
          suppressed: z.boolean(),
          lastCallOutcome: z.string().optional(),
        })
      ),
      segmentFilter: z.string().optional(),
      suppressionListPhones: z.array(z.string()).default([]),
      callingWindowStart: z.string().default('09:00'),
      callingWindowEnd: z.string().default('21:00'),
      timezone: z.string().default('Asia/Kolkata'),
      agentValidated: z.boolean().default(true),
      disclosureText: z.string().default('Hello, I am an AI calling assistant calling on behalf of our organization.'),
      mode: z.enum(['real', 'demo']).default('demo'),
      provider: z.enum(['twilio', 'exotel', 'sip', 'demo']).default('demo'),
      dailyCount: z.number().optional(),
      dailyLimit: z.number().optional(),
      excludeContactIds: z.array(z.string()).optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid contact detection payload', details: parsed.error.issues });
      return;
    }

    const summary = detectEligibleContacts({
      ...parsed.data,
      contacts: parsed.data.contacts as RegisteredContactInput[],
    });
    res.json(summary);
  });

  app.post('/api/automation/toggle', (req, res) => {
    const schema = z.object({
      autoDialEnabled: z.boolean().optional(),
      triggerId: z
        .enum(['new_contact_registered', 'scheduled_campaign', 'unanswered_retry', 'callback_due', 'crm_webhook'])
        .optional(),
      triggerEnabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid toggle payload' });
      return;
    }
    let snapshot = smartCallQueue.getSnapshot();
    if (typeof parsed.data.autoDialEnabled === 'boolean') {
      snapshot = smartCallQueue.setAutoDialEnabled(parsed.data.autoDialEnabled);
    }
    if (parsed.data.triggerId && typeof parsed.data.triggerEnabled === 'boolean') {
      snapshot = smartCallQueue.toggleTrigger(
        parsed.data.triggerId as AutomationTriggerType,
        parsed.data.triggerEnabled
      );
    }
    res.json(snapshot);
  });

  app.post('/api/automation/enqueue', (req, res) => {
    const schema = z.object({
      ownerId: z.string().min(1),
      contacts: z.array(
        z.object({
          id: z.string(),
          fullName: z.string(),
          phone: z.string(),
          segment: z.string(),
          consentStatus: z.enum(['granted', 'pending', 'revoked']),
          suppressed: z.boolean(),
        })
      ),
      agent: z.any(),
      knowledgeDocs: z.array(z.any()).default([]),
      suppressionListPhones: z.array(z.string()).default([]),
      callingWindowStart: z.string().default('09:00'),
      callingWindowEnd: z.string().default('21:00'),
      timezone: z.string().default('Asia/Kolkata'),
      disclosureText: z.string().min(10),
      mode: z.enum(['real', 'demo']).default('demo'),
      provider: z.enum(['twilio', 'exotel', 'sip', 'demo']).default('demo'),
      triggerType: z
        .enum(['new_contact_registered', 'scheduled_campaign', 'unanswered_retry', 'callback_due', 'crm_webhook'])
        .default('scheduled_campaign'),
      campaignId: z.string().optional(),
      campaignName: z.string().optional(),
      maxRetries: z.number().int().min(0).max(5).default(2),
      delaySec: z.number().int().min(0).max(3600).default(0),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid enqueue payload', details: parsed.error.issues });
      return;
    }

    const d = parsed.data;
    const webhookBaseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const enqueued = [];
    const blocked = [];

    for (const contact of d.contacts) {
      const outcome = smartCallQueue.enqueueEligibleContact({
        ownerId: d.ownerId,
        contact,
        agent: d.agent as AgentPayload,
        knowledgeDocs: d.knowledgeDocs as KnowledgeDocPayload[],
        suppressionListPhones: d.suppressionListPhones,
        callingWindowStart: d.callingWindowStart,
        callingWindowEnd: d.callingWindowEnd,
        timezone: d.timezone,
        disclosureText: d.disclosureText,
        mode: d.mode,
        provider: d.provider,
        triggerType: d.triggerType,
        campaignId: d.campaignId,
        campaignName: d.campaignName,
        maxRetries: d.maxRetries,
        delaySec: d.delaySec,
        webhookBaseUrl,
      });
      if (outcome.ok && outcome.item) {
        enqueued.push(outcome.item);
      } else {
        blocked.push({ contactId: contact.id, fullName: contact.fullName, reasons: outcome.blockingReasons });
      }
    }

    res.json({
      ok: true,
      enqueuedCount: enqueued.length,
      blockedCount: blocked.length,
      enqueued,
      blocked,
      automation: smartCallQueue.getSnapshot(),
    });
  });

  // Business Event / CRM Registration Trigger Webhook
  app.post('/api/automation/trigger-event', (req, res) => {
    const schema = z.object({
      ownerId: z.string().min(1),
      eventType: z
        .enum(['new_contact_registered', 'callback_due', 'crm_webhook'])
        .default('new_contact_registered'),
      contact: z.object({
        id: z.string(),
        fullName: z.string().min(1),
        phone: z.string().min(7),
        segment: z.string().default('Property Leads'),
        consentStatus: z.enum(['granted', 'pending', 'revoked']),
        suppressed: z.boolean().default(false),
      }),
      agent: z.any(),
      knowledgeDocs: z.array(z.any()).default([]),
      suppressionListPhones: z.array(z.string()).default([]),
      callingWindowStart: z.string().default('09:00'),
      callingWindowEnd: z.string().default('21:00'),
      timezone: z.string().default('Asia/Kolkata'),
      disclosureText: z.string().min(10),
      mode: z.enum(['real', 'demo']).default('demo'),
      provider: z.enum(['twilio', 'exotel', 'sip', 'demo']).default('demo'),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: 'Invalid trigger event payload', details: parsed.error.issues });
      return;
    }

    const d = parsed.data;
    const webhookBaseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
    const outcome = smartCallQueue.enqueueEligibleContact({
      ownerId: d.ownerId,
      contact: d.contact,
      agent: d.agent as AgentPayload,
      knowledgeDocs: d.knowledgeDocs as KnowledgeDocPayload[],
      suppressionListPhones: d.suppressionListPhones,
      callingWindowStart: d.callingWindowStart,
      callingWindowEnd: d.callingWindowEnd,
      timezone: d.timezone,
      disclosureText: d.disclosureText,
      mode: d.mode,
      provider: d.provider,
      triggerType: d.eventType,
      maxRetries: 2,
      delaySec: 0,
      webhookBaseUrl,
    });

    if (!outcome.ok) {
      res.status(422).json({
        ok: false,
        blocked: true,
        blockingReasons: outcome.blockingReasons,
        error: `Auto-trigger blocked by compliance engine: ${outcome.blockingReasons.join('; ')}`,
      });
      return;
    }

    res.json({
      ok: true,
      item: outcome.item,
      automation: smartCallQueue.getSnapshot(),
    });
  });

  app.post('/api/automation/queue/:queueId/dispatch', async (req, res) => {
    const result = await smartCallQueue.forceDispatchQueueItem(req.params.queueId);
    res.status(result.ok ? 200 : 400).json({ ...result, automation: smartCallQueue.getSnapshot() });
  });

  app.post('/api/automation/queue/:queueId/cancel', (req, res) => {
    const ok = smartCallQueue.cancelQueueItem(req.params.queueId);
    res.status(ok ? 200 : 404).json({ ok, automation: smartCallQueue.getSnapshot() });
  });

  // Live Calling Center Controls
  app.get('/api/telephony/live', (_req, res) => {
    res.json({ calls: voiceSessionManager.getActiveCalls() });
  });

  app.post('/api/telephony/takeover', async (req, res) => {
    const schema = z.object({
      callId: z.string().min(1),
      operatorName: z.string().min(1),
      transferPhone: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid takeover request.' });
      return;
    }
    const result = await voiceSessionManager.handleHumanTakeover(
      parsed.data.callId,
      parsed.data.operatorName,
      parsed.data.transferPhone
    );
    res.status(result.ok ? 200 : 400).json(result);
  });

  app.post('/api/telephony/operator-message', (req, res) => {
    const schema = z.object({
      callId: z.string().min(1),
      text: z.string().min(1).max(1000),
      speaker: z.enum(['operator', 'human']).default('operator'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false });
      return;
    }
    const entry = voiceSessionManager.appendTranscript(parsed.data.callId, {
      speaker: parsed.data.speaker,
      text: parsed.data.text,
    });
    res.json({ ok: Boolean(entry), optOutDetected: detectOptOutIntent(parsed.data.text), entry });
  });

  app.post('/api/telephony/hangup', async (req, res) => {
    const schema = z.object({
      callId: z.string().min(1),
      reason: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false });
      return;
    }
    const result = await voiceSessionManager.endActiveCall(parsed.data.callId, parsed.data.reason);
    res.json(result);
  });

  // Natural-language AI Campaign Assistant (always requires explicit human approval before launch)
  app.post('/api/ai/campaign-assistant', async (req, res) => {
    const schema = z.object({
      prompt: z.string().min(8).max(2000),
      businessCategory: z.string().max(120).optional(),
      orgName: z.string().max(120).optional(),
      availableAgents: z
        .array(
          z.object({
            id: z.string(),
            name: z.string(),
            segment: z.string().default('Customers'),
            objective: z.string().default(''),
            language: z.enum(['en-IN', 'hi-IN', 'hinglish', 'en-US']).default('en-IN'),
          })
        )
        .max(40)
        .default([]),
      availableSegments: z.array(z.string().max(80)).max(50).default([]),
      knowledgeTitles: z.array(z.string().max(160)).max(50).default([]),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please describe your campaign goal in at least 8 characters.' });
      return;
    }
    try {
      const plan = await generateAiCampaignPlan(parsed.data);
      res.json({ plan });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'AI Campaign Assistant could not generate a plan.',
      });
    }
  });

  // Dual-Portal Identity, RBAC, Session Auth + Automatic Customer Database Sync & Calling
  registerAuthRoutes(app);
  registerCustomerSyncRoutes(app);

  // Universal Developer Platform REST API v1 + Embeddable AI Voice Widget Runtime
  registerDeveloperPlatformRoutes(app);

  // Frontend mounting (Vite dev middleware in dev, static dist in production)
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Dedicated noServer WebSocket routers mounted cleanly on the same HTTP server
  const playgroundWss = new WebSocketServer({ noServer: true });
  const twilioWss = new WebSocketServer({ noServer: true });
  const opsWss = new WebSocketServer({ noServer: true });

  playgroundWss.on('connection', (ws) => {
    voiceSessionManager.handlePlaygroundSocket(ws);
  });

  twilioWss.on('connection', (ws, req) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const callId = url.searchParams.get('callId') || `twilio-${Date.now()}`;
    voiceSessionManager.handleTwilioStreamSocket(ws, callId);
  });

  opsWss.on('connection', (ws) => {
    voiceSessionManager.registerOpsClient(ws);
  });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname === '/ws/playground') {
      playgroundWss.handleUpgrade(request, socket, head, (ws) => {
        playgroundWss.emit('connection', ws, request);
      });
    } else if (url.pathname === '/ws/twilio-stream') {
      twilioWss.handleUpgrade(request, socket, head, (ws) => {
        twilioWss.emit('connection', ws, request);
      });
    } else if (url.pathname === '/ws/ops') {
      opsWss.handleUpgrade(request, socket, head, (ws) => {
        opsWss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Dialwise server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start Dialwise server:', err);
  process.exit(1);
});
