import React, { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  AlertOctagon,
  CheckCircle2,
  Pause,
  PhoneCall,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import type { VoiceAgent } from '../types/dialwise';

interface AutoCallingRuleRecord {
  id: string;
  name: string;
  description: string;
  triggerEvent: string;
  callCategory: 'service' | 'promotional';
  requiredPurpose: string;
  segmentFilter: string;
  agentId: string;
  agentName: string;
  language: 'en-IN' | 'hi-IN' | 'hinglish' | 'en-US';
  mode: 'demo' | 'real';
  callingHoursStart: string;
  callingHoursEnd: string;
  maxAttempts: number;
  retryIntervalMin: number;
  dailyCallLimit: number;
  callsToday: number;
  budgetCapUsd: number;
  approved: boolean;
  approvedBy?: string;
  enabled: boolean;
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

interface EventDecision {
  id: string;
  eventId: string;
  eventType: string;
  contactName: string;
  phoneMasked: string;
  ruleName?: string;
  outcome: string;
  reason: string;
  timestamp: string;
}

interface BusinessAutoCallingViewProps {
  portalFetch: (input: string, init?: RequestInit) => Promise<Response>;
  agents: VoiceAgent[];
  onRefreshLiveCalls?: () => void;
}

const RULE_PRESETS = [
  {
    name: 'Welcome New Customers',
    description: 'Automatically call eligible customers right after they register on your website.',
    triggerEvent: 'customer.registered',
    callCategory: 'service' as const,
    requiredPurpose: 'service_calls',
  },
  {
    name: 'Expiring Membership Renewal',
    description: 'Reach out to members whose membership is expiring soon with a renewal offer.',
    triggerEvent: 'membership.expiring',
    callCategory: 'promotional' as const,
    requiredPurpose: 'promotional_calls',
  },
  {
    name: 'Instant Callback Request',
    description: 'Call customers immediately when they request a callback from your app or website.',
    triggerEvent: 'callback.requested',
    callCategory: 'service' as const,
    requiredPurpose: 'callback_requests',
  },
  {
    name: 'Appointment Reminder Calls',
    description: 'Confirm upcoming appointments and offer easy rescheduling.',
    triggerEvent: 'appointment.reminder',
    callCategory: 'service' as const,
    requiredPurpose: 'appointment_reminders',
  },
];

export function BusinessAutoCallingView({
  portalFetch,
  agents,
  onRefreshLiveCalls,
}: BusinessAutoCallingViewProps) {
  const [rules, setRules] = useState<AutoCallingRuleRecord[]>([]);
  const [summary, setSummary] = useState<AudienceSummary>({
    totalSynchronized: 0,
    eligibleContacts: 0,
    requiringConsent: 0,
    excludedFromCalling: 0,
    invalidNumbers: 0,
    duplicatesMerged: 0,
    emergencyStopped: false,
  });
  const [decisions, setDecisions] = useState<EventDecision[]>([]);
  const [loading, setLoading] = useState(false);

  // Create rule drawer
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('Welcome New Customers');
  const [description, setDescription] = useState('Greet newly registered eligible customers and answer their first questions.');
  const [triggerEvent, setTriggerEvent] = useState('customer.registered');
  const [callCategory, setCallCategory] = useState<'service' | 'promotional'>('service');
  const [requiredPurpose, setRequiredPurpose] = useState('service_calls');
  const [selectedAgentId, setSelectedAgentId] = useState(agents[0]?.id || 'default_agent');
  const [language, setLanguage] = useState<'en-IN' | 'hi-IN' | 'hinglish' | 'en-US'>('en-IN');
  const [callingHoursStart, setCallingHoursStart] = useState('09:00');
  const [callingHoursEnd, setCallingHoursEnd] = useState('21:00');
  const [dailyCallLimit, setDailyCallLimit] = useState(100);
  const [budgetCapUsd, setBudgetCapUsd] = useState(10);

  // Test Event Simulator
  const [simCustomerName, setSimCustomerName] = useState('Priya Verma');
  const [simPhone, setSimPhone] = useState('+919820199887');
  const [simConsent, setSimConsent] = useState<'granted' | 'pending' | 'revoked'>('granted');
  const [simDnc, setSimDnc] = useState(false);
  const [simEvent, setSimEvent] = useState('customer.registered');
  const [simPurpose, setSimPurpose] = useState('service_calls');
  const [runningSim, setRunningSim] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rulesRes, contactsRes, histRes] = await Promise.all([
        portalFetch('/api/sync/rules'),
        portalFetch('/api/sync/contacts'),
        portalFetch('/api/sync/history'),
      ]);
      if (rulesRes.ok) {
        const j = await rulesRes.json();
        setRules(j.rules || []);
      }
      if (contactsRes.ok) {
        const j = await contactsRes.json();
        if (j.summary) setSummary(j.summary);
      }
      if (histRes.ok) {
        const j = await histRes.json();
        setDecisions(j.eventDecisions || []);
      }
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, [portalFetch]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const agent = agents.find((a) => a.id === selectedAgentId);
    try {
      const res = await portalFetch('/api/sync/rules', {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim(),
          triggerEvent,
          callCategory,
          requiredPurpose,
          agentId: agent?.id || 'default_agent',
          agentName: agent?.name || 'Dialwise Assistant',
          language,
          mode: 'demo',
          callingHoursStart,
          callingHoursEnd,
          dailyCallLimit,
          budgetCapUsd,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Could not create rule.');
      toast.success('Rule saved as Draft — review and click Approve & Activate to start calling.');
      setCreating(false);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save rule.');
    }
  };

  const handleApproveRule = async (ruleId: string) => {
    try {
      const res = await portalFetch(`/api/sync/rules/${encodeURIComponent(ruleId)}/approve`, {
        method: 'POST',
        body: JSON.stringify({ enable: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Approval failed.');
      toast.success(`Approved & activated "${json.rule.name}"`);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not approve rule.');
    }
  };

  const handleToggleRule = async (rule: AutoCallingRuleRecord) => {
    try {
      const res = await portalFetch(`/api/sync/rules/${encodeURIComponent(rule.id)}/toggle`, {
        method: 'POST',
        body: JSON.stringify({ enabled: !rule.enabled }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Could not update rule.');
      toast.success(json.rule.enabled ? `Resumed "${rule.name}"` : `Paused "${rule.name}"`);
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not toggle rule.');
    }
  };

  const handleEmergencyStop = async () => {
    const nextPaused = !summary.emergencyStopped;
    try {
      const res = await portalFetch('/api/sync/emergency-stop', {
        method: 'POST',
        body: JSON.stringify({ paused: nextPaused }),
      });
      if (!res.ok) throw new Error('Emergency stop update failed');
      if (nextPaused) {
        toast.warning('Emergency Stop active — all automatic calling is paused immediately.');
      } else {
        toast.success('Emergency Stop cleared. Re-enable individual rules when ready.');
      }
      await loadData();
    } catch {
      toast.error('Unable to update emergency stop.');
    }
  };

  const handleSimulateWebsiteEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunningSim(true);
    try {
      const res = await portalFetch('/api/sync/events', {
        method: 'POST',
        body: JSON.stringify({
          eventId: `biz_evt_${Date.now()}`,
          type: simEvent,
          customerId: `cust_${simPhone.replace(/\D/g, '').slice(-6) || '001'}`,
          customer: {
            name: simCustomerName.trim(),
            phone: simPhone.trim(),
            doNotCall: simDnc,
            consent: {
              purpose: simPurpose,
              status: simConsent,
              source: 'website_signup_form',
            },
          },
          skipCallingWindowForTest: true,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error?.message || 'Test event failed.');
      const d = json.decisions?.[0];
      if (d?.outcome === 'call_initiated') {
        toast.success(`Call started for ${simCustomerName}: ${d.reason}`);
        onRefreshLiveCalls?.();
      } else {
        toast.info(d?.reason || 'Event processed.');
      }
      await loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setRunningSim(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header + Emergency Stop */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50">
            Automatic Calling
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Automatically reach eligible customers from your connected website or CRM — only with their permission and your approval.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="p-2 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={handleEmergencyStop}
            className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
              summary.emergencyStopped
                ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                : 'bg-red-600 hover:bg-red-500 text-white'
            }`}
          >
            <AlertOctagon className="w-4 h-4" />
            {summary.emergencyStopped ? 'Resume Automatic Calling' : 'Emergency Stop All Calls'}
          </button>

          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg"
          >
            <Plus className="w-4 h-4" />
            New Calling Rule
          </button>
        </div>
      </div>

      {summary.emergencyStopped && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-500/40 rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="text-sm text-red-800 dark:text-red-200 font-medium">
            Emergency Stop is active. No automatic calls will be placed until you resume calling.
          </div>
          <button
            type="button"
            onClick={handleEmergencyStop}
            className="px-3 py-1.5 bg-red-600 hover:bg-red-500 text-white text-xs font-semibold rounded-lg shrink-0"
          >
            Clear Stop
          </button>
        </div>
      )}

      {/* Audience Summary Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Synced Customers', value: summary.totalSynchronized, tone: 'text-slate-900 dark:text-slate-50' },
          { label: 'Eligible to Call', value: summary.eligibleContacts, tone: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'Awaiting Consent', value: summary.requiringConsent, tone: 'text-amber-600 dark:text-amber-400' },
          { label: 'Excluded / DND', value: summary.excludedFromCalling, tone: 'text-red-600 dark:text-red-400' },
          { label: 'Invalid Numbers', value: summary.invalidNumbers, tone: 'text-slate-500' },
          { label: 'Duplicates Merged', value: summary.duplicatesMerged, tone: 'text-teal-600 dark:text-teal-400' },
        ].map((card) => (
          <div
            key={card.label}
            className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400">{card.label}</div>
            <div className={`text-2xl font-mono font-bold tabular-nums mt-1 ${card.tone}`}>
              {card.value}
            </div>
          </div>
        ))}
      </div>

      {/* Create Automatic Calling Rule Form */}
      {creating && (
        <form
          onSubmit={handleCreateRule}
          className="bg-white dark:bg-[#111827] border border-teal-500/40 rounded-2xl p-6 space-y-5 text-xs"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-50 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-500" />
              Set Up Automatic Calling Rule
            </h2>
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
            >
              Cancel
            </button>
          </div>

          {/* One-click friendly templates */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {RULE_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => {
                  setName(p.name);
                  setDescription(p.description);
                  setTriggerEvent(p.triggerEvent);
                  setCallCategory(p.callCategory);
                  setRequiredPurpose(p.requiredPurpose);
                }}
                className={`text-left p-3 rounded-xl border transition-colors ${
                  triggerEvent === p.triggerEvent
                    ? 'border-teal-500 bg-teal-500/10'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-700'
                }`}
              >
                <div className="font-semibold text-slate-900 dark:text-slate-100">{p.name}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                  {p.description}
                </div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">
                Rule Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">
                When Should Dialwise Call?
              </label>
              <select
                value={triggerEvent}
                onChange={(e) => setTriggerEvent(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              >
                <option value="customer.registered">Customer registers on website/app</option>
                <option value="lead.created">New enquiry / lead submitted</option>
                <option value="callback.requested">Customer requests a callback</option>
                <option value="appointment.booked">Appointment booked</option>
                <option value="appointment.reminder">Upcoming appointment reminder</option>
                <option value="membership.expiring">Membership expiring soon</option>
                <option value="subscription.expiring">Subscription expiring soon</option>
                <option value="order.placed">Order placed</option>
                <option value="payment.reminder">Payment reminder</option>
                <option value="feedback.requested">Customer feedback request</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">
                Required Customer Permission
              </label>
              <select
                value={requiredPurpose}
                onChange={(e) => {
                  setRequiredPurpose(e.target.value);
                  setCallCategory(e.target.value === 'promotional_calls' ? 'promotional' : 'service');
                }}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              >
                <option value="service_calls">Service & Onboarding Calls</option>
                <option value="callback_requests">Callback Requests</option>
                <option value="appointment_reminders">Appointment Reminders</option>
                <option value="payment_reminders">Payment Reminders</option>
                <option value="feedback_surveys">Feedback Surveys</option>
                <option value="promotional_calls">Promotional Offers (Explicit Opt-In)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">
                AI Assistant
              </label>
              <select
                value={selectedAgentId}
                onChange={(e) => setSelectedAgentId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              >
                <option value="default_agent">Default AI Assistant</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">
                Language
              </label>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as typeof language)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              >
                <option value="en-IN">English (India)</option>
                <option value="hi-IN">Hindi</option>
                <option value="hinglish">Hinglish</option>
                <option value="en-US">English (US)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">
                Calling Hours
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="time"
                  value={callingHoursStart}
                  onChange={(e) => setCallingHoursStart(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-2 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="time"
                  value={callingHoursEnd}
                  onChange={(e) => setCallingHoursEnd(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">
                Daily Call Limit
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                value={dailyCallLimit}
                onChange={(e) => setDailyCallLimit(Number(e.target.value))}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block text-slate-600 dark:text-slate-300 mb-1 font-medium">
                Budget Cap ($)
              </label>
              <input
                type="number"
                min={0}
                max={10000}
                value={budgetCapUsd}
                onChange={(e) => setBudgetCapUsd(Number(e.target.value))}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-teal-500" />
              Saved in Draft mode first — calls never start until you explicitly approve.
            </span>
            <button
              type="submit"
              className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white font-semibold rounded-lg"
            >
              Save Calling Rule
            </button>
          </div>
        </form>
      )}

      {/* Active Rules + Test Simulator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Rules List */}
        <div className="lg:col-span-7 space-y-3">
          <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Your Automatic Calling Rules ({rules.length})
          </h2>

          {rules.length === 0 ? (
            <div className="bg-white dark:bg-[#111827] border border-dashed border-slate-300 dark:border-slate-800 rounded-2xl p-8 text-center space-y-3">
              <PhoneCall className="w-7 h-7 text-teal-500 mx-auto" />
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                No automatic calling rules yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Create a rule like &ldquo;Welcome New Customers&rdquo; or &ldquo;Instant Callback Request&rdquo; so Dialwise calls eligible customers automatically after you approve.
              </p>
              <button
                type="button"
                onClick={() => setCreating(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg"
              >
                <Plus className="w-4 h-4" />
                Create Your First Rule
              </button>
            </div>
          ) : (
            rules.map((rule) => (
              <div
                key={rule.id}
                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {rule.name}
                      </span>
                      <span
                        className={`text-[11px] font-medium ${
                          rule.enabled
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : rule.approved
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-500'
                        }`}
                      >
                        · {rule.enabled ? 'Active' : rule.approved ? 'Paused' : 'Needs Approval'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {rule.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {!rule.approved ? (
                      <button
                        type="button"
                        onClick={() => handleApproveRule(rule.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve & Activate
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleToggleRule(rule)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium rounded-lg"
                      >
                        {rule.enabled ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        {rule.enabled ? 'Pause' : 'Resume'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    Trigger: <strong className="text-slate-700 dark:text-slate-300">{rule.triggerEvent}</strong>
                  </span>
                  <span>
                    Consent required:{' '}
                    <strong className="text-slate-700 dark:text-slate-300">
                      {rule.requiredPurpose.replace(/_/g, ' ')}
                    </strong>
                  </span>
                  <span>
                    Hours: {rule.callingHoursStart}–{rule.callingHoursEnd}
                  </span>
                  <span className="font-mono tabular-nums">
                    Calls today: {rule.callsToday}/{rule.dailyCallLimit}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Live Website Event Simulator + Decision Feed */}
        <div className="lg:col-span-5 space-y-4">
          <form
            onSubmit={handleSimulateWebsiteEvent}
            className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-teal-500" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Test Automatic Calling (Simulate Website Signup)
              </h3>
            </div>
            <p className="text-slate-500 dark:text-slate-400">
              Try sending a test customer registration with permission granted, permission missing, or Do-Not-Call enabled to verify Dialwise compliance checks live.
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Customer Name</label>
                <input
                  type="text"
                  value={simCustomerName}
                  onChange={(e) => setSimCustomerName(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Phone</label>
                <input
                  type="text"
                  value={simPhone}
                  onChange={(e) => setSimPhone(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Event</label>
                <select
                  value={simEvent}
                  onChange={(e) => setSimEvent(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                >
                  <option value="customer.registered">customer.registered</option>
                  <option value="membership.expiring">membership.expiring</option>
                  <option value="callback.requested">callback.requested</option>
                  <option value="appointment.reminder">appointment.reminder</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Customer Consent</label>
                <select
                  value={simConsent}
                  onChange={(e) => setSimConsent(e.target.value as 'granted' | 'pending' | 'revoked')}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                >
                  <option value="granted">Permission Granted</option>
                  <option value="pending">No Consent Yet (Blocks Call)</option>
                  <option value="revoked">Consent Withdrawn (Blocks Call)</option>
                </select>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={simDnc}
                  onChange={(e) => setSimDnc(e.target.checked)}
                  className="accent-red-500"
                />
                <span>Mark on Do-Not-Call list</span>
              </label>
              <select
                value={simPurpose}
                onChange={(e) => setSimPurpose(e.target.value)}
                className="bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2 py-1 text-[11px] text-slate-900 dark:text-slate-100"
              >
                <option value="service_calls">Service Calls</option>
                <option value="promotional_calls">Promotional Calls</option>
                <option value="callback_requests">Callback Requests</option>
                <option value="appointment_reminders">Appointment Reminders</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={runningSim}
              className="w-full py-2 px-3 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold rounded-lg"
            >
              {runningSim ? 'Evaluating Compliance…' : 'Run Automatic Calling Check'}
            </button>
          </form>

          {/* Recent Compliance & Call Decisions */}
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Recent Automatic Calling Decisions ({decisions.length})
            </h3>
            <div className="space-y-2 max-h-64 overflow-y-auto text-xs">
              {decisions.length === 0 ? (
                <p className="text-slate-500">No events processed yet.</p>
              ) : (
                decisions.slice(0, 12).map((d) => (
                  <div
                    key={d.id}
                    className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {d.contactName} ({d.phoneMasked})
                      </span>
                      <span
                        className={`text-[11px] font-mono ${
                          d.outcome === 'call_initiated'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : d.outcome === 'blocked'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {d.outcome.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{d.reason}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
