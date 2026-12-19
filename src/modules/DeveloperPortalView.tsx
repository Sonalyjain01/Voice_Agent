import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Activity,
  AlertTriangle,
  Check,
  Code2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Webhook,
} from 'lucide-react';
import { DeveloperAppRecord, DeveloperWebhookRecord, NavModuleId } from '../types/dialwise';
import { makeSafeId } from '../lib/firebase';

interface RuntimeLogEntry {
  id: string;
  appId: string;
  environment: 'sandbox' | 'production';
  method: string;
  path: string;
  statusCode: number;
  latencyMs: number;
  idempotencyKey?: string;
  timestamp: string;
}

interface DeveloperPortalViewProps {
  ownerId: string;
  operatorEmail: string;
  developerApps: DeveloperAppRecord[];
  developerWebhooks: DeveloperWebhookRecord[];
  onSaveApp: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onUpdateApp: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onSaveWebhook: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDeleteWebhook: (id: string) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
  onNavigate: (id: NavModuleId) => void;
}

const ALL_SCOPES = [
  'agents:read',
  'agents:write',
  'sessions:create',
  'calls:write',
  'campaigns:write',
  'workflows:execute',
  'webhooks:manage',
];

const WEBHOOK_EVENT_OPTIONS = [
  'call.started',
  'call.completed',
  'call.opt_out',
  'session.started',
  'session.ended',
  'campaign.completed',
  'workflow.executed',
];

export function DeveloperPortalView({
  ownerId,
  operatorEmail,
  developerApps,
  developerWebhooks,
  onSaveApp,
  onUpdateApp,
  onSaveWebhook,
  onDeleteWebhook,
  onLogAudit,
  onNavigate,
}: DeveloperPortalViewProps) {
  const [envFilter, setEnvFilter] = useState<'all' | 'sandbox' | 'production'>('all');
  const [selectedAppId, setSelectedAppId] = useState<string>('');
  const [creatingApp, setCreatingApp] = useState(false);

  // Create app form
  const [appName, setAppName] = useState('');
  const [appDesc, setAppDesc] = useState('');
  const [appPlatform, setAppPlatform] = useState('React / Next.js');
  const [appWebsiteUrl, setAppWebsiteUrl] = useState('');
  const [appIntegrationType, setAppIntegrationType] = useState('Backend SDK + Customer Database Sync');
  const [appEnv, setAppEnv] = useState<'sandbox' | 'production'>('sandbox');
  const [originsText, setOriginsText] = useState(
    typeof window !== 'undefined' ? window.location.origin : 'https://app.example.com'
  );
  const [selectedScopes, setSelectedScopes] = useState<string[]>(ALL_SCOPES);
  const [rateLimitPerMin, setRateLimitPerMin] = useState(120);
  const [dailySessionQuota, setDailySessionQuota] = useState(500);
  const [monthlyBudgetUsd, setMonthlyBudgetUsd] = useState(5);

  // One-time revealed secret banner
  const [revealedSecret, setRevealedSecret] = useState<{
    appName: string;
    label: string;
    value: string;
    warning: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Webhooks form
  const [webhookUrl, setWebhookUrl] = useState('');
  const [webhookEvents, setWebhookEvents] = useState<string[]>([
    'call.completed',
    'session.ended',
    'call.opt_out',
  ]);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [webhookTestPreview, setWebhookTestPreview] = useState<{
    url: string;
    signature: string;
    event: string;
    payload: Record<string, unknown>;
  } | null>(null);

  // Runtime sync & logs
  const [runtimeApps, setRuntimeApps] = useState<DeveloperAppRecord[]>([]);
  const [runtimeAppIds, setRuntimeAppIds] = useState<Set<string>>(new Set());
  const [apiLogs, setApiLogs] = useState<RuntimeLogEntry[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  // Merge Firestore apps + live server runtime apps (supports standalone email/password Developer Portal users)
  const mergedApps = React.useMemo(() => {
    const byId = new Map<string, DeveloperAppRecord>();
    for (const a of runtimeApps) {
      if (a.ownerId === ownerId) byId.set(a.id, a);
    }
    for (const a of developerApps) {
      byId.set(a.id, a);
    }
    return Array.from(byId.values());
  }, [developerApps, runtimeApps, ownerId]);

  const visibleApps = mergedApps.filter(
    (a) => envFilter === 'all' || a.environment === envFilter
  );

  useEffect(() => {
    if (!selectedAppId && mergedApps.length > 0) {
      setSelectedAppId(mergedApps[0].id);
    }
  }, [mergedApps, selectedAppId]);

  const fetchRuntimeState = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const [appsRes, logsRes] = await Promise.all([
        fetch('/api/v1/developer/apps'),
        fetch(
          selectedAppId
            ? `/api/v1/logs?appId=${encodeURIComponent(selectedAppId)}`
            : '/api/v1/logs'
        ),
      ]);
      if (appsRes.ok) {
        const appsJson = await appsRes.json();
        const rows = Array.isArray(appsJson.data) ? (appsJson.data as DeveloperAppRecord[]) : [];
        setRuntimeApps(rows);
        setRuntimeAppIds(new Set<string>(rows.map((a) => a.id)));
      }
      if (logsRes.ok) {
        const logsJson = await logsRes.json();
        setApiLogs(Array.isArray(logsJson.data) ? logsJson.data : []);
      }
    } catch {
      // ignore transient errors
    } finally {
      setLoadingLogs(false);
    }
  }, [selectedAppId]);

  useEffect(() => {
    fetchRuntimeState();
  }, [fetchRuntimeState]);

  const copyValue = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      toast.success('Copied to clipboard');
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      toast.error('Clipboard permission unavailable');
    }
  };

  const toggleScope = (scope: string) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const toggleWebhookEvent = (ev: string) => {
    setWebhookEvents((prev) =>
      prev.includes(ev) ? prev.filter((e) => e !== ev) : [...prev, ev]
    );
  };

  const handleCreateApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appName.trim()) {
      toast.error('Enter an application name.');
      return;
    }
    if (selectedScopes.length === 0) {
      toast.error('Select at least one API scope.');
      return;
    }
    setCreatingApp(true);
    try {
      const allowedOrigins = originsText
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const id = makeSafeId('devapp');
      const res = await fetch('/api/v1/developer/apps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          ownerId,
          name: appName.trim(),
          description: appDesc.trim(),
          environment: appEnv,
          allowedOrigins,
          scopes: selectedScopes,
          rateLimitPerMin,
          dailySessionQuota,
          monthlyBudgetUsd,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Failed to register application.');
      }

      // Persist ONLY sanitized metadata (never secretKeyOnce) to Firestore if available
      const appMeta = json.app;
      await onSaveApp(appMeta.id, {
        name: appMeta.name,
        description: appMeta.description || '',
        platform: appPlatform,
        websiteUrl: appWebsiteUrl.trim(),
        integrationType: appIntegrationType,
        environment: appMeta.environment,
        status: appMeta.status,
        publicKey: appMeta.publicKey,
        secretKeyPrefix: appMeta.secretKeyPrefix,
        allowedOrigins: appMeta.allowedOrigins || [],
        scopes: appMeta.scopes || [],
        rateLimitPerMin: appMeta.rateLimitPerMin,
        dailySessionQuota: appMeta.dailySessionQuota,
        monthlyBudgetUsd: appMeta.monthlyBudgetUsd,
        totalRequests: 0,
        totalVoiceMinutes: 0,
      }).catch(() => undefined);

      await onLogAudit(
        'developer_app_created',
        'developer_apps',
        `Created ${appMeta.environment} developer application "${appMeta.name}" (${appMeta.publicKey}).`,
        appMeta.id
      );

      setRevealedSecret({
        appName: appMeta.name,
        label: 'Secret API Key (shown once)',
        value: json.secretKeyOnce,
        warning:
          json.warning ||
          'Store this secret key in server-side Secret Manager or environment variables. It is never stored in Firestore or displayed again.',
      });
      setSelectedAppId(appMeta.id);
      setAppName('');
      setAppDesc('');
      toast.success(`Created ${appMeta.environment} app "${appMeta.name}"`);
      await fetchRuntimeState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to create developer application.');
    } finally {
      setCreatingApp(false);
    }
  };

  const handleRotateOrSyncKey = async (app: DeveloperAppRecord) => {
    try {
      let res = await fetch(`/api/v1/developer/apps/${encodeURIComponent(app.id)}/rotate-key`, {
        method: 'POST',
      });
      if (res.status === 404) {
        // Re-hydrate app into live runtime after a server cold restart
        res = await fetch('/api/v1/developer/apps', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: app.id,
            ownerId,
            name: app.name,
            description: app.description || '',
            environment: app.environment,
            allowedOrigins: app.allowedOrigins || [],
            scopes: app.scopes || ALL_SCOPES,
            rateLimitPerMin: app.rateLimitPerMin || 120,
            dailySessionQuota: app.dailySessionQuota || 500,
            monthlyBudgetUsd: app.monthlyBudgetUsd ?? 5,
          }),
        });
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Failed to rotate secret key.');

      await onUpdateApp(app.id, {
        publicKey: json.app.publicKey,
        secretKeyPrefix: json.app.secretKeyPrefix,
        status: 'active',
      });
      await onLogAudit(
        'developer_key_rotated',
        'developer_apps',
        `Rotated secret API key for "${app.name}" (${app.environment}).`,
        app.id
      );
      setRevealedSecret({
        appName: app.name,
        label: 'New Rotated Secret API Key (shown once)',
        value: json.secretKeyOnce,
        warning:
          'Previous secret key is immediately invalidated. Update your backend Secret Manager now.',
      });
      toast.success('Secret API key rotated and active in runtime.');
      await fetchRuntimeState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Key rotation failed.');
    }
  };

  const handleRevokeApp = async (app: DeveloperAppRecord) => {
    try {
      await fetch(`/api/v1/developer/apps/${encodeURIComponent(app.id)}/revoke`, {
        method: 'POST',
      });
      await onUpdateApp(app.id, { status: 'revoked' });
      await onLogAudit(
        'developer_app_revoked',
        'developer_apps',
        `Revoked API credentials for "${app.name}".`,
        app.id
      );
      toast.warning(`Revoked credentials for ${app.name}`);
      await fetchRuntimeState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to revoke application.');
    }
  };

  const ensureAppInRuntime = async (app: DeveloperAppRecord) => {
    if (runtimeAppIds.has(app.id)) return true;
    const res = await fetch('/api/v1/developer/apps', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: app.id,
        ownerId,
        name: app.name,
        description: app.description || '',
        environment: app.environment,
        allowedOrigins: app.allowedOrigins || [],
        scopes: app.scopes || ALL_SCOPES,
        rateLimitPerMin: app.rateLimitPerMin || 120,
        dailySessionQuota: app.dailySessionQuota || 500,
        monthlyBudgetUsd: app.monthlyBudgetUsd ?? 5,
      }),
    });
    if (res.ok) {
      await fetchRuntimeState();
      return true;
    }
    return false;
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetApp = developerApps.find((a) => a.id === selectedAppId && a.status === 'active');
    if (!targetApp) {
      toast.error('Create or select an active Developer Application first.');
      return;
    }
    if (!webhookUrl.trim()) {
      toast.error('Enter a public HTTPS webhook endpoint URL.');
      return;
    }
    if (webhookEvents.length === 0) {
      toast.error('Select at least one webhook event.');
      return;
    }
    setSavingWebhook(true);
    try {
      await ensureAppInRuntime(targetApp);
      const res = await fetch('/api/v1/webhooks', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Dialwise-Portal-App': targetApp.id,
        },
        body: JSON.stringify({
          url: webhookUrl.trim(),
          events: webhookEvents,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error?.message || 'Webhook registration rejected.');
      }

      await onSaveWebhook(json.webhook.id, {
        appId: targetApp.id,
        url: json.webhook.url,
        events: json.webhook.events,
        signingSecretMasked: json.webhook.signingSecretMasked,
        enabled: true,
        lastStatus: 'registered',
      });
      await onLogAudit(
        'developer_webhook_created',
        'developer_webhooks',
        `Registered webhook ${json.webhook.url} for app "${targetApp.name}".`,
        json.webhook.id
      );

      setRevealedSecret({
        appName: targetApp.name,
        label: 'Webhook HMAC-SHA256 Signing Secret (shown once)',
        value: json.signingSecretOnce,
        warning:
          'Verify incoming requests using the X-Dialwise-Signature header (t=<unix>,v1=<hmac_sha256>).',
      });
      setWebhookUrl('');
      toast.success('Webhook registered with HMAC-SHA256 signing.');
      await fetchRuntimeState();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to register webhook.');
    } finally {
      setSavingWebhook(false);
    }
  };

  const handleTestWebhook = async (wh: DeveloperWebhookRecord) => {
    const app = developerApps.find((a) => a.id === wh.appId);
    if (!app) {
      toast.error('Parent application not found.');
      return;
    }
    try {
      await ensureAppInRuntime(app);
      let res = await fetch(`/api/v1/webhooks/${encodeURIComponent(wh.id)}/test`, {
        method: 'POST',
        headers: { 'X-Dialwise-Portal-App': app.id },
      });
      if (res.status === 404) {
        // Re-register ephemeral test secret if server restarted
        const regRes = await fetch('/api/v1/webhooks', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Dialwise-Portal-App': app.id,
          },
          body: JSON.stringify({ url: wh.url, events: wh.events }),
        });
        const regJson = await regRes.json();
        if (regRes.ok && regJson.webhook?.id) {
          res = await fetch(`/api/v1/webhooks/${encodeURIComponent(regJson.webhook.id)}/test`, {
            method: 'POST',
            headers: { 'X-Dialwise-Portal-App': app.id },
          });
        }
      }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Test webhook preview failed.');
      setWebhookTestPreview({
        url: json.url,
        signature: json.headers['X-Dialwise-Signature'],
        event: json.headers['X-Dialwise-Event'],
        payload: json.payload,
      });
      toast.success('Generated live HMAC-SHA256 signed webhook preview.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to test webhook.');
    }
  };

  const handleDeleteWebhook = async (wh: DeveloperWebhookRecord) => {
    try {
      await fetch(`/api/v1/webhooks/${encodeURIComponent(wh.id)}`, {
        method: 'DELETE',
        headers: { 'X-Dialwise-Portal-App': wh.appId },
      }).catch(() => undefined);
      await onDeleteWebhook(wh.id);
      await onLogAudit('developer_webhook_deleted', 'developer_webhooks', `Deleted webhook ${wh.url}.`, wh.id);
      toast.success('Webhook removed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to remove webhook.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Developer Portal & API Credentials
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Create isolated Sandbox & Production applications, issue public/secret keys, manage origin allowlists, webhooks, and inspect live API logs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('widget-studio')}
            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg"
          >
            Open Widget Studio
          </button>
          <button
            type="button"
            onClick={() => onNavigate('dev-docs')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
          >
            <Code2 className="w-3.5 h-3.5" />
            API & SDK Docs
          </button>
        </div>
      </div>

      {/* Developer Account Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-4">
          <div className="text-xs text-slate-400">Developer Account</div>
          <div className="text-xs font-mono text-slate-100 truncate mt-1">{operatorEmail}</div>
        </div>
        <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-4">
          <div className="text-xs text-slate-400">Active Applications</div>
          <div className="text-xl font-mono font-semibold text-teal-400 tabular-nums mt-0.5">
            {mergedApps.filter((a) => a.status === 'active').length}
          </div>
        </div>
        <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-4">
          <div className="text-xs text-slate-400">Signed Webhooks</div>
          <div className="text-xl font-mono font-semibold text-slate-100 tabular-nums mt-0.5">
            {developerWebhooks.length}
          </div>
        </div>
        <div className="bg-[#111827] border border-slate-800/90 rounded-lg p-4">
          <div className="text-xs text-slate-400">Recent API Requests</div>
          <div className="text-xl font-mono font-semibold text-slate-100 tabular-nums mt-0.5">
            {apiLogs.length}
          </div>
        </div>
      </div>

      {/* One-time Secret Key Reveal Banner */}
      {revealedSecret && (
        <div className="bg-amber-950/35 border border-amber-500/40 rounded-xl p-4 space-y-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-amber-300 text-sm font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {revealedSecret.appName} — {revealedSecret.label}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setRevealedSecret(null)}
              className="text-xs text-slate-400 hover:text-slate-100"
            >
              Dismiss
            </button>
          </div>
          <div className="flex items-center gap-2 bg-[#0B1120] border border-amber-500/30 rounded-lg px-3 py-2">
            <code className="text-xs font-mono text-amber-200 break-all flex-1">
              {revealedSecret.value}
            </code>
            <button
              type="button"
              onClick={() => copyValue('once_secret', revealedSecret.value)}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium rounded shrink-0"
            >
              {copiedId === 'once_secret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copy Once
            </button>
          </div>
          <p className="text-[11px] text-amber-200/80">{revealedSecret.warning}</p>
        </div>
      )}

      {/* Main 2-column Grid: Create App + App Registry */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Create Developer Application */}
        <form
          onSubmit={handleCreateApp}
          className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-teal-400" />
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Create Developer Application
            </h2>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Application Name</label>
              <input
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                placeholder="e.g. Acme Web Voice Assistant"
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Platform / Framework</label>
                <select
                  value={appPlatform}
                  onChange={(e) => setAppPlatform(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                >
                  <option value="React">React</option>
                  <option value="Next.js">Next.js</option>
                  <option value="Angular">Angular</option>
                  <option value="Vue">Vue</option>
                  <option value="Vanilla JS">Vanilla JS</option>
                  <option value="Node.js">Node.js Backend</option>
                  <option value="Python">Python Backend</option>
                  <option value="React Native">React Native</option>
                  <option value="Flutter">Flutter</option>
                  <option value="Android">Android (Kotlin)</option>
                  <option value="iOS">iOS (Swift)</option>
                  <option value="Custom Backend">Custom Backend / REST</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Integration Type</label>
                <select
                  value={appIntegrationType}
                  onChange={(e) => setAppIntegrationType(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                >
                  <option value="Backend SDK + Customer Database Sync">Backend SDK + Customer Sync</option>
                  <option value="Website Voice Widget">Website Voice Widget</option>
                  <option value="Mobile Voice SDK">Mobile Voice SDK</option>
                  <option value="Outbound Calling & Webhooks">Outbound Calling & Webhooks</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Website / Application URL (optional)</label>
              <input
                type="url"
                value={appWebsiteUrl}
                onChange={(e) => setAppWebsiteUrl(e.target.value)}
                placeholder="https://app.yourdomain.com"
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-[11px]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Environment</label>
                <select
                  value={appEnv}
                  onChange={(e) => setAppEnv(e.target.value as 'sandbox' | 'production')}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                >
                  <option value="sandbox">Sandbox (pk_test / sk_test)</option>
                  <option value="production">Production (pk_live / sk_live)</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Rate Limit (req/min)</label>
                <input
                  type="number"
                  min={5}
                  max={10000}
                  value={rateLimitPerMin}
                  onChange={(e) => setRateLimitPerMin(Number(e.target.value))}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-400 mb-1">Daily Session Quota</label>
                <input
                  type="number"
                  min={10}
                  max={100000}
                  value={dailySessionQuota}
                  onChange={(e) => setDailySessionQuota(Number(e.target.value))}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Monthly Budget Cap ($)</label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  step={1}
                  value={monthlyBudgetUsd}
                  onChange={(e) => setMonthlyBudgetUsd(Number(e.target.value))}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">
                Allowed Browser Origins (comma or newline separated)
              </label>
              <textarea
                rows={2}
                value={originsText}
                onChange={(e) => setOriginsText(e.target.value)}
                placeholder="https://yourdomain.com, https://app.yourdomain.com"
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-[11px]"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Description (optional)</label>
              <input
                type="text"
                value={appDesc}
                onChange={(e) => setAppDesc(e.target.value)}
                placeholder="Website voice support + CRM call automation"
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1.5">Least-Privilege API Scopes</label>
              <div className="grid grid-cols-2 gap-1.5">
                {ALL_SCOPES.map((scope) => (
                  <label
                    key={scope}
                    className="flex items-center gap-2 bg-[#0B1120] border border-slate-800 rounded px-2 py-1.5 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={selectedScopes.includes(scope)}
                      onChange={() => toggleScope(scope)}
                      className="accent-teal-500"
                    />
                    <span className="font-mono text-[11px] text-slate-300">{scope}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={creatingApp}
            className="w-full inline-flex items-center justify-center gap-2 py-2 px-4 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-medium rounded-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            {creatingApp ? 'Issuing Keypair…' : 'Create App & Generate API Keys'}
          </button>
        </form>

        {/* Registered Applications List */}
        <div className="lg:col-span-7 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Registered Applications ({visibleApps.length})
            </h2>
            <div className="flex items-center gap-1 bg-[#0B1120] border border-slate-800 rounded-lg p-1 text-xs">
              {(['all', 'sandbox', 'production'] as const).map((env) => (
                <button
                  key={env}
                  type="button"
                  onClick={() => setEnvFilter(env)}
                  className={`px-2.5 py-1 rounded capitalize ${
                    envFilter === env
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {env}
                </button>
              ))}
            </div>
          </div>

          {visibleApps.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-800 rounded-lg">
              No developer applications yet. Create a Sandbox or Production app to obtain public & secret API keys.
            </div>
          ) : (
            <div className="space-y-3">
              {visibleApps.map((app) => {
                const inRuntime = runtimeAppIds.has(app.id);
                const selected = selectedAppId === app.id;
                return (
                  <div
                    key={app.id}
                    onClick={() => setSelectedAppId(app.id)}
                    className={`bg-[#0B1120] border rounded-lg p-4 space-y-3 cursor-pointer transition-colors ${
                      selected ? 'border-teal-500/60' : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-100">{app.name}</span>
                          <span
                            className={`text-[11px] font-mono uppercase ${
                              app.environment === 'production' ? 'text-amber-400' : 'text-teal-400'
                            }`}
                          >
                            [{app.environment}]
                          </span>
                          <span
                            className={`text-[11px] font-mono ${
                              app.status === 'active' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            · {app.status}
                          </span>
                        </div>
                        {app.description && (
                          <p className="text-xs text-slate-400 mt-0.5">{app.description}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {app.status === 'active' && (
                          <>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                handleRotateOrSyncKey(app);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] rounded"
                            >
                              <RotateCcw className="w-3 h-3" />
                              {inRuntime ? 'Rotate Secret' : 'Sync & Rotate'}
                            </button>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                handleRevokeApp(app);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-950/60 hover:bg-red-900/60 text-red-300 text-[11px] rounded"
                            >
                              <ShieldAlert className="w-3 h-3" />
                              Revoke
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] font-mono">
                      <div className="bg-[#111827] border border-slate-800 rounded px-2.5 py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-400 truncate">
                          Public: <span className="text-teal-300">{app.publicKey}</span>
                        </span>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            copyValue(`pk_${app.id}`, app.publicKey);
                          }}
                          className="text-slate-400 hover:text-slate-100 shrink-0"
                          title="Copy public key"
                        >
                          {copiedId === `pk_${app.id}` ? (
                            <Check className="w-3.5 h-3.5 text-teal-400" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                      <div className="bg-[#111827] border border-slate-800 rounded px-2.5 py-1.5 text-slate-400 truncate">
                        Secret (hashed): <span className="text-slate-200">{app.secretKeyPrefix}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="font-mono">
                        {app.rateLimitPerMin} req/min · {app.dailySessionQuota} sessions/day · ${app.monthlyBudgetUsd}/mo cap
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-300">
                        <ShieldCheck className="w-3.5 h-3.5 text-teal-400" />
                        {app.allowedOrigins?.length
                          ? `${app.allowedOrigins.length} origin(s) restricted`
                          : 'Server-to-server'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Webhooks + Live API Request Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Webhook Manager */}
        <div className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Webhook className="w-4 h-4 text-teal-400" />
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Signed Webhooks (HMAC-SHA256)
            </h2>
          </div>

          <form onSubmit={handleCreateWebhook} className="space-y-3 text-xs">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <select
                value={selectedAppId}
                onChange={(e) => setSelectedAppId(e.target.value)}
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-2 text-slate-100"
              >
                <option value="">Select App…</option>
                {developerApps
                  .filter((a) => a.status === 'active')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.environment})
                    </option>
                  ))}
              </select>
              <input
                type="url"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://api.yourapp.com/webhooks/dialwise"
                className="md:col-span-2 bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-[11px]"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {WEBHOOK_EVENT_OPTIONS.map((ev) => (
                <label
                  key={ev}
                  className="inline-flex items-center gap-1.5 bg-[#0B1120] border border-slate-800 rounded px-2 py-1 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={webhookEvents.includes(ev)}
                    onChange={() => toggleWebhookEvent(ev)}
                    className="accent-teal-500"
                  />
                  <span className="font-mono text-[11px] text-slate-300">{ev}</span>
                </label>
              ))}
            </div>

            <button
              type="submit"
              disabled={savingWebhook}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-medium rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              {savingWebhook ? 'Registering…' : 'Register Public HTTPS Webhook'}
            </button>
          </form>

          {webhookTestPreview && (
            <div className="bg-[#0B1120] border border-teal-500/40 rounded-lg p-3 space-y-1.5 text-[11px] font-mono">
              <div className="flex items-center justify-between text-teal-300">
                <span>Signed Delivery Preview ({webhookTestPreview.event})</span>
                <button
                  type="button"
                  onClick={() => setWebhookTestPreview(null)}
                  className="text-slate-400 hover:text-slate-200"
                >
                  Close
                </button>
              </div>
              <div className="text-slate-400 break-all">
                X-Dialwise-Signature: <span className="text-emerald-300">{webhookTestPreview.signature}</span>
              </div>
              <pre className="text-slate-300 overflow-x-auto max-h-32">
                {JSON.stringify(webhookTestPreview.payload, null, 2)}
              </pre>
            </div>
          )}

          <div className="divide-y divide-slate-800/80 text-xs">
            {developerWebhooks.length === 0 ? (
              <div className="py-5 text-slate-500">
                No webhooks registered. Private IP and localhost targets are automatically rejected.
              </div>
            ) : (
              developerWebhooks.map((wh) => (
                <div key={wh.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-mono text-[11px] text-slate-100 truncate">{wh.url}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {wh.events.join(', ')} · Secret {wh.signingSecretMasked}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleTestWebhook(wh)}
                      className="inline-flex items-center gap-1 px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded text-[11px]"
                    >
                      <Send className="w-3 h-3" />
                      Test Sign
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteWebhook(wh)}
                      className="p-1 text-slate-500 hover:text-red-400 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Live API Request Logs */}
        <div className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-teal-400" />
              <h2 className="text-sm font-semibold font-display text-slate-100">
                Live API Request Logs (`/api/v1/*`)
              </h2>
            </div>
            <button
              type="button"
              onClick={fetchRuntimeState}
              disabled={loadingLogs}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg"
            >
              <RefreshCw className={`w-3 h-3 ${loadingLogs ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="overflow-x-auto max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs font-mono">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-2 font-medium">Method</th>
                  <th className="py-2 px-2 font-medium">Endpoint</th>
                  <th className="py-2 px-2 font-medium">Status</th>
                  <th className="py-2 pl-2 font-medium text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {apiLogs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-500 font-sans">
                      No API v1 calls recorded in this server session yet. Create an app or test in API Docs Explorer.
                    </td>
                  </tr>
                ) : (
                  apiLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-800/30">
                      <td className="py-2 pr-2 text-teal-300">{log.method}</td>
                      <td className="py-2 px-2 text-slate-200 truncate max-w-[200px]">
                        {log.path}
                      </td>
                      <td
                        className={`py-2 px-2 ${
                          log.statusCode >= 400 ? 'text-red-400' : 'text-emerald-400'
                        }`}
                      >
                        {log.statusCode}
                      </td>
                      <td className="py-2 pl-2 text-right text-slate-400 tabular-nums">
                        {log.latencyMs}ms
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
