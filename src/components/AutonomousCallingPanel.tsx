import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Pause,
  Play,
  Radar,
  RefreshCw,
  ShieldAlert,
  XCircle,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AutomationStateSnapshot,
  AutomationTriggerType,
  CallMode,
  ComplianceEvent,
  Contact,
  DetectedContactEvaluation,
  KnowledgeDoc,
  NavModuleId,
  OrgSettings,
  SuppressionEntry,
  VoiceAgent,
} from '../types/dialwise';
import { ProviderDiagnosticsResponse } from '../hooks/useDialwiseData';

interface AutonomousCallingPanelProps {
  ownerId: string;
  contacts: Contact[];
  agents: VoiceAgent[];
  knowledgeDocs: KnowledgeDoc[];
  suppressionList: SuppressionEntry[];
  orgSettings: OrgSettings | null;
  diagnostics: ProviderDiagnosticsResponse | null;
  automationState: AutomationStateSnapshot | null;
  onAutomationUpdate: (snap: AutomationStateSnapshot) => void;
  onLogCompliance: (
    eventType: ComplianceEvent['eventType'],
    detail: string,
    contactName?: string,
    phoneMasked?: string
  ) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
  onNavigate: (mod: NavModuleId) => void;
}

export function AutonomousCallingPanel({
  ownerId,
  contacts,
  agents,
  knowledgeDocs,
  suppressionList,
  orgSettings,
  diagnostics,
  automationState,
  onAutomationUpdate,
  onLogCompliance,
  onLogAudit,
  onNavigate,
}: AutonomousCallingPanelProps) {
  const [segmentFilter, setSegmentFilter] = useState('All');
  const [selectedAgentId, setSelectedAgentId] = useState(
    agents.find((a) => a.validated)?.id || agents[0]?.id || ''
  );
  const [mode, setMode] = useState<CallMode>('demo');
  const [scanning, setScanning] = useState(false);
  const [enqueueing, setEnqueueing] = useState(false);
  const [triggeringEvent, setTriggeringEvent] = useState(false);
  const [simConsent, setSimConsent] = useState<'granted' | 'pending'>('granted');
  const [detection, setDetection] = useState<{
    totalDetected: number;
    eligibleCount: number;
    filteredCount: number;
    evaluations: DetectedContactEvaluation[];
  } | null>(null);

  const twilioConfigured = Boolean(diagnostics?.providers.twilio.configured);
  const exotelConfigured = Boolean(diagnostics?.providers.exotel.configured);
  const realPstnConfigured = twilioConfigured || exotelConfigured;
  const realProvider: 'twilio' | 'exotel' =
    orgSettings?.defaultTelephonyProvider === 'exotel' && exotelConfigured
      ? 'exotel'
      : orgSettings?.defaultTelephonyProvider === 'twilio' && twilioConfigured
        ? 'twilio'
        : twilioConfigured
          ? 'twilio'
          : 'exotel';

  const uniqueSegments = useMemo(() => {
    const set = new Set<string>();
    for (const c of contacts) {
      if (c.segment) set.add(c.segment);
    }
    return Array.from(set).sort();
  }, [contacts]);

  useEffect(() => {
    if (!selectedAgentId && agents.length > 0) {
      setSelectedAgentId((agents.find((a) => a.validated) || agents[0]).id);
    }
  }, [agents, selectedAgentId]);

  const selectedAgent = agents.find((a) => a.id === selectedAgentId) || agents[0];

  const runContactScan = async () => {
    setScanning(true);
    try {
      const res = await fetch('/api/automation/detect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contacts: contacts.map((c) => ({
            id: c.id,
            fullName: c.fullName,
            phone: c.phone,
            segment: c.segment,
            preferredLanguage: c.preferredLanguage,
            consentStatus: c.consentStatus,
            suppressed: c.suppressed,
            lastCallOutcome: c.lastCallOutcome,
          })),
          segmentFilter,
          suppressionListPhones: suppressionList.map((s) => s.phone),
          callingWindowStart: orgSettings?.callingWindowStart || '09:00',
          callingWindowEnd: orgSettings?.callingWindowEnd || '21:00',
          timezone: orgSettings?.timezone || 'Asia/Kolkata',
          agentValidated: Boolean(selectedAgent?.validated),
          disclosureText:
            orgSettings?.disclosureText ||
            'Hello, I am an AI calling assistant calling on behalf of our organization.',
          mode,
          provider: mode === 'demo' ? 'demo' : realProvider,
        }),
      });
      if (!res.ok) throw new Error('Contact detection scan failed');
      const data = await res.json();
      setDetection(data);
      toast.success(
        `Scanned ${data.totalDetected} registered contacts: ${data.eligibleCount} eligible, ${data.filteredCount} compliance-filtered.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Scan failed.');
    } finally {
      setScanning(false);
    }
  };

  const handleEnqueueEligible = async () => {
    if (!selectedAgent) {
      toast.error('Select a validated AI agent first.');
      return;
    }
    const targetContacts = contacts.filter(
      (c) => segmentFilter === 'All' || c.segment === segmentFilter
    );
    if (targetContacts.length === 0) {
      toast.error('No contacts available in the selected segment.');
      return;
    }

    setEnqueueing(true);
    try {
      const agentDocs = knowledgeDocs
        .filter((d) => d.agentId === selectedAgent.id)
        .map((d) => ({ id: d.id, title: d.title, sourceType: d.sourceType, content: d.content }));

      const res = await fetch('/api/automation/enqueue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          contacts: targetContacts.map((c) => ({
            id: c.id,
            fullName: c.fullName,
            phone: c.phone,
            segment: c.segment,
            consentStatus: c.consentStatus,
            suppressed: c.suppressed,
          })),
          agent: selectedAgent,
          knowledgeDocs: agentDocs,
          suppressionListPhones: suppressionList.map((s) => s.phone),
          callingWindowStart: orgSettings?.callingWindowStart || '09:00',
          callingWindowEnd: orgSettings?.callingWindowEnd || '21:00',
          timezone: orgSettings?.timezone || 'Asia/Kolkata',
          disclosureText:
            orgSettings?.disclosureText ||
            'Hello, I am an AI calling assistant calling on behalf of our organization.',
          mode,
          provider: mode === 'demo' ? 'demo' : realProvider,
          triggerType: 'scheduled_campaign',
          campaignName: `Auto-Detected (${segmentFilter})`,
          maxRetries: 2,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to enqueue contacts.');
        return;
      }
      if (data.automation) onAutomationUpdate(data.automation);
      await onLogAudit(
        'autonomous_enqueue',
        'smart_queue',
        `Auto-detected & queued ${data.enqueuedCount} eligible contact(s); ${data.blockedCount} blocked by compliance rules.`
      );
      if (data.enqueuedCount > 0) {
        toast.success(
          `Queued ${data.enqueuedCount} eligible contact(s) (${data.blockedCount} filtered by compliance).`
        );
      } else {
        toast.warning(`All ${data.blockedCount} contact(s) were filtered out by compliance rules.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Enqueue failed.');
    } finally {
      setEnqueueing(false);
    }
  };

  const handleToggleAutoDial = async () => {
    const next = !(automationState?.autoDialEnabled ?? true);
    const res = await fetch('/api/automation/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ autoDialEnabled: next }),
    });
    if (res.ok) {
      const snap = await res.json();
      onAutomationUpdate(snap);
      toast.info(next ? 'Autonomous call scheduler resumed.' : 'Autonomous call scheduler paused.');
    }
  };

  const handleToggleTrigger = async (triggerId: AutomationTriggerType, enabled: boolean) => {
    const res = await fetch('/api/automation/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ triggerId, triggerEnabled: enabled }),
    });
    if (res.ok) {
      onAutomationUpdate(await res.json());
    }
  };

  const handleSimulateCrmRegistration = async () => {
    if (!selectedAgent) {
      toast.error('Select a validated AI agent first.');
      return;
    }
    setTriggeringEvent(true);
    try {
      const sampleName =
        simConsent === 'granted' ? 'Kavya Nair (New CRM Registration)' : 'Arjun Rao (Unconsented Signup)';
      const samplePhone = simConsent === 'granted' ? '+919845112299' : '+919845998877';
      const agentDocs = knowledgeDocs
        .filter((d) => d.agentId === selectedAgent.id)
        .map((d) => ({ id: d.id, title: d.title, sourceType: d.sourceType, content: d.content }));

      const res = await fetch('/api/automation/trigger-event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          eventType: 'new_contact_registered',
          contact: {
            id: `crm_reg_${Date.now()}`,
            fullName: sampleName,
            phone: samplePhone,
            segment: selectedAgent.segment || 'Property Leads',
            consentStatus: simConsent,
            suppressed: false,
          },
          agent: selectedAgent,
          knowledgeDocs: agentDocs,
          suppressionListPhones: suppressionList.map((s) => s.phone),
          callingWindowStart: orgSettings?.callingWindowStart || '09:00',
          callingWindowEnd: orgSettings?.callingWindowEnd || '21:00',
          timezone: orgSettings?.timezone || 'Asia/Kolkata',
          disclosureText:
            orgSettings?.disclosureText ||
            'Hello, I am an AI calling assistant calling on behalf of our organization.',
          mode,
          provider: mode === 'demo' ? 'demo' : realProvider,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        await onLogCompliance(
          'consent_missing',
          `Autonomous CRM trigger blocked for ${sampleName}: ${(data.blockingReasons || [data.error]).join('; ')}`,
          sampleName
        );
        toast.warning(data.error || 'Auto-trigger blocked by compliance rules.');
        return;
      }
      if (data.automation) onAutomationUpdate(data.automation);
      await onLogCompliance(
        'call_authorized',
        `Autonomous CRM registration trigger queued ${sampleName} for ${selectedAgent.name}.`,
        sampleName
      );
      toast.success(`Detected ${sampleName} — compliance passed & call auto-queued!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'CRM trigger failed.');
    } finally {
      setTriggeringEvent(false);
    }
  };

  const handleQueueAction = async (queueId: string, action: 'dispatch' | 'cancel') => {
    const res = await fetch(`/api/automation/queue/${queueId}/${action}`, { method: 'POST' });
    const data = await res.json();
    if (data.automation) onAutomationUpdate(data.automation);
    if (res.ok) {
      toast.info(action === 'dispatch' ? 'Call dispatched immediately.' : 'Queued call cancelled.');
    } else {
      toast.error(data.error || `Unable to ${action} item.`);
    }
  };

  const queue = automationState?.queue || [];
  const triggers = automationState?.triggers || [];

  return (
    <div className="space-y-5">
      {/* Compliance-First Autonomous Notice */}
      <div className="bg-[#111827] border border-teal-500/25 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5 text-slate-200">
          <Radar className="w-4 h-4 text-teal-400 shrink-0" />
          <span>
            <strong>Consent-Gated Contact Detection:</strong> Dialwise automatically detects registered CRM contacts and initiates calls only when consent, DNC suppression, calling hours, and agent validation all pass.
          </span>
        </div>
        <button
          type="button"
          onClick={handleToggleAutoDial}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap ${
            automationState?.autoDialEnabled ?? true
              ? 'bg-teal-600/20 text-teal-300 border border-teal-500/40'
              : 'bg-slate-800 text-slate-300 border border-slate-700'
          }`}
        >
          {automationState?.autoDialEnabled ?? true ? (
            <>
              <Pause className="w-3.5 h-3.5" />
              Auto-Dialer Active
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5" />
              Auto-Dialer Paused
            </>
          )}
        </button>
      </div>

      {/* Automated Contact Detection Scanner */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold font-display text-slate-100">
              1. Automated CRM Contact Detection
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Scan registered contacts in Firestore to identify who is legally eligible for autonomous outreach right now
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
              className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="All">All Segments ({contacts.length})</option>
              {uniqueSegments.map((seg) => (
                <option key={seg} value={seg}>
                  {seg}
                </option>
              ))}
            </select>
            <select
              value={selectedAgentId}
              onChange={(e) => setSelectedAgentId(e.target.value)}
              className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as CallMode)}
              className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
            >
              <option value="demo">Demo Mode</option>
              <option value="real" disabled={!realPstnConfigured}>
                Real PSTN {realPstnConfigured ? `(${realProvider === 'exotel' ? 'Exotel' : 'Twilio'})` : '(Unconfigured)'}
              </option>
            </select>
            <button
              type="button"
              disabled={scanning}
              onClick={runContactScan}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium rounded-lg whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              Scan Registered Contacts
            </button>
            <button
              type="button"
              disabled={enqueueing || agents.length === 0}
              onClick={handleEnqueueEligible}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg whitespace-nowrap"
            >
              <Zap className="w-3.5 h-3.5" />
              {enqueueing ? 'Enqueueing…' : 'Auto-Queue Eligible'}
            </button>
          </div>
        </div>

        {detection && (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
                <div className="text-slate-500">Registered Contacts Detected</div>
                <div className="font-mono text-lg font-semibold text-slate-100 tabular-nums mt-0.5">
                  {detection.totalDetected}
                </div>
              </div>
              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
                <div className="text-slate-500">Eligible for Autonomous Calling</div>
                <div className="font-mono text-lg font-semibold text-emerald-400 tabular-nums mt-0.5">
                  {detection.eligibleCount}
                </div>
              </div>
              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
                <div className="text-slate-500">Blocked by Compliance Gate</div>
                <div className="font-mono text-lg font-semibold text-amber-400 tabular-nums mt-0.5">
                  {detection.filteredCount}
                </div>
              </div>
            </div>

            <div className="max-h-52 overflow-y-auto bg-[#0B1120] border border-slate-800 rounded-lg divide-y divide-slate-800/70 text-xs">
              {detection.evaluations.map((ev) => (
                <div key={ev.contactId} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-slate-100">
                      {ev.fullName}{' '}
                      <span className="font-mono text-[11px] text-slate-500 ml-1">
                        {ev.phoneMasked}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {ev.segment} · Consent: {ev.consentStatus}
                      {ev.suppressed ? ' · DNC Suppressed' : ''}
                    </div>
                  </div>
                  {ev.eligible ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400 font-medium shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Eligible
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-400 text-[11px] text-right">
                      <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                      {ev.blockingReasons[0]}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Business Triggers + Live CRM Registration Test */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
          <h2 className="text-sm font-semibold font-display text-slate-100">
            2. Autonomous Business & Schedule Triggers
          </h2>
          <div className="divide-y divide-slate-800/80">
            {triggers.map((tr) => (
              <div key={tr.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-medium text-slate-100">{tr.label}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">{tr.description}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {tr.triggeredCount} fired
                  </span>
                  <button
                    type="button"
                    onClick={() => handleToggleTrigger(tr.id, !tr.enabled)}
                    className={`px-2.5 py-1 rounded text-[11px] font-medium ${
                      tr.enabled
                        ? 'bg-teal-600/20 text-teal-300 border border-teal-500/40'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {tr.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Test Live CRM Registration Event
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              Simulate a newly registered user arriving from your CRM webhook (<span className="font-mono text-slate-300">POST /api/automation/trigger-event</span>). Verify that consented leads are automatically queued while unconsented signups are blocked.
            </p>
            <div className="pt-2 space-y-2 text-xs">
              <label className="block text-[11px] text-slate-400">Simulated Contact Consent</label>
              <select
                value={simConsent}
                onChange={(e) => setSimConsent(e.target.value as 'granted' | 'pending')}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
              >
                <option value="granted">Consent Granted (Should Auto-Queue & Dial)</option>
                <option value="pending">Consent Pending (Should Block Automatically)</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            disabled={triggeringEvent || agents.length === 0}
            onClick={handleSimulateCrmRegistration}
            className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg"
          >
            {triggeringEvent ? 'Processing Event…' : 'Fire CRM Registration Event'}
          </button>
        </div>
      </div>

      {/* Smart Call Queue & Auto-Retry Monitor */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold font-display text-slate-100">
              3. Smart Call Queue & Unanswered Retry Manager ({queue.length})
            </h2>
            <p className="text-[11px] text-slate-400">
              Automatic queue progression, concurrency throttling (max {automationState?.maxConcurrentCalls ?? 3}), and smart retries for BUSY / NO_ANSWER calls
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('live-calls')}
            className="text-xs text-teal-400 hover:text-teal-300 whitespace-nowrap"
          >
            Open Live Calls →
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-4 font-medium">Contact</th>
                <th className="py-2.5 px-4 font-medium">Trigger</th>
                <th className="py-2.5 px-4 font-medium">Agent / Mode</th>
                <th className="py-2.5 px-4 font-medium">Attempt</th>
                <th className="py-2.5 px-4 font-medium">Queue Status</th>
                <th className="py-2.5 px-4 font-medium">Outcome</th>
                <th className="py-2.5 px-4 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {queue.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    Queue is idle. Use Auto-Queue Eligible or Fire CRM Registration Event above to watch autonomous scheduling in action.
                  </td>
                </tr>
              ) : (
                queue.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-800/30">
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-100">{item.contactName}</div>
                      <div className="font-mono text-[11px] text-slate-500">{item.phoneMasked}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-300">
                      {item.triggerType}
                    </td>
                    <td className="py-2.5 px-4">
                      <span className="text-slate-200">{item.agentName}</span>
                      <span className="font-mono text-[11px] text-amber-400 ml-1.5 uppercase">
                        [{item.mode}]
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-300">
                      {item.attempt}/{item.maxRetries + 1}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-teal-400">{item.status}</td>
                    <td className="py-2.5 px-4 text-slate-400">{item.lastOutcome || '—'}</td>
                    <td className="py-2.5 px-4 text-right">
                      {(item.status === 'queued' ||
                        item.status === 'retry_scheduled' ||
                        item.status === 'callback_scheduled') && (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleQueueAction(item.id, 'dispatch')}
                            className="text-teal-400 hover:text-teal-300 font-medium"
                          >
                            Dial Now
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQueueAction(item.id, 'cancel')}
                            className="text-slate-400 hover:text-red-400"
                            title="Cancel queued call"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
