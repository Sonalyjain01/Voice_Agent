export type CallMode = 'real' | 'demo';

export type TelephonyProviderId = 'twilio' | 'exotel' | 'sip' | 'gemini_playground' | 'demo';

export type CallStatus =
  | 'QUEUED'
  | 'VALIDATING'
  | 'INITIATING'
  | 'RINGING'
  | 'ANSWERED'
  | 'CONNECTING_AI'
  | 'CONVERSATION_ACTIVE'
  | 'COMPLETED'
  | 'BUSY'
  | 'NO_ANSWER'
  | 'FAILED'
  | 'CANCELLED'
  | 'TRANSFERRED'
  | 'ESCALATED';

export const TERMINAL_CALL_STATUSES: ReadonlySet<CallStatus> = new Set([
  'COMPLETED',
  'BUSY',
  'NO_ANSWER',
  'FAILED',
  'CANCELLED',
  'TRANSFERRED',
  'ESCALATED',
]);

export const VALID_CALL_TRANSITIONS: Record<CallStatus, CallStatus[]> = {
  QUEUED: ['VALIDATING', 'CANCELLED', 'FAILED'],
  VALIDATING: ['INITIATING', 'FAILED', 'CANCELLED'],
  INITIATING: ['RINGING', 'FAILED', 'CANCELLED'],
  RINGING: ['ANSWERED', 'BUSY', 'NO_ANSWER', 'FAILED', 'CANCELLED'],
  ANSWERED: ['CONNECTING_AI', 'TRANSFERRED', 'COMPLETED', 'FAILED'],
  CONNECTING_AI: ['CONVERSATION_ACTIVE', 'FAILED', 'TRANSFERRED', 'COMPLETED'],
  CONVERSATION_ACTIVE: ['COMPLETED', 'TRANSFERRED', 'ESCALATED', 'FAILED', 'CANCELLED'],
  COMPLETED: [],
  BUSY: [],
  NO_ANSWER: [],
  FAILED: [],
  CANCELLED: [],
  TRANSFERRED: [],
  ESCALATED: [],
};

export interface TranscriptEntry {
  id: string;
  speaker: 'ai' | 'human' | 'operator' | 'system';
  text: string;
  timestamp: string;
  interrupted?: boolean;
}

export interface ToolExecutionRecord {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: 'executed' | 'requires_approval' | 'blocked' | 'error';
  result: Record<string, unknown>;
  timestamp: string;
}

export interface AgentPayload {
  id: string;
  name: string;
  templateType: 'property_lead' | 'retail_order' | 'vendor_followup' | 'customer_feedback' | 'custom';
  businessName: string;
  segment: string;
  objective: string;
  voiceName: string;
  language: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
  personality?: string;
  greeting: string;
  instructions: string;
  unknownAnswerFallback: string;
  maxCallDurationSec: number;
  allowedTools: string[];
  restrictedTools?: string[];
  approvalRequiredTools?: string[];
  validated: boolean;
}

export interface KnowledgeDocPayload {
  id: string;
  title: string;
  sourceType: string;
  content: string;
  version?: number;
}

export interface ComplianceCheckInput {
  contactName: string;
  phone: string;
  consentStatus: 'granted' | 'pending' | 'revoked';
  suppressed: boolean;
  suppressionListPhones: string[];
  callingWindowStart: string;
  callingWindowEnd: string;
  timezone: string;
  nowIso?: string;
  campaignAuthorized: boolean;
  dailyCount?: number;
  dailyLimit?: number;
  agentValidated: boolean;
  disclosureText: string;
  mode: CallMode;
  provider: TelephonyProviderId;
  providerConfigured: boolean;
}

export interface ComplianceCheckItem {
  rule: string;
  passed: boolean;
  reason: string;
}

export interface ComplianceResult {
  allowed: boolean;
  checks: ComplianceCheckItem[];
  blockingReasons: string[];
  normalizedPhone: string;
  maskedPhone: string;
}

export interface LiveCallState {
  id: string;
  ownerId: string;
  direction?: 'outbound' | 'inbound';
  triggerSource?: string;
  campaignId?: string;
  campaignName?: string;
  contactId?: string;
  contactName: string;
  contactPhoneMasked: string;
  segment: string;
  agentId: string;
  agentName: string;
  mode: CallMode;
  provider: TelephonyProviderId;
  providerCallId?: string;
  status: CallStatus;
  startedAt: string;
  durationSec: number;
  humanTakeover: boolean;
  supportsLiveTakeover: boolean;
  takeoverLimitationReason?: string;
  muted: boolean;
  optOutDetected: boolean;
  intent: string;
  extractedDetails: Record<string, string>;
  transcript: TranscriptEntry[];
  toolExecutions: ToolExecutionRecord[];
  operatorNotes: string;
}

export type AutomationTriggerType =
  | 'new_contact_registered'
  | 'scheduled_campaign'
  | 'unanswered_retry'
  | 'callback_due'
  | 'crm_webhook';

export interface RegisteredContactInput {
  id: string;
  fullName: string;
  phone: string;
  segment: string;
  preferredLanguage?: string;
  consentStatus: 'granted' | 'pending' | 'revoked';
  suppressed: boolean;
  lastCallOutcome?: string;
}

export interface DetectedContactEvaluation {
  contactId: string;
  fullName: string;
  phoneMasked: string;
  segment: string;
  consentStatus: 'granted' | 'pending' | 'revoked';
  suppressed: boolean;
  eligible: boolean;
  blockingReasons: string[];
}

export interface SmartQueueItem {
  id: string;
  ownerId: string;
  contactId?: string;
  contactName: string;
  phone: string;
  phoneMasked: string;
  segment: string;
  agentId: string;
  agentName: string;
  campaignId?: string;
  campaignName?: string;
  triggerType: AutomationTriggerType;
  mode: CallMode;
  provider: 'twilio' | 'exotel' | 'sip' | 'demo';
  status:
    | 'queued'
    | 'dialing'
    | 'retry_scheduled'
    | 'callback_scheduled'
    | 'completed'
    | 'blocked'
    | 'cancelled'
    | 'exhausted';
  attempt: number;
  maxRetries: number;
  nextAttemptAt: string;
  lastCallId?: string;
  lastOutcome?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AutomationTriggerConfig {
  id: AutomationTriggerType;
  label: string;
  description: string;
  enabled: boolean;
  lastTriggeredAt?: string;
  triggeredCount: number;
}

export interface AutomationStateSnapshot {
  autoDialEnabled: boolean;
  retryDelaySec: number;
  maxConcurrentCalls: number;
  triggers: AutomationTriggerConfig[];
  queue: SmartQueueItem[];
}

