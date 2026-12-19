import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Mic,
  MicOff,
  PhoneCall,
  PhoneForwarded,
  PhoneIncoming,
  PhoneOff,
  Plus,
  Send,
  ShieldAlert,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  CallMode,
  ComplianceEvent,
  Contact,
  KnowledgeDoc,
  LiveOpsCall,
  OrgSettings,
  SuppressionEntry,
  VoiceAgent,
} from '../types/dialwise';
import { ProviderDiagnosticsResponse } from '../hooks/useDialwiseData';
import { makeSafeId } from '../lib/firebase';

interface LiveCallsViewProps {
  ownerId: string;
  operatorEmail: string;
  liveCalls: LiveOpsCall[];
  contacts: Contact[];
  agents: VoiceAgent[];
  knowledgeDocs: KnowledgeDoc[];
  suppressionList: SuppressionEntry[];
  orgSettings: OrgSettings | null;
  diagnostics: ProviderDiagnosticsResponse | null;
  wsConnected: boolean;
  onSaveCompletedCall: (
    live: LiveOpsCall,
    summaryData?: {
      summary?: string;
      outcome?: string;
      sentiment?: 'positive' | 'neutral' | 'negative' | 'unknown';
      intent?: string;
      extractedDetails?: string;
    }
  ) => Promise<void>;
  onPersistSideEffect: (sideEffect: {
    collection: string;
    record: Record<string, unknown>;
  }) => Promise<void>;
  onCreateFollowupTask: (id: string, data: Record<string, unknown>) => Promise<void>;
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
}

const CALL_LIFECYCLE_STEPS = [
  'QUEUED',
  'VALIDATING',
  'INITIATING',
  'RINGING',
  'ANSWERED',
  'CONNECTING_AI',
  'CONVERSATION_ACTIVE',
  'COMPLETED',
] as const;

const TERMINAL_STATUSES = new Set(['COMPLETED', 'FAILED', 'CANCELLED', 'BUSY', 'NO_ANSWER']);

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function LiveCallsView({
  ownerId,
  operatorEmail,
  liveCalls,
  contacts,
  agents,
  knowledgeDocs,
  suppressionList,
  orgSettings,
  diagnostics,
  wsConnected,
  onSaveCompletedCall,
  onPersistSideEffect,
  onCreateFollowupTask,
  onLogCompliance,
  onLogAudit,
}: LiveCallsViewProps) {
  const [selectedCallId, setSelectedCallId] = useState<string>('');
  const [showLaunchPanel, setShowLaunchPanel] = useState(false);

  // Quick Launch Call state
  const [launchContactId, setLaunchContactId] = useState<string>('');
  const [launchAgentId, setLaunchAgentId] = useState<string>('');
  const [launchMode, setLaunchMode] = useState<CallMode>('demo');
  const [launchProvider, setLaunchProvider] = useState<'twilio' | 'exotel' | 'sip' | 'demo'>('demo');
  const [launching, setLaunching] = useState(false);

  // Active call operator controls
  const [transferPhone, setTransferPhone] = useState('');
  const [operatorInput, setOperatorInput] = useState('');
  const [operatorSpeaker, setOperatorSpeaker] = useState<'operator' | 'human'>('operator');
  const [archiving, setArchiving] = useState(false);
  const [mutedIds, setMutedIds] = useState<Record<string, boolean>>({});
  const [tick, setTick] = useState(0);

  // Quick follow-up task form
  const [taskReason, setTaskReason] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');

  const twilioConfigured = Boolean(diagnostics?.providers.twilio.configured);
  const exotelConfigured = Boolean(diagnostics?.providers.exotel.configured);
  const realPstnReady = twilioConfigured || exotelConfigured;

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedCallId && liveCalls.length > 0) {
      setSelectedCallId(liveCalls[0].id);
    }
  }, [liveCalls, selectedCallId]);

  useEffect(() => {
    if (!launchContactId && contacts.length > 0) {
      setLaunchContactId(contacts[0].id);
    }
    if (!launchAgentId && agents.length > 0) {
      const valid = agents.find((a) => a.validated) || agents[0];
      setLaunchAgentId(valid.id);
    }
  }, [contacts, agents, launchContactId, launchAgentId]);

  const selectedCall = useMemo(
    () => liveCalls.find((c) => c.id === selectedCallId) || liveCalls[0] || null,
    [liveCalls, selectedCallId]
  );

  const selectedContact = useMemo(
    () => (selectedCall?.contactId ? contacts.find((c) => c.id === selectedCall.contactId) : null),
    [selectedCall, contacts]
  );

  const computeLiveDuration = (call: LiveOpsCall): number => {
    if (TERMINAL_STATUSES.has(call.status)) return call.durationSec || 0;
    const elapsed = Math.max(0, Math.floor((Date.now() - new Date(call.startedAt).getTime()) / 1000));
    return Math.max(call.durationSec || 0, elapsed + (tick >= 0 ? 0 : 0));
  };

  const handleLaunchCall = async (e: React.FormEvent) => {
    e.preventDefault();
    const contact = contacts.find((c) => c.id === launchContactId);
    const agent = agents.find((a) => a.id === launchAgentId);
    if (!contact || !agent) {
      toast.error('Select both a contact and an AI agent.');
      return;
    }
    setLaunching(true);
    try {
      const callId = makeSafeId('call');
      const agentDocs = knowledgeDocs
        .filter((d) => d.agentId === agent.id)
        .map((d) => ({
          id: d.id,
          title: d.title,
          sourceType: d.sourceType,
          content: d.content,
        }));

      const res = await fetch('/api/telephony/call', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId,
          ownerId,
          contactId: contact.id,
          contactName: contact.fullName,
          phone: contact.phone,
          segment: contact.segment,
          consentStatus: contact.consentStatus,
          suppressed: contact.suppressed,
          suppressionListPhones: suppressionList.map((s) => s.phone),
          callingWindowStart: orgSettings?.callingWindowStart || '09:00',
          callingWindowEnd: orgSettings?.callingWindowEnd || '21:00',
          timezone: orgSettings?.timezone || 'Asia/Kolkata',
          disclosureText:
            orgSettings?.disclosureText ||
            'Hello, I am an AI calling assistant calling on behalf of our organization.',
          mode: launchMode,
          provider: launchMode === 'demo' ? 'demo' : launchProvider,
          agent,
          knowledgeDocs: agentDocs,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        const reasons: string[] = data?.compliance?.blockingReasons || [data?.error || 'Call blocked'];
        const firstReason = reasons[0] || 'Compliance block';
        let eventType: ComplianceEvent['eventType'] = 'consent_missing';
        if (firstReason.toLowerCase().includes('suppress') || firstReason.toLowerCase().includes('dnc')) {
          eventType = 'dnc_blocked';
        } else if (firstReason.toLowerCase().includes('hours')) {
          eventType = 'outside_calling_hours';
        } else if (firstReason.toLowerCase().includes('provider') || firstReason.toLowerCase().includes('configured')) {
          eventType = 'provider_unconfigured';
        }
        await onLogCompliance(
          eventType,
          `Blocked ${launchMode.toUpperCase()} call to ${contact.fullName}: ${reasons.join('; ')}`,
          contact.fullName,
          data?.compliance?.maskedPhone || ''
        );
        toast.error(data.error || 'Call blocked by compliance rules.');
        return;
      }

      await onLogCompliance(
        'call_authorized',
        `Authorized ${launchMode.toUpperCase()} call (${callId}) to ${contact.fullName} with ${agent.name}.`,
        contact.fullName,
        data?.compliance?.maskedPhone || ''
      );
      await onLogAudit(
        'initiate_call',
        'call',
        `Initiated ${launchMode.toUpperCase()} call ${callId} to ${contact.fullName} via ${launchMode === 'demo' ? 'demo' : launchProvider}.`,
        callId
      );
      setSelectedCallId(callId);
      setShowLaunchPanel(false);
      toast.success(
        launchMode === 'demo'
          ? `Demo call started for ${contact.fullName}.`
          : `Real PSTN call dispatched for ${contact.fullName}.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to initiate call.');
    } finally {
      setLaunching(false);
    }
  };

  const handleTakeover = async () => {
    if (!selectedCall) return;
    try {
      const res = await fetch('/api/telephony/takeover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId: selectedCall.id,
          operatorName: operatorEmail,
          transferPhone: transferPhone.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        toast.error(data.message || 'Live takeover not available for this call.');
        return;
      }
      await onLogAudit('human_takeover', 'call', `Operator ${operatorEmail} took over call ${selectedCall.id}.`, selectedCall.id);
      toast.success(data.message || 'Human operator takeover active.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Takeover request failed.');
    }
  };

  const handleHangup = async () => {
    if (!selectedCall) return;
    try {
      const res = await fetch('/api/telephony/hangup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callId: selectedCall.id, reason: 'Operator ended call' }),
      });
      const data = await res.json();
      if (data.ok) {
        await onLogAudit('hangup_call', 'call', `Operator ended call ${selectedCall.id}.`, selectedCall.id);
        toast.info('Call ended.');
      } else {
        toast.error(data.message || 'Unable to hang up call.');
      }
    } catch {
      toast.error('Failed to send hangup request.');
    }
  };

  const handleOperatorMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCall || !operatorInput.trim()) return;
    try {
      const res = await fetch('/api/telephony/operator-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId: selectedCall.id,
          text: operatorInput.trim(),
          speaker: operatorSpeaker,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        setOperatorInput('');
        if (data.optOutDetected) {
          toast.warning('Opt-out phrase detected — caller will be suppressed on archive.');
        }
      }
    } catch {
      toast.error('Could not append message to live transcript.');
    }
  };

  const handleArchiveAndSummarize = async () => {
    if (!selectedCall) return;
    setArchiving(true);
    try {
      const agent = agents.find((a) => a.id === selectedCall.agentId) || agents[0];
      let summaryPayload:
        | {
            summary?: string;
            outcome?: string;
            sentiment?: 'positive' | 'neutral' | 'negative' | 'unknown';
            intent?: string;
            extractedDetails?: string;
          }
        | undefined;

      if (agent && selectedCall.transcript.length > 0) {
        const res = await fetch('/api/calls/summarize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            agent,
            contactName: selectedCall.contactName,
            transcript: selectedCall.transcript,
          }),
        });
        if (res.ok) {
          const s = await res.json();
          summaryPayload = {
            summary: s.summary,
            outcome: s.outcome,
            sentiment: s.sentiment,
            intent: s.intent,
            extractedDetails: JSON.stringify(s.extractedDetails || {}),
          };
        }
      }

      const finalCall: LiveOpsCall = {
        ...selectedCall,
        status: TERMINAL_STATUSES.has(selectedCall.status) ? selectedCall.status : 'COMPLETED',
        durationSec: computeLiveDuration(selectedCall),
      };

      await onSaveCompletedCall(finalCall, summaryPayload);
      await onLogAudit(
        'archive_call',
        'call',
        `Archived call ${selectedCall.id} to Firestore call history with AI intelligence summary.`,
        selectedCall.id
      );
      toast.success('Call archived to Call History with AI summary.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to archive call.');
    } finally {
      setArchiving(false);
    }
  };

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCall || !taskReason.trim()) return;
    await onCreateFollowupTask(makeSafeId('task'), {
      callId: selectedCall.id,
      contactName: selectedCall.contactName,
      reason: taskReason.trim(),
      priority: taskPriority,
      status: 'open',
      dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    });
    setTaskReason('');
    toast.success('Follow-up task saved to Firestore.');
  };

  const handleSimulateInbound = async () => {
    const contact = contacts[0] || {
      fullName: 'Priya Deshmukh',
      phone: '+919820112233',
      segment: 'Property Leads',
    };
    const agent = agents.find((a) => a.validated) || agents[0];
    if (!agent) {
      toast.error('Create or load an AI agent first to answer inbound calls.');
      return;
    }
    try {
      const agentDocs = knowledgeDocs
        .filter((d) => d.agentId === agent.id)
        .map((d) => ({ id: d.id, title: d.title, sourceType: d.sourceType, content: d.content }));
      const res = await fetch('/api/telephony/inbound-demo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          contactName: contact.fullName,
          phone: contact.phone,
          segment: contact.segment,
          agent,
          knowledgeDocs: agentDocs,
        }),
      });
      const data = await res.json();
      if (res.ok && data.call) {
        setSelectedCallId(data.call.id);
        await onLogAudit(
          'receive_inbound_demo',
          'call',
          `Received Demo Inbound Call from ${contact.fullName} handled by ${agent.name}.`,
          data.call.id
        );
        toast.success(`Inbound call connected from ${contact.fullName}.`);
      } else {
        toast.error(data.error || 'Could not start inbound call demo.');
      }
    } catch {
      toast.error('Failed to trigger inbound call demo.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Quick Call Launcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Live Calling Operations Center
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Real-time inbound & outbound call monitoring, speaker-labeled transcripts, tool audit trail, and provider-verified human takeover
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-xs font-mono text-slate-400">
            WS: {wsConnected ? 'Connected' : 'Reconnecting'}
          </span>
          <button
            type="button"
            onClick={handleSimulateInbound}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <PhoneIncoming className="w-3.5 h-3.5 text-teal-400" />
            Test Inbound Call
          </button>
          <button
            type="button"
            onClick={() => setShowLaunchPanel((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-teal-600 hover:bg-teal-500 text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Launch Outbound Call
          </button>
        </div>
      </div>

      {/* Inline Quick Launch Panel */}
      {showLaunchPanel && (
        <form
          onSubmit={handleLaunchCall}
          className="bg-[#111827] border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Authorized Contact</label>
            <select
              value={launchContactId}
              onChange={(e) => setLaunchContactId(e.target.value)}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName} ({c.segment}) — {c.consentStatus}
                  {c.suppressed ? ' [DNC]' : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Voice AI Agent</label>
            <select
              value={launchAgentId}
              onChange={(e) => setLaunchAgentId(e.target.value)}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} {a.validated ? '(Validated)' : '(Unvalidated)'}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Calling Mode</label>
            <select
              value={launchMode}
              onChange={(e) => {
                const m = e.target.value as CallMode;
                setLaunchMode(m);
                setLaunchProvider(
                  m === 'demo' ? 'demo' : twilioConfigured ? 'twilio' : exotelConfigured ? 'exotel' : 'twilio'
                );
              }}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="demo">Demo Mode (Simulated Call Flow)</option>
              <option value="real" disabled={!realPstnReady}>
                Real PSTN Calling {realPstnReady ? `(${twilioConfigured ? 'Twilio' : 'Exotel'} Ready)` : '(Provider Not Configured)'}
              </option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">Telephony Provider</label>
            <select
              value={launchProvider}
              onChange={(e) => setLaunchProvider(e.target.value as 'twilio' | 'exotel' | 'sip' | 'demo')}
              disabled={launchMode === 'demo'}
              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100 disabled:opacity-60"
            >
              <option value="demo">Demo Runner</option>
              <option value="twilio">Twilio Media Streams</option>
              <option value="exotel">Exotel India</option>
              <option value="sip">SIP Trunk</option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={launching || contacts.length === 0 || agents.length === 0}
              className="flex-1 px-3 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg whitespace-nowrap"
            >
              {launching ? 'Checking…' : 'Start Call'}
            </button>
            <button
              type="button"
              onClick={() => setShowLaunchPanel(false)}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-lg"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* 3-Column Operations Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[620px]">
        {/* Left: Active Calls Queue */}
        <div className="lg:col-span-3 bg-[#111827] border border-slate-800/90 rounded-xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-200">Session Queue</span>
            <span className="text-[11px] font-mono tabular-nums text-slate-400">
              {liveCalls.length} calls
            </span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
            {liveCalls.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <PhoneCall className="w-6 h-6 text-slate-600 mx-auto" />
                <div className="text-xs text-slate-400">No active call sessions</div>
                <p className="text-[11px] text-slate-500">
                  Use Launch Outbound Call above or launch a Campaign to stream real-time sessions here.
                </p>
              </div>
            ) : (
              liveCalls.map((call) => {
                const active = selectedCall?.id === call.id;
                return (
                  <button
                    key={call.id}
                    type="button"
                    onClick={() => setSelectedCallId(call.id)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      active ? 'bg-teal-500/10' : 'hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-100 truncate">
                        {call.contactName}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                        {formatDuration(computeLiveDuration(call))}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5 truncate">
                      {call.contactPhoneMasked} · {call.agentName}
                    </div>
                    <div className="flex items-center justify-between mt-1.5 text-[11px]">
                      <span
                        className={
                          call.mode === 'real'
                            ? 'text-teal-400 font-medium'
                            : 'text-amber-400 font-medium'
                        }
                      >
                        {(call.direction || 'outbound').toUpperCase()} ·{' '}
                        {call.mode === 'real' ? 'REAL' : 'DEMO'}
                      </span>
                      <span className="text-slate-400 font-mono">{call.status}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Center: Live Transcript, State Machine Timeline & Controls */}
        <div className="lg:col-span-6 bg-[#111827] border border-slate-800/90 rounded-xl flex flex-col overflow-hidden">
          {!selectedCall ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <PhoneCall className="w-8 h-8 text-slate-600 mb-3" />
              <div className="text-sm font-medium text-slate-200">Select or Launch a Call</div>
              <p className="text-xs text-slate-500 max-w-sm mt-1">
                Monitor authoritative call state transitions, live AI-human transcripts, barge-in interruptions, and operator takeover controls.
              </p>
            </div>
          ) : (
            <>
              {/* Call Top Status Bar */}
              <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-100">
                      {selectedCall.contactName}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {selectedCall.contactPhoneMasked}
                    </span>
                    <span
                      className={`text-[11px] font-mono font-medium ${
                        selectedCall.mode === 'real' ? 'text-teal-400' : 'text-amber-400'
                      }`}
                    >
                      [{selectedCall.mode === 'real' ? 'REAL' : 'DEMO'}]
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    Agent: {selectedCall.agentName} · Provider: {selectedCall.provider} · Duration:{' '}
                    <span className="font-mono tabular-nums text-slate-200">
                      {formatDuration(computeLiveDuration(selectedCall))}
                    </span>
                  </div>
                </div>

                {/* Live Operator Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setMutedIds((prev) => ({
                        ...prev,
                        [selectedCall.id]: !prev[selectedCall.id],
                      }))
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md"
                  >
                    {mutedIds[selectedCall.id] ? (
                      <>
                        <MicOff className="w-3.5 h-3.5 text-amber-400" />
                        Muted
                      </>
                    ) : (
                      <>
                        <Mic className="w-3.5 h-3.5 text-teal-400" />
                        Mute AI
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={
                      selectedCall.humanTakeover ||
                      TERMINAL_STATUSES.has(selectedCall.status) ||
                      !selectedCall.supportsLiveTakeover
                    }
                    onClick={handleTakeover}
                    title={selectedCall.takeoverLimitationReason || 'Take over live conversation'}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white rounded-md whitespace-nowrap"
                  >
                    <PhoneForwarded className="w-3.5 h-3.5" />
                    {selectedCall.humanTakeover ? 'Operator Active' : 'Take Over'}
                  </button>

                  {!TERMINAL_STATUSES.has(selectedCall.status) ? (
                    <button
                      type="button"
                      onClick={handleHangup}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-red-600/90 hover:bg-red-500 text-white rounded-md whitespace-nowrap"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                      End Call
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={archiving}
                      onClick={handleArchiveAndSummarize}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-md whitespace-nowrap"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      {archiving ? 'Archiving…' : 'Archive & Summarize'}
                    </button>
                  )}
                </div>
              </div>

              {/* Honest takeover note or Twilio transfer destination */}
              {selectedCall.mode === 'real' && !selectedCall.supportsLiveTakeover && (
                <div className="px-4 py-2 bg-amber-500/10 border-b border-amber-500/20 text-[11px] text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>{selectedCall.takeoverLimitationReason}</span>
                </div>
              )}

              {selectedCall.mode === 'real' && selectedCall.supportsLiveTakeover && !selectedCall.humanTakeover && (
                <div className="px-4 py-2 bg-[#0B1120] border-b border-slate-800 flex items-center gap-2 text-xs">
                  <span className="text-slate-400 text-[11px] whitespace-nowrap">
                    Twilio Transfer Number (E.164):
                  </span>
                  <input
                    value={transferPhone}
                    onChange={(e) => setTransferPhone(e.target.value)}
                    placeholder="+9198XXXXXXXX"
                    className="bg-[#111827] border border-slate-700 rounded px-2 py-1 text-xs text-slate-100 font-mono w-44"
                  />
                </div>
              )}

              {/* Authoritative State Machine Timeline */}
              <div className="px-4 py-2.5 border-b border-slate-800 bg-[#0B1120]/60 overflow-x-auto">
                <div className="flex items-center gap-1.5 min-w-max">
                  {CALL_LIFECYCLE_STEPS.map((step, idx) => {
                    const currentIdx = CALL_LIFECYCLE_STEPS.indexOf(
                      selectedCall.status as (typeof CALL_LIFECYCLE_STEPS)[number]
                    );
                    const reached = currentIdx >= idx;
                    const isCurrent = selectedCall.status === step;
                    return (
                      <React.Fragment key={step}>
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                            isCurrent
                              ? 'bg-teal-500/20 text-teal-300 font-semibold'
                              : reached
                                ? 'text-slate-300'
                                : 'text-slate-600'
                          }`}
                        >
                          {step}
                        </span>
                        {idx < CALL_LIFECYCLE_STEPS.length - 1 && (
                          <span className="text-slate-700 text-[10px]">→</span>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              </div>

              {/* Opt-Out Warning Banner */}
              {selectedCall.optOutDetected && (
                <div className="px-4 py-2 bg-red-500/10 border-b border-red-500/30 flex items-center gap-2 text-xs text-red-200">
                  <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
                  <span>
                    Caller opt-out detected. Contact will be added to the DNC Suppression List upon archiving.
                  </span>
                </div>
              )}

              {/* Live Transcript Stream */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {selectedCall.transcript.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    Waiting for conversation stream…
                  </div>
                ) : (
                  selectedCall.transcript.map((line) => (
                    <div
                      key={line.id}
                      className={`flex flex-col ${
                        line.speaker === 'human'
                          ? 'items-start'
                          : line.speaker === 'system'
                            ? 'items-center'
                            : 'items-end'
                      }`}
                    >
                      {line.speaker === 'system' ? (
                        <div className="text-[11px] font-mono text-slate-500 py-1">{line.text}</div>
                      ) : (
                        <div
                          className={`max-w-[85%] rounded-lg px-3.5 py-2 text-xs leading-relaxed ${
                            line.speaker === 'ai'
                              ? 'bg-teal-950/60 border border-teal-800/50 text-slate-100'
                              : line.speaker === 'operator'
                                ? 'bg-indigo-950/70 border border-indigo-700/50 text-indigo-100'
                                : 'bg-slate-800/80 border border-slate-700/80 text-slate-100'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-4 text-[10px] text-slate-400 mb-1">
                            <span className="uppercase font-mono">
                              {line.speaker === 'ai'
                                ? selectedCall.agentName
                                : line.speaker === 'operator'
                                  ? 'Human Operator'
                                  : selectedCall.contactName}
                            </span>
                            <span className="font-mono tabular-nums">
                              {new Date(line.timestamp).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                                second: '2-digit',
                              })}
                            </span>
                          </div>
                          <div>{line.text}</div>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>

              {/* Operator Live Message / Simulation Input */}
              <form
                onSubmit={handleOperatorMessage}
                className="p-3 border-t border-slate-800 bg-[#0B1120] flex items-center gap-2"
              >
                <select
                  value={operatorSpeaker}
                  onChange={(e) => setOperatorSpeaker(e.target.value as 'operator' | 'human')}
                  className="bg-[#111827] border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="operator">Operator</option>
                  {selectedCall.mode === 'demo' && <option value="human">Caller (Demo)</option>}
                </select>
                <input
                  value={operatorInput}
                  onChange={(e) => setOperatorInput(e.target.value)}
                  placeholder={
                    selectedCall.humanTakeover
                      ? 'Send live operator response or note…'
                      : 'Inject operator note or test caller opt-out phrase…'
                  }
                  className="flex-1 bg-[#111827] border border-slate-700 rounded-md px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-md"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </>
          )}
        </div>

        {/* Right: Contact Context, Tool Executions & Follow-Up Task */}
        <div className="lg:col-span-3 bg-[#111827] border border-slate-800/90 rounded-xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-800 text-xs font-semibold text-slate-200">
            Context & Live Tool Calls
          </div>
          {!selectedCall ? (
            <div className="p-6 text-xs text-slate-500 text-center">
              Contact profile, AI intent, and live tool executions display here.
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-4 space-y-5">
              {/* Contact Summary */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-slate-400">Caller Profile</div>
                <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 space-y-1 text-xs">
                  <div className="font-medium text-slate-100">{selectedCall.contactName}</div>
                  <div className="text-slate-400">Segment: {selectedCall.segment}</div>
                  {selectedContact?.company && (
                    <div className="text-slate-400">Company: {selectedContact.company}</div>
                  )}
                  {selectedContact?.preferences && (
                    <div className="text-slate-400">Notes: {selectedContact.preferences}</div>
                  )}
                  <div className="pt-1 text-teal-400">Intent: {selectedCall.intent}</div>
                </div>
              </div>

              {/* Live Tool Executions */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Wrench className="w-3 h-3" />
                    Tool Policy Gateway
                  </span>
                  <span className="font-mono tabular-nums">{selectedCall.toolExecutions.length}</span>
                </div>
                {selectedCall.toolExecutions.length === 0 ? (
                  <div className="text-xs text-slate-500 bg-[#0B1120] border border-slate-800 rounded-lg p-3">
                    No tools executed yet on this call.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {selectedCall.toolExecutions.map((tool) => {
                      const sideEffect = tool.result?.sideEffect as
                        | { collection: string; record: Record<string, unknown> }
                        | undefined;
                      return (
                        <div
                          key={tool.id}
                          className="bg-[#0B1120] border border-slate-800 rounded-lg p-2.5 space-y-1.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-teal-300 truncate">{tool.toolName}</span>
                            <span
                              className={`text-[10px] font-mono ${
                                tool.status === 'executed'
                                  ? 'text-emerald-400'
                                  : tool.status === 'requires_approval'
                                    ? 'text-amber-400'
                                    : 'text-red-400'
                              }`}
                            >
                              {tool.status}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {String(tool.result?.message || 'Validated by server gateway')}
                          </div>
                          {sideEffect?.collection && (
                            <button
                              type="button"
                              onClick={() =>
                                onPersistSideEffect(sideEffect).then(() =>
                                  toast.success(`Saved to ${sideEffect.collection}`)
                                )
                              }
                              className="w-full mt-1 px-2 py-1 text-[11px] bg-slate-800 hover:bg-slate-700 text-teal-300 rounded flex items-center justify-center gap-1"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              Save to {sideEffect.collection}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Quick Follow-Up Task */}
              <form onSubmit={handleCreateTask} className="space-y-2 pt-2 border-t border-slate-800">
                <div className="text-[11px] font-medium text-slate-400 inline-flex items-center gap-1">
                  <UserCheck className="w-3 h-3" />
                  Create Follow-Up Task
                </div>
                <input
                  value={taskReason}
                  onChange={(e) => setTaskReason(e.target.value)}
                  placeholder="e.g., Send RERA brochure & confirm Saturday visit"
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
                />
                <div className="flex items-center gap-2">
                  <select
                    value={taskPriority}
                    onChange={(e) =>
                      setTaskPriority(e.target.value as 'low' | 'medium' | 'high' | 'urgent')
                    }
                    className="bg-[#0B1120] border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                  <button
                    type="submit"
                    className="flex-1 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium rounded-lg"
                  >
                    Save Task
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
