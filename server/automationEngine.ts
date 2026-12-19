import type {
  AgentPayload,
  AutomationStateSnapshot,
  AutomationTriggerConfig,
  AutomationTriggerType,
  CallMode,
  DetectedContactEvaluation,
  KnowledgeDocPayload,
  LiveCallState,
  RegisteredContactInput,
  SmartQueueItem,
  TelephonyProviderId,
} from './types.ts';
import { maskPhone, validateOutboundCall } from './complianceService.ts';
import { telephonyRegistry } from './telephonyProviders.ts';
import { voiceSessionManager } from './voiceSessionManager.ts';

export interface DetectEligibleParams {
  contacts: RegisteredContactInput[];
  segmentFilter?: string;
  suppressionListPhones: string[];
  callingWindowStart: string;
  callingWindowEnd: string;
  timezone: string;
  agentValidated: boolean;
  disclosureText: string;
  mode: CallMode;
  provider: 'twilio' | 'exotel' | 'sip' | 'demo';
  dailyCount?: number;
  dailyLimit?: number;
  excludeContactIds?: string[];
  nowIso?: string;
}

export interface DetectionSummary {
  totalDetected: number;
  eligibleCount: number;
  filteredCount: number;
  evaluations: DetectedContactEvaluation[];
}

/**
 * Automated Contact Detection Engine:
 * Scans registered contacts from the connected CRM/database and filters strictly
 * through the 8-rule compliance gate (consent, DNC suppression, calling hours,
 * phone validity, daily cap, validated agent, mandatory AI disclosure, provider readiness).
 * Never indiscriminately dials every registered number.
 */
export function detectEligibleContacts(params: DetectEligibleParams): DetectionSummary {
  const providerConfigured =
    params.provider === 'demo' ? true : telephonyRegistry[params.provider].isConfigured();
  const excluded = new Set(params.excludeContactIds || []);
  const evaluations: DetectedContactEvaluation[] = [];

  for (const contact of params.contacts) {
    if (params.segmentFilter && params.segmentFilter !== 'All' && contact.segment !== params.segmentFilter) {
      continue;
    }

    const compliance = validateOutboundCall({
      contactName: contact.fullName,
      phone: contact.phone,
      consentStatus: contact.consentStatus,
      suppressed: contact.suppressed,
      suppressionListPhones: params.suppressionListPhones,
      callingWindowStart: params.callingWindowStart,
      callingWindowEnd: params.callingWindowEnd,
      timezone: params.timezone,
      nowIso: params.nowIso,
      campaignAuthorized: true,
      dailyCount: params.dailyCount,
      dailyLimit: params.dailyLimit,
      agentValidated: params.agentValidated,
      disclosureText: params.disclosureText,
      mode: params.mode,
      provider: params.provider as TelephonyProviderId,
      providerConfigured,
    });

    const blockingReasons = [...compliance.blockingReasons];
    if (excluded.has(contact.id)) {
      blockingReasons.push('Contact is already queued or completed in this campaign');
    }

    evaluations.push({
      contactId: contact.id,
      fullName: contact.fullName,
      phoneMasked: compliance.maskedPhone || maskPhone(contact.phone),
      segment: contact.segment,
      consentStatus: contact.consentStatus,
      suppressed: contact.suppressed,
      eligible: blockingReasons.length === 0,
      blockingReasons,
    });
  }

  const eligibleCount = evaluations.filter((e) => e.eligible).length;
  return {
    totalDetected: evaluations.length,
    eligibleCount,
    filteredCount: evaluations.length - eligibleCount,
    evaluations,
  };
}

interface StoredQueueContext {
  item: SmartQueueItem;
  agent: AgentPayload;
  knowledgeDocs: KnowledgeDocPayload[];
  webhookBaseUrl: string;
}

/**
 * Autonomous Smart Call Queue, Retry Scheduler & Business Trigger Manager.
 */
class SmartCallQueueManager {
  private autoDialEnabled = true;
  private retryDelaySec = 15;
  private maxConcurrentCalls = 3;
  private queueMap = new Map<string, StoredQueueContext>();
  private callToQueueId = new Map<string, string>();
  private schedulerInterval: NodeJS.Timeout | null = null;

  private triggers: AutomationTriggerConfig[] = [
    {
      id: 'new_contact_registered',
      label: 'New Registered Contact Auto-Dial',
      description: 'Detects newly registered CRM leads with granted consent and enqueues immediate outreach.',
      enabled: true,
      triggeredCount: 0,
    },
    {
      id: 'scheduled_campaign',
      label: 'Scheduled Campaign Auto-Dispatcher',
      description: 'Automatically drains eligible campaign queue entries inside permitted calling windows.',
      enabled: true,
      triggeredCount: 0,
    },
    {
      id: 'unanswered_retry',
      label: 'Unanswered / Busy Smart Retry',
      description: 'Automatically reschedules eligible NO_ANSWER or BUSY calls up to the configured max retries.',
      enabled: true,
      triggeredCount: 0,
    },
    {
      id: 'callback_due',
      label: 'Scheduled Callback Executor',
      description: 'Triggers follow-up callbacks requested by customers or operators at their scheduled time.',
      enabled: true,
      triggeredCount: 0,
    },
    {
      id: 'crm_webhook',
      label: 'External CRM / Event Webhook Trigger',
      description: 'Receives business events (new booking, order delay, feedback request) via POST /api/automation/trigger-event.',
      enabled: true,
      triggeredCount: 0,
    },
  ];

  constructor() {
    this.startSchedulerLoop();
  }

  private startSchedulerLoop() {
    if (this.schedulerInterval) return;
    this.schedulerInterval = setInterval(() => {
      if (!this.autoDialEnabled) return;
      this.processDueQueueItems().catch(() => {
        // Keep background loop resilient
      });
    }, 2500);
    // Allow clean Node exit in tests
    if (typeof this.schedulerInterval.unref === 'function') {
      this.schedulerInterval.unref();
    }
  }

  getSnapshot(): AutomationStateSnapshot {
    return {
      autoDialEnabled: this.autoDialEnabled,
      retryDelaySec: this.retryDelaySec,
      maxConcurrentCalls: this.maxConcurrentCalls,
      triggers: this.triggers.map((t) => ({ ...t })),
      queue: Array.from(this.queueMap.values())
        .map((entry) => ({ ...entry.item }))
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  }

  private broadcast() {
    voiceSessionManager.broadcastOps({
      type: 'queue:snapshot',
      automation: this.getSnapshot(),
    });
  }

  setAutoDialEnabled(enabled: boolean) {
    this.autoDialEnabled = enabled;
    this.broadcast();
    if (enabled) {
      this.processDueQueueItems().catch(() => {});
    }
    return this.getSnapshot();
  }

  toggleTrigger(triggerId: AutomationTriggerType, enabled: boolean) {
    const found = this.triggers.find((t) => t.id === triggerId);
    if (found) {
      found.enabled = enabled;
      this.broadcast();
    }
    return this.getSnapshot();
  }

  markTriggerFired(triggerId: AutomationTriggerType) {
    const found = this.triggers.find((t) => t.id === triggerId);
    if (found) {
      found.triggeredCount += 1;
      found.lastTriggeredAt = new Date().toISOString();
    }
  }

  enqueueEligibleContact(params: {
    ownerId: string;
    contact: RegisteredContactInput;
    agent: AgentPayload;
    knowledgeDocs: KnowledgeDocPayload[];
    suppressionListPhones: string[];
    callingWindowStart: string;
    callingWindowEnd: string;
    timezone: string;
    disclosureText: string;
    mode: CallMode;
    provider: 'twilio' | 'exotel' | 'sip' | 'demo';
    triggerType: AutomationTriggerType;
    campaignId?: string;
    campaignName?: string;
    maxRetries?: number;
    delaySec?: number;
    webhookBaseUrl: string;
  }): { ok: boolean; item?: SmartQueueItem; blockingReasons: string[] } {
    const providerConfigured =
      params.provider === 'demo' ? true : telephonyRegistry[params.provider].isConfigured();

    const compliance = validateOutboundCall({
      contactName: params.contact.fullName,
      phone: params.contact.phone,
      consentStatus: params.contact.consentStatus,
      suppressed: params.contact.suppressed,
      suppressionListPhones: params.suppressionListPhones,
      callingWindowStart: params.callingWindowStart,
      callingWindowEnd: params.callingWindowEnd,
      timezone: params.timezone,
      campaignAuthorized: true,
      agentValidated: Boolean(params.agent.validated),
      disclosureText: params.disclosureText,
      mode: params.mode,
      provider: params.provider as TelephonyProviderId,
      providerConfigured,
    });

    if (!compliance.allowed) {
      return { ok: false, blockingReasons: compliance.blockingReasons };
    }

    const now = Date.now();
    const delayMs = Math.max(0, (params.delaySec || 0) * 1000);
    const id = `q_${now}_${Math.random().toString(36).slice(2, 7)}`;
    const item: SmartQueueItem = {
      id,
      ownerId: params.ownerId,
      contactId: params.contact.id,
      contactName: params.contact.fullName,
      phone: compliance.normalizedPhone,
      phoneMasked: compliance.maskedPhone,
      segment: params.contact.segment,
      agentId: params.agent.id,
      agentName: params.agent.name,
      campaignId: params.campaignId,
      campaignName: params.campaignName,
      triggerType: params.triggerType,
      mode: params.mode,
      provider: params.provider,
      status: delayMs > 0 ? 'callback_scheduled' : 'queued',
      attempt: 0,
      maxRetries: params.maxRetries ?? 2,
      nextAttemptAt: new Date(now + delayMs).toISOString(),
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };

    this.queueMap.set(id, {
      item,
      agent: params.agent,
      knowledgeDocs: params.knowledgeDocs,
      webhookBaseUrl: params.webhookBaseUrl,
    });
    this.markTriggerFired(params.triggerType);
    this.broadcast();

    if (this.autoDialEnabled && delayMs === 0) {
      this.processDueQueueItems().catch(() => {});
    }

    return { ok: true, item, blockingReasons: [] };
  }

  cancelQueueItem(queueId: string): boolean {
    const entry = this.queueMap.get(queueId);
    if (!entry) return false;
    entry.item.status = 'cancelled';
    entry.item.updatedAt = new Date().toISOString();
    this.broadcast();
    return true;
  }

  async forceDispatchQueueItem(queueId: string): Promise<{ ok: boolean; callId?: string; error?: string }> {
    const entry = this.queueMap.get(queueId);
    if (!entry) return { ok: false, error: 'Queue item not found.' };
    if (entry.item.status === 'cancelled' || entry.item.status === 'completed') {
      return { ok: false, error: `Cannot dispatch item in status ${entry.item.status}.` };
    }
    return this.dispatchSingleItem(entry);
  }

  /** Called automatically by VoiceSessionManager when any call reaches a terminal status. */
  handleCallTerminalState(call: LiveCallState) {
    const queueId = this.callToQueueId.get(call.id);
    if (!queueId) return;
    const entry = this.queueMap.get(queueId);
    if (!entry) return;

    const retryTrigger = this.triggers.find((t) => t.id === 'unanswered_retry');
    const canRetry =
      Boolean(retryTrigger?.enabled) &&
      !call.optOutDetected &&
      (call.status === 'NO_ANSWER' || call.status === 'BUSY') &&
      entry.item.attempt <= entry.item.maxRetries;

    if (canRetry) {
      entry.item.status = 'retry_scheduled';
      entry.item.lastOutcome = `${call.status} — auto-retry scheduled`;
      entry.item.nextAttemptAt = new Date(Date.now() + this.retryDelaySec * 1000).toISOString();
      entry.item.updatedAt = new Date().toISOString();
      this.markTriggerFired('unanswered_retry');
    } else if (call.status === 'COMPLETED' || call.status === 'TRANSFERRED') {
      entry.item.status = 'completed';
      entry.item.lastOutcome = call.optOutDetected ? 'Opted Out (Suppressed)' : call.status;
      entry.item.updatedAt = new Date().toISOString();
    } else if (entry.item.attempt > entry.item.maxRetries) {
      entry.item.status = 'exhausted';
      entry.item.lastOutcome = `${call.status} (Max retries reached)`;
      entry.item.updatedAt = new Date().toISOString();
    } else {
      entry.item.status = 'completed';
      entry.item.lastOutcome = call.status;
      entry.item.updatedAt = new Date().toISOString();
    }

    this.broadcast();
  }

  private async processDueQueueItems() {
    const activeDialingCount = Array.from(this.queueMap.values()).filter(
      (e) => e.item.status === 'dialing'
    ).length;
    if (activeDialingCount >= this.maxConcurrentCalls) return;

    const now = Date.now();
    const dueItems = Array.from(this.queueMap.values()).filter(
      (e) =>
        (e.item.status === 'queued' ||
          e.item.status === 'retry_scheduled' ||
          e.item.status === 'callback_scheduled') &&
        new Date(e.item.nextAttemptAt).getTime() <= now
    );

    const availableSlots = this.maxConcurrentCalls - activeDialingCount;
    for (const entry of dueItems.slice(0, availableSlots)) {
      await this.dispatchSingleItem(entry);
    }
  }

  private async dispatchSingleItem(
    entry: StoredQueueContext
  ): Promise<{ ok: boolean; callId?: string; error?: string }> {
    const { item, agent, knowledgeDocs, webhookBaseUrl } = entry;
    item.attempt += 1;
    item.status = 'dialing';
    item.updatedAt = new Date().toISOString();

    const callId = `call_auto_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    item.lastCallId = callId;
    this.callToQueueId.set(callId, item.id);

    const providerMeta = item.provider === 'demo' ? null : telephonyRegistry[item.provider];
    const liveCall: LiveCallState = {
      id: callId,
      ownerId: item.ownerId,
      direction: 'outbound',
      triggerSource: item.triggerType,
      campaignId: item.campaignId,
      campaignName: item.campaignName || `Auto-Trigger (${item.triggerType})`,
      contactId: item.contactId,
      contactName: item.contactName,
      contactPhoneMasked: item.phoneMasked,
      segment: item.segment,
      agentId: agent.id,
      agentName: agent.name,
      mode: item.mode,
      provider: item.mode === 'demo' ? 'demo' : (item.provider as TelephonyProviderId),
      status: 'QUEUED',
      startedAt: new Date().toISOString(),
      durationSec: 0,
      humanTakeover: false,
      supportsLiveTakeover: item.mode === 'demo' ? true : Boolean(providerMeta?.supportsHumanTakeover),
      takeoverLimitationReason:
        item.mode === 'real' && !providerMeta?.supportsHumanTakeover
          ? `${providerMeta?.displayName || item.provider} does not support live mid-call takeover.`
          : undefined,
      muted: false,
      optOutDetected: false,
      intent: `Autonomous outreach (${item.triggerType.replace(/_/g, ' ')})`,
      extractedDetails: {},
      transcript: [],
      toolExecutions: [],
      operatorNotes: '',
    };

    voiceSessionManager.registerCallSession(liveCall, agent, knowledgeDocs);
    this.broadcast();

    if (item.mode === 'demo') {
      voiceSessionManager.startDemoCallScenario(callId);
      return { ok: true, callId };
    }

    voiceSessionManager.transitionCall(callId, 'VALIDATING');
    const adapter = telephonyRegistry[item.provider as 'twilio' | 'exotel' | 'sip'];
    const result = await adapter.initiateCall({
      to: item.phone,
      callId,
      agentId: agent.id,
      webhookBaseUrl,
    });

    if (!result.ok) {
      voiceSessionManager.transitionCall(callId, 'FAILED');
      item.status = 'blocked';
      item.lastOutcome = result.error || 'Provider call initiation failed';
      item.updatedAt = new Date().toISOString();
      this.broadcast();
      return { ok: false, error: result.error };
    }

    voiceSessionManager.transitionCall(callId, 'INITIATING', {
      providerCallId: result.providerCallId,
    });
    return { ok: true, callId };
  }
}

export const smartCallQueue = new SmartCallQueueManager();
