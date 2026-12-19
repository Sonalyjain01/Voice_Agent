import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Archive,
  CheckCircle2,
  PhoneCall,
  PhoneForwarded,
  PhoneIncoming,
  PhoneOff,
  Plus,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  CallMode,
  CallStatus,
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

interface SimpleLiveCallsViewProps {
  ownerId: string;
  operatorEmail: string;
  liveCalls: LiveOpsCall[];
  contacts: Contact[];
  agents: VoiceAgent[];
  knowledgeDocs: KnowledgeDoc[];
  suppressionList: SuppressionEntry[];
  orgSettings: OrgSettings | null;
  diagnostics: ProviderDiagnosticsResponse | null;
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

const TERMINAL_STATUSES = new Set<CallStatus>([
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'BUSY',
  'NO_ANSWER',
]);

function friendlyCallStatus(status: CallStatus): { label: string; tone: string } {
  switch (status) {
    case 'QUEUED':
    case 'VALIDATING':
    case 'INITIATING':
      return { label: 'Starting call…', tone: 'text-slate-500 dark:text-slate-400' };
    case 'RINGING':
      return { label: 'Ringing', tone: 'text-amber-600 dark:text-amber-400' };
    case 'ANSWERED':
    case 'CONNECTING_AI':
      return { label: 'Connected', tone: 'text-teal-600 dark:text-teal-400' };
    case 'CONVERSATION_ACTIVE':
      return { label: 'Speaking now', tone: 'text-emerald-600 dark:text-emerald-400' };
    case 'TRANSFERRED':
    case 'ESCALATED':
      return { label: 'Transferred to team', tone: 'text-indigo-600 dark:text-indigo-400' };
    case 'COMPLETED':
      return { label: 'Completed', tone: 'text-teal-600 dark:text-teal-400' };
    case 'NO_ANSWER':
      return { label: 'No answer', tone: 'text-slate-500 dark:text-slate-400' };
    case 'BUSY':
      return { label: 'Line busy', tone: 'text-amber-600 dark:text-amber-400' };
    default:
      return { label: 'Ended', tone: 'text-slate-500 dark:text-slate-400' };
  }
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function SimpleLiveCallsView({
  ownerId,
  operatorEmail,
  liveCalls,
  contacts,
  agents,
  knowledgeDocs,
  suppressionList,
  orgSettings,
  diagnostics,
  onSaveCompletedCall,
  onCreateFollowupTask,
  onLogCompliance,
  onLogAudit,
}: SimpleLiveCallsViewProps) {
  const [selectedCallId, setSelectedCallId] = useState('');
  const [showLauncher, setShowLauncher] = useState(false);
  const [launchContactId, setLaunchContactId] = useState('');
  const [launchAgentId, setLaunchAgentId] = useState('');
  const [launchMode, setLaunchMode] = useState<CallMode>('demo');
  const [launching, setLaunching] = useState(false);

  const [transferPhone, setTransferPhone] = useState('');
  const [showTransferInput, setShowTransferInput] = useState(false);
  const [messageInput, setMessageInput] = useState('');
  const [archiving, setArchiving] = useState(false);
  const [followupNote, setFollowupNote] = useState('');
  const [tick, setTick] = useState(0);

  const realCallingReady = Boolean(
    diagnostics?.providers.twilio.configured || diagnostics?.providers.exotel.configured
  );

  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedCallId && liveCalls.length > 0) setSelectedCallId(liveCalls[0].id);
  }, [liveCalls, selectedCallId]);

  useEffect(() => {
    if (!launchContactId && contacts.length > 0) setLaunchContactId(contacts[0].id);
    if (!launchAgentId && agents.length > 0) setLaunchAgentId(agents[0].id);
  }, [contacts, agents, launchContactId, launchAgentId]);

  const selectedCall = useMemo(
    () => liveCalls.find((c) => c.id === selectedCallId) || liveCalls[0] || null,
    [liveCalls, selectedCallId]
  );

  const computeDuration = (call: LiveOpsCall) => {
    if (TERMINAL_STATUSES.has(call.status)) return call.durationSec || 0;
    const elapsed = Math.max(0, Math.floor((Date.now() - new Date(call.startedAt).getTime()) / 1000));
    return Math.max(call.durationSec || 0, elapsed + (tick >= 0 ? 0 : 0));
  };

  const handleStartCall = async (e: React.FormEvent) => {
    e.preventDefault();
    const contact = contacts.find((c) => c.id === launchContactId);
    const agent = agents.find((a) => a.id === launchAgentId);
    if (!contact || !agent) {
      toast.error('Please pick both a customer and an AI assistant.');
      return;
    }
    setLaunching(true);
    try {
      const callId = makeSafeId('call');
      const provider =
        launchMode === 'demo'
          ? 'demo'
          : diagnostics?.providers.twilio.configured
            ? 'twilio'
            : diagnostics?.providers.exotel.configured
              ? 'exotel'
              : 'demo';

      const docs = knowledgeDocs
        .filter((d) => d.agentId === agent.id)
        .map((d) => ({ id: d.id, title: d.title, sourceType: d.sourceType, content: d.content }));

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
          disclosureText: orgSettings?.disclosureText || agent.greeting,
          mode: launchMode,
          provider,
          agent,
          knowledgeDocs: docs,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const reason = data?.compliance?.blockingReasons?.[0] || data?.error || 'Could not start call.';
        await onLogCompliance('consent_missing', reason, contact.fullName);
        toast.error(reason);
        return;
      }
      await onLogAudit('initiate_call', 'call', `Started call with ${contact.fullName}.`, callId);
      setSelectedCallId(callId);
      setShowLauncher(false);
      toast.success(
        launchMode === 'demo'
          ? `Practice call started with ${contact.fullName}.`
          : `Calling ${contact.fullName} now.`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to start call.');
    } finally {
      setLaunching(false);
    }
  };

  const handleTestIncomingCall = async () => {
    const contact = contacts[0] || {
      fullName: 'Priya Deshmukh',
      phone: '+919820112233',
      segment: 'Customers',
    };
    const agent = agents[0];
    if (!agent) {
      toast.error('Create an AI assistant first to test an incoming call.');
      return;
    }
    try {
      const docs = knowledgeDocs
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
          knowledgeDocs: docs,
        }),
      });
      const data = await res.json();
      if (res.ok && data.call) {
        setSelectedCallId(data.call.id);
        toast.success(`Incoming practice call connected from ${contact.fullName}.`);
      } else {
        toast.error(data.error || 'Could not start incoming call.');
      }
    } catch {
      toast.error('Unable to start incoming call.');
    }
  };

  const handleTakeOverOrTransfer = async (transferNumber?: string) => {
    if (!selectedCall) return;
    try {
      const res = await fetch('/api/telephony/takeover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          callId: selectedCall.id,
          operatorName: operatorEmail,
          transferPhone: transferNumber || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        toast.error(data.message || 'Live takeover is not available for this call.');
        return;
      }
      setShowTransferInput(false);
      toast.success(
        transferNumber ? 'Call transferred to your team member.' : 'You have taken over the call.'
      );
    } catch {
      toast.error('Could not complete transfer.');
    }
  };

  const handleEndCall = async () => {
    if (!selectedCall) return;
    const res = await fetch('/api/telephony/hangup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callId: selectedCall.id, reason: 'Ended by team member' }),
    });
    const data = await res.json();
    if (data.ok) toast.info('Call ended.');
  };

  const handleSendNoteOrReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCall || !messageInput.trim()) return;
    const res = await fetch('/api/telephony/operator-message', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        callId: selectedCall.id,
        text: messageInput.trim(),
        speaker: selectedCall.humanTakeover ? 'operator' : 'human',
      }),
    });
    if (res.ok) setMessageInput('');
  };

  const handleSaveToHistory = async () => {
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

      await onSaveCompletedCall(
        {
          ...selectedCall,
          status: TERMINAL_STATUSES.has(selectedCall.status) ? selectedCall.status : 'COMPLETED',
          durationSec: computeDuration(selectedCall),
        },
        summaryPayload
      );
      toast.success('Call summary saved to Call History.');
    } catch {
      toast.error('Unable to save call summary.');
    } finally {
      setArchiving(false);
    }
  };

  const handleAddFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCall || !followupNote.trim()) return;
    await onCreateFollowupTask(makeSafeId('task'), {
      callId: selectedCall.id,
      contactName: selectedCall.contactName,
      reason: followupNote.trim(),
      priority: 'medium',
      status: 'open',
      dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    });
    setFollowupNote('');
    toast.success('Follow-up reminder saved.');
  };

  const recommendedNextStep = useMemo(() => {
    if (!selectedCall) return '';
    if (selectedCall.optOutDetected) return 'Customer asked not to be called again. Do-Not-Call will be applied.';
    if (selectedCall.humanTakeover) return 'A team member is handling this conversation.';
    if (selectedCall.intent?.toLowerCase().includes('book') || selectedCall.intent?.toLowerCase().includes('visit')) {
      return 'Confirm appointment details and send a reminder.';
    }
    return 'Review the transcript and save the summary to Call History once finished.';
  }, [selectedCall]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50 tracking-tight">
            Active Calls
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Listen in on live conversations, follow what customers are asking, or step in anytime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleTestIncomingCall}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium rounded-lg whitespace-nowrap"
          >
            <PhoneIncoming className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
            Try Incoming Call
          </button>
          <button
            type="button"
            onClick={() => setShowLauncher((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Start a Call
          </button>
        </div>
      </div>

      {/* Quick Call Launcher */}
      {showLauncher && (
        <form
          onSubmit={handleStartCall}
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3 items-end text-xs"
        >
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">Customer</label>
            <select
              value={launchContactId}
              onChange={(e) => setLaunchContactId(e.target.value)}
              className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
            >
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.fullName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">AI Assistant</label>
            <select
              value={launchAgentId}
              onChange={(e) => setLaunchAgentId(e.target.value)}
              className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
            >
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 dark:text-slate-400 mb-1">Call Type</label>
            <select
              value={launchMode}
              onChange={(e) => setLaunchMode(e.target.value as CallMode)}
              className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100"
            >
              <option value="demo">Practice Call (No phone charges)</option>
              <option value="real" disabled={!realCallingReady}>
                Real Phone Call {!realCallingReady ? '(Connect in Integrations)' : ''}
              </option>
            </select>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={launching}
              className="flex-1 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white font-semibold rounded-lg"
            >
              {launching ? 'Starting…' : 'Call Now'}
            </button>
            <button
              type="button"
              onClick={() => setShowLauncher(false)}
              className="px-3 py-2 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Main 3-Column Business Live Call Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[540px]">
        {/* Left: Call List */}
        <div className="lg:col-span-3 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-900 dark:text-slate-100">Current Calls</span>
            <span className="font-mono tabular-nums text-slate-500">{liveCalls.length}</span>
          </div>
          <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
            {liveCalls.length === 0 ? (
              <div className="p-6 text-center space-y-2 text-xs text-slate-500 dark:text-slate-400">
                <PhoneCall className="w-6 h-6 mx-auto text-slate-400" />
                <div>No active calls right now.</div>
              </div>
            ) : (
              liveCalls.map((call) => {
                const st = friendlyCallStatus(call.status);
                const active = selectedCall?.id === call.id;
                return (
                  <button
                    key={call.id}
                    type="button"
                    onClick={() => setSelectedCallId(call.id)}
                    className={`w-full text-left px-4 py-3 transition-colors ${
                      active
                        ? 'bg-teal-600/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {call.contactName}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 shrink-0">
                        {formatDuration(computeDuration(call))}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {call.agentName}
                    </div>
                    <div className={`text-[11px] font-medium mt-1 ${st.tone}`}>{st.label}</div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Center: Live Conversation */}
        <div className="lg:col-span-6 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden">
          {!selectedCall ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2">
              <PhoneCall className="w-8 h-8 text-slate-400" />
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Select or start a call to follow live
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                You’ll see what your customer and AI assistant are saying in real time, and you can step in or transfer anytime.
              </p>
            </div>
          ) : (
            <>
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-50">
                    {selectedCall.contactName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {selectedCall.agentName} · {friendlyCallStatus(selectedCall.status).label} ·{' '}
                    <span className="font-mono tabular-nums">
                      {formatDuration(computeDuration(selectedCall))}
                    </span>
                  </div>
                </div>

                {/* Simple Business Controls */}
                <div className="flex flex-wrap items-center gap-2">
                  {!TERMINAL_STATUSES.has(selectedCall.status) && selectedCall.supportsLiveTakeover && (
                    <>
                      <button
                        type="button"
                        disabled={selectedCall.humanTakeover}
                        onClick={() => handleTakeOverOrTransfer()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white rounded-lg"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        {selectedCall.humanTakeover ? 'You Are Speaking' : 'Take Over'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTransferInput((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-lg"
                      >
                        <PhoneForwarded className="w-3.5 h-3.5" />
                        Transfer
                      </button>
                    </>
                  )}

                  {!TERMINAL_STATUSES.has(selectedCall.status) ? (
                    <button
                      type="button"
                      onClick={handleEndCall}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-600 hover:bg-red-500 text-white rounded-lg"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                      End Call
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={archiving}
                      onClick={handleSaveToHistory}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white rounded-lg"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      {archiving ? 'Saving…' : 'Save Summary'}
                    </button>
                  )}
                </div>
              </div>

              {showTransferInput && (
                <div className="px-5 py-2.5 bg-slate-50 dark:bg-[#0B1120] border-b border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs">
                  <input
                    value={transferPhone}
                    onChange={(e) => setTransferPhone(e.target.value)}
                    placeholder="Team member phone (e.g. +919876543210)"
                    className="flex-1 bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-1.5 text-slate-900 dark:text-slate-100 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => handleTakeOverOrTransfer(transferPhone.trim())}
                    className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white font-medium rounded-lg"
                  >
                    Transfer Now
                  </button>
                </div>
              )}

              {selectedCall.optOutDetected && (
                <div className="px-5 py-2.5 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    The customer asked not to receive future calls. They will be added to your Do-Not-Call list.
                  </span>
                </div>
              )}

              {/* Live Conversation Transcript */}
              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {selectedCall.transcript.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                    Waiting for conversation to begin…
                  </div>
                ) : (
                  selectedCall.transcript
                    .filter((line) => line.speaker !== 'system')
                    .map((line) => (
                      <div
                        key={line.id}
                        className={`flex flex-col ${
                          line.speaker === 'human' ? 'items-start' : 'items-end'
                        }`}
                      >
                        <div
                          className={`max-w-[85%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                            line.speaker === 'human'
                              ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100'
                              : line.speaker === 'operator'
                                ? 'bg-indigo-600 text-white'
                                : 'bg-teal-600/12 dark:bg-teal-950/60 border border-teal-600/25 text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          <div className="text-[10px] font-semibold opacity-75 mb-0.5">
                            {line.speaker === 'human'
                              ? selectedCall.contactName
                              : line.speaker === 'operator'
                                ? 'Team Member'
                                : selectedCall.agentName}
                          </div>
                          <div>{line.text}</div>
                        </div>
                      </div>
                    ))
                )}
              </div>

              {/* Live message box */}
              <form
                onSubmit={handleSendNoteOrReply}
                className="p-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
              >
                <input
                  value={messageInput}
                  onChange={(e) => setMessageInput(e.target.value)}
                  placeholder={
                    selectedCall.humanTakeover
                      ? 'Type what you want to say to the customer…'
                      : 'Add a quick note or practice customer reply…'
                  }
                  className="flex-1 bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </>
          )}
        </div>

        {/* Right: Summary & Next Recommended Action */}
        <div className="lg:col-span-3 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-5 text-xs">
          <div className="font-semibold text-slate-900 dark:text-slate-100">Call Summary</div>

          {!selectedCall ? (
            <div className="text-slate-500 dark:text-slate-400">
              Customer interest and suggested next steps will appear here during a call.
            </div>
          ) : (
            <>
              <div className="space-y-2.5 bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Customer</div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {selectedCall.contactName}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Customer Interest</div>
                  <div className="font-medium text-teal-600 dark:text-teal-400">
                    {selectedCall.intent || 'Listening to customer needs'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Next Recommended Action
                  </div>
                  <div className="text-slate-700 dark:text-slate-300 leading-relaxed mt-0.5">
                    {recommendedNextStep}
                  </div>
                </div>
              </div>

              {selectedCall.toolExecutions.length > 0 && (
                <div className="space-y-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Completed During Call
                  </div>
                  {selectedCall.toolExecutions.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-start gap-2 bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-lg p-2.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      <div className="text-slate-700 dark:text-slate-300">
                        {String(t.result?.message || t.toolName.replace(/_/g, ' '))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddFollowup} className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Add Follow-Up Reminder
                </div>
                <input
                  value={followupNote}
                  onChange={(e) => setFollowupNote(e.target.value)}
                  placeholder="e.g. Call back tomorrow at 5 PM"
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="w-full py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-medium rounded-lg"
                >
                  Save Reminder
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
