import { type LiveServerMessage, Modality, type Session } from '@google/genai';
import { WebSocket } from 'ws';
import {
  type AgentPayload,
  type CallStatus,
  type KnowledgeDocPayload,
  type LiveCallState,
  TERMINAL_CALL_STATUSES,
  type TranscriptEntry,
} from './types.ts';
import {
  buildAgentSystemPrompt,
  getLanguageDisplayName,
  getLiveAiClient,
  getOpeningGreetingTrigger,
  hasGeminiApiKey,
} from './geminiClient.ts';
import { buildLiveToolDeclarations, executeValidatedTool } from './toolGateway.ts';
import { canTransitionCallStatus, detectOptOutIntent } from './complianceService.ts';
import { mulaw8kToPcm16kBase64, pcm24kToMulaw8kBase64 } from './audioCodec.ts';
import { telephonyRegistry } from './telephonyProviders.ts';

/**
 * Authoritative server-side manager for:
 * 1. Live Calling Center operational state (/ws/ops)
 * 2. Real-time Gemini Live Voice Playground (/ws/playground)
 * 3. Real-time Twilio Media Streams <-> Gemini Live bridge (/ws/twilio-stream)
 */
class VoiceSessionManager {
  private opsClients = new Set<WebSocket>();
  private activeCalls = new Map<string, LiveCallState>();
  private callAgents = new Map<string, { agent: AgentPayload; knowledgeDocs: KnowledgeDocPayload[] }>();
  private twilioLiveSessions = new Map<string, { geminiSession: Session; streamSid: string; twilioWs: WebSocket }>();
  private demoTimers = new Map<string, NodeJS.Timeout[]>();
  private terminalListener: ((call: LiveCallState) => void) | null = null;
  private queueSnapshotProvider: (() => unknown) | null = null;

  setTerminalCallListener(fn: (call: LiveCallState) => void) {
    this.terminalListener = fn;
  }

  setQueueSnapshotProvider(fn: () => unknown) {
    this.queueSnapshotProvider = fn;
  }

  registerOpsClient(ws: WebSocket) {
    this.opsClients.add(ws);
    ws.send(
      JSON.stringify({
        type: 'ops:snapshot',
        calls: Array.from(this.activeCalls.values()),
        automation: this.queueSnapshotProvider ? this.queueSnapshotProvider() : undefined,
      })
    );
    ws.on('close', () => {
      this.opsClients.delete(ws);
    });
  }

  broadcastOps(payload: Record<string, unknown>) {
    const raw = JSON.stringify(payload);
    for (const client of this.opsClients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(raw);
      }
    }
  }

  getActiveCalls(): LiveCallState[] {
    return Array.from(this.activeCalls.values());
  }

  getCall(callId: string): LiveCallState | undefined {
    return this.activeCalls.get(callId);
  }

  registerCallSession(
    call: LiveCallState,
    agent: AgentPayload,
    knowledgeDocs: KnowledgeDocPayload[]
  ) {
    this.activeCalls.set(call.id, call);
    this.callAgents.set(call.id, { agent, knowledgeDocs });
    this.broadcastOps({ type: 'call:upserted', call });
  }

  transitionCall(callId: string, nextStatus: CallStatus, patch?: Partial<LiveCallState>) {
    const call = this.activeCalls.get(callId);
    if (!call) return null;
    if (!canTransitionCallStatus(call.status, nextStatus)) {
      return call;
    }
    const updated: LiveCallState = {
      ...call,
      ...patch,
      status: nextStatus,
      durationSec: Math.max(
        call.durationSec,
        Math.floor((Date.now() - new Date(call.startedAt).getTime()) / 1000)
      ),
    };
    this.activeCalls.set(callId, updated);
    this.broadcastOps({ type: 'call:upserted', call: updated });

    if (TERMINAL_CALL_STATUSES.has(nextStatus)) {
      this.clearDemoTimers(callId);
      const bridge = this.twilioLiveSessions.get(callId);
      if (bridge) {
        try {
          bridge.geminiSession.close();
        } catch {
          // ignore
        }
        this.twilioLiveSessions.delete(callId);
      }
      if (this.terminalListener) {
        try {
          this.terminalListener(updated);
        } catch {
          // keep transition resilient
        }
      }
    }
    return updated;
  }

  appendTranscript(callId: string, entry: Omit<TranscriptEntry, 'id' | 'timestamp'>) {
    const call = this.activeCalls.get(callId);
    if (!call) return null;
    const fullEntry: TranscriptEntry = {
      id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      ...entry,
    };
    call.transcript.push(fullEntry);
    call.durationSec = Math.floor((Date.now() - new Date(call.startedAt).getTime()) / 1000);

    if (entry.speaker === 'human' && detectOptOutIntent(entry.text)) {
      call.optOutDetected = true;
      call.transcript.push({
        id: `sys-${Date.now()}`,
        speaker: 'system',
        text: 'Opt-out detected. Promotional conversation halted and contact flagged for immediate suppression.',
        timestamp: new Date().toISOString(),
      });
      this.broadcastOps({ type: 'call:opt_out', callId, contactId: call.contactId });
    }

    this.broadcastOps({ type: 'call:upserted', call });
    return fullEntry;
  }

  async handleHumanTakeover(
    callId: string,
    operatorName: string,
    transferPhone?: string
  ): Promise<{ ok: boolean; message: string; call?: LiveCallState }> {
    const call = this.activeCalls.get(callId);
    if (!call) return { ok: false, message: 'Call session not found.' };
    if (TERMINAL_CALL_STATUSES.has(call.status)) {
      return { ok: false, message: `Cannot take over call in terminal state ${call.status}.` };
    }

    if (!call.supportsLiveTakeover) {
      return {
        ok: false,
        message:
          call.takeoverLimitationReason ||
          `Provider ${call.provider} does not support live audio takeover.`,
      };
    }

    // Stop AI speech immediately
    const bridge = this.twilioLiveSessions.get(callId);
    if (bridge) {
      try {
        bridge.twilioWs.send(JSON.stringify({ event: 'clear', streamSid: bridge.streamSid }));
        bridge.geminiSession.close();
      } catch {
        // ignore
      }
      this.twilioLiveSessions.delete(callId);
    }
    this.clearDemoTimers(callId);

    // If real Twilio call and targetPhone given, transfer PSTN leg via Twilio API
    if (call.mode === 'real' && call.provider === 'twilio' && call.providerCallId) {
      if (!transferPhone) {
        return {
          ok: false,
          message: 'Provide an operator E.164 phone number to bridge a live Twilio PSTN takeover.',
        };
      }
      const res = await telephonyRegistry.twilio.transferCall(call.providerCallId, transferPhone);
      if (!res.ok) {
        return { ok: false, message: res.error || 'Twilio transfer failed.' };
      }
    }

    call.humanTakeover = true;
    this.appendTranscript(callId, {
      speaker: 'system',
      text: `Human takeover activated by ${operatorName}. AI speech halted immediately.`,
    });
    const updated = this.transitionCall(callId, 'TRANSFERRED', { humanTakeover: true });
    return {
      ok: true,
      message: `Takeover complete. ${operatorName} now controls the call.`,
      call: updated || call,
    };
  }

  async endActiveCall(callId: string, reason = 'Ended by operator'): Promise<{ ok: boolean; call?: LiveCallState }> {
    const call = this.activeCalls.get(callId);
    if (!call) return { ok: false };

    if (call.mode === 'real' && call.provider === 'twilio' && call.providerCallId) {
      await telephonyRegistry.twilio.endCall(call.providerCallId);
    }

    this.appendTranscript(callId, {
      speaker: 'system',
      text: reason,
    });
    const updated = this.transitionCall(callId, 'COMPLETED');
    return { ok: true, call: updated || call };
  }

  /**
   * Explicitly labeled Demo Mode Inbound Call runner so operators can verify inbound AI reception.
   */
  startDemoInboundScenario(callId: string) {
    const call = this.activeCalls.get(callId);
    const meta = this.callAgents.get(callId);
    if (!call || !meta || call.mode !== 'demo') return;

    const timers: NodeJS.Timeout[] = [];
    const schedule = (ms: number, fn: () => void) => {
      const t = setTimeout(fn, ms);
      timers.push(t);
    };

    this.transitionCall(callId, 'RINGING');
    schedule(900, () => this.transitionCall(callId, 'ANSWERED'));
    schedule(1500, () => this.transitionCall(callId, 'CONNECTING_AI'));
    schedule(2100, () => {
      this.transitionCall(callId, 'CONVERSATION_ACTIVE', {
        intent: 'Inbound customer enquiry',
      });
      this.appendTranscript(callId, {
        speaker: 'ai',
        text: `Thank you for calling ${meta.agent.businessName}. I am an AI voice assistant. How can I help you today?`,
      });
    });

    schedule(4800, () => {
      this.appendTranscript(callId, {
        speaker: 'human',
        text: 'Hi, I received your brochure earlier and want to book a property site visit for this Sunday at 11 AM.',
      });
    });

    schedule(7400, () => {
      const res = executeValidatedTool({
        toolName: 'schedule_site_visit',
        args: {
          leadName: call.contactName,
          propertyName: meta.agent.businessName,
          scheduledDate: 'Sunday 11:00 AM',
          bhkPreference: '3 BHK',
        },
        agent: meta.agent,
        knowledgeDocs: meta.knowledgeDocs,
        mode: 'demo',
        callId,
      });

      const current = this.activeCalls.get(callId);
      if (current) {
        current.intent = 'Inbound site visit booked';
        current.toolExecutions.push({
          id: `tool-${Date.now()}`,
          toolName: 'schedule_site_visit',
          args: {
            leadName: call.contactName,
            propertyName: meta.agent.businessName,
            scheduledDate: 'Sunday 11:00 AM',
          },
          status: res.status,
          result: { message: res.message, ...res.data, sideEffect: res.sideEffect },
          timestamp: new Date().toISOString(),
        });
        this.broadcastOps({ type: 'call:upserted', call: current });
      }

      this.appendTranscript(callId, {
        speaker: 'ai',
        text: `I have scheduled your visit for Sunday at 11 AM and logged it in our system. Would you like me to send location directions as well?`,
      });
    });

    this.demoTimers.set(callId, timers);
  }

  /**
   * Explicitly labeled Demo Mode call runner (never triggers real PSTN calls, never mixed with real metrics).
   */
  startDemoCallScenario(callId: string) {
    const call = this.activeCalls.get(callId);
    const meta = this.callAgents.get(callId);
    if (!call || !meta || call.mode !== 'demo') return;

    const timers: NodeJS.Timeout[] = [];
    const schedule = (ms: number, fn: () => void) => {
      const t = setTimeout(fn, ms);
      timers.push(t);
    };

    this.transitionCall(callId, 'VALIDATING');
    schedule(600, () => this.transitionCall(callId, 'INITIATING'));
    schedule(1400, () => this.transitionCall(callId, 'RINGING'));
    schedule(2600, () => this.transitionCall(callId, 'ANSWERED'));
    schedule(3200, () => this.transitionCall(callId, 'CONNECTING_AI'));
    schedule(3900, () => {
      this.transitionCall(callId, 'CONVERSATION_ACTIVE');
      this.appendTranscript(callId, {
        speaker: 'ai',
        text: meta.agent.greeting,
      });
    });

    const isProperty = meta.agent.templateType === 'property_lead';
    const isRetail = meta.agent.templateType === 'retail_order';
    const isVendor = meta.agent.templateType === 'vendor_followup';

    schedule(6500, () => {
      this.appendTranscript(callId, {
        speaker: 'human',
        text: isProperty
          ? 'Yes, I inquired about a 3 BHK in Whitefield. Is it under 95 lakhs and ready to move?'
          : isRetail
            ? 'Haan, send me 40 cartons of Classic Tea 500g. What is the wholesale rate?'
            : isVendor
              ? 'Our truck for PO-4082 is scheduled for tomorrow morning, though raw material cost went up 6%.'
              : 'Service was mostly good, though last week delivery arrived a day late.',
      });
    });

    schedule(9200, () => {
      const toolName = isProperty
        ? 'get_property_details'
        : isRetail
          ? 'get_product_details'
          : isVendor
            ? 'create_vendor_quote_request'
            : 'create_customer_feedback';

      const toolArgs: Record<string, unknown> = isProperty
        ? { query: '3 BHK Whitefield price ready to move' }
        : isRetail
          ? { productQuery: 'Classic Tea 500g wholesale' }
          : isVendor
            ? {
                vendorName: call.contactName,
                itemsSummary: 'PO-4082 Packaging Materials (+6% revision)',
                quotedAmount: 64000,
                expectedDeliveryDate: 'Tomorrow 10:00 AM',
              }
            : {
                contactName: call.contactName,
                rating: 4,
                summary: 'Good overall service; delivery was delayed by 1 day last week.',
                isComplaint: false,
              };

      const res = executeValidatedTool({
        toolName,
        args: toolArgs,
        agent: meta.agent,
        knowledgeDocs: meta.knowledgeDocs,
        mode: 'demo',
        callId,
      });

      call.toolExecutions.push({
        id: `tool-${Date.now()}`,
        toolName,
        args: toolArgs,
        status: res.status,
        result: res.data,
        timestamp: new Date().toISOString(),
      });

      this.appendTranscript(callId, {
        speaker: 'ai',
        text: isProperty
          ? 'Based on our verified sheet, Greenview Residency in Whitefield has ready-to-move 3 BHK residences starting at ₹92 lakhs. Would you like me to schedule a site visit this Saturday at 11 AM?'
          : isRetail
            ? 'Classic Tea 500g wholesale is ₹1,150 per carton. For 40 cartons the total is ₹46,000, which fits within instant confirmation limits. Shall I confirm that order?'
            : isVendor
              ? 'Thank you for confirming tomorrow morning delivery for PO-4082. Since there is a 6% price revision, I have logged a procurement approval request for our manager to review.'
              : 'Thank you for the honest 4 out of 5 rating. I have logged the delivery delay feedback so our logistics team prevents that next time.',
      });
    });

    schedule(12800, () => {
      this.appendTranscript(callId, {
        speaker: 'human',
        text: isProperty
          ? 'Yes please, Saturday 11 AM works well.'
          : isRetail
            ? 'Confirmed, go ahead and place the order.'
            : 'Sounds good, thank you.',
      });
    });

    schedule(14800, () => {
      if (isProperty) {
        const res = executeValidatedTool({
          toolName: 'schedule_site_visit',
          args: {
            leadName: call.contactName,
            propertyName: 'Greenview Residency Whitefield',
            scheduledDate: 'Saturday 11:00 AM',
            budgetRange: 'Under ₹95 Lakhs',
            bhkPreference: '3 BHK',
            location: 'Whitefield',
          },
          agent: meta.agent,
          knowledgeDocs: meta.knowledgeDocs,
          mode: 'demo',
          callId,
        });
        call.toolExecutions.push({
          id: `tool-${Date.now()}`,
          toolName: 'schedule_site_visit',
          args: { leadName: call.contactName, propertyName: 'Greenview Residency Whitefield' },
          status: res.status,
          result: res.data,
          timestamp: new Date().toISOString(),
        });
      } else if (isRetail) {
        const res = executeValidatedTool({
          toolName: 'create_order',
          args: {
            retailerName: call.contactName,
            contactName: call.contactName,
            itemsSummary: '40x Classic Tea 500g Cartons',
            quantity: 40,
            totalAmount: 46000,
          },
          agent: meta.agent,
          knowledgeDocs: meta.knowledgeDocs,
          mode: 'demo',
          callId,
        });
        call.toolExecutions.push({
          id: `tool-${Date.now()}`,
          toolName: 'create_order',
          args: { retailerName: call.contactName, totalAmount: 46000 },
          status: res.status,
          result: res.data,
          timestamp: new Date().toISOString(),
        });
      }

      this.appendTranscript(callId, {
        speaker: 'ai',
        text: 'All set. Everything is logged accurately. Thank you for speaking with Dialwise today!',
      });
      call.intent = isProperty
        ? 'Site visit booked (3 BHK)'
        : isRetail
          ? 'Confirmed retail order (₹46,000)'
          : isVendor
            ? 'Delivery confirmed · Price revision queued'
            : 'Feedback logged (4/5)';
      this.transitionCall(callId, 'COMPLETED');
    });

    this.demoTimers.set(callId, timers);
  }

  private clearDemoTimers(callId: string) {
    const timers = this.demoTimers.get(callId);
    if (timers) {
      timers.forEach((t) => clearTimeout(t));
      this.demoTimers.delete(callId);
    }
  }

  /**
   * Real-time Voice Playground WebSocket (/ws/playground):
   * Connects browser 16 kHz mic <-> Gemini Live API (gemini-4-live) 24 kHz output with barge-in & live tool execution.
   */
  handlePlaygroundSocket(clientWs: WebSocket) {
    let liveSession: Session | null = null;
    let activeAgent: AgentPayload | null = null;
    let activeKnowledge: KnowledgeDocPayload[] = [];

    const sendSafe = (obj: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(obj));
      }
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as Record<string, unknown>;

        if (msg.type === 'start') {
          if (!hasGeminiApiKey()) {
            sendSafe({
              type: 'error',
              message: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
            });
            return;
          }

          activeAgent = msg.agent as AgentPayload;
          activeKnowledge = (msg.knowledgeDocs as KnowledgeDocPayload[]) || [];
          const contactName = typeof msg.contactName === 'string' ? msg.contactName : 'Playground Tester';

          const systemInstruction = buildAgentSystemPrompt(activeAgent, activeKnowledge, {
            contactName,
          });
          const functionDeclarations = buildLiveToolDeclarations(activeAgent);
          const liveAi = getLiveAiClient();

          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: activeAgent.voiceName || 'Zephyr',
                  },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: functionDeclarations.length > 0 ? [{ functionDeclarations }] : undefined,
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                sendSafe({
                  type: 'ready',
                  model: 'gemini-4-live',
                  voice: activeAgent?.voiceName || 'Zephyr',
                  language: activeAgent?.language || 'en-IN',
                });
              },
              onmessage: (serverMsg: LiveServerMessage) => {
                const content = serverMsg.serverContent;

                if (content?.interrupted) {
                  sendSafe({ type: 'interrupted' });
                }

                if (content?.inputTranscription?.text) {
                  const text = content.inputTranscription.text;
                  const optOut = detectOptOutIntent(text);
                  sendSafe({ type: 'input_transcript', text, optOut });
                  if (optOut && liveSession) {
                    sendSafe({
                      type: 'opt_out_triggered',
                      message: 'Caller opt-out phrase detected. Stopping session per compliance policy.',
                    });
                  }
                }

                if (content?.outputTranscription?.text) {
                  sendSafe({ type: 'output_transcript', text: content.outputTranscription.text });
                }

                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    sendSafe({ type: 'audio', data: part.inlineData.data });
                  }
                }

                if (content?.turnComplete) {
                  sendSafe({ type: 'turn_complete' });
                }

                // Server-validated live tool execution
                if (serverMsg.toolCall?.functionCalls && activeAgent && liveSession) {
                  const responses = [];
                  for (const call of serverMsg.toolCall.functionCalls) {
                    const toolName = call.name || '';
                    const toolArgs = (call.args || {}) as Record<string, unknown>;
                    const outcome = executeValidatedTool({
                      toolName,
                      args: toolArgs,
                      agent: activeAgent,
                      knowledgeDocs: activeKnowledge,
                      mode: 'demo',
                    });

                    sendSafe({
                      type: 'tool_executed',
                      id: call.id || `tool-${Date.now()}`,
                      toolName,
                      args: toolArgs,
                      status: outcome.status,
                      message: outcome.message,
                      data: outcome.data,
                      sideEffect: outcome.sideEffect || null,
                    });

                    responses.push({
                      id: call.id,
                      name: toolName,
                      response: {
                        status: outcome.status,
                        message: outcome.message,
                        ...outcome.data,
                      },
                    });
                  }
                  if (responses.length > 0) {
                    liveSession.sendToolResponse({ functionResponses: responses });
                  }
                }
              },
              onerror: (err: unknown) => {
                sendSafe({
                  type: 'error',
                  message: err instanceof Error ? err.message : 'Gemini Live API stream error',
                });
              },
              onclose: () => {
                sendSafe({ type: 'closed' });
              },
            },
          });

          // Trigger opening greeting cleanly in the assigned language
          liveSession.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [{ text: getOpeningGreetingTrigger(activeAgent.language) }],
              },
            ],
            turnComplete: true,
          });
        } else if (msg.type === 'audio' && liveSession && typeof msg.data === 'string') {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'text' && liveSession && typeof msg.text === 'string') {
          if (detectOptOutIntent(msg.text)) {
            sendSafe({
              type: 'opt_out_triggered',
              message: 'Caller opt-out detected in text input.',
            });
          }
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text }] }],
            turnComplete: true,
          });
        } else if (msg.type === 'update_language' && liveSession && activeAgent && typeof msg.language === 'string') {
          const nextLang = msg.language as AgentPayload['language'];
          activeAgent = { ...activeAgent, language: nextLang };
          const updatedPrompt = buildAgentSystemPrompt(activeAgent, activeKnowledge);
          try {
            liveSession.sendContextUpdate({
              systemInstruction: updatedPrompt,
            });
          } catch {
            // Fallback below ensures the model switches language even if context update is unsupported
          }
          liveSession.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: `Please continue the rest of our conversation strictly in ${getLanguageDisplayName(nextLang)} and briefly confirm in one short sentence in ${getLanguageDisplayName(nextLang)}.`,
                  },
                ],
              },
            ],
            turnComplete: true,
          });
          sendSafe({ type: 'language_updated', language: nextLang });
        } else if (msg.type === 'stop') {
          if (liveSession) {
            liveSession.close();
            liveSession = null;
          }
        }
      } catch (err) {
        sendSafe({
          type: 'error',
          message: err instanceof Error ? err.message : 'Voice Playground socket error',
        });
      }
    });

    clientWs.on('close', () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    });
  }

  /**
   * Real Twilio Media Streams WebSocket bridge (/ws/twilio-stream):
   * Transcodes 8 kHz mu-law <-> 16 kHz / 24 kHz PCM16 for Gemini Live API with barge-in clear.
   */
  handleTwilioStreamSocket(twilioWs: WebSocket, initialCallId: string) {
    let activeCallId = initialCallId;
    let streamSid = '';
    let liveSession: Session | null = null;

    twilioWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          event: string;
          start?: { streamSid: string; callSid: string; customParameters?: Record<string, string> };
          media?: { payload: string };
        };

        if (msg.event === 'start' && msg.start) {
          streamSid = msg.start.streamSid;
          const paramCallId = msg.start.customParameters?.callId;
          if (paramCallId && this.callAgents.has(paramCallId)) {
            activeCallId = paramCallId;
          }
          const meta = this.callAgents.get(activeCallId);
          this.transitionCall(activeCallId, 'CONNECTING_AI', { providerCallId: msg.start.callSid });

          if (!hasGeminiApiKey() || !meta) {
            this.appendTranscript(activeCallId, {
              speaker: 'system',
              text: !hasGeminiApiKey()
                ? 'AI voice model key is not configured on the server.'
                : 'Could not locate registered AI assistant for this phone call.',
            });
            this.transitionCall(activeCallId, 'FAILED');
            twilioWs.close();
            return;
          }

          const liveAi = getLiveAiClient();
          const functionDeclarations = buildLiveToolDeclarations(meta.agent);

          liveSession = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: meta.agent.voiceName || 'Zephyr' } },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              tools: functionDeclarations.length > 0 ? [{ functionDeclarations }] : undefined,
              systemInstruction: buildAgentSystemPrompt(meta.agent, meta.knowledgeDocs),
            },
            callbacks: {
              onopen: () => {
                this.transitionCall(activeCallId, 'CONVERSATION_ACTIVE');
              },
              onmessage: (serverMsg: LiveServerMessage) => {
                const content = serverMsg.serverContent;
                if (content?.interrupted && streamSid && twilioWs.readyState === WebSocket.OPEN) {
                  twilioWs.send(JSON.stringify({ event: 'clear', streamSid }));
                }
                if (content?.inputTranscription?.text) {
                  this.appendTranscript(activeCallId, {
                    speaker: 'human',
                    text: content.inputTranscription.text,
                  });
                }
                if (content?.outputTranscription?.text) {
                  this.appendTranscript(activeCallId, {
                    speaker: 'ai',
                    text: content.outputTranscription.text,
                  });
                }
                for (const part of content?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data && streamSid && twilioWs.readyState === WebSocket.OPEN) {
                    const mulawPayload = pcm24kToMulaw8kBase64(part.inlineData.data);
                    if (mulawPayload) {
                      twilioWs.send(
                        JSON.stringify({
                          event: 'media',
                          streamSid,
                          media: { payload: mulawPayload },
                        })
                      );
                    }
                  }
                }
                if (serverMsg.toolCall?.functionCalls && liveSession) {
                  const responses = serverMsg.toolCall.functionCalls.map((call) => {
                    const outcome = executeValidatedTool({
                      toolName: call.name || '',
                      args: (call.args || {}) as Record<string, unknown>,
                      agent: meta.agent,
                      knowledgeDocs: meta.knowledgeDocs,
                      mode: 'real',
                      callId: activeCallId,
                    });
                    const active = this.activeCalls.get(activeCallId);
                    if (active) {
                      active.toolExecutions.push({
                        id: call.id || `tool-${Date.now()}`,
                        toolName: call.name || '',
                        args: (call.args || {}) as Record<string, unknown>,
                        status: outcome.status,
                        result: outcome.data,
                        timestamp: new Date().toISOString(),
                      });
                      this.broadcastOps({ type: 'call:upserted', call: active });
                    }
                    return {
                      id: call.id,
                      name: call.name || '',
                      response: { status: outcome.status, message: outcome.message, ...outcome.data },
                    };
                  });
                  liveSession.sendToolResponse({ functionResponses: responses });
                }
              },
              onerror: (err: unknown) => {
                this.appendTranscript(activeCallId, {
                  speaker: 'system',
                  text: `Voice stream error: ${err instanceof Error ? err.message : 'Connection interrupted'}`,
                });
              },
              onclose: () => {
                this.transitionCall(activeCallId, 'COMPLETED');
              },
            },
          });

          this.twilioLiveSessions.set(activeCallId, { geminiSession: liveSession, streamSid, twilioWs });
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: getOpeningGreetingTrigger(meta.agent.language) }] }],
            turnComplete: true,
          });
        } else if (msg.event === 'media' && msg.media?.payload && liveSession) {
          const pcm16k = mulaw8kToPcm16kBase64(msg.media.payload);
          if (pcm16k) {
            liveSession.sendRealtimeInput({
              audio: { data: pcm16k, mimeType: 'audio/pcm;rate=16000' },
            });
          }
        } else if (msg.event === 'stop') {
          this.transitionCall(activeCallId, 'COMPLETED');
        }
      } catch (err) {
        this.appendTranscript(activeCallId, {
          speaker: 'system',
          text: `Phone audio bridge warning: ${err instanceof Error ? err.message : 'Unexpected stream payload'}`,
        });
      }
    });

    twilioWs.on('close', () => {
      this.transitionCall(activeCallId, 'COMPLETED');
    });
  }
}

export const voiceSessionManager = new VoiceSessionManager();
