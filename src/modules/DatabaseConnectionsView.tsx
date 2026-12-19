import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import type { DeveloperAppRecord } from '../types/dialwise';

interface ConnectorAdapterInfo {
  sourceType: string;
  displayName: string;
  recommendedMethod: 'backend_sdk' | 'rest_api_pull' | 'webhook_push' | 'managed_connector';
  requiresDirectDbCredentials: boolean;
}

interface DatabaseConnectionRecord {
  id: string;
  orgId: string;
  appId: string;
  name: string;
  sourceType: string;
  integrationMethod: string;
  endpointUrl?: string;
  authMode: string;
  credentialMasked: string;
  fieldMapping: Record<string, string>;
  syncMode: string;
  scheduleIntervalMin: number;
  approvedSegment: string;
  autoSyncEnabled: boolean;
  status: string;
  lastTestedAt?: string;
  lastSyncAt?: string;
  lastSyncSummary?: string;
  totalSyncedRecords: number;
}

interface SyncedContactRecord {
  id: string;
  externalId: string;
  sourceSystem: string;
  name: string;
  phoneMasked: string;
  phoneNormalized: string;
  phoneValid: boolean;
  email?: string;
  segment: string;
  preferredLanguage: string;
  customerStatus: string;
  consents: Record<string, { purpose: string; status: 'granted' | 'pending' | 'revoked'; source: string; timestamp: string }>;
  doNotCall: boolean;
  suppressedReason?: string;
  duplicateHits: number;
  updatedAt: string;
}

interface AudienceSummary {
  totalSynchronized: number;
  eligibleContacts: number;
  requiringConsent: number;
  excludedFromCalling: number;
  invalidNumbers: number;
  duplicatesMerged: number;
  emergencyStopped: boolean;
}

interface SyncHistoryPayload {
  syncRuns: {
    id: string;
    connectionName: string;
    mode: string;
    status: string;
    recordsReceived: number;
    createdCount: number;
    updatedCount: number;
    duplicateCount: number;
    invalidCount: number;
    timestamp: string;
  }[];
  eventDecisions: {
    id: string;
    eventId: string;
    eventType: string;
    contactName: string;
    phoneMasked: string;
    outcome: string;
    reason: string;
    timestamp: string;
  }[];
  deadLetterQueue: {
    id: string;
    source: string;
    payloadSummary: string;
    error: string;
    attempts: number;
    createdAt: string;
  }[];
}

interface DatabaseConnectionsViewProps {
  initialMode?: 'connections' | 'sync';
  portalFetch: (input: string, init?: RequestInit) => Promise<Response>;
  developerApps: DeveloperAppRecord[];
}

const PURPOSES = [
  'service_calls',
  'promotional_calls',
  'appointment_reminders',
  'payment_reminders',
  'feedback_surveys',
  'callback_requests',
] as const;

export function DatabaseConnectionsView({
  initialMode = 'connections',
  portalFetch,
  developerApps,
}: DatabaseConnectionsViewProps) {
  const [viewMode, setViewMode] = useState<'connections' | 'sync'>(initialMode);
  const [adapters, setAdapters] = useState<ConnectorAdapterInfo[]>([]);
  const [connections, setConnections] = useState<DatabaseConnectionRecord[]>([]);
  const [contacts, setContacts] = useState<SyncedContactRecord[]>([]);
  const [summary, setSummary] = useState<AudienceSummary | null>(null);
  const [history, setHistory] = useState<SyncHistoryPayload>({
    syncRuns: [],
    eventDecisions: [],
    deadLetterQueue: [],
  });
  const [loading, setLoading] = useState(false);

  // Guided Database Connection Wizard State
  const [wizardOpen, setWizardOpen] = useState(false);
  const [connAppId, setConnAppId] = useState(developerApps[0]?.id || 'default_app');
  const [connName, setConnName] = useState('Main Website Customer Database');
  const [sourceType, setSourceType] = useState('website_backend');
  const [integrationMethod, setIntegrationMethod] = useState<'backend_sdk' | 'rest_api_pull' | 'webhook_push' | 'managed_connector'>('backend_sdk');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [authMode, setAuthMode] = useState<'api_key' | 'oauth2' | 'webhook_hmac' | 'server_connector_secret'>('api_key');
  const [syncMode, setSyncMode] = useState<'realtime_webhook' | 'scheduled' | 'manual' | 'event_based' | 'incremental'>('realtime_webhook');
  const [scheduleIntervalMin, setScheduleIntervalMin] = useState(15);
  const [approvedSegment, setApprovedSegment] = useState('Customers');
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [fieldId, setFieldId] = useState('id');
  const [fieldName, setFieldName] = useState('name');
  const [fieldPhone, setFieldPhone] = useState('phone');
  const [fieldEmail, setFieldEmail] = useState('email');
  const [fieldConsentStatus, setFieldConsentStatus] = useState('consentStatus');
  const [fieldConsentPurpose, setFieldConsentPurpose] = useState('consentPurpose');
  const [fieldDnc, setFieldDnc] = useState('doNotCall');
  const [savingConn, setSavingConn] = useState(false);

  // Preview / Test results
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[] | null>(null);
  const [previewConnName, setPreviewConnName] = useState('');

  // Quick Real-Time SDK / Event Sync Tester
  const [evtId, setEvtId] = useState('evt_web_reg_001');
  const [evtType, setEvtType] = useState('customer.registered');
  const [evtCustomerId, setEvtCustomerId] = useState('cust_web_901');
  const [evtName, setEvtName] = useState('Karan Mehta');
  const [evtPhone, setEvtPhone] = useState('+919820112233');
  const [evtPurpose, setEvtPurpose] = useState<typeof PURPOSES[number]>('service_calls');
  const [evtConsent, setEvtConsent] = useState<'granted' | 'pending' | 'revoked'>('granted');
  const [sendingEvent, setSendingEvent] = useState(false);

  useEffect(() => {
    setViewMode(initialMode);
  }, [initialMode]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [adpRes, connRes, contRes, histRes] = await Promise.all([
        fetch('/api/sync/adapters'),
        portalFetch('/api/sync/connections'),
        portalFetch('/api/sync/contacts'),
        portalFetch('/api/sync/history'),
      ]);
      if (adpRes.ok) {
        const j = await adpRes.json();
        setAdapters(j.adapters || []);
      }
      if (connRes.ok) {
        const j = await connRes.json();
        setConnections(j.connections || []);
      }
      if (contRes.ok) {
        const j = await contRes.json();
        setContacts(j.contacts || []);
        setSummary(j.summary || null);
      }
      if (histRes.ok) {
        const j = await histRes.json();
        setHistory({
          syncRuns: j.syncRuns || [],
          eventDecisions: j.eventDecisions || [],
          deadLetterQueue: j.deadLetterQueue || [],
        });
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [portalFetch]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleCreateConnection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!connName.trim()) {
      toast.error('Enter a connection name.');
      return;
    }
    setSavingConn(true);
    try {
      const res = await portalFetch('/api/sync/connections', {
        method: 'POST',
        body: JSON.stringify({
          appId: connAppId || 'default_app',
          name: connName.trim(),
          sourceType,
          integrationMethod,
          endpointUrl: endpointUrl.trim() || undefined,
          authMode,
          syncMode,
          scheduleIntervalMin,
          approvedSegment: approvedSegment.trim() || 'Customers',
          autoSyncEnabled,
          fieldMapping: {
            customerId: fieldId,
            name: fieldName,
            phone: fieldPhone,
            email: fieldEmail,
            consentStatus: fieldConsentStatus,
            consentPurpose: fieldConsentPurpose,
            doNotCall: fieldDnc,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Could not create database connection.');
      toast.success(`Connected "${json.connection.name}"`);
      setWizardOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Connection setup failed.');
    } finally {
      setSavingConn(false);
    }
  };

  const handleTestConnection = async (conn: DatabaseConnectionRecord) => {
    try {
      const res = await portalFetch(`/api/sync/connections/${encodeURIComponent(conn.id)}/test`, {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Test failed.');
      toast.success(`${json.message} (${json.latencyMs}ms)`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Connection test failed.');
    }
  };

  const handlePreviewConnection = async (conn: DatabaseConnectionRecord) => {
    try {
      const res = await portalFetch(`/api/sync/connections/${encodeURIComponent(conn.id)}/preview`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Preview failed.');
      setPreviewConnName(conn.name);
      setPreviewRows(json.preview || []);
      toast.success(`Loaded ${(json.preview || []).length} preview record(s) from ${conn.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Preview failed.');
    }
  };

  const handleSyncNow = async (conn: DatabaseConnectionRecord) => {
    try {
      const res = await portalFetch(`/api/sync/connections/${encodeURIComponent(conn.id)}/sync`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Sync failed.');
      toast.success(
        `Sync complete: ${json.run.createdCount} added, ${json.run.updatedCount} updated, ${json.run.duplicateCount} merged.`
      );
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Sync failed.');
    }
  };

  const handleDeleteConnection = async (conn: DatabaseConnectionRecord) => {
    try {
      const res = await portalFetch(`/api/sync/connections/${encodeURIComponent(conn.id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) throw new Error('Delete failed');
      toast.success(`Removed connector "${conn.name}"`);
      await loadAll();
    } catch {
      toast.error('Could not remove connection.');
    }
  };

  const handleUpdateConsent = async (
    contactId: string,
    purpose: string,
    status: 'granted' | 'revoked',
    globalDoNotCall = false
  ) => {
    try {
      const res = await portalFetch(`/api/sync/contacts/${encodeURIComponent(contactId)}/consent`, {
        method: 'PATCH',
        body: JSON.stringify({ purpose, status, globalDoNotCall, source: 'developer_console' }),
      });
      if (!res.ok) throw new Error('Consent update failed');
      toast.success(globalDoNotCall ? 'Marked Global Do-Not-Call' : `Consent updated to ${status}`);
      await loadAll();
    } catch {
      toast.error('Could not update consent.');
    }
  };

  const handleSendTestEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingEvent(true);
    try {
      const res = await portalFetch('/api/sync/events', {
        method: 'POST',
        body: JSON.stringify({
          eventId: evtId.trim() || undefined,
          type: evtType,
          customerId: evtCustomerId.trim(),
          customer: {
            name: evtName.trim(),
            phone: evtPhone.trim(),
            segment: approvedSegment || 'Customers',
            consent: {
              purpose: evtPurpose,
              status: evtConsent,
              source: 'website_registration',
            },
          },
          skipCallingWindowForTest: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Event delivery failed.');
      const firstDecision = json.decisions?.[0];
      if (json.duplicate) {
        toast.info(`Idempotency guard prevented duplicate processing for ${json.eventId}`);
      } else if (firstDecision?.outcome === 'call_initiated') {
        toast.success(`Synced & triggered call: ${firstDecision.reason}`);
      } else {
        toast.info(firstDecision?.reason || 'Customer synced via real-time event.');
      }
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to publish event.');
    } finally {
      setSendingEvent(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            {viewMode === 'connections'
              ? 'Customer Database Connections'
              : 'Customer Sync & Real-Time Events'}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Connect website backends, PostgreSQL, MySQL, MongoDB, Firebase, Supabase, CRMs, or webhooks securely on the server — eliminating manual CSV uploads.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 bg-[#111827] border border-slate-800 rounded-lg p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('connections')}
              className={`px-3 py-1 rounded-md font-medium ${
                viewMode === 'connections'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Connectors ({connections.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('sync')}
              className={`px-3 py-1 rounded-md font-medium ${
                viewMode === 'sync'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Synced Contacts ({contacts.length})
            </button>
          </div>

          <button
            type="button"
            onClick={loadAll}
            disabled={loading}
            className="p-2 bg-[#111827] border border-slate-800 text-slate-300 hover:text-white rounded-lg"
            title="Refresh sync state"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              setViewMode('connections');
              setWizardOpen((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            Connect Customer Database
          </button>
        </div>
      </div>

      {/* Audience Eligibility Metrics */}
      {summary && (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Total Synchronized', val: summary.totalSynchronized, tone: 'text-slate-100' },
            { label: 'Eligible to Call', val: summary.eligibleContacts, tone: 'text-emerald-400' },
            { label: 'Consent Pending', val: summary.requiringConsent, tone: 'text-amber-400' },
            { label: 'Excluded / DND', val: summary.excludedFromCalling, tone: 'text-red-400' },
            { label: 'Invalid Numbers', val: summary.invalidNumbers, tone: 'text-slate-400' },
            { label: 'Duplicates Merged', val: summary.duplicatesMerged, tone: 'text-indigo-400' },
          ].map((m) => (
            <div key={m.label} className="bg-[#111827] border border-slate-800 rounded-lg p-3.5">
              <div className="text-[11px] text-slate-400">{m.label}</div>
              <div className={`text-xl font-mono font-semibold tabular-nums mt-0.5 ${m.tone}`}>
                {m.val}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Guided Database Setup Wizard */}
      {wizardOpen && (
        <form
          onSubmit={handleCreateConnection}
          className="bg-[#111827] border border-indigo-500/40 rounded-xl p-6 space-y-5 text-xs"
        >
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold font-display text-slate-100 flex items-center gap-2">
                <Database className="w-4 h-4 text-indigo-400" />
                Guided Customer Database Connection Setup
              </h2>
              <p className="text-slate-400 mt-0.5">
                Server-side connector only — Dialwise never reads private databases from browser or mobile client code.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setWizardOpen(false)}
              className="text-slate-400 hover:text-slate-100"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">1. Target Application</label>
              <select
                value={connAppId}
                onChange={(e) => setConnAppId(e.target.value)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              >
                <option value="default_app">Default Workspace App</option>
                {developerApps.map((app) => (
                  <option key={app.id} value={app.id}>
                    {app.name} ({app.environment})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">2. Connection Name *</label>
              <input
                type="text"
                required
                value={connName}
                onChange={(e) => setConnName(e.target.value)}
                placeholder="e.g. Production Postgres Members DB"
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">3. Data Source Type</label>
              <select
                value={sourceType}
                onChange={(e) => {
                  const next = e.target.value;
                  setSourceType(next);
                  const found = adapters.find((a) => a.sourceType === next);
                  if (found) setIntegrationMethod(found.recommendedMethod);
                }}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              >
                {(adapters.length > 0
                  ? adapters
                  : [
                      { sourceType: 'website_backend', displayName: 'Existing Website Backend (SDK / API)' },
                      { sourceType: 'postgresql', displayName: 'PostgreSQL (Server Connector)' },
                      { sourceType: 'mysql', displayName: 'MySQL (Server Connector)' },
                      { sourceType: 'mongodb', displayName: 'MongoDB (Server Connector)' },
                      { sourceType: 'firebase_firestore', displayName: 'Firebase / Firestore' },
                      { sourceType: 'supabase', displayName: 'Supabase' },
                      { sourceType: 'rest_api', displayName: 'Custom REST API' },
                      { sourceType: 'crm', displayName: 'CRM (HubSpot / Zoho / Salesforce)' },
                      { sourceType: 'webhook', displayName: 'Real-Time Webhook Stream' },
                    ]
                ).map((a) => (
                  <option key={a.sourceType} value={a.sourceType}>
                    {a.displayName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">4. Integration Pattern</label>
              <select
                value={integrationMethod}
                onChange={(e) => setIntegrationMethod(e.target.value as typeof integrationMethod)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              >
                <option value="backend_sdk">Backend SDK Push (Recommended)</option>
                <option value="webhook_push">Webhook Event Push</option>
                <option value="rest_api_pull">Server REST API Pull</option>
                <option value="managed_connector">Server-Side DB Connector</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">5. Authentication Mode</label>
              <select
                value={authMode}
                onChange={(e) => setAuthMode(e.target.value as typeof authMode)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              >
                <option value="api_key">Scoped API Key</option>
                <option value="webhook_hmac">HMAC-SHA256 Signed Webhook</option>
                <option value="oauth2">OAuth 2.0 Server Token</option>
                <option value="server_connector_secret">Read-Only Connector Secret</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">6. Sync Mode</label>
              <select
                value={syncMode}
                onChange={(e) => setSyncMode(e.target.value as typeof syncMode)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              >
                <option value="realtime_webhook">Real-Time Webhook Sync</option>
                <option value="event_based">Event-Based Sync</option>
                <option value="scheduled">Scheduled Sync</option>
                <option value="incremental">Incremental Sync</option>
                <option value="manual">Manual Sync Only</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">7. Approved Segment</label>
              <input
                type="text"
                value={approvedSegment}
                onChange={(e) => setApprovedSegment(e.target.value)}
                placeholder="e.g. Members"
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
            </div>
          </div>

          {integrationMethod === 'rest_api_pull' && (
            <div>
              <label className="block text-slate-400 mb-1">
                Public HTTPS Sync Endpoint (private IPs and localhost are blocked)
              </label>
              <input
                type="url"
                value={endpointUrl}
                onChange={(e) => setEndpointUrl(e.target.value)}
                placeholder="https://api.yourwebsite.com/v1/dialwise/customers"
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-[11px]"
              />
            </div>
          )}

          {/* Field Mapping */}
          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-4 space-y-3">
            <div className="font-semibold text-slate-200">
              8. Customer Field Mapping (Source Column / JSON Path → Dialwise Field)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {[
                { label: 'Customer ID', val: fieldId, set: setFieldId },
                { label: 'Full Name', val: fieldName, set: setFieldName },
                { label: 'Phone', val: fieldPhone, set: setFieldPhone },
                { label: 'Email', val: fieldEmail, set: setFieldEmail },
                { label: 'Consent Status', val: fieldConsentStatus, set: setFieldConsentStatus },
                { label: 'Consent Purpose', val: fieldConsentPurpose, set: setFieldConsentPurpose },
                { label: 'Do-Not-Call Flag', val: fieldDnc, set: setFieldDnc },
              ].map((f) => (
                <div key={f.label}>
                  <label className="block text-[10px] text-slate-500 mb-1">{f.label}</label>
                  <input
                    type="text"
                    value={f.val}
                    onChange={(e) => f.set(e.target.value)}
                    className="w-full bg-[#111827] border border-slate-700 rounded px-2 py-1.5 font-mono text-[11px] text-slate-100"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
            <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoSyncEnabled}
                onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                className="accent-indigo-500"
              />
              <span>Enable Automatic Sync immediately after saving (still requires explicit campaign approval before calling)</span>
            </label>

            <div className="flex items-center gap-2">
              {syncMode === 'scheduled' && (
                <select
                  value={scheduleIntervalMin}
                  onChange={(e) => setScheduleIntervalMin(Number(e.target.value))}
                  className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100"
                >
                  <option value={5}>Every 5 min</option>
                  <option value={15}>Every 15 min</option>
                  <option value={60}>Every 1 hour</option>
                  <option value={1440}>Daily</option>
                </select>
              )}
              <button
                type="submit"
                disabled={savingConn}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white font-semibold rounded-lg"
              >
                {savingConn ? 'Saving Connector…' : 'Save Customer Database Connector'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* VIEW 1: DATABASE CONNECTIONS */}
      {viewMode === 'connections' && (
        <div className="space-y-5">
          {connections.length === 0 ? (
            <div className="bg-[#111827] border border-dashed border-slate-800 rounded-xl p-10 text-center space-y-3">
              <Database className="w-7 h-7 text-indigo-400 mx-auto" />
              <div className="text-sm font-semibold text-slate-100">
                No customer database connected yet
              </div>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Connect your existing website backend, PostgreSQL, MySQL, MongoDB, Firebase, Supabase, or CRM so Dialwise synchronizes eligible customer contacts automatically.
              </p>
              <button
                type="button"
                onClick={() => setWizardOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Connect Customer Database
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {connections.map((conn) => (
                <div
                  key={conn.id}
                  className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3.5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-slate-100">{conn.name}</span>
                        <span className="text-[11px] font-mono text-emerald-400">· {conn.status}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                        {conn.sourceType} · {conn.integrationMethod} · {conn.syncMode}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteConnection(conn)}
                      className="p-1.5 text-slate-500 hover:text-red-400 rounded"
                      title="Delete connection"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#0B1120] border border-slate-800 rounded-lg p-3 font-mono">
                    <div>
                      <span className="text-slate-500">Credential:</span>{' '}
                      <span className="text-slate-200">{conn.credentialMasked}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Segment:</span>{' '}
                      <span className="text-indigo-300">{conn.approvedSegment}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Synced Records:</span>{' '}
                      <span className="text-slate-200 tabular-nums">{conn.totalSyncedRecords}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Auto-Sync:</span>{' '}
                      <span className="text-emerald-400">{conn.autoSyncEnabled ? 'Enabled' : 'Manual'}</span>
                    </div>
                  </div>

                  {conn.lastSyncSummary && (
                    <div className="text-[11px] text-slate-400">
                      Last sync: <span className="text-slate-200">{conn.lastSyncSummary}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleTestConnection(conn)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-teal-400" />
                      Test Connection
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePreviewConnection(conn)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg"
                    >
                      <Users className="w-3.5 h-3.5 text-indigo-400" />
                      Preview Records
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSyncNow(conn)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg"
                    >
                      <Play className="w-3.5 h-3.5" />
                      Sync Now
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {previewRows && (
            <div className="bg-[#111827] border border-indigo-500/40 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">
                  Preview Mapped Records — {previewConnName}
                </h3>
                <button
                  type="button"
                  onClick={() => setPreviewRows(null)}
                  className="text-xs text-slate-400 hover:text-slate-100"
                >
                  Close Preview
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs font-mono border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      {Object.keys(previewRows[0] || {}).map((k) => (
                        <th key={k} className="py-2 px-2.5 font-medium">
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {previewRows.map((row, idx) => (
                      <tr key={idx}>
                        {Object.values(row).map((v, i) => (
                          <td key={i} className="py-2 px-2.5 text-slate-200">
                            {String(v)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* VIEW 2: SYNCED CONTACTS + REAL-TIME EVENT TESTER + HISTORY */}
      {viewMode === 'sync' && (
        <div className="space-y-5">
          {/* Live SDK / Webhook Event Sync Tester */}
          <form
            onSubmit={handleSendTestEvent}
            className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-teal-400" />
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Publish Real-Time Customer Sync Event (Idempotent)
              </h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Idempotency Event ID</label>
                <input
                  type="text"
                  value={evtId}
                  onChange={(e) => setEvtId(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Event Type</label>
                <select
                  value={evtType}
                  onChange={(e) => setEvtType(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                >
                  <option value="customer.registered">customer.registered</option>
                  <option value="lead.created">lead.created</option>
                  <option value="appointment.booked">appointment.booked</option>
                  <option value="membership.expiring">membership.expiring</option>
                  <option value="callback.requested">callback.requested</option>
                  <option value="order.placed">order.placed</option>
                  <option value="payment.reminder">payment.reminder</option>
                  <option value="feedback.requested">feedback.requested</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Source Customer ID</label>
                <input
                  type="text"
                  value={evtCustomerId}
                  onChange={(e) => setEvtCustomerId(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Customer Name</label>
                <input
                  type="text"
                  value={evtName}
                  onChange={(e) => setEvtName(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Phone (auto-normalized E.164)</label>
                <input
                  type="text"
                  value={evtPhone}
                  onChange={(e) => setEvtPhone(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 font-mono text-[11px] text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Consent Purpose</label>
                <select
                  value={evtPurpose}
                  onChange={(e) => setEvtPurpose(e.target.value as typeof PURPOSES[number])}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                >
                  {PURPOSES.map((p) => (
                    <option key={p} value={p}>
                      {p.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Consent Status</label>
                <select
                  value={evtConsent}
                  onChange={(e) => setEvtConsent(e.target.value as 'granted' | 'pending' | 'revoked')}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                >
                  <option value="granted">Granted</option>
                  <option value="pending">Pending (Blocked)</option>
                  <option value="revoked">Revoked (Blocked)</option>
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={sendingEvent}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold rounded-lg"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingEvent ? 'Dispatching…' : 'Send Customer Event'}
                </button>
              </div>
            </div>
          </form>

          {/* Synchronized Contacts Table */}
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Synchronized Customer Records ({contacts.length})
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2 px-3 font-medium">Customer</th>
                    <th className="py-2 px-3 font-medium">Phone (Masked)</th>
                    <th className="py-2 px-3 font-medium">Source</th>
                    <th className="py-2 px-3 font-medium">Consents & DND</th>
                    <th className="py-2 px-3 font-medium text-right">Quick Consent Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80">
                  {contacts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        No synchronized contacts yet. Connect a database and click Sync Now, or send a customer event above.
                      </td>
                    </tr>
                  ) : (
                    contacts.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-800/30">
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-slate-100">{c.name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {c.externalId} · {c.segment}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-slate-300">
                          {c.phoneMasked}
                          {!c.phoneValid && (
                            <span className="ml-1.5 text-red-400">(invalid)</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-400">{c.sourceSystem}</td>
                        <td className="py-2.5 px-3 text-[11px]">
                          {c.doNotCall ? (
                            <span className="text-red-400 font-medium">Global Do-Not-Call</span>
                          ) : Object.values(c.consents || {}).length === 0 ? (
                            <span className="text-amber-400">No consent recorded</span>
                          ) : (
                            <div className="space-y-0.5">
                              {Object.values(c.consents).map((rec) => (
                                <div key={rec.purpose} className="font-mono">
                                  <span className="text-slate-400">{rec.purpose}:</span>{' '}
                                  <span
                                    className={
                                      rec.status === 'granted'
                                        ? 'text-emerald-400'
                                        : rec.status === 'revoked'
                                          ? 'text-red-400'
                                          : 'text-amber-400'
                                    }
                                  >
                                    {rec.status}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleUpdateConsent(c.id, 'service_calls', 'granted')}
                              className="px-2 py-1 bg-emerald-950/70 hover:bg-emerald-900/70 text-emerald-300 rounded text-[11px]"
                            >
                              Grant Service
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateConsent(c.id, 'service_calls', 'revoked')}
                              className="px-2 py-1 bg-amber-950/70 hover:bg-amber-900/70 text-amber-300 rounded text-[11px]"
                            >
                              Revoke
                            </button>
                            <button
                              type="button"
                              onClick={() => handleUpdateConsent(c.id, 'promotional_calls', 'revoked', true)}
                              className="px-2 py-1 bg-red-950/70 hover:bg-red-900/70 text-red-300 rounded text-[11px]"
                            >
                              DND
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Sync Runs & Event Decisions History */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold font-display text-slate-100">
                Recent Sync Runs ({history.syncRuns.length})
              </h3>
              <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
                {history.syncRuns.length === 0 ? (
                  <p className="text-slate-500">No sync runs yet.</p>
                ) : (
                  history.syncRuns.map((run) => (
                    <div
                      key={run.id}
                      className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-medium text-slate-100">{run.connectionName}</div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          +{run.createdCount} added · {run.updatedCount} updated · {run.duplicateCount} merged · {run.invalidCount} invalid
                        </div>
                      </div>
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-semibold font-display text-slate-100">
                Event Ingestion & Compliance Decisions ({history.eventDecisions.length})
              </h3>
              <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
                {history.eventDecisions.length === 0 ? (
                  <p className="text-slate-500">No customer events received yet.</p>
                ) : (
                  history.eventDecisions.map((d) => (
                    <div
                      key={d.id}
                      className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-200">
                          {d.eventType} · {d.contactName} ({d.phoneMasked})
                        </span>
                        <span
                          className={`font-mono text-[11px] ${
                            d.outcome === 'call_initiated'
                              ? 'text-emerald-400'
                              : d.outcome === 'blocked'
                                ? 'text-red-400'
                                : 'text-amber-400'
                          }`}
                        >
                          {d.outcome}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400">{d.reason}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {history.deadLetterQueue.length > 0 && (
            <div className="bg-red-950/30 border border-red-500/40 rounded-xl p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-red-300">
                <AlertTriangle className="w-4 h-4" />
                Failed Sync / Dead-Letter Queue ({history.deadLetterQueue.length})
              </div>
              {history.deadLetterQueue.map((item) => (
                <div key={item.id} className="text-xs text-red-200/90 font-mono">
                  [{item.source}] {item.payloadSummary} — {item.error}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
