import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  PhoneCall,
  Save,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { CallRecord, NavModuleId, VoiceAgent } from '../types/dialwise';

interface CallHistoryViewProps {
  calls: CallRecord[];
  agents: VoiceAgent[];
  onUpdateCall: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onNavigate?: (mod: NavModuleId) => void;
}

type FriendlyOutcome =
  | 'Interested'
  | 'Appointment Booked'
  | 'Callback Requested'
  | 'Information Provided'
  | 'Not Interested'
  | 'No Answer'
  | 'Needs Human Support';

function classifyFriendlyOutcome(call: CallRecord): {
  label: FriendlyOutcome;
  tone: string;
  followupLabel: string;
} {
  const raw = `${call.outcome || ''} ${call.intent || ''} ${call.summary || ''}`.toLowerCase();
  if (call.status === 'NO_ANSWER' || call.status === 'BUSY') {
    return {
      label: 'No Answer',
      tone: 'text-slate-500 dark:text-slate-400',
      followupLabel: 'Retry scheduled',
    };
  }
  if (call.humanTakeover || call.status === 'ESCALATED' || raw.includes('escalat') || raw.includes('human')) {
    return {
      label: 'Needs Human Support',
      tone: 'text-indigo-600 dark:text-indigo-400',
      followupLabel: 'Team review needed',
    };
  }
  if (raw.includes('book') || raw.includes('visit') || raw.includes('appoint') || raw.includes('order')) {
    return {
      label: 'Appointment Booked',
      tone: 'text-emerald-600 dark:text-emerald-400',
      followupLabel: 'Confirmed',
    };
  }
  if (raw.includes('callback') || raw.includes('call back') || raw.includes('follow')) {
    return {
      label: 'Callback Requested',
      tone: 'text-amber-600 dark:text-amber-400',
      followupLabel: 'Callback pending',
    };
  }
  if (call.optOutDetected || raw.includes('not interest') || raw.includes('opt out') || call.sentiment === 'negative') {
    return {
      label: 'Not Interested',
      tone: 'text-slate-500 dark:text-slate-400',
      followupLabel: call.optOutDetected ? 'Do not call' : 'Closed',
    };
  }
  if (raw.includes('interest') || raw.includes('renew') || call.sentiment === 'positive') {
    return {
      label: 'Interested',
      tone: 'text-teal-600 dark:text-teal-400',
      followupLabel: 'Follow up soon',
    };
  }
  return {
    label: 'Information Provided',
    tone: 'text-slate-700 dark:text-slate-300',
    followupLabel: 'Completed',
  };
}

function formatDurationFriendly(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function formatDateFriendly(val: unknown): string {
  if (!val) return 'Recent';
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const seconds = Number((val as { seconds: number }).seconds);
    return new Date(seconds * 1000).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  if (typeof val === 'string') {
    const d = new Date(val);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }
  return 'Recent';
}

export function CallHistoryView({
  calls,
  agents,
  onUpdateCall,
  onNavigate,
}: CallHistoryViewProps) {
  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('all');
  const [callTypeFilter, setCallTypeFilter] = useState<'all' | 'real' | 'demo'>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [summarizing, setSummarizing] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return calls.filter((c) => {
      if (callTypeFilter !== 'all' && c.mode !== callTypeFilter) return false;
      const friendly = classifyFriendlyOutcome(c);
      if (outcomeFilter !== 'all' && friendly.label !== outcomeFilter) return false;
      if (!q) return true;
      return (
        c.contactName.toLowerCase().includes(q) ||
        c.agentName.toLowerCase().includes(q) ||
        friendly.label.toLowerCase().includes(q) ||
        (c.summary || '').toLowerCase().includes(q)
      );
    });
  }, [calls, callTypeFilter, outcomeFilter, search]);

  const selectedCall = useMemo(
    () => calls.find((c) => c.id === selectedId) || null,
    [calls, selectedId]
  );

  const openDrawer = (call: CallRecord) => {
    setSelectedId(call.id);
    setNotesDraft(call.operatorNotes || '');
  };

  const handleSaveNotes = async () => {
    if (!selectedCall) return;
    await onUpdateCall(selectedCall.id, { operatorNotes: notesDraft.slice(0, 1500) });
    toast.success('Notes saved.');
  };

  const handleRegenerateSummary = async () => {
    if (!selectedCall) return;
    const agent = agents.find((a) => a.id === selectedCall.agentId) || agents[0];
    if (!agent || !selectedCall.transcript?.length) {
      toast.error('A conversation transcript is needed to refresh the summary.');
      return;
    }
    setSummarizing(true);
    try {
      const res = await fetch('/api/calls/summarize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agent,
          contactName: selectedCall.contactName,
          transcript: selectedCall.transcript,
        }),
      });
      if (!res.ok) throw new Error('Unable to refresh summary.');
      const data = await res.json();
      await onUpdateCall(selectedCall.id, {
        summary: data.summary || selectedCall.summary,
      });
      toast.success('Call summary refreshed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to refresh summary.');
    } finally {
      setSummarizing(false);
    }
  };

  const handleDownloadCsv = () => {
    const header = ['Customer', 'Date', 'AI Assistant', 'Outcome', 'Duration', 'Call Type', 'Summary'];
    const rows = filtered.map((c) => {
      const outcome = classifyFriendlyOutcome(c).label;
      return [
        c.contactName,
        formatDateFriendly(c.createdAt),
        c.agentName,
        outcome,
        formatDurationFriendly(c.durationSec),
        c.mode === 'demo' ? 'Practice Call' : 'Phone Call',
        (c.summary || '').replace(/[\r\n,]+/g, ' '),
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',');
    });
    const csv = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dialwise-call-history-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50 tracking-tight">
            Call History
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Review past conversations, customer outcomes, transcripts, and follow-up notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onNavigate && (
            <button
              type="button"
              onClick={() => onNavigate('live-calls')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              Active Calls
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download CSV
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
            {(['all', 'real', 'demo'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setCallTypeFilter(m)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                  callTypeFilter === m
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {m === 'all' ? 'All Calls' : m === 'real' ? 'Phone Calls' : 'Practice Calls'}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by outcome"
            value={outcomeFilter}
            onChange={(e) => setOutcomeFilter(e.target.value)}
            className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Outcomes</option>
            <option value="Interested">Interested</option>
            <option value="Appointment Booked">Appointment Booked</option>
            <option value="Callback Requested">Callback Requested</option>
            <option value="Information Provided">Information Provided</option>
            <option value="Not Interested">Not Interested</option>
            <option value="No Answer">No Answer</option>
            <option value="Needs Human Support">Needs Human Support</option>
          </select>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer, assistant…"
            className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
              <th className="py-3 px-4 font-medium">Customer</th>
              <th className="py-3 px-4 font-medium">Date & Time</th>
              <th className="py-3 px-4 font-medium">AI Assistant</th>
              <th className="py-3 px-4 font-medium">Outcome</th>
              <th className="py-3 px-4 font-medium">Duration</th>
              <th className="py-3 px-4 font-medium">Follow-up</th>
              <th className="py-3 px-4 font-medium text-right">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500 dark:text-slate-400">
                  No completed calls yet. Start a campaign or practice call and save the summary to see it here.
                </td>
              </tr>
            ) : (
              filtered.map((call) => {
                const outcome = classifyFriendlyOutcome(call);
                return (
                  <tr
                    key={call.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {call.contactName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {call.mode === 'demo' ? 'Practice call' : 'Phone call'}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatDateFriendly(call.createdAt)}
                    </td>
                    <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                      {call.agentName}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`font-semibold ${outcome.tone}`}>{outcome.label}</span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {formatDurationFriendly(call.durationSec)}
                    </td>
                    <td className="py-3 px-4 text-slate-500 dark:text-slate-400">
                      {outcome.followupLabel}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => openDrawer(call)}
                        className="text-teal-600 dark:text-teal-400 hover:underline font-medium"
                      >
                        View Summary
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Friendly Call Summary & Transcript Drawer */}
      {selectedCall && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-2xl bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 h-full flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-50">
                  {selectedCall.contactName}
                </h2>
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {selectedCall.agentName} · {formatDurationFriendly(selectedCall.durationSec)} ·{' '}
                  {selectedCall.mode === 'demo' ? 'Practice Call' : 'Phone Call'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              {/* Summary Panel */}
              <div className="bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Conversation Summary
                  </span>
                  <button
                    type="button"
                    disabled={summarizing}
                    onClick={handleRegenerateSummary}
                    className="inline-flex items-center gap-1 text-teal-600 dark:text-teal-400 hover:underline disabled:opacity-50 font-medium"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {summarizing ? 'Refreshing…' : 'Refresh Summary'}
                  </button>
                </div>
                <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                  {selectedCall.summary || 'No summary saved for this conversation yet.'}
                </p>
                <div className="grid grid-cols-3 gap-2 pt-2.5 border-t border-slate-200 dark:border-slate-800 text-[11px]">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Outcome:</span>{' '}
                    <span className={`font-semibold ${classifyFriendlyOutcome(selectedCall).tone}`}>
                      {classifyFriendlyOutcome(selectedCall).label}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Customer Tone:</span>{' '}
                    <span className="text-slate-800 dark:text-slate-200 capitalize">
                      {selectedCall.sentiment || 'Neutral'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Team Stepped In:</span>{' '}
                    <span className="text-slate-800 dark:text-slate-200">
                      {selectedCall.humanTakeover ? 'Yes' : 'No'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Actions Completed */}
              {(selectedCall.toolExecutions || []).length > 0 && (
                <div className="space-y-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Actions Completed
                  </div>
                  <div className="space-y-2">
                    {(selectedCall.toolExecutions || []).map((tool) => (
                      <div
                        key={tool.id}
                        className="flex items-start gap-2 bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                        <div className="text-slate-700 dark:text-slate-300">
                          {String(tool.result?.message || tool.toolName.replace(/_/g, ' '))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Transcript */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Conversation Transcript
                </div>
                <div className="bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5 max-h-64 overflow-y-auto">
                  {(selectedCall.transcript || []).filter((t) => t.speaker !== 'system').length === 0 ? (
                    <div className="text-slate-500 dark:text-slate-400">
                      No transcript recorded for this call.
                    </div>
                  ) : (
                    (selectedCall.transcript || [])
                      .filter((t) => t.speaker !== 'system')
                      .map((t) => (
                        <div key={t.id} className="leading-relaxed">
                          <span className="font-semibold text-teal-600 dark:text-teal-400 mr-2">
                            {t.speaker === 'ai'
                              ? selectedCall.agentName
                              : t.speaker === 'operator'
                                ? 'Team Member'
                                : selectedCall.contactName}
                            :
                          </span>
                          <span className="text-slate-700 dark:text-slate-200">{t.text}</span>
                        </div>
                      ))
                  )}
                </div>
              </div>

              {/* Team Follow-Up Notes */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Team Notes
                </div>
                <textarea
                  rows={3}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Add any follow-up reminders or notes for your team…"
                  className="w-full bg-slate-50 dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-xl p-3 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleSaveNotes}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Notes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
