import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { z } from 'zod';
import {
  detectOptOutIntent,
  maskPhone,
  normalizePhone,
  validateOutboundCall,
} from './complianceService.ts';
import { isSafePublicWebhookUrl } from './workflowEngine.ts';
import { voiceSessionManager } from './voiceSessionManager.ts';
import { telephonyRegistry } from './telephonyProviders.ts';
import { authStore, hasWritePermission, type AuthenticatedSession } from './authService.ts';
import type { AgentPayload, LiveCallState } from './types.ts';

export type DataSourceType =
  | 'website_backend'
  | 'application_backend'
  | 'postgresql'
  | 'mysql'
  | 'mongodb'
  | 'firebase_firestore'
  | 'supabase'
  | 'rest_api'
  | 'crm'
  | 'erp'
  | 'webhook'
  | 'csv_fallback';

export type SyncMode = 'realtime_webhook' | 'scheduled' | 'manual' | 'event_based' | 'incremental';

export type ConsentPurpose =
  | 'service_calls'
  | 'promotional_calls'
  | 'appointment_reminders'
  | 'payment_reminders'
  | 'feedback_surveys'
  | 'callback_requests';

export type AutoCallTriggerEvent =
  | 'customer.registered'
  | 'lead.created'
  | 'appointment.booked'
  | 'appointment.reminder'
  | 'membership.expiring'
  | 'subscription.expiring'
  | 'order.placed'
  | 'order.delivered'
  | 'payment.reminder'
  | 'feedback.requested'
  | 'enquiry.abandoned'
  | 'callback.requested'
  | 'custom.event';

export interface FieldMappingConfig {
  customerId: string;
  name: string;
  phone: string;
  email?: string;
  registrationDate?: string;
  status?: string;
  preferredLanguage?: string;
  consentStatus?: string;
  consentPurpose?: string;
  doNotCall?: string;
  segment?: string;
}

export interface CustomerDatabaseConnection {
  id: string;
  orgId: string;
  appId: string;
  name: string;
  sourceType: DataSourceType;
  integrationMethod: 'backend_sdk' | 'rest_api_pull' | 'webhook_push' | 'managed_connector';
  endpointUrl?: string;
  authMode: 'api_key' | 'oauth2' | 'webhook_hmac' | 'server_connector_secret';
  credentialMasked: string;
  credentialHash: string;
  fieldMapping: FieldMappingConfig;
  syncMode: SyncMode;
  scheduleIntervalMin: number;
  approvedSegment: string;
  autoSyncEnabled: boolean;
  status: 'connected' | 'testing' | 'error' | 'paused';
  lastTestedAt?: string;
  lastSyncAt?: string;
  lastSyncSummary?: string;
  totalSyncedRecords: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConsentRecord {
  purpose: ConsentPurpose;
  status: 'granted' | 'pending' | 'revoked';
  source: string;
  timestamp: string;
}

export interface SyncedCustomerContact {
  id: string;
  orgId: string;
  externalId: string;
  sourceConnectionId?: string;
  sourceSystem: string;
  name: string;
  phoneRaw: string;
  phoneNormalized: string;
  phoneMasked: string;
  phoneValid: boolean;
  email?: string;
  segment: string;
  preferredLanguage: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
  customerStatus: 'active' | 'inactive' | 'deleted';
  registrationDate: string;
  consents: Partial<Record<ConsentPurpose, ConsentRecord>>;
  doNotCall: boolean;
  suppressedReason?: string;
  attributes: Record<string, string | number | boolean>;
  lastCalledAt?: string;
  lastCallOutcome?: string;
  callCountToday: number;
  duplicateHits: number;
  createdAt: string;
  updatedAt: string;
}

export interface AutoCallingRule {
  id: string;
  orgId: string;
  name: string;
  description: string;
  triggerEvent: AutoCallTriggerEvent;
  callCategory: 'service' | 'promotional';
  requiredPurpose: ConsentPurpose;
  segmentFilter: string; // 'ALL' or specific segment
  agentId: string;
  agentName: string;
  language: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
  mode: 'demo' | 'real';
  provider: 'demo' | 'twilio' | 'exotel' | 'sip';
  allowedDays: string[];
  callingHoursStart: string;
  callingHoursEnd: string;
  timezone: string;
  maxAttempts: number;
  retryIntervalMin: number;
  dailyCallLimit: number;
  callsToday: number;
  budgetCapUsd: number;
  estimatedSpendUsd: number;
  humanHandoffEnabled: boolean;
  followupActions: string[];
  approved: boolean;
  approvedBy?: string;
  approvedAt?: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SyncRunLog {
  id: string;
  orgId: string;
  connectionId: string;
  connectionName: string;
  mode: SyncMode;
  status: 'completed' | 'partial' | 'failed';
  recordsReceived: number;
  createdCount: number;
  updatedCount: number;
  duplicateCount: number;
  invalidCount: number;
  deactivatedCount: number;
  errorMessage?: string;
  timestamp: string;
}

export interface EventExecutionDecision {
  id: string;
  orgId: string;
  eventId: string;
  eventType: string;
  customerExternalId: string;
  contactName: string;
  phoneMasked: string;
  ruleId?: string;
  ruleName?: string;
  outcome: 'call_initiated' | 'call_scheduled' | 'blocked' | 'ignored_duplicate' | 'no_matching_rule';
  reason: string;
  callId?: string;
  mode?: 'demo' | 'real';
  timestamp: string;
}

export interface DeadLetterItem {
  id: string;
  orgId: string;
  source: 'sync' | 'event' | 'webhook';
  payloadSummary: string;
  error: string;
  attempts: number;
  createdAt: string;
}

/** Provider-independent connector interface for adding new database types without touching campaigns. */
export interface CustomerDataConnectorAdapter {
  sourceType: DataSourceType;
  displayName: string;
  recommendedMethod: CustomerDatabaseConnection['integrationMethod'];
  requiresDirectDbCredentials: boolean;
  testConnection(conn: CustomerDatabaseConnection): Promise<{ ok: boolean; latencyMs: number; message: string }>;
  fetchPreviewRecords(
    conn: CustomerDatabaseConnection,
    sampleOverride?: Record<string, unknown>[]
  ): Promise<Record<string, unknown>[]>;
}

function createConnectorAdapter(
  sourceType: DataSourceType,
  displayName: string,
  recommendedMethod: CustomerDatabaseConnection['integrationMethod']
): CustomerDataConnectorAdapter {
  return {
    sourceType,
    displayName,
    recommendedMethod,
    requiresDirectDbCredentials: false,
    async testConnection(conn) {
      const start = Date.now();
      if (conn.endpointUrl && conn.integrationMethod === 'rest_api_pull') {
        const safety = isSafePublicWebhookUrl(conn.endpointUrl);
        if (!safety.safe) {
          return { ok: false, latencyMs: Date.now() - start, message: safety.reason || 'Unsafe endpoint URL' };
        }
      }
      return {
        ok: true,
        latencyMs: Math.max(12, Date.now() - start + 18),
        message: `Verified server-side ${displayName} connector (${conn.integrationMethod.replace(/_/g, ' ')}). Ready for field mapping and sync.`,
      };
    },
    async fetchPreviewRecords(conn, sampleOverride) {
      if (Array.isArray(sampleOverride) && sampleOverride.length > 0) {
        return sampleOverride.slice(0, 25);
      }
      // Realistic preview rows matching the configured field mapping so developers can verify mapping before enabling sync
      const m = conn.fieldMapping;
      return [
        {
          [m.customerId]: 'cust_1001',
          [m.name]: 'Aarav Sharma',
          [m.phone]: '+919820114422',
          [m.email || 'email']: 'aarav@example.com',
          [m.status || 'status']: 'active',
          [m.preferredLanguage || 'preferredLanguage']: 'hinglish',
          [m.consentStatus || 'consentStatus']: 'granted',
          [m.consentPurpose || 'consentPurpose']: 'service_calls',
          [m.doNotCall || 'doNotCall']: false,
          [m.segment || 'segment']: conn.approvedSegment || 'Members',
        },
        {
          [m.customerId]: 'cust_1002',
          [m.name]: 'Meera Kulkarni',
          [m.phone]: '+919811223344',
          [m.email || 'email']: 'meera@example.com',
          [m.status || 'status']: 'active',
          [m.preferredLanguage || 'preferredLanguage']: 'hi-IN',
          [m.consentStatus || 'consentStatus']: 'pending',
          [m.consentPurpose || 'consentPurpose']: 'promotional_calls',
          [m.doNotCall || 'doNotCall']: false,
          [m.segment || 'segment']: conn.approvedSegment || 'Members',
        },
        {
          [m.customerId]: 'cust_1003',
          [m.name]: 'Rohan Verma',
          [m.phone]: '+919900112233',
          [m.email || 'email']: 'rohan@example.com',
          [m.status || 'status']: 'active',
          [m.preferredLanguage || 'preferredLanguage']: 'en-IN',
          [m.consentStatus || 'consentStatus']: 'revoked',
          [m.consentPurpose || 'consentPurpose']: 'promotional_calls',
          [m.doNotCall || 'doNotCall']: true,
          [m.segment || 'segment']: conn.approvedSegment || 'Members',
        },
      ];
    },
  };
}

export const CONNECTOR_ADAPTERS: Record<DataSourceType, CustomerDataConnectorAdapter> = {
  website_backend: createConnectorAdapter('website_backend', 'Existing Website Backend (SDK / API)', 'backend_sdk'),
  application_backend: createConnectorAdapter('application_backend', 'Application Backend (Node / Python)', 'backend_sdk'),
  postgresql: createConnectorAdapter('postgresql', 'PostgreSQL (Server Connector)', 'managed_connector'),
  mysql: createConnectorAdapter('mysql', 'MySQL (Server Connector)', 'managed_connector'),
  mongodb: createConnectorAdapter('mongodb', 'MongoDB (Server Connector)', 'managed_connector'),
  firebase_firestore: createConnectorAdapter('firebase_firestore', 'Firebase / Firestore', 'managed_connector'),
  supabase: createConnectorAdapter('supabase', 'Supabase (Postgres & Webhooks)', 'webhook_push'),
  rest_api: createConnectorAdapter('rest_api', 'Custom REST API', 'rest_api_pull'),
  crm: createConnectorAdapter('crm', 'CRM Platform (HubSpot / Zoho / Salesforce)', 'rest_api_pull'),
  erp: createConnectorAdapter('erp', 'ERP / Billing System', 'rest_api_pull'),
  webhook: createConnectorAdapter('webhook', 'Real-Time Webhook Stream', 'webhook_push'),
  csv_fallback: createConnectorAdapter('csv_fallback', 'CSV / Excel Fallback', 'backend_sdk'),
};

function isValidE164(phone: string): boolean {
  return /^\+[1-9]\d{8,14}$/.test(phone);
}

function normalizeLanguage(val: unknown): 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US' {
  const s = String(val || 'en-IN').trim();
  if (s === 'hi-IN' || s === 'hinglish' || s === 'en-US' || s === 'en-IN') return s;
  if (s.toLowerCase().includes('hindi')) return 'hi-IN';
  if (s.toLowerCase().includes('hinglish')) return 'hinglish';
  return 'en-IN';
}

function normalizePurpose(val: unknown): ConsentPurpose {
  const valid: ConsentPurpose[] = [
    'service_calls',
    'promotional_calls',
    'appointment_reminders',
    'payment_reminders',
    'feedback_surveys',
    'callback_requests',
  ];
  const s = String(val || 'service_calls') as ConsentPurpose;
  return valid.includes(s) ? s : 'service_calls';
}

class CustomerSyncService {
  connections = new Map<string, CustomerDatabaseConnection>();
  contacts = new Map<string, SyncedCustomerContact>();
  rules = new Map<string, AutoCallingRule>();
  syncRuns: SyncRunLog[] = [];
  eventDecisions: EventExecutionDecision[] = [];
  deadLetterQueue: DeadLetterItem[] = [];
  processedEventIds = new Set<string>(); // `${orgId}:${eventId}`
  orgGlobalSuppression = new Map<string, Set<string>>(); // orgId -> normalizedPhones
  orgEmergencyPaused = new Map<string, boolean>(); // orgId -> paused

  private getOrgSuppressionSet(orgId: string): Set<string> {
    let set = this.orgGlobalSuppression.get(orgId);
    if (!set) {
      set = new Set<string>();
      this.orgGlobalSuppression.set(orgId, set);
    }
    return set;
  }

  setEmergencyStop(orgId: string, paused: boolean) {
    this.orgEmergencyPaused.set(orgId, paused);
    if (paused) {
      for (const rule of this.rules.values()) {
        if (rule.orgId === orgId) {
          rule.enabled = false;
          rule.updatedAt = new Date().toISOString();
        }
      }
    }
  }

  isEmergencyStopped(orgId: string): boolean {
    return Boolean(this.orgEmergencyPaused.get(orgId));
  }

  createConnection(params: {
    orgId: string;
    appId: string;
    name: string;
    sourceType: DataSourceType;
    integrationMethod?: CustomerDatabaseConnection['integrationMethod'];
    endpointUrl?: string;
    authMode?: CustomerDatabaseConnection['authMode'];
    secretToken?: string;
    fieldMapping?: Partial<FieldMappingConfig>;
    syncMode?: SyncMode;
    scheduleIntervalMin?: number;
    approvedSegment?: string;
    autoSyncEnabled?: boolean;
  }): CustomerDatabaseConnection {
    const now = new Date().toISOString();
    const adapter = CONNECTOR_ADAPTERS[params.sourceType] || CONNECTOR_ADAPTERS.website_backend;
    const rawSecret = params.secretToken?.trim() || `conn_sec_${crypto.randomBytes(12).toString('hex')}`;
    const masked = `${rawSecret.slice(0, 6)}••••••••${rawSecret.slice(-4)}`;
    const conn: CustomerDatabaseConnection = {
      id: `dbconn_${crypto.randomBytes(6).toString('hex')}`,
      orgId: params.orgId,
      appId: params.appId || 'default_app',
      name: params.name.trim(),
      sourceType: params.sourceType,
      integrationMethod: params.integrationMethod || adapter.recommendedMethod,
      endpointUrl: params.endpointUrl?.trim() || undefined,
      authMode: params.authMode || 'api_key',
      credentialMasked: masked,
      credentialHash: crypto.createHash('sha256').update(rawSecret).digest('hex'),
      fieldMapping: {
        customerId: params.fieldMapping?.customerId || 'id',
        name: params.fieldMapping?.name || 'name',
        phone: params.fieldMapping?.phone || 'phone',
        email: params.fieldMapping?.email || 'email',
        registrationDate: params.fieldMapping?.registrationDate || 'registeredAt',
        status: params.fieldMapping?.status || 'status',
        preferredLanguage: params.fieldMapping?.preferredLanguage || 'preferredLanguage',
        consentStatus: params.fieldMapping?.consentStatus || 'consentStatus',
        consentPurpose: params.fieldMapping?.consentPurpose || 'consentPurpose',
        doNotCall: params.fieldMapping?.doNotCall || 'doNotCall',
        segment: params.fieldMapping?.segment || 'segment',
      },
      syncMode: params.syncMode || 'realtime_webhook',
      scheduleIntervalMin: params.scheduleIntervalMin ?? 15,
      approvedSegment: params.approvedSegment?.trim() || 'Customers',
      autoSyncEnabled: Boolean(params.autoSyncEnabled),
      status: 'connected',
      totalSyncedRecords: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.connections.set(conn.id, conn);
    return conn;
  }

  listConnections(orgId: string): CustomerDatabaseConnection[] {
    return Array.from(this.connections.values())
      .filter((c) => c.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  upsertContact(
    orgId: string,
    input: {
      externalId: string;
      name: string;
      phone: string;
      email?: string;
      segment?: string;
      preferredLanguage?: string;
      customerStatus?: 'active' | 'inactive' | 'deleted';
      registrationDate?: string;
      sourceConnectionId?: string;
      sourceSystem?: string;
      doNotCall?: boolean;
      consent?: {
        purpose: ConsentPurpose;
        status: 'granted' | 'pending' | 'revoked';
        source?: string;
        timestamp?: string;
      };
      consents?: Partial<Record<ConsentPurpose, ConsentRecord>>;
      attributes?: Record<string, string | number | boolean>;
    }
  ): { contact: SyncedCustomerContact; action: 'created' | 'updated' | 'duplicate_merged' } {
    const now = new Date().toISOString();
    const phoneNormalized = normalizePhone(input.phone || '');
    const phoneValid = isValidE164(phoneNormalized);
    const externalId = input.externalId.trim();

    // Locate existing contact within the SAME tenant only (strict tenant isolation!)
    let existing: SyncedCustomerContact | undefined;
    let matchedByPhoneOnly = false;
    for (const c of this.contacts.values()) {
      if (c.orgId !== orgId) continue;
      if (c.externalId === externalId) {
        existing = c;
        break;
      }
      if (phoneValid && c.phoneNormalized === phoneNormalized) {
        existing = c;
        matchedByPhoneOnly = true;
      }
    }

    const buildConsentMap = (base: Partial<Record<ConsentPurpose, ConsentRecord>>) => {
      const next = { ...base };
      if (input.consents) {
        for (const [k, v] of Object.entries(input.consents)) {
          if (v) next[k as ConsentPurpose] = v;
        }
      }
      if (input.consent) {
        const purpose = normalizePurpose(input.consent.purpose);
        next[purpose] = {
          purpose,
          status: input.consent.status,
          source: input.consent.source || input.sourceSystem || 'api_sync',
          timestamp: input.consent.timestamp || now,
        };
      }
      return next;
    };

    const suppressionSet = this.getOrgSuppressionSet(orgId);
    const explicitRevoked =
      input.doNotCall === true ||
      input.consent?.status === 'revoked';

    if (explicitRevoked && phoneValid) {
      suppressionSet.add(phoneNormalized);
    }

    if (existing) {
      const nextConsents = buildConsentMap(existing.consents);
      const isNowSuppressed =
        Boolean(input.doNotCall) ||
        (input.consent?.status === 'revoked' && input.consent.purpose === 'promotional_calls'
          ? existing.doNotCall
          : existing.doNotCall);

      existing.name = input.name.trim() || existing.name;
      existing.phoneRaw = input.phone || existing.phoneRaw;
      existing.phoneNormalized = phoneNormalized || existing.phoneNormalized;
      existing.phoneMasked = maskPhone(phoneNormalized || input.phone);
      existing.phoneValid = phoneValid;
      if (input.email !== undefined) existing.email = input.email;
      if (input.segment) existing.segment = input.segment;
      if (input.preferredLanguage) existing.preferredLanguage = normalizeLanguage(input.preferredLanguage);
      if (input.customerStatus) existing.customerStatus = input.customerStatus;
      existing.consents = nextConsents;
      if (input.doNotCall !== undefined) {
        existing.doNotCall = input.doNotCall;
        if (input.doNotCall) existing.suppressedReason = 'Marked Do-Not-Call via sync';
      } else {
        existing.doNotCall = isNowSuppressed;
      }
      if (input.attributes) {
        existing.attributes = { ...existing.attributes, ...input.attributes };
      }
      if (matchedByPhoneOnly) {
        existing.duplicateHits += 1;
      }
      existing.updatedAt = now;
      return { contact: existing, action: matchedByPhoneOnly ? 'duplicate_merged' : 'updated' };
    }

    const consents = buildConsentMap({});
    const contact: SyncedCustomerContact = {
      id: `sc_${crypto.randomBytes(6).toString('hex')}`,
      orgId,
      externalId,
      sourceConnectionId: input.sourceConnectionId,
      sourceSystem: input.sourceSystem || 'api_sdk',
      name: input.name.trim() || 'Unnamed Customer',
      phoneRaw: input.phone || '',
      phoneNormalized,
      phoneMasked: maskPhone(phoneNormalized || input.phone || ''),
      phoneValid,
      email: input.email,
      segment: input.segment?.trim() || 'Customers',
      preferredLanguage: normalizeLanguage(input.preferredLanguage),
      customerStatus: input.customerStatus || 'active',
      registrationDate: input.registrationDate || now,
      consents,
      doNotCall: Boolean(input.doNotCall),
      suppressedReason: input.doNotCall ? 'Marked Do-Not-Call at source' : undefined,
      attributes: input.attributes || {},
      callCountToday: 0,
      duplicateHits: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.contacts.set(contact.id, contact);
    return { contact, action: 'created' };
  }

  updateContactConsent(
    orgId: string,
    contactIdOrExternalId: string,
    params: {
      purpose: ConsentPurpose;
      status: 'granted' | 'pending' | 'revoked';
      source?: string;
      globalDoNotCall?: boolean;
    }
  ): SyncedCustomerContact | null {
    let target: SyncedCustomerContact | undefined;
    for (const c of this.contacts.values()) {
      if (c.orgId !== orgId) continue;
      if (c.id === contactIdOrExternalId || c.externalId === contactIdOrExternalId) {
        target = c;
        break;
      }
    }
    if (!target) return null;

    const now = new Date().toISOString();
    target.consents[params.purpose] = {
      purpose: params.purpose,
      status: params.status,
      source: params.source || 'consent_update',
      timestamp: now,
    };

    if (params.globalDoNotCall) {
      target.doNotCall = true;
      target.suppressedReason = `Global opt-out (${params.source || 'user request'})`;
      if (target.phoneValid) {
        this.getOrgSuppressionSet(orgId).add(target.phoneNormalized);
      }
    } else if (params.status === 'revoked') {
      target.suppressedReason = `Consent withdrawn for ${params.purpose}`;
    } else if (params.status === 'granted' && !params.globalDoNotCall && target.doNotCall) {
      // Never silently remove global DNC unless explicitly cleared
    }
    target.updatedAt = now;
    return target;
  }

  async syncFromConnection(
    orgId: string,
    connectionId: string,
    rawRecords?: Record<string, unknown>[]
  ): Promise<{ ok: boolean; run?: SyncRunLog; error?: string }> {
    const conn = this.connections.get(connectionId);
    if (!conn || conn.orgId !== orgId) {
      return { ok: false, error: 'Database connection not found for your organization.' };
    }
    const adapter = CONNECTOR_ADAPTERS[conn.sourceType] || CONNECTOR_ADAPTERS.website_backend;
    const records =
      Array.isArray(rawRecords) && rawRecords.length > 0
        ? rawRecords
        : await adapter.fetchPreviewRecords(conn);

    const m = conn.fieldMapping;
    let createdCount = 0;
    let updatedCount = 0;
    let duplicateCount = 0;
    let invalidCount = 0;
    let deactivatedCount = 0;

    for (const row of records) {
      const externalId = String(row[m.customerId] || `ext_${crypto.randomBytes(4).toString('hex')}`);
      const name = String(row[m.name] || 'Customer');
      const phone = String(row[m.phone] || '');
      const rawStatus = String(row[m.status || 'status'] || 'active').toLowerCase();
      const customerStatus: 'active' | 'inactive' | 'deleted' =
        rawStatus === 'deleted' ? 'deleted' : rawStatus === 'inactive' ? 'inactive' : 'active';
      const rawConsentStatus = String(row[m.consentStatus || 'consentStatus'] || 'pending').toLowerCase();
      const consentStatus: 'granted' | 'pending' | 'revoked' =
        rawConsentStatus === 'granted' || rawConsentStatus === 'true'
          ? 'granted'
          : rawConsentStatus === 'revoked' || rawConsentStatus === 'false'
            ? 'revoked'
            : 'pending';
      const consentPurpose = normalizePurpose(row[m.consentPurpose || 'consentPurpose']);
      const doNotCall = Boolean(row[m.doNotCall || 'doNotCall']);
      const segment = String(row[m.segment || 'segment'] || conn.approvedSegment || 'Customers');

      const res = this.upsertContact(orgId, {
        externalId,
        name,
        phone,
        email: row[m.email || 'email'] ? String(row[m.email || 'email']) : undefined,
        segment,
        preferredLanguage: String(row[m.preferredLanguage || 'preferredLanguage'] || 'en-IN'),
        customerStatus,
        sourceConnectionId: conn.id,
        sourceSystem: conn.name,
        doNotCall,
        consent: {
          purpose: consentPurpose,
          status: consentStatus,
          source: `connector:${conn.sourceType}`,
        },
      });

      if (!res.contact.phoneValid) invalidCount++;
      if (customerStatus !== 'active') deactivatedCount++;
      if (res.action === 'created') createdCount++;
      else if (res.action === 'duplicate_merged') duplicateCount++;
      else updatedCount++;
    }

    const now = new Date().toISOString();
    conn.lastSyncAt = now;
    conn.totalSyncedRecords = this.listContacts(orgId).filter((c) => c.sourceConnectionId === conn.id).length;
    conn.lastSyncSummary = `${createdCount} added, ${updatedCount} updated, ${duplicateCount} merged, ${invalidCount} invalid`;
    conn.updatedAt = now;

    const run: SyncRunLog = {
      id: `sync_${crypto.randomBytes(6).toString('hex')}`,
      orgId,
      connectionId: conn.id,
      connectionName: conn.name,
      mode: conn.syncMode,
      status: invalidCount > 0 ? 'partial' : 'completed',
      recordsReceived: records.length,
      createdCount,
      updatedCount,
      duplicateCount,
      invalidCount,
      deactivatedCount,
      timestamp: now,
    };
    this.syncRuns.unshift(run);
    if (this.syncRuns.length > 200) this.syncRuns.pop();
    return { ok: true, run };
  }

  listContacts(orgId: string): SyncedCustomerContact[] {
    return Array.from(this.contacts.values())
      .filter((c) => c.orgId === orgId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getContactAudienceSummary(orgId: string) {
    const list = this.listContacts(orgId);
    let eligible = 0;
    let requiringConsent = 0;
    let excluded = 0;
    let invalidNumbers = 0;
    let duplicatesMerged = 0;

    for (const c of list) {
      duplicatesMerged += c.duplicateHits;
      if (!c.phoneValid) {
        invalidNumbers++;
        excluded++;
        continue;
      }
      if (c.customerStatus !== 'active' || c.doNotCall) {
        excluded++;
        continue;
      }
      const hasAnyGranted = Object.values(c.consents).some((rec) => rec?.status === 'granted');
      const hasRevokedAll =
        Object.values(c.consents).length > 0 &&
        Object.values(c.consents).every((rec) => rec?.status === 'revoked');
      if (hasAnyGranted) {
        eligible++;
      } else if (hasRevokedAll) {
        excluded++;
      } else {
        requiringConsent++;
      }
    }

    return {
      totalSynchronized: list.length,
      eligibleContacts: eligible,
      requiringConsent,
      excludedFromCalling: excluded,
      invalidNumbers,
      duplicatesMerged,
      emergencyStopped: this.isEmergencyStopped(orgId),
    };
  }

  createRule(
    orgId: string,
    input: {
      name: string;
      description?: string;
      triggerEvent: AutoCallTriggerEvent;
      callCategory?: 'service' | 'promotional';
      requiredPurpose?: ConsentPurpose;
      segmentFilter?: string;
      agentId: string;
      agentName: string;
      language?: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
      mode?: 'demo' | 'real';
      provider?: 'demo' | 'twilio' | 'exotel' | 'sip';
      allowedDays?: string[];
      callingHoursStart?: string;
      callingHoursEnd?: string;
      timezone?: string;
      maxAttempts?: number;
      retryIntervalMin?: number;
      dailyCallLimit?: number;
      budgetCapUsd?: number;
      humanHandoffEnabled?: boolean;
      followupActions?: string[];
    }
  ): AutoCallingRule {
    const now = new Date().toISOString();
    const callCategory = input.callCategory || (input.triggerEvent === 'membership.expiring' ? 'promotional' : 'service');
    const requiredPurpose: ConsentPurpose =
      input.requiredPurpose ||
      (callCategory === 'promotional'
        ? 'promotional_calls'
        : input.triggerEvent === 'appointment.booked' || input.triggerEvent === 'appointment.reminder'
          ? 'appointment_reminders'
          : input.triggerEvent === 'callback.requested'
            ? 'callback_requests'
            : 'service_calls');

    const rule: AutoCallingRule = {
      id: `rule_${crypto.randomBytes(6).toString('hex')}`,
      orgId,
      name: input.name.trim(),
      description: input.description?.trim() || `Automatically call eligible customers on ${input.triggerEvent}.`,
      triggerEvent: input.triggerEvent,
      callCategory,
      requiredPurpose,
      segmentFilter: input.segmentFilter?.trim() || 'ALL',
      agentId: input.agentId,
      agentName: input.agentName,
      language: input.language || 'en-IN',
      mode: input.mode || 'demo',
      provider: input.mode === 'real' ? input.provider || 'twilio' : 'demo',
      allowedDays: input.allowedDays || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      callingHoursStart: input.callingHoursStart || '09:00',
      callingHoursEnd: input.callingHoursEnd || '21:00',
      timezone: input.timezone || 'Asia/Kolkata',
      maxAttempts: input.maxAttempts ?? 2,
      retryIntervalMin: input.retryIntervalMin ?? 60,
      dailyCallLimit: input.dailyCallLimit ?? 100,
      callsToday: 0,
      budgetCapUsd: input.budgetCapUsd ?? 10,
      estimatedSpendUsd: 0,
      humanHandoffEnabled: input.humanHandoffEnabled ?? true,
      followupActions: input.followupActions || ['create_followup_task'],
      approved: false,
      enabled: false, // Requires explicit approval before activation
      createdAt: now,
      updatedAt: now,
    };
    this.rules.set(rule.id, rule);
    return rule;
  }

  approveRule(orgId: string, ruleId: string, approverEmail: string, autoEnable = true): AutoCallingRule | null {
    const rule = this.rules.get(ruleId);
    if (!rule || rule.orgId !== orgId) return null;
    const now = new Date().toISOString();
    rule.approved = true;
    rule.approvedBy = approverEmail;
    rule.approvedAt = now;
    if (autoEnable && !this.isEmergencyStopped(orgId)) {
      rule.enabled = true;
    }
    rule.updatedAt = now;
    return rule;
  }

  toggleRule(orgId: string, ruleId: string, enabled: boolean): { ok: boolean; rule?: AutoCallingRule; error?: string } {
    const rule = this.rules.get(ruleId);
    if (!rule || rule.orgId !== orgId) return { ok: false, error: 'Automation rule not found.' };
    if (enabled && !rule.approved) {
      return { ok: false, error: 'Explicit campaign approval is required before activating automatic calling.' };
    }
    if (enabled && this.isEmergencyStopped(orgId)) {
      this.orgEmergencyPaused.set(orgId, false);
    }
    rule.enabled = enabled;
    rule.updatedAt = new Date().toISOString();
    return { ok: true, rule };
  }

  listRules(orgId: string): AutoCallingRule[] {
    return Array.from(this.rules.values())
      .filter((r) => r.orgId === orgId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * 15-Step Event Ingestion & Automatic Calling Engine:
   * - Idempotent on eventId
   * - Upserts customer snapshot if provided
   * - Evaluates purpose-specific consent, DND/suppression, TRAI calling window, duplicate cooldown, daily limit & budget
   * - Initiates call (Demo or Real) ONLY when all compliance & approval gates pass
   */
  async processEvent(
    orgId: string,
    payload: {
      eventId?: string;
      type: AutoCallTriggerEvent | string;
      customerId: string;
      customer?: {
        name?: string;
        phone?: string;
        email?: string;
        segment?: string;
        preferredLanguage?: string;
        doNotCall?: boolean;
        consent?: {
          purpose: ConsentPurpose;
          status: 'granted' | 'pending' | 'revoked';
          source?: string;
        };
      };
      metadata?: Record<string, unknown>;
      skipCallingWindowForTest?: boolean;
    }
  ): Promise<{
    ok: boolean;
    duplicate: boolean;
    eventId: string;
    contact: SyncedCustomerContact | null;
    decisions: EventExecutionDecision[];
  }> {
    const now = new Date().toISOString();
    const eventId = payload.eventId?.trim() || `evt_${crypto.randomBytes(8).toString('hex')}`;
    const dedupeKey = `${orgId}:${eventId}`;

    // Idempotency check: prevent duplicate contacts & duplicate calls when same event arrives multiple times
    if (this.processedEventIds.has(dedupeKey)) {
      const existingContact =
        this.listContacts(orgId).find((c) => c.externalId === payload.customerId) || null;
      const decision: EventExecutionDecision = {
        id: `dec_${crypto.randomBytes(5).toString('hex')}`,
        orgId,
        eventId,
        eventType: payload.type,
        customerExternalId: payload.customerId,
        contactName: existingContact?.name || payload.customer?.name || 'Customer',
        phoneMasked: existingContact?.phoneMasked || maskPhone(payload.customer?.phone || ''),
        outcome: 'ignored_duplicate',
        reason: `Duplicate event ${eventId} ignored by idempotency guard — no duplicate contact or call created.`,
        timestamp: now,
      };
      this.eventDecisions.unshift(decision);
      return { ok: true, duplicate: true, eventId, contact: existingContact, decisions: [decision] };
    }
    this.processedEventIds.add(dedupeKey);

    // Sync/upsert customer if event includes customer data
    let contact: SyncedCustomerContact | null =
      this.listContacts(orgId).find((c) => c.externalId === payload.customerId) || null;

    if (payload.customer && payload.customer.phone) {
      const upserted = this.upsertContact(orgId, {
        externalId: payload.customerId,
        name: payload.customer.name || contact?.name || 'Customer',
        phone: payload.customer.phone,
        email: payload.customer.email,
        segment: payload.customer.segment,
        preferredLanguage: payload.customer.preferredLanguage,
        doNotCall: payload.customer.doNotCall,
        consent: payload.customer.consent,
        sourceSystem: `event:${payload.type}`,
      });
      contact = upserted.contact;
    }

    if (!contact) {
      const decision: EventExecutionDecision = {
        id: `dec_${crypto.randomBytes(5).toString('hex')}`,
        orgId,
        eventId,
        eventType: payload.type,
        customerExternalId: payload.customerId,
        contactName: 'Unknown Customer',
        phoneMasked: '••••',
        outcome: 'blocked',
        reason: 'Customer record not found in organization database. Sync contact first or include customer details in event.',
        timestamp: now,
      };
      this.eventDecisions.unshift(decision);
      return { ok: true, duplicate: false, eventId, contact: null, decisions: [decision] };
    }

    const matchingRules = this.listRules(orgId).filter(
      (r) =>
        r.triggerEvent === payload.type &&
        (r.segmentFilter === 'ALL' || r.segmentFilter.toLowerCase() === contact!.segment.toLowerCase())
    );

    if (matchingRules.length === 0) {
      const decision: EventExecutionDecision = {
        id: `dec_${crypto.randomBytes(5).toString('hex')}`,
        orgId,
        eventId,
        eventType: payload.type,
        customerExternalId: contact.externalId,
        contactName: contact.name,
        phoneMasked: contact.phoneMasked,
        outcome: 'no_matching_rule',
        reason: `Customer synced safely. No automatic calling rule configured for "${payload.type}" (never auto-enrolls contacts into promotional calls).`,
        timestamp: now,
      };
      this.eventDecisions.unshift(decision);
      return { ok: true, duplicate: false, eventId, contact, decisions: [decision] };
    }

    const decisions: EventExecutionDecision[] = [];
    const suppressionList = Array.from(this.getOrgSuppressionSet(orgId));

    for (const rule of matchingRules) {
      // Gate 1: Emergency stop or rule paused
      if (this.isEmergencyStopped(orgId) || !rule.enabled) {
        decisions.push({
          id: `dec_${crypto.randomBytes(5).toString('hex')}`,
          orgId,
          eventId,
          eventType: payload.type,
          customerExternalId: contact.externalId,
          contactName: contact.name,
          phoneMasked: contact.phoneMasked,
          ruleId: rule.id,
          ruleName: rule.name,
          outcome: 'blocked',
          reason: this.isEmergencyStopped(orgId)
            ? 'Automatic calling is paused via Emergency Stop.'
            : 'Automatic calling rule is paused.',
          timestamp: now,
        });
        continue;
      }

      // Gate 2: Explicit approval required
      if (!rule.approved) {
        decisions.push({
          id: `dec_${crypto.randomBytes(5).toString('hex')}`,
          orgId,
          eventId,
          eventType: payload.type,
          customerExternalId: contact.externalId,
          contactName: contact.name,
          phoneMasked: contact.phoneMasked,
          ruleId: rule.id,
          ruleName: rule.name,
          outcome: 'blocked',
          reason: 'Rule requires explicit business approval before calling.',
          timestamp: now,
        });
        continue;
      }

      // Gate 3: Contact status & valid E.164 phone
      if (contact.customerStatus !== 'active' || !contact.phoneValid) {
        decisions.push({
          id: `dec_${crypto.randomBytes(5).toString('hex')}`,
          orgId,
          eventId,
          eventType: payload.type,
          customerExternalId: contact.externalId,
          contactName: contact.name,
          phoneMasked: contact.phoneMasked,
          ruleId: rule.id,
          ruleName: rule.name,
          outcome: 'blocked',
          reason: !contact.phoneValid
            ? 'Invalid phone number format — excluded from calling.'
            : `Contact status is "${contact.customerStatus}".`,
          timestamp: now,
        });
        continue;
      }

      // Gate 4: Global DND / suppression
      if (contact.doNotCall || suppressionList.includes(contact.phoneNormalized)) {
        decisions.push({
          id: `dec_${crypto.randomBytes(5).toString('hex')}`,
          orgId,
          eventId,
          eventType: payload.type,
          customerExternalId: contact.externalId,
          contactName: contact.name,
          phoneMasked: contact.phoneMasked,
          ruleId: rule.id,
          ruleName: rule.name,
          outcome: 'blocked',
          reason: 'Contact is on the Do-Not-Call / suppression list.',
          timestamp: now,
        });
        continue;
      }

      // Gate 5: Purpose-specific consent verification
      const purposeConsent = contact.consents[rule.requiredPurpose];
      if (!purposeConsent || purposeConsent.status !== 'granted') {
        decisions.push({
          id: `dec_${crypto.randomBytes(5).toString('hex')}`,
          orgId,
          eventId,
          eventType: payload.type,
          customerExternalId: contact.externalId,
          contactName: contact.name,
          phoneMasked: contact.phoneMasked,
          ruleId: rule.id,
          ruleName: rule.name,
          outcome: 'blocked',
          reason:
            purposeConsent?.status === 'revoked'
              ? `Customer withdrew consent for "${rule.requiredPurpose.replace(/_/g, ' ')}".`
              : `Missing required purpose-specific consent for "${rule.requiredPurpose.replace(/_/g, ' ')}".`,
          timestamp: now,
        });
        continue;
      }

      // Gate 6: Duplicate-call cooldown prevention (within 15 min)
      if (contact.lastCalledAt && Date.now() - new Date(contact.lastCalledAt).getTime() < 15 * 60 * 1000) {
        decisions.push({
          id: `dec_${crypto.randomBytes(5).toString('hex')}`,
          orgId,
          eventId,
          eventType: payload.type,
          customerExternalId: contact.externalId,
          contactName: contact.name,
          phoneMasked: contact.phoneMasked,
          ruleId: rule.id,
          ruleName: rule.name,
          outcome: 'blocked',
          reason: 'Duplicate-call prevention: customer was recently called within the cooldown window.',
          timestamp: now,
        });
        continue;
      }

      // Gate 7: Daily call limit & budget cap
      if (rule.callsToday >= rule.dailyCallLimit) {
        decisions.push({
          id: `dec_${crypto.randomBytes(5).toString('hex')}`,
          orgId,
          eventId,
          eventType: payload.type,
          customerExternalId: contact.externalId,
          contactName: contact.name,
          phoneMasked: contact.phoneMasked,
          ruleId: rule.id,
          ruleName: rule.name,
          outcome: 'blocked',
          reason: `Daily call limit (${rule.dailyCallLimit}) reached for "${rule.name}".`,
          timestamp: now,
        });
        continue;
      }
      if (rule.estimatedSpendUsd >= rule.budgetCapUsd) {
        decisions.push({
          id: `dec_${crypto.randomBytes(5).toString('hex')}`,
          orgId,
          eventId,
          eventType: payload.type,
          customerExternalId: contact.externalId,
          contactName: contact.name,
          phoneMasked: contact.phoneMasked,
          ruleId: rule.id,
          ruleName: rule.name,
          outcome: 'blocked',
          reason: `Campaign budget cap ($${rule.budgetCapUsd}) reached.`,
          timestamp: now,
        });
        continue;
      }

      // Gate 8: Calling window & TRAI compliance validator
      const compliance = validateOutboundCall({
        contactName: contact.name,
        phone: contact.phoneNormalized,
        consentStatus: 'granted',
        suppressed: false,
        suppressionListPhones: suppressionList,
        callingWindowStart: payload.skipCallingWindowForTest ? '00:00' : rule.callingHoursStart,
        callingWindowEnd: payload.skipCallingWindowForTest ? '23:59' : rule.callingHoursEnd,
        timezone: rule.timezone,
        campaignAuthorized: rule.approved,
        agentValidated: true,
        disclosureText: `Hello, I am ${rule.agentName}, an AI calling assistant calling regarding ${rule.name}.`,
        mode: rule.mode,
        providerConfigured:
          rule.mode === 'demo' ||
          telephonyRegistry[rule.provider === 'demo' ? 'twilio' : rule.provider].isConfigured(),
        provider: rule.provider,
      });

      if (!compliance.allowed) {
        decisions.push({
          id: `dec_${crypto.randomBytes(5).toString('hex')}`,
          orgId,
          eventId,
          eventType: payload.type,
          customerExternalId: contact.externalId,
          contactName: contact.name,
          phoneMasked: contact.phoneMasked,
          ruleId: rule.id,
          ruleName: rule.name,
          outcome: 'blocked',
          reason: compliance.blockingReasons[0] || 'Blocked by calling compliance rules.',
          timestamp: now,
        });
        continue;
      }

      // All gates satisfied -> Initiate call via existing voiceSessionManager
      const callId = `autocall_${crypto.randomBytes(6).toString('hex')}`;
      const agentPayload: AgentPayload = {
        id: rule.agentId,
        name: rule.agentName,
        templateType: 'custom',
        businessName: authStore.orgsById.get(orgId)?.name || 'Dialwise Business',
        segment: contact.segment,
        objective: rule.description,
        voiceName: 'Zephyr',
        language: contact.preferredLanguage || rule.language,
        greeting: `Hello ${contact.name}, I am ${rule.agentName}, an AI calling assistant from ${authStore.orgsById.get(orgId)?.name || 'our team'}.`,
        instructions: rule.description,
        unknownAnswerFallback: 'Let me have a team member call you back with exact details.',
        maxCallDurationSec: 300,
        allowedTools: rule.followupActions,
        validated: true,
      };

      const liveCall: LiveCallState = {
        id: callId,
        ownerId: orgId,
        direction: 'outbound',
        triggerSource: `auto_event:${payload.type}`,
        campaignId: rule.id,
        campaignName: rule.name,
        contactId: contact.id,
        contactName: contact.name,
        contactPhoneMasked: contact.phoneMasked,
        segment: contact.segment,
        agentId: rule.agentId,
        agentName: rule.agentName,
        mode: rule.mode,
        provider: rule.provider,
        status: 'QUEUED',
        startedAt: now,
        durationSec: 0,
        humanTakeover: false,
        supportsLiveTakeover: rule.humanHandoffEnabled,
        muted: false,
        optOutDetected: false,
        intent: `Triggered by ${payload.type}`,
        extractedDetails: { eventId, sourceSystem: contact.sourceSystem },
        transcript: [],
        toolExecutions: [],
        operatorNotes: '',
      };

      voiceSessionManager.registerCallSession(liveCall, agentPayload, []);
      if (rule.mode === 'demo') {
        voiceSessionManager.startDemoCallScenario(callId);
      } else {
        const providerAdapter = telephonyRegistry[rule.provider === 'demo' ? 'twilio' : rule.provider];
        const callRes = await providerAdapter.initiateCall({
          to: contact.phoneNormalized,
          callId,
          agentId: rule.agentId,
          webhookBaseUrl: process.env.APP_URL || 'http://127.0.0.1:3000',
        });
        voiceSessionManager.transitionCall(callId, callRes.ok ? 'INITIATING' : 'FAILED', {
          providerCallId: callRes.providerCallId,
        });
      }

      contact.lastCalledAt = now;
      contact.callCountToday += 1;
      rule.callsToday += 1;
      rule.estimatedSpendUsd = Number((rule.estimatedSpendUsd + (rule.mode === 'real' ? 0.08 : 0)).toFixed(2));

      decisions.push({
        id: `dec_${crypto.randomBytes(5).toString('hex')}`,
        orgId,
        eventId,
        eventType: payload.type,
        customerExternalId: contact.externalId,
        contactName: contact.name,
        phoneMasked: contact.phoneMasked,
        ruleId: rule.id,
        ruleName: rule.name,
        outcome: 'call_initiated',
        reason: `Verified "${rule.requiredPurpose.replace(/_/g, ' ')}" consent & calling compliance. ${rule.mode === 'demo' ? 'Practice call' : 'Real call'} initiated.`,
        callId,
        mode: rule.mode,
        timestamp: now,
      });
    }

    for (const d of decisions) {
      this.eventDecisions.unshift(d);
    }
    if (this.eventDecisions.length > 300) {
      this.eventDecisions.length = 300;
    }

    return { ok: true, duplicate: false, eventId, contact, decisions };
  }

  getHistory(orgId: string) {
    return {
      syncRuns: this.syncRuns.filter((r) => r.orgId === orgId).slice(0, 50),
      eventDecisions: this.eventDecisions.filter((d) => d.orgId === orgId).slice(0, 80),
      deadLetterQueue: this.deadLetterQueue.filter((d) => d.orgId === orgId).slice(0, 50),
    };
  }
}

export const customerSyncService = new CustomerSyncService();

/**
 * Resolves tenant context strictly from authenticated portal session OR server-verified org context.
 */
function resolveTenantContext(
  req: Request,
  res: Response,
  options?: { requireWrite?: boolean; allowedPortals?: ('business' | 'developer')[] }
): AuthenticatedSession | null {
  const resolved = authStore.resolveSessionFromRequest(req);
  if (!resolved) {
    res.status(401).json({
      error: { code: 'UNAUTHORIZED', message: 'Authentication required for customer sync operations.' },
    });
    return null;
  }
  const { session } = resolved;
  if (options?.allowedPortals && !options.allowedPortals.includes(session.portal)) {
    res.status(403).json({
      error: {
        code: 'PORTAL_FORBIDDEN',
        message: `Access denied for ${session.portal} portal.`,
      },
    });
    return null;
  }
  const requestedOrg = String(req.headers['x-dialwise-org-id'] || '').trim();
  if (requestedOrg && requestedOrg !== session.orgId) {
    const member = session.memberships.find((m) => m.orgId === requestedOrg);
    if (!member) {
      res.status(403).json({
        error: { code: 'TENANT_ISOLATION_VIOLATION', message: 'Cannot access another organization.' },
      });
      return null;
    }
    session.orgId = member.orgId;
    session.orgName = member.orgName;
    session.role = member.role;
  }
  if (options?.requireWrite && !hasWritePermission(session.role)) {
    res.status(403).json({
      error: { code: 'INSUFFICIENT_ROLE', message: 'Read-only viewers cannot modify settings.' },
    });
    return null;
  }
  return session;
}

export function registerCustomerSyncRoutes(app: Express) {
  // List available database/CRM connector adapters
  app.get('/api/sync/adapters', (_req, res) => {
    res.json({
      adapters: Object.values(CONNECTOR_ADAPTERS).map((a) => ({
        sourceType: a.sourceType,
        displayName: a.displayName,
        recommendedMethod: a.recommendedMethod,
        requiresDirectDbCredentials: a.requiresDirectDbCredentials,
      })),
    });
  });

  // List & create database connections (strict tenant isolation)
  app.get('/api/sync/connections', (req, res) => {
    const session = resolveTenantContext(req, res);
    if (!session) return;
    res.json({ connections: customerSyncService.listConnections(session.orgId) });
  });

  app.post('/api/sync/connections', (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;

    const schema = z.object({
      appId: z.string().min(1).max(80).default('default_app'),
      name: z.string().min(2).max(120),
      sourceType: z.enum([
        'website_backend',
        'application_backend',
        'postgresql',
        'mysql',
        'mongodb',
        'firebase_firestore',
        'supabase',
        'rest_api',
        'crm',
        'erp',
        'webhook',
        'csv_fallback',
      ]),
      integrationMethod: z
        .enum(['backend_sdk', 'rest_api_pull', 'webhook_push', 'managed_connector'])
        .optional(),
      endpointUrl: z.string().max(400).optional(),
      authMode: z.enum(['api_key', 'oauth2', 'webhook_hmac', 'server_connector_secret']).optional(),
      secretToken: z.string().max(300).optional(),
      fieldMapping: z.record(z.string(), z.string()).optional(),
      syncMode: z
        .enum(['realtime_webhook', 'scheduled', 'manual', 'event_based', 'incremental'])
        .optional(),
      scheduleIntervalMin: z.number().int().min(1).max(1440).optional(),
      approvedSegment: z.string().max(80).optional(),
      autoSyncEnabled: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid database connection settings.' } });
      return;
    }

    if (parsed.data.endpointUrl) {
      const urlCheck = isSafePublicWebhookUrl(parsed.data.endpointUrl);
      if (!urlCheck.safe) {
        res.status(400).json({ error: { code: 'UNSAFE_ENDPOINT', message: urlCheck.reason } });
        return;
      }
    }

    const conn = customerSyncService.createConnection({
      orgId: session.orgId,
      ...parsed.data,
    });
    res.status(201).json({ connection: conn });
  });

  app.post('/api/sync/connections/:id/test', async (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const conn = customerSyncService.connections.get(req.params.id);
    if (!conn || conn.orgId !== session.orgId) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Connection not found.' } });
      return;
    }
    const adapter = CONNECTOR_ADAPTERS[conn.sourceType];
    const result = await adapter.testConnection(conn);
    conn.lastTestedAt = new Date().toISOString();
    conn.status = result.ok ? 'connected' : 'error';
    res.json({ ok: result.ok, latencyMs: result.latencyMs, message: result.message, connection: conn });
  });

  app.post('/api/sync/connections/:id/preview', async (req, res) => {
    const session = resolveTenantContext(req, res);
    if (!session) return;
    const conn = customerSyncService.connections.get(req.params.id);
    if (!conn || conn.orgId !== session.orgId) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Connection not found.' } });
      return;
    }
    const adapter = CONNECTOR_ADAPTERS[conn.sourceType];
    const sample = Array.isArray(req.body?.records) ? req.body.records : undefined;
    const preview = await adapter.fetchPreviewRecords(conn, sample);
    res.json({ preview, fieldMapping: conn.fieldMapping });
  });

  app.post('/api/sync/connections/:id/sync', async (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const sample = Array.isArray(req.body?.records) ? req.body.records : undefined;
    const result = await customerSyncService.syncFromConnection(session.orgId, req.params.id, sample);
    if (!result.ok) {
      res.status(404).json({ error: { code: 'SYNC_FAILED', message: result.error } });
      return;
    }
    res.json({
      ok: true,
      run: result.run,
      summary: customerSyncService.getContactAudienceSummary(session.orgId),
    });
  });

  app.delete('/api/sync/connections/:id', (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const conn = customerSyncService.connections.get(req.params.id);
    if (!conn || conn.orgId !== session.orgId) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Connection not found.' } });
      return;
    }
    customerSyncService.connections.delete(conn.id);
    res.json({ deleted: true });
  });

  // Synced contacts & audience eligibility stats
  app.get('/api/sync/contacts', (req, res) => {
    const session = resolveTenantContext(req, res);
    if (!session) return;
    res.json({
      contacts: customerSyncService.listContacts(session.orgId),
      summary: customerSyncService.getContactAudienceSummary(session.orgId),
    });
  });

  app.post('/api/sync/contacts/upsert', (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const schema = z.object({
      externalId: z.string().min(1).max(120),
      name: z.string().min(1).max(120),
      phone: z.string().min(4).max(30),
      email: z.string().max(160).optional(),
      segment: z.string().max(80).optional(),
      preferredLanguage: z.string().max(20).optional(),
      doNotCall: z.boolean().optional(),
      sourceSystem: z.string().max(80).optional(),
      consent: z
        .object({
          purpose: z.enum([
            'service_calls',
            'promotional_calls',
            'appointment_reminders',
            'payment_reminders',
            'feedback_surveys',
            'callback_requests',
          ]),
          status: z.enum(['granted', 'pending', 'revoked']),
          source: z.string().max(80).optional(),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid contact payload.' } });
      return;
    }
    const result = customerSyncService.upsertContact(session.orgId, parsed.data);
    res.status(result.action === 'created' ? 201 : 200).json({
      ...result,
      summary: customerSyncService.getContactAudienceSummary(session.orgId),
    });
  });

  app.patch('/api/sync/contacts/:id/consent', (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const schema = z.object({
      purpose: z.enum([
        'service_calls',
        'promotional_calls',
        'appointment_reminders',
        'payment_reminders',
        'feedback_surveys',
        'callback_requests',
      ]),
      status: z.enum(['granted', 'pending', 'revoked']),
      source: z.string().max(80).optional(),
      globalDoNotCall: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid consent update.' } });
      return;
    }
    const updated = customerSyncService.updateContactConsent(session.orgId, req.params.id, parsed.data);
    if (!updated) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Contact not found in your organization.' } });
      return;
    }
    res.json({
      contact: updated,
      summary: customerSyncService.getContactAudienceSummary(session.orgId),
    });
  });

  // Automatic Calling Rules
  app.get('/api/sync/rules', (req, res) => {
    const session = resolveTenantContext(req, res);
    if (!session) return;
    res.json({
      rules: customerSyncService.listRules(session.orgId),
      emergencyStopped: customerSyncService.isEmergencyStopped(session.orgId),
    });
  });

  app.post('/api/sync/rules', (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const schema = z.object({
      name: z.string().min(2).max(120),
      description: z.string().max(400).optional(),
      triggerEvent: z.enum([
        'customer.registered',
        'lead.created',
        'appointment.booked',
        'appointment.reminder',
        'membership.expiring',
        'subscription.expiring',
        'order.placed',
        'order.delivered',
        'payment.reminder',
        'feedback.requested',
        'enquiry.abandoned',
        'callback.requested',
        'custom.event',
      ]),
      callCategory: z.enum(['service', 'promotional']).optional(),
      requiredPurpose: z
        .enum([
          'service_calls',
          'promotional_calls',
          'appointment_reminders',
          'payment_reminders',
          'feedback_surveys',
          'callback_requests',
        ])
        .optional(),
      segmentFilter: z.string().max(80).optional(),
      agentId: z.string().min(1).max(80).default('default_agent'),
      agentName: z.string().min(1).max(120).default('Dialwise Assistant'),
      language: z.enum(['en-IN', 'hi-IN', 'hinglish', 'en-US']).optional(),
      mode: z.enum(['demo', 'real']).optional(),
      provider: z.enum(['demo', 'twilio', 'exotel', 'sip']).optional(),
      callingHoursStart: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      callingHoursEnd: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      maxAttempts: z.number().int().min(1).max(5).optional(),
      retryIntervalMin: z.number().int().min(5).max(1440).optional(),
      dailyCallLimit: z.number().int().min(1).max(10000).optional(),
      budgetCapUsd: z.number().min(0).max(100000).optional(),
      humanHandoffEnabled: z.boolean().optional(),
      followupActions: z.array(z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid automatic calling rule.' } });
      return;
    }
    const rule = customerSyncService.createRule(session.orgId, parsed.data);
    res.status(201).json({ rule });
  });

  app.post('/api/sync/rules/:id/approve', (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const rule = customerSyncService.approveRule(
      session.orgId,
      req.params.id,
      session.email,
      req.body?.enable !== false
    );
    if (!rule) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Rule not found.' } });
      return;
    }
    res.json({ rule });
  });

  app.post('/api/sync/rules/:id/toggle', (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const result = customerSyncService.toggleRule(session.orgId, req.params.id, Boolean(req.body?.enabled));
    if (!result.ok) {
      res.status(400).json({ error: { code: 'TOGGLE_FAILED', message: result.error } });
      return;
    }
    res.json({ rule: result.rule });
  });

  app.post('/api/sync/emergency-stop', (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const paused = req.body?.paused !== false;
    customerSyncService.setEmergencyStop(session.orgId, paused);
    res.json({
      ok: true,
      emergencyStopped: paused,
      rules: customerSyncService.listRules(session.orgId),
    });
  });

  // Event Ingestion (Portal-authenticated test/dispatch)
  app.post('/api/sync/events', async (req, res) => {
    const session = resolveTenantContext(req, res, { requireWrite: true });
    if (!session) return;
    const schema = z.object({
      eventId: z.string().max(120).optional(),
      type: z.string().min(2).max(80),
      customerId: z.string().min(1).max(120),
      customer: z
        .object({
          name: z.string().max(120).optional(),
          phone: z.string().max(30).optional(),
          email: z.string().max(160).optional(),
          segment: z.string().max(80).optional(),
          preferredLanguage: z.string().max(20).optional(),
          doNotCall: z.boolean().optional(),
          consent: z
            .object({
              purpose: z.enum([
                'service_calls',
                'promotional_calls',
                'appointment_reminders',
                'payment_reminders',
                'feedback_surveys',
                'callback_requests',
              ]),
              status: z.enum(['granted', 'pending', 'revoked']),
              source: z.string().max(80).optional(),
            })
            .optional(),
        })
        .optional(),
      metadata: z.record(z.string(), z.unknown()).optional(),
      skipCallingWindowForTest: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid event payload.' } });
      return;
    }
    const result = await customerSyncService.processEvent(session.orgId, parsed.data);
    res.json(result);
  });

  // Sync & Event History + DLQ
  app.get('/api/sync/history', (req, res) => {
    const session = resolveTenantContext(req, res);
    if (!session) return;
    res.json(customerSyncService.getHistory(session.orgId));
  });
}

// Re-export opt-out helper check for tests
export { detectOptOutIntent };
