import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CheckCircle2,
  Copy,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AuditLog,
  BusinessOrder,
  CallRecord,
  ComplianceEvent,
  Contact,
  OrgSettings,
  SiteVisit,
  SuppressionEntry,
  UserProfile,
} from '../types/dialwise';
import { ProviderDiagnosticsResponse } from '../hooks/useDialwiseData';
import { makeSafeId } from '../lib/firebase';

const COLORS = ['#14B8A6', '#6366F1', '#D97706', '#16A34A', '#DC2626'];

/* ============================================================================
 * ANALYTICS VIEW
 * ========================================================================== */

interface AnalyticsViewProps {
  calls: CallRecord[];
  orders: BusinessOrder[];
  siteVisits: SiteVisit[];
  contacts: Contact[];
}

export function AnalyticsView({ calls, orders, siteVisits, contacts }: AnalyticsViewProps) {
  const [modeFilter, setModeFilter] = useState<'all' | 'real' | 'demo'>('all');

  const filtered = useMemo(
    () => (modeFilter === 'all' ? calls : calls.filter((c) => c.mode === modeFilter)),
    [calls, modeFilter]
  );

  const outcomeBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of filtered) {
      const k = c.outcome || c.status;
      map[k] = (map[k] || 0) + 1;
    }
    return Object.entries(map).map(([name, count]) => ({ name, count }));
  }, [filtered]);

  const sentimentData = useMemo(() => {
    const map: Record<string, number> = { positive: 0, neutral: 0, negative: 0, unknown: 0 };
    for (const c of filtered) {
      map[c.sentiment || 'neutral'] = (map[c.sentiment || 'neutral'] || 0) + 1;
    }
    return Object.entries(map)
      .filter(([, v]) => v > 0)
      .map(([name, value]) => ({ name, value }));
  }, [filtered]);

  const funnelData = useMemo(
    () => [
      { stage: 'Authorized Contacts', count: contacts.filter((c) => c.consentStatus === 'granted' && !c.suppressed).length },
      { stage: 'Calls Placed', count: filtered.length },
      { stage: 'Completed', count: filtered.filter((c) => c.status === 'COMPLETED').length },
      { stage: 'Visits / Orders', count: siteVisits.length + orders.length },
    ],
    [contacts, filtered, siteVisits, orders]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Voice Intelligence Analytics
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Conversion funnel, call outcomes, and sentiment metrics separated cleanly by Real PSTN vs Demo calls
          </p>
        </div>
        <div className="inline-flex items-center p-1 bg-[#111827] border border-slate-800 rounded-lg">
          {(['all', 'real', 'demo'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setModeFilter(m)}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                modeFilter === m ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {m === 'all' ? 'All Modes' : m === 'real' ? 'Real PSTN' : 'Demo Only'}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <h2 className="text-sm font-semibold font-display text-slate-100 mb-4">
            Conversion Funnel
          </h2>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={funnelData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis dataKey="stage" stroke="#64748B" fontSize={11} />
                <YAxis stroke="#64748B" fontSize={11} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0F172A',
                    border: '1px solid #1E293B',
                    borderRadius: '8px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="count" fill="#14B8A6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
          <h2 className="text-sm font-semibold font-display text-slate-100 mb-4">
            Caller Sentiment Distribution
          </h2>
          {sentimentData.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-500">
              Archive completed calls to populate sentiment analytics.
            </div>
          ) : (
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={sentimentData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={80}
                    paddingAngle={3}
                  >
                    {sentimentData.map((entry, idx) => (
                      <Cell key={entry.name} fill={COLORS[idx % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #1E293B',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5">
        <h2 className="text-sm font-semibold font-display text-slate-100 mb-3">
          Call Outcomes Breakdown
        </h2>
        {outcomeBreakdown.length === 0 ? (
          <div className="text-xs text-slate-500">No archived calls match the selected mode.</div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {outcomeBreakdown.map((item) => (
              <div key={item.name} className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
                <div className="text-xs text-slate-400 truncate">{item.name}</div>
                <div className="text-lg font-mono font-semibold text-slate-100 tabular-nums mt-1">
                  {item.count}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
 * COMPLIANCE & DNC SUPPRESSION VIEW
 * ========================================================================== */

interface ComplianceViewProps {
  suppressionList: SuppressionEntry[];
  complianceEvents: ComplianceEvent[];
  orgSettings: OrgSettings | null;
  onAddSuppression: (id: string, data: Record<string, unknown>) => Promise<void>;
  onDeleteSuppression: (id: string) => Promise<void>;
}

export function ComplianceView({
  suppressionList,
  complianceEvents,
  orgSettings,
  onAddSuppression,
  onDeleteSuppression,
}: ComplianceViewProps) {
  const [dncPhone, setDncPhone] = useState('');
  const [dncReason, setDncReason] = useState('');

  // Pre-Call Simulator
  const [simPhone, setSimPhone] = useState('+919820112233');
  const [simConsent, setSimConsent] = useState<'granted' | 'pending' | 'revoked'>('granted');
  const [simMode, setSimMode] = useState<'demo' | 'real'>('demo');
  const [simResult, setSimResult] = useState<{
    allowed: boolean;
    blockingReasons: string[];
    warnings: string[];
    checkedAtLocalTime: string;
  } | null>(null);

  const handleAddDnc = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = dncPhone.replace(/[^\d+]/g, '');
    if (cleaned.length < 7) {
      toast.error('Enter a valid phone number.');
      return;
    }
    await onAddSuppression(makeSafeId('supp'), {
      phone: cleaned.startsWith('+') ? cleaned : `+${cleaned}`,
      reason: dncReason.trim() || 'Manual DNC suppression',
      source: 'manual_dnc',
    });
    setDncPhone('');
    setDncReason('');
    toast.success('Number added to DNC Suppression List.');
  };

  const handleSimulateGate = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/compliance/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contactName: 'Compliance Test Contact',
        phone: simPhone,
        consentStatus: simConsent,
        suppressed: false,
        suppressionListPhones: suppressionList.map((s) => s.phone),
        callingWindowStart: orgSettings?.callingWindowStart || '09:00',
        callingWindowEnd: orgSettings?.callingWindowEnd || '21:00',
        timezone: orgSettings?.timezone || 'Asia/Kolkata',
        campaignAuthorized: true,
        agentValidated: true,
        disclosureText:
          orgSettings?.disclosureText ||
          'Hello, I am an AI calling assistant calling on behalf of our organization.',
        mode: simMode,
        provider: simMode === 'demo' ? 'demo' : 'twilio',
      }),
    });
    if (res.ok) {
      setSimResult(await res.json());
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold font-display text-slate-50">
          Compliance, Consent & DNC Guardrails
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Server-enforced pre-call validation (India TRAI/DLT & global calling rules), instant opt-out suppression, and immutable compliance logs
        </p>
      </div>

      {/* Calling Hours + Pre-Call Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold font-display text-slate-100">
            Active Policy Summary
          </h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
              <div className="text-slate-500">Jurisdiction</div>
              <div className="text-slate-100 mt-0.5">
                {orgSettings?.jurisdiction || 'India (TRAI / DLT)'}
              </div>
            </div>
            <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
              <div className="text-slate-500">Calling Window</div>
              <div className="text-slate-100 font-mono mt-0.5">
                {orgSettings?.callingWindowStart || '09:00'} – {orgSettings?.callingWindowEnd || '21:00'}{' '}
                ({orgSettings?.timezone || 'Asia/Kolkata'})
              </div>
            </div>
            <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
              <div className="text-slate-500">AI Disclosure Required</div>
              <div className="text-emerald-400 mt-0.5">Enforced on every call</div>
            </div>
            <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
              <div className="text-slate-500">Opt-Out Detection</div>
              <div className="text-emerald-400 mt-0.5">English, Hindi & Hinglish</div>
            </div>
          </div>
        </div>

        <form
          onSubmit={handleSimulateGate}
          className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3"
        >
          <h2 className="text-sm font-semibold font-display text-slate-100">
            Pre-Call Compliance Simulator
          </h2>
          <div className="grid grid-cols-3 gap-2">
            <input
              value={simPhone}
              onChange={(e) => setSimPhone(e.target.value)}
              placeholder="+919820112233"
              className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 font-mono"
            />
            <select
              value={simConsent}
              onChange={(e) => setSimConsent(e.target.value as 'granted' | 'pending' | 'revoked')}
              className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="granted">Consent: Granted</option>
              <option value="pending">Consent: Pending</option>
              <option value="revoked">Consent: Revoked</option>
            </select>
            <select
              value={simMode}
              onChange={(e) => setSimMode(e.target.value as 'demo' | 'real')}
              className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="demo">Demo Mode</option>
              <option value="real">Real PSTN</option>
            </select>
          </div>
          <button
            type="submit"
            className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
          >
            Run 8-Rule Server Check
          </button>

          {simResult && (
            <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 text-xs space-y-1">
              <div className="flex items-center gap-2 font-medium">
                {simResult.allowed ? (
                  <>
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span className="text-emerald-400">ALLOWED (Local time {simResult.checkedAtLocalTime})</span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4 text-red-400" />
                    <span className="text-red-400">BLOCKED (Local time {simResult.checkedAtLocalTime})</span>
                  </>
                )}
              </div>
              {simResult.blockingReasons.map((r) => (
                <div key={r} className="text-red-300 text-[11px]">
                  • {r}
                </div>
              ))}
              {simResult.warnings.map((w) => (
                <div key={w} className="text-amber-300 text-[11px]">
                  • {w}
                </div>
              ))}
            </div>
          )}
        </form>
      </div>

      {/* DNC Suppression List */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
        <h2 className="text-sm font-semibold font-display text-slate-100">
          DNC & Suppression List ({suppressionList.length})
        </h2>
        <form onSubmit={handleAddDnc} className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <input
            required
            value={dncPhone}
            onChange={(e) => setDncPhone(e.target.value)}
            placeholder="Phone E.164 (e.g. +919800001122)"
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
          />
          <input
            value={dncReason}
            onChange={(e) => setDncReason(e.target.value)}
            placeholder="Reason (e.g., Caller requested no further calls)"
            className="md:col-span-2 bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <button
            type="submit"
            className="py-2 bg-red-600/90 hover:bg-red-500 text-white text-xs font-medium rounded-lg"
          >
            Add to Suppression List
          </button>
        </form>

        <div className="divide-y divide-slate-800/80">
          {suppressionList.length === 0 ? (
            <div className="py-4 text-xs text-slate-500">No suppressed phone numbers yet.</div>
          ) : (
            suppressionList.map((entry) => (
              <div key={entry.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <span className="font-mono text-slate-100 mr-3">{entry.phone}</span>
                  <span className="text-slate-400">{entry.reason}</span>
                  <span className="text-[11px] font-mono text-slate-500 ml-2">[{entry.source}]</span>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteSuppression(entry.id)}
                  className="p-1 text-slate-500 hover:text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Immutable Compliance Events */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold font-display text-slate-100">
          Immutable Compliance Events ({complianceEvents.length})
        </h2>
        <div className="divide-y divide-slate-800/80 max-h-72 overflow-y-auto">
          {complianceEvents.length === 0 ? (
            <div className="py-4 text-xs text-slate-500">No compliance events logged yet.</div>
          ) : (
            complianceEvents.map((ev) => (
              <div key={ev.id} className="py-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-teal-400">{ev.eventType}</span>
                  <span className="text-slate-500 font-mono text-[11px]">
                    {ev.contactName || 'System'}
                  </span>
                </div>
                <p className="text-slate-300 mt-0.5">{ev.detail}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * AUDIT LOGS VIEW
 * ========================================================================== */

export function AuditLogsView({ auditLogs }: { auditLogs: AuditLog[] }) {
  const [filter, setFilter] = useState('');
  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (a) =>
        a.action.toLowerCase().includes(q) ||
        a.detail.toLowerCase().includes(q) ||
        a.actorEmail.toLowerCase().includes(q)
    );
  }, [auditLogs, filter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">Immutable Audit Logs</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Append-only operator, agent, approval, and telephony governance trail enforced by Firestore security rules
          </p>
        </div>
        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter action, actor, detail…"
          className="bg-[#111827] border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-slate-100 w-64"
        />
      </div>

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-3 px-4 font-medium">Action</th>
              <th className="py-3 px-4 font-medium">Resource</th>
              <th className="py-3 px-4 font-medium">Actor</th>
              <th className="py-3 px-4 font-medium">Detail</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-10 text-center text-slate-500">
                  No audit log entries match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((log) => (
                <tr key={log.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono text-teal-300">{log.action}</td>
                  <td className="py-3 px-4 font-mono text-slate-400">{log.resourceType}</td>
                  <td className="py-3 px-4 text-slate-300">{log.actorEmail}</td>
                  <td className="py-3 px-4 text-slate-300">{log.detail}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================================================================
 * TEAM & RBAC VIEW
 * ========================================================================== */

export function TeamView({ teamMembers }: { teamMembers: UserProfile[] }) {
  const roleMatrix = [
    {
      role: 'Super Admin',
      permissions: 'Platform-wide governance across all tenant organizations, security rules, telephony secrets, and billing caps',
    },
    {
      role: 'Organization Admin',
      permissions: 'Full control of a single organization workspace, compliance rules, business actions, and member access',
    },
    {
      role: 'Manager',
      permissions: 'Approve sensitive AI actions/refunds/commitments, review call performance, and supervise live escalations',
    },
    {
      role: 'Campaign Manager',
      permissions: 'Design autonomous outreach campaigns, schedule workflows, manage target segments and retry queues',
    },
    {
      role: 'AI Agent Designer',
      permissions: 'Build, version, rollback, and evaluate voice personas, instructions, knowledge bases, and tool allow-lists',
    },
    {
      role: 'Call Operator',
      permissions: 'Monitor live calls, execute human takeover/barge-in, handle inbound calls, and update operator call notes',
    },
    {
      role: 'Analyst',
      permissions: 'Inspect cross-industry conversion funnels, transcripts, sentiment distribution, and usage/cost metering',
    },
    {
      role: 'Read-only User',
      permissions: 'Auditable read-only access to dashboards, compliance records, and immutable audit trails',
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold font-display text-slate-50">
          Team & Role-Based Access Control
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Firebase Authentication identity backed by Firestore user profile roles (admin / supervisor / operator / viewer)
        </p>
      </div>

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-3 px-4 font-medium">Member</th>
              <th className="py-3 px-4 font-medium">Email</th>
              <th className="py-3 px-4 font-medium">Role</th>
              <th className="py-3 px-4 font-medium">Workspace Org ID</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {teamMembers.map((m) => (
              <tr key={m.uid}>
                <td className="py-3 px-4 font-medium text-slate-100">{m.displayName}</td>
                <td className="py-3 px-4 text-slate-300">{m.email}</td>
                <td className="py-3 px-4 font-mono uppercase text-teal-400">{m.role}</td>
                <td className="py-3 px-4 font-mono text-slate-400">{m.orgId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold font-display text-slate-100">RBAC Permission Matrix</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {roleMatrix.map((r) => (
            <div key={r.role} className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5">
              <div className="font-semibold text-slate-100">{r.role}</div>
              <p className="text-slate-400 mt-1 leading-relaxed">{r.permissions}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * INTEGRATIONS & PROVIDER DIAGNOSTICS VIEW
 * ========================================================================== */

interface IntegrationsViewProps {
  diagnostics: ProviderDiagnosticsResponse | null;
  onRefreshStatus: () => Promise<void>;
}

export function IntegrationsView({ diagnostics, onRefreshStatus }: IntegrationsViewProps) {
  const [testing, setTesting] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, { ok: boolean; message: string; latencyMs: number }>
  >({});

  const runTest = async (provider: 'gemini' | 'twilio' | 'exotel' | 'sip') => {
    setTesting(provider);
    try {
      const res = await fetch('/api/integrations/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      const data = await res.json();
      setTestResults((prev) => ({ ...prev, [provider]: data }));
      if (data.ok) toast.success(`${provider.toUpperCase()}: ${data.message}`);
      else toast.error(`${provider.toUpperCase()}: ${data.message}`);
    } catch {
      toast.error(`Connection test failed for ${provider}.`);
    } finally {
      setTesting(null);
    }
  };

  const copyText = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success('Copied webhook URL to clipboard.');
  };

  const baseUrl = diagnostics?.appUrl || window.location.origin;

  const cards = diagnostics
    ? [
        { key: 'gemini' as const, data: diagnostics.providers.geminiLive },
        { key: 'twilio' as const, data: diagnostics.providers.twilio },
        { key: 'exotel' as const, data: diagnostics.providers.exotel },
        { key: 'sip' as const, data: diagnostics.providers.sip },
      ]
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Voice AI & Telephony Integrations
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Live server-side configuration diagnostics. Secrets live exclusively in server environment / Google Cloud Secret Manager.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshStatus}
          className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh Status
        </button>
      </div>

      {/* Topology Bar */}
      {diagnostics && (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div>
            <div className="text-slate-500">GCP Project</div>
            <div className="font-mono text-slate-100 mt-0.5">{diagnostics.gcpProjectId}</div>
          </div>
          <div>
            <div className="text-slate-500">Primary Region (Cloud Run + Firestore)</div>
            <div className="font-mono text-teal-400 mt-0.5">{diagnostics.gcpRegion}</div>
          </div>
          <div>
            <div className="text-slate-500">Gemini Live API Region</div>
            <div className="font-mono text-indigo-400 mt-0.5">{diagnostics.geminiLiveRegion}</div>
          </div>
        </div>
      )}

      {/* Provider Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {cards.map(({ key, data }) => {
          const test = testResults[key];
          return (
            <div
              key={key}
              className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold font-display text-slate-100">{data.name}</h2>
                  {data.configured ? (
                    <span className="inline-flex items-center gap-1 text-xs text-emerald-400 font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Configured
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-amber-400 font-medium">
                      <XCircle className="w-3.5 h-3.5" />
                      Not Configured
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{data.notes}</p>

                {data.missingEnvVars.length > 0 && (
                  <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-2.5 text-[11px]">
                    <div className="text-slate-500 mb-1">Missing Server Environment Variables:</div>
                    <div className="font-mono text-amber-300">{data.missingEnvVars.join(', ')}</div>
                  </div>
                )}

                {test && (
                  <div
                    className={`text-[11px] font-mono rounded-lg p-2.5 border ${
                      test.ok
                        ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
                        : 'bg-red-950/30 border-red-800/60 text-red-300'
                    }`}
                  >
                    {test.message} ({test.latencyMs}ms)
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={testing === key}
                onClick={() => runTest(key)}
                className="w-full py-2 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 text-xs font-medium rounded-lg"
              >
                {testing === key ? 'Testing Connection…' : 'Test Server Connection'}
              </button>
            </div>
          );
        })}
      </div>

      {/* Webhook Endpoints Reference */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold font-display text-slate-100">
          Twilio Webhook & Media Stream Endpoints
        </h2>
        <div className="space-y-2 text-xs">
          {[
            { label: 'Outbound TwiML Voice Webhook (POST)', url: `${baseUrl}/api/telephony/twilio/twiml` },
            { label: 'Inbound Voice Reception Webhook (POST)', url: `${baseUrl}/api/telephony/twilio/inbound` },
            { label: 'Twilio Status Callback Webhook (POST)', url: `${baseUrl}/api/telephony/twilio/status` },
            { label: 'Exotel Status Callback Webhook (POST)', url: `${baseUrl}/api/telephony/exotel/status` },
            { label: 'CRM / Business Event Auto-Trigger (POST)', url: `${baseUrl}/api/automation/trigger-event` },
            {
              label: 'Bidirectional Media Stream (WSS)',
              url: `${baseUrl.replace(/^http/, 'ws')}/ws/twilio-stream`,
            },
          ].map((ep) => (
            <div
              key={ep.label}
              className="flex items-center justify-between gap-3 bg-[#0B1120] border border-slate-800 rounded-lg px-3 py-2"
            >
              <div className="min-w-0">
                <div className="text-[11px] text-slate-400">{ep.label}</div>
                <div className="font-mono text-teal-300 truncate">{ep.url}</div>
              </div>
              <button
                type="button"
                onClick={() => copyText(ep.url)}
                className="p-1.5 text-slate-400 hover:text-slate-100 shrink-0"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Universal Business System Connectors */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
        <div>
          <h2 className="text-sm font-semibold font-display text-slate-100">
            Universal Business System Connectors (Webhook & REST Event Bridges)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Connect any CRM, ERP, EHR, HRMS, or custom database via the Event Auto-Trigger endpoint above and SSRF-protected outbound Business Action webhooks.
          </p>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          {[
            { name: 'CRM Systems', detail: 'Salesforce, HubSpot, Zoho, Pipedrive' },
            { name: 'ERP & Finance', detail: 'SAP, Tally, NetSuite, Stripe' },
            { name: 'Healthcare & EHR', detail: 'FHIR / HL7 Appointment Webhooks' },
            { name: 'HRMS & Ticketing', detail: 'Greenhouse, Workday, Zendesk, Jira' },
          ].map((c) => (
            <div key={c.name} className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
              <div className="font-semibold text-slate-100">{c.name}</div>
              <div className="text-[11px] text-slate-400 mt-1">{c.detail}</div>
              <div className="text-[11px] font-mono text-teal-400 mt-1.5">Webhook Ready</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * ORGANIZATION SETTINGS VIEW
 * ========================================================================== */

interface SettingsViewProps {
  ownerId: string;
  orgSettings: OrgSettings | null;
  skillsStatus: {
    installed: boolean;
    repository?: string;
    commitShort?: string;
    totalSkills: number;
    totalPlugins: number;
    installPath?: string;
  } | null;
  onSaveSettings: (id: string, isNew: boolean, data: Record<string, unknown>) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
}

export function SettingsView({
  ownerId,
  orgSettings,
  skillsStatus,
  onSaveSettings,
  onLogAudit,
}: SettingsViewProps) {
  const [form, setForm] = useState({
    orgName: orgSettings?.orgName || 'Dialwise Operations India',
    timezone: orgSettings?.timezone || 'Asia/Kolkata',
    callingWindowStart: orgSettings?.callingWindowStart || '09:00',
    callingWindowEnd: orgSettings?.callingWindowEnd || '21:00',
    jurisdiction: orgSettings?.jurisdiction || 'India (TRAI / DLT)',
    dltEntityId: orgSettings?.dltEntityId || '',
    recordingEnabled: Boolean(orgSettings?.recordingEnabled),
    disclosureText:
      orgSettings?.disclosureText ||
      'Hello, I am an AI calling assistant calling on behalf of our organization.',
    defaultTelephonyProvider: (orgSettings?.defaultTelephonyProvider || 'demo') as
      | 'twilio'
      | 'exotel'
      | 'sip'
      | 'demo',
    defaultVoiceModel: orgSettings?.defaultVoiceModel || 'gemini-4-live',
  });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const docId = orgSettings?.id || `settings_${ownerId.slice(0, 12)}`;
      await onSaveSettings(docId, !orgSettings, form);
      await onLogAudit(
        'update_org_settings',
        'org_settings',
        `Updated calling window (${form.callingWindowStart}-${form.callingWindowEnd} ${form.timezone}) and disclosure policy.`,
        docId
      );
      toast.success('Organization settings saved to Firestore.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-xl font-semibold font-display text-slate-50">
          Organization & Compliance Settings
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Configure timezone calling windows, mandatory AI disclosure text, DLT entity ID, and default telephony routing
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4 text-xs"
      >
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-slate-400 mb-1">Organization Name</label>
            <input
              required
              value={form.orgName}
              onChange={(e) => setForm({ ...form, orgName: e.target.value })}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Compliance Jurisdiction</label>
            <input
              required
              value={form.jurisdiction}
              onChange={(e) => setForm({ ...form, jurisdiction: e.target.value })}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Timezone (IANA)</label>
            <input
              required
              value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">TRAI / DLT Entity ID (India)</label>
            <input
              value={form.dltEntityId}
              onChange={(e) => setForm({ ...form, dltEntityId: e.target.value })}
              placeholder="Optional 19-digit DLT Entity ID"
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Calling Window Start (HH:MM)</label>
            <input
              required
              value={form.callingWindowStart}
              onChange={(e) => setForm({ ...form, callingWindowStart: e.target.value })}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Calling Window End (HH:MM)</label>
            <input
              required
              value={form.callingWindowEnd}
              onChange={(e) => setForm({ ...form, callingWindowEnd: e.target.value })}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Default Telephony Provider</label>
            <select
              value={form.defaultTelephonyProvider}
              onChange={(e) =>
                setForm({
                  ...form,
                  defaultTelephonyProvider: e.target.value as 'twilio' | 'exotel' | 'sip' | 'demo',
                })
              }
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
            >
              <option value="demo">Demo Runner (No PSTN charges)</option>
              <option value="twilio">Twilio Media Streams</option>
              <option value="exotel">Exotel India</option>
              <option value="sip">SIP Trunk</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-400 mb-1">Voice AI Model</label>
            <input
              readOnly
              value={form.defaultVoiceModel}
              className="w-full bg-[#0B1120] border border-slate-800 rounded-lg px-3 py-2 text-slate-400 font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-slate-400 mb-1">Mandatory AI Identity Disclosure</label>
          <textarea
            required
            rows={2}
            value={form.disclosureText}
            onChange={(e) => setForm({ ...form, disclosureText: e.target.value })}
            className="w-full bg-[#0B1120] border border-slate-700 rounded-lg p-3 text-slate-100"
          />
        </div>

        <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={form.recordingEnabled}
            onChange={(e) => setForm({ ...form, recordingEnabled: e.target.checked })}
            className="rounded border-slate-700"
          />
          <span>Enable call recording notice (requires explicit verbal consent disclosure)</span>
        </label>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-medium rounded-lg"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Saving…' : 'Save Organization Settings'}
        </button>
      </form>

      {/* Installed Agent Skills Metadata */}
      {skillsStatus?.installed && (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 text-xs space-y-1.5">
          <div className="font-semibold text-slate-200">Workspace Google Cloud Agent Skills</div>
          <div className="text-slate-400">
            Repository: <span className="font-mono text-slate-200">{skillsStatus.repository}</span> (
            <span className="font-mono text-teal-400">{skillsStatus.commitShort}</span>)
          </div>
          <div className="text-slate-400 font-mono tabular-nums">
            {skillsStatus.totalSkills} skills · {skillsStatus.totalPlugins} plugins installed in{' '}
            {skillsStatus.installPath}
          </div>
        </div>
      )}
    </div>
  );
}
