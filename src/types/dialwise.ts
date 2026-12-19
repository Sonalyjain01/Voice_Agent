export type NavModuleId =
  | 'dashboard'
  | 'organizations'
  | 'contacts'
  | 'agents'
  | 'playground'
  | 'knowledge'
  | 'workflows'
  | 'campaigns'
  | 'auto-calling'
  | 'live-calls'
  | 'call-history'
  | 'business-actions'
  | 'approvals'
  | 'integrations'
  | 'marketplace'
  | 'developer-portal'
  | 'widget-studio'
  | 'dev-docs'
  | 'analytics'
  | 'compliance'
  | 'audit-logs'
  | 'team'
  | 'usage-billing'
  | 'settings';

export type CallMode = 'real' | 'demo';
export type SegmentType = string;
export type LanguageCode = 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
export type AgentTemplateType = string;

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

export interface UserProfile {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'supervisor' | 'operator' | 'viewer';
  orgId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface OrgSettings {
  id: string;
  ownerId: string;
  orgName: string;
  timezone: string;
  callingWindowStart: string;
  callingWindowEnd: string;
  jurisdiction: string;
  dltEntityId?: string;
  recordingEnabled: boolean;
  disclosureText: string;
  defaultTelephonyProvider: 'twilio' | 'exotel' | 'sip' | 'demo';
  defaultVoiceModel?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VoiceAgent {
  id: string;
  ownerId: string;
  orgId?: string;
  industry?: string;
  jobRole?: string;
  version?: number;
  versionHistory?: {
    version: number;
    savedAt: string;
    greeting: string;
    instructions: string;
    voiceName: string;
  }[];
  name: string;
  templateType: AgentTemplateType;
  description?: string;
  segment: SegmentType;
  businessName: string;
  objective: string;
  voiceName: string;
  language: LanguageCode;
  personality?: string;
  speakingSpeed?: number;
  greeting: string;
  instructions: string;
  unknownAnswerFallback: string;
  maxCallDurationSec: number;
  silenceTimeoutSec?: number;
  allowedTools: string[];
  restrictedTools?: string[];
  approvalRequiredTools?: string[];
  validated: boolean;
  lastEvalScore?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface KnowledgeDoc {
  id: string;
  ownerId: string;
  orgId?: string;
  industry?: string;
  agentId: string;
  title: string;
  sourceType: string;
  content: string;
  version: number;
  status: 'processing' | 'indexed' | 'failed';
  chunkCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Contact {
  id: string;
  ownerId: string;
  orgId?: string;
  sourceSystem?: string;
  contactStatus?: string;
  nextFollowupDate?: string;
  attributes?: string;
  fullName: string;
  phone: string;
  email?: string;
  company?: string;
  segment: SegmentType;
  preferredLanguage: LanguageCode;
  consentStatus: 'granted' | 'pending' | 'revoked';
  suppressed: boolean;
  notes?: string;
  preferences?: string;
  lastCallOutcome?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SuppressionEntry {
  id: string;
  ownerId: string;
  orgId?: string;
  phone: string;
  reason: string;
  source: 'caller_opt_out' | 'manual_dnc' | 'national_dnc' | 'compliance_block';
  createdAt?: unknown;
}

export interface Campaign {
  id: string;
  ownerId: string;
  orgId?: string;
  industry?: string;
  businessCategory?: string;
  name: string;
  campaignType: string;
  agentId: string;
  agentName: string;
  objective: string;
  scriptPreview?: string;
  segmentCriteria?: string;
  mode: CallMode;
  status: 'draft' | 'active' | 'paused' | 'completed';
  contactIds: string[];
  callingHoursStart?: string;
  callingHoursEnd?: string;
  maxRetries: number;
  dailyCallLimit: number;
  estimatedCostUsd?: number;
  budgetCapUsd?: number;
  approvedBy?: string;
  approvedAt?: string;
  attemptedCount?: number;
  connectedCount?: number;
  completedCount?: number;
  convertedCount?: number;
  interestedCount?: number;
  appointmentsBooked?: number;
  callbacksScheduled?: number;
  optOutsCount?: number;
  escalationsCount?: number;
  excludedCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Organization {
  id: string;
  ownerId: string;
  name: string;
  industry: string;
  customDomainLabel?: string;
  description?: string;
  timezone: string;
  callingWindowStart: string;
  callingWindowEnd: string;
  jurisdiction: string;
  disclosureText: string;
  defaultTelephonyProvider: 'twilio' | 'exotel' | 'sip' | 'demo';
  planTier?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type WorkflowNodeType =
  | 'start_trigger'
  | 'schedule_trigger'
  | 'event_trigger'
  | 'contact_source'
  | 'contact_filter'
  | 'consent_validation'
  | 'condition'
  | 'ai_agent'
  | 'make_phone_call'
  | 'knowledge_retrieval'
  | 'execute_business_tool'
  | 'human_approval'
  | 'human_handoff'
  | 'wait_delay'
  | 'retry'
  | 'update_record'
  | 'send_notification'
  | 'end_workflow';

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  label: string;
  config: Record<string, string | number | boolean>;
}

export interface WorkflowDefinition {
  id: string;
  ownerId: string;
  orgId?: string;
  industry?: string;
  name: string;
  description?: string;
  triggerType: 'schedule' | 'event' | 'rule';
  enabled: boolean;
  version: number;
  nodes: WorkflowNode[];
  lastRunStatus?: string;
  lastRunAt?: string;
  runCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BusinessActionDefinition {
  id: string;
  ownerId: string;
  orgId?: string;
  industry?: string;
  name: string;
  displayName: string;
  category:
    | 'Customer Management'
    | 'Scheduling'
    | 'Sales & Marketing'
    | 'Finance'
    | 'Support'
    | 'HR'
    | 'Operations'
    | 'Custom Integration';
  description: string;
  requiresApproval: boolean;
  enabled: boolean;
  webhookUrl?: string;
  inputFields?: string[];
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActionRecord {
  id: string;
  ownerId: string;
  orgId?: string;
  industry?: string;
  callId?: string;
  workflowId?: string;
  actionName: string;
  category: string;
  contactName: string;
  summary: string;
  status: 'executed' | 'pending_approval' | 'completed' | 'cancelled' | 'failed';
  mode: CallMode;
  payloadJson?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface TranscriptLine {
  id: string;
  speaker: 'ai' | 'human' | 'operator' | 'system';
  text: string;
  timestamp: string;
  interrupted?: boolean;
}

export interface ToolExecutionEntry {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  status: 'executed' | 'requires_approval' | 'blocked' | 'error';
  result: Record<string, unknown>;
  timestamp: string;
}

export interface CallRecord {
  id: string;
  ownerId: string;
  orgId?: string;
  industry?: string;
  campaignId?: string;
  campaignName?: string;
  contactId?: string;
  contactName: string;
  contactPhoneMasked: string;
  segment?: string;
  agentId: string;
  agentName: string;
  mode: CallMode;
  provider: 'twilio' | 'exotel' | 'sip' | 'gemini_playground' | 'demo';
  providerCallId?: string;
  status: CallStatus;
  durationSec: number;
  outcome?: string;
  sentiment?: 'positive' | 'neutral' | 'negative' | 'unknown';
  intent?: string;
  summary?: string;
  humanTakeover: boolean;
  optOutDetected: boolean;
  transcript?: TranscriptLine[];
  toolExecutions?: ToolExecutionEntry[];
  extractedDetails?: string;
  operatorNotes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface BusinessOrder {
  id: string;
  ownerId: string;
  callId?: string;
  contactName: string;
  retailerName: string;
  itemsSummary: string;
  quantity: number;
  totalAmount: number;
  currency: string;
  status: 'pending_approval' | 'confirmed' | 'dispatched' | 'cancelled';
  mode: CallMode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SiteVisit {
  id: string;
  ownerId: string;
  callId?: string;
  leadName: string;
  propertyName: string;
  location?: string;
  budgetRange?: string;
  bhkPreference?: string;
  scheduledDate: string;
  status: 'scheduled' | 'completed' | 'rescheduled' | 'cancelled';
  mode: CallMode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VendorRecord {
  id: string;
  ownerId: string;
  vendorName: string;
  contactPerson: string;
  phone: string;
  category?: string;
  deliveryStatus: 'on_track' | 'delayed' | 'confirmed' | 'quote_pending';
  latestQuoteAmount?: number;
  expectedDeliveryDate?: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PurchaseOrder {
  id: string;
  ownerId: string;
  poNumber: string;
  vendorName: string;
  itemsSummary: string;
  amount: number;
  expectedDate?: string;
  status: 'draft' | 'pending_approval' | 'issued' | 'delivered' | 'delayed';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ApprovalRequest {
  id: string;
  ownerId: string;
  callId?: string;
  requestType:
    | 'high_value_order'
    | 'discount_request'
    | 'price_increase'
    | 'special_commitment'
    | 'callback_escalation';
  title: string;
  details: string;
  requestedByAgent?: string;
  amount?: number;
  status: 'pending' | 'approved' | 'rejected';
  decisionNote?: string;
  decidedBy?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FollowupTask {
  id: string;
  ownerId: string;
  callId?: string;
  contactName: string;
  reason: string;
  dueDate?: string;
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'open' | 'in_progress' | 'done';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ComplianceEvent {
  id: string;
  ownerId: string;
  eventType:
    | 'opt_out_detected'
    | 'dnc_blocked'
    | 'consent_missing'
    | 'outside_calling_hours'
    | 'provider_unconfigured'
    | 'call_authorized';
  contactName?: string;
  phoneMasked?: string;
  detail: string;
  createdAt?: unknown;
}

export interface AuditLog {
  id: string;
  ownerId: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  detail: string;
  createdAt?: unknown;
}

export interface LiveOpsCall {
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
  provider: 'twilio' | 'exotel' | 'sip' | 'gemini_playground' | 'demo';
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
  transcript: TranscriptLine[];
  toolExecutions: ToolExecutionEntry[];
  operatorNotes: string;
}

export type AutomationTriggerType =
  | 'new_contact_registered'
  | 'scheduled_campaign'
  | 'unanswered_retry'
  | 'callback_due'
  | 'crm_webhook';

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

export const ALL_DIALWISE_TOOLS = [
  'get_product_details',
  'search_products',
  'get_property_details',
  'check_property_availability',
  'schedule_site_visit',
  'create_order',
  'check_order_status',
  'check_delivery_status',
  'create_vendor_quote_request',
  'create_approval_request',
  'schedule_callback',
  'send_authorized_brochure',
  'send_authorized_payment_link',
  'create_customer_feedback',
  'create_followup_task',
  'transfer_to_human',
] as const;

export interface AiCampaignPlan {
  campaignName: string;
  businessCategory: string;
  campaignType: string;
  objective: string;
  suggestedAgentId: string;
  suggestedAgentName: string;
  conversationScript: string;
  audienceFilter: {
    segment: string;
    language: string;
    keywordMatch: string;
    consentOnly: boolean;
    rationale: string;
  };
  recommendedSchedule: {
    callingHoursStart: string;
    callingHoursEnd: string;
    maxRetries: number;
    dailyCallLimit: number;
    cadenceNote: string;
  };
  authorizedTools: string[];
  complianceHighlights: string[];
  estimatedMinutesPerCall: number;
  requiresApproval: true;
  generatedBy: 'gemini' | 'fallback';
}

export interface DeveloperAppRecord {
  id: string;
  ownerId: string;
  orgId?: string;
  name: string;
  description?: string;
  platform?: string;
  websiteUrl?: string;
  integrationType?: string;
  environment: 'sandbox' | 'production';
  status: 'active' | 'revoked';
  publicKey: string;
  secretKeyPrefix: string;
  allowedOrigins: string[];
  scopes: string[];
  rateLimitPerMin: number;
  dailySessionQuota: number;
  monthlyBudgetUsd: number;
  totalRequests?: number;
  totalVoiceMinutes?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DeveloperWebhookRecord {
  id: string;
  ownerId: string;
  orgId?: string;
  appId: string;
  url: string;
  events: string[];
  signingSecretMasked: string;
  enabled: boolean;
  lastStatus?: string;
  lastDeliveredAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VoiceWidgetRecord {
  id: string;
  ownerId: string;
  orgId?: string;
  appId: string;
  name: string;
  agentId: string;
  agentName: string;
  buttonLabel: string;
  greeting: string;
  brandColor: string;
  position: 'bottom-right' | 'bottom-left';
  avatarInitials: string;
  languages: LanguageCode[];
  allowedOrigins: string[];
  maxSessionDurationSec: number;
  dailySessionLimit: number;
  enabled: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MarketplaceConnectorRecord {
  id: string;
  ownerId: string;
  orgId?: string;
  connectorSlug: string;
  displayName: string;
  category:
    | 'CRM'
    | 'ERP'
    | 'HRMS'
    | 'Booking'
    | 'Payments'
    | 'Calendar'
    | 'Support'
    | 'E-Commerce'
    | 'Communication'
    | 'Custom REST API'
    | 'Webhooks';
  status: 'connected' | 'disconnected';
  endpointUrl?: string;
  authType: 'oauth2' | 'api_key_secret_manager' | 'webhook_hmac' | 'bearer_server_env';
  scopes: string[];
  syncDirection: 'inbound' | 'outbound' | 'bidirectional';
  lastSyncAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CommercialPricingConfig {
  planId: 'starter_saas' | 'growth_saas' | 'developer_payg' | 'enterprise' | 'white_label';
  planName: string;
  monthlyBaseUsd: number;
  voiceRatePerMinUsd: number;
  apiRatePer1kUsd: number;
  sdkSessionRateUsd: number;
  campaignFeePer100CallsUsd: number;
  monthlyBudgetCapUsd: number;
  autoPauseOnBudgetCap: boolean;
  whiteLabelBrandName?: string;
}

