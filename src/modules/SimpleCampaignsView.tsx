import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  BarChart3,
  Copy,
  Pause,
  Pencil,
  PhoneCall,
  Play,
  Plus,
  Search,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  AutomationStateSnapshot,
  CallRecord,
  Campaign,
  Contact,
  KnowledgeDoc,
  NavModuleId,
  OrgSettings,
  SuppressionEntry,
  VoiceAgent,
} from '../types/dialwise';
import { ProviderDiagnosticsResponse } from '../hooks/useDialwiseData';
import { makeSafeId } from '../lib/firebase';

interface SimpleCampaignsViewProps {
  ownerId: string;
  campaigns: Campaign[];
  contacts: Contact[];
  agents: VoiceAgent[];
  calls: CallRecord[];
  knowledgeDocs: KnowledgeDoc[];
  suppressionList: SuppressionEntry[];
  orgSettings: OrgSettings | null;
  diagnostics: ProviderDiagnosticsResponse | null;
  onAutomationUpdate: (state: AutomationStateSnapshot) => void;
  onCreateCampaign: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onUpdateCampaign: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteCampaign: (id: string) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
  onOpenWizard: () => void;
  onNavigate: (mod: NavModuleId) => void;
}

function getFriendlyStatus(camp: Campaign): { label: string; tone: string } {
  if (camp.status === 'active') {
    return { label: 'Running', tone: 'text-emerald-600 dark:text-emerald-400' };
  }
  if (camp.status === 'paused') {
    return { label: 'Paused', tone: 'text-amber-600 dark:text-amber-400' };
  }
  if (camp.status === 'completed') {
    return { label: 'Completed', tone: 'text-teal-600 dark:text-teal-400' };
  }
  return { label: 'Draft', tone: 'text-slate-500 dark:text-slate-400' };
}

export function SimpleCampaignsView({
  ownerId,
  campaigns,
  contacts,
  agents,
  calls,
  knowledgeDocs,
  suppressionList,
  orgSettings,
  diagnostics,
  onAutomationUpdate,
  onCreateCampaign,
  onUpdateCampaign,
  onDeleteCampaign,
  onLogAudit,
  onOpenWizard,
  onNavigate,
}: SimpleCampaignsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'paused' | 'draft' | 'completed'>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [resultsCampaignId, setResultsCampaignId] = useState<string | null>(null);
  const [editingCamp, setEditingCamp] = useState<Campaign | null>(null);
  const [editName, setEditName] = useState('');
  const [editObjective, setEditObjective] = useState('');
  const [editStart, setEditStart] = useState('09:00');
  const [editEnd, setEditEnd] = useState('20:00');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.objective.toLowerCase().includes(q) ||
        c.agentName.toLowerCase().includes(q)
      );
    });
  }, [campaigns, statusFilter, search]);

  const resultsCampaign = useMemo(
    () => campaigns.find((c) => c.id === resultsCampaignId) || null,
    [campaigns, resultsCampaignId]
  );

  const resultsCalls = useMemo(() => {
    if (!resultsCampaign) return [];
    return calls.filter(
      (c) => c.campaignId === resultsCampaign.id || c.campaignName === resultsCampaign.name
    );
  }, [calls, resultsCampaign]);

  const handleStartOrResume = async (camp: Campaign) => {
    const agent = agents.find((a) => a.id === camp.agentId) || agents[0];
    if (!agent) {
      toast.error('Please create an AI assistant before starting calls.');
      return;
    }

    const suppressionSet = new Set(suppressionList.map((s) => s.phone.replace(/[^\d+]/g, '')));
    const targetContacts = (
      camp.contactIds?.length
        ? contacts.filter((c) => camp.contactIds.includes(c.id))
        : contacts
    ).filter(
      (c) =>
        c.consentStatus === 'granted' &&
        !c.suppressed &&
        !suppressionSet.has(c.phone.replace(/[^\d+]/g, ''))
    );

    if (targetContacts.length === 0) {
      toast.error('No eligible customers found for this campaign. Review permissions in Contacts.');
      return;
    }

    setBusyId(camp.id);
    try {
      const provider =
        camp.mode === 'demo'
          ? 'demo'
          : diagnostics?.providers.twilio.configured
            ? 'twilio'
            : diagnostics?.providers.exotel.configured
              ? 'exotel'
              : 'demo';

      const docs = knowledgeDocs
        .filter((d) => d.agentId === agent.id)
        .map((d) => ({ id: d.id, title: d.title, sourceType: d.sourceType, content: d.content }));

      const res = await fetch('/api/automation/enqueue-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          contacts: targetContacts.slice(0, 25),
          agent,
          knowledgeDocs: docs,
          suppressionListPhones: suppressionList.map((s) => s.phone),
          callingWindowStart: camp.callingHoursStart || orgSettings?.callingWindowStart || '09:00',
          callingWindowEnd: camp.callingHoursEnd || orgSettings?.callingWindowEnd || '21:00',
          timezone: orgSettings?.timezone || 'Asia/Kolkata',
          disclosureText: orgSettings?.disclosureText || agent.greeting,
          mode: camp.mode,
          provider,
          campaignId: camp.id,
          campaignName: camp.name,
          maxRetries: camp.maxRetries ?? 2,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not start calling.');
      }
      if (data.state) onAutomationUpdate(data.state);

      await onUpdateCampaign(camp.id, {
        status: 'active',
        attemptedCount: (camp.attemptedCount || 0) + (data.enqueuedCount || targetContacts.length),
      });
      await onLogAudit(
        'campaign_started',
        'campaigns',
        `Started campaign "${camp.name}" for ${targetContacts.length} eligible customers.`,
        camp.id
      );
      toast.success(`"${camp.name}" is now running!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to start campaign.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePause = async (camp: Campaign) => {
    setBusyId(camp.id);
    try {
      await onUpdateCampaign(camp.id, { status: 'paused' });
      await onLogAudit('campaign_paused', 'campaigns', `Paused campaign "${camp.name}".`, camp.id);
      toast.info(`Paused "${camp.name}".`);
    } finally {
      setBusyId(null);
    }
  };

  const handleStop = async (camp: Campaign) => {
    setBusyId(camp.id);
    try {
      await onUpdateCampaign(camp.id, { status: 'completed' });
      await onLogAudit('campaign_stopped', 'campaigns', `Marked campaign "${camp.name}" completed.`, camp.id);
      toast.success(`Stopped "${camp.name}".`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDuplicate = async (camp: Campaign) => {
    const id = makeSafeId('camp');
    await onCreateCampaign(id, {
      name: `${camp.name} (Copy)`,
      campaignType: camp.campaignType,
      agentId: camp.agentId,
      agentName: camp.agentName,
      objective: camp.objective,
      scriptPreview: camp.scriptPreview || '',
      segmentCriteria: camp.segmentCriteria || '',
      mode: camp.mode,
      status: 'draft',
      contactIds: camp.contactIds || [],
      callingHoursStart: camp.callingHoursStart || '09:00',
      callingHoursEnd: camp.callingHoursEnd || '20:00',
      maxRetries: camp.maxRetries ?? 2,
      dailyCallLimit: camp.dailyCallLimit || 100,
      attemptedCount: 0,
      connectedCount: 0,
      completedCount: 0,
      convertedCount: 0,
    });
    toast.success(`Duplicated "${camp.name}" as a draft.`);
  };

  const openEditModal = (camp: Campaign) => {
    setEditingCamp(camp);
    setEditName(camp.name);
    setEditObjective(camp.objective);
    setEditStart(camp.callingHoursStart || '09:00');
    setEditEnd(camp.callingHoursEnd || '20:00');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCamp) return;
    await onUpdateCampaign(editingCamp.id, {
      name: editName.trim() || editingCamp.name,
      objective: editObjective.trim() || editingCamp.objective,
      callingHoursStart: editStart,
      callingHoursEnd: editEnd,
    });
    toast.success('Campaign updated.');
    setEditingCamp(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50 tracking-tight">
            My Campaigns
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Launch, pause, and review all your customer calling campaigns in one place.
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenWizard}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg whitespace-nowrap shadow-sm"
        >
          <Plus className="w-4 h-4" />
          Create Campaign
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
          {[
            { id: 'all' as const, label: 'All' },
            { id: 'active' as const, label: 'Running' },
            { id: 'paused' as const, label: 'Paused' },
            { id: 'draft' as const, label: 'Draft' },
            { id: 'completed' as const, label: 'Completed' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search campaigns…"
            className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </div>
      </div>

      {/* Campaign Cards */}
      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
            {campaigns.length === 0 ? 'Create your first calling campaign' : 'No matching campaigns'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            {campaigns.length === 0
              ? 'Choose a goal, pick your customers, and let our guided 5-step setup prepare everything for you.'
              : 'Try switching the status filter or clearing your search.'}
          </p>
          {campaigns.length === 0 && (
            <button
              type="button"
              onClick={onOpenWizard}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg"
            >
              <Plus className="w-4 h-4" />
              Create Campaign
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filtered.map((camp) => {
            const status = getFriendlyStatus(camp);
            const total = Math.max(camp.contactIds?.length || 0, camp.attemptedCount || 0);
            const contacted = camp.attemptedCount || 0;
            const interested = (camp.interestedCount || 0) + (camp.convertedCount || 0);
            const pct = total > 0 ? Math.min(100, Math.round((contacted / total) * 100)) : 0;
            const isBusy = busyId === camp.id;

            return (
              <div
                key={camp.id}
                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100 truncate">
                        {camp.name}
                      </h3>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Assistant: {camp.agentName} ·{' '}
                        {camp.mode === 'demo' ? 'Practice mode' : 'Phone calls'} ·{' '}
                        {camp.callingHoursStart || '09:00'}–{camp.callingHoursEnd || '20:00'}
                      </div>
                    </div>
                    <span className={`text-xs font-semibold shrink-0 ${status.tone}`}>
                      {status.label}
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                    {camp.objective}
                  </p>

                  {/* Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-600 dark:bg-teal-500 transition-all"
                        style={{ width: `${Math.max(pct, camp.status === 'active' ? 10 : 0)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        {contacted} of {total} customers contacted
                      </span>
                      <span>{interested} interested</span>
                    </div>
                  </div>
                </div>

                {/* Clear Business Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {camp.status === 'active' ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePause(camp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 rounded-md"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          Pause
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleStop(camp)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-md"
                        >
                          <Square className="w-3 h-3" />
                          Stop
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleStartOrResume(camp)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-teal-600 hover:bg-teal-500 text-white rounded-md"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {isBusy
                          ? 'Starting…'
                          : camp.status === 'paused'
                            ? 'Resume'
                            : camp.status === 'completed'
                              ? 'Run Again'
                              : 'Start Calling'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setResultsCampaignId(camp.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-md"
                    >
                      <BarChart3 className="w-3.5 h-3.5" />
                      View Results
                    </button>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEditModal(camp)}
                      title="Edit campaign"
                      className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(camp)}
                      title="Duplicate campaign"
                      className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onDeleteCampaign(camp.id).then(() =>
                          toast.success(`Deleted "${camp.name}".`)
                        )
                      }
                      title="Delete campaign"
                      className="p-1.5 text-slate-400 hover:text-red-500 rounded-md"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* RESULTS DRAWER */}
      {resultsCampaign && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-xl bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 h-full flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-50 truncate">
                  {resultsCampaign.name}
                </h2>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Assistant: {resultsCampaign.agentName} · {getFriendlyStatus(resultsCampaign).label}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setResultsCampaignId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="grid grid-cols-3 gap-3">
                {[
                  { label: 'Audience', val: resultsCampaign.contactIds?.length || 0 },
                  { label: 'Contacted', val: resultsCampaign.attemptedCount || resultsCalls.length },
                  {
                    label: 'Interested',
                    val:
                      (resultsCampaign.interestedCount || 0) +
                      (resultsCampaign.convertedCount || 0),
                  },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5"
                  >
                    <div className="text-slate-500 dark:text-slate-400">{m.label}</div>
                    <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                      {m.val}
                    </div>
                  </div>
                ))}
              </div>

              <div className="bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
                <div className="font-semibold text-slate-900 dark:text-slate-100">Campaign Goal</div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {resultsCampaign.objective}
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Recent Calls ({resultsCalls.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setResultsCampaignId(null);
                      onNavigate('live-calls');
                    }}
                    className="inline-flex items-center gap-1 text-teal-600 dark:text-teal-400 hover:underline font-medium"
                  >
                    <PhoneCall className="w-3.5 h-3.5" />
                    Monitor Live Calls
                  </button>
                </div>

                {resultsCalls.length === 0 ? (
                  <div className="bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 text-center text-slate-500 dark:text-slate-400">
                    Completed call summaries for this campaign will appear here as calls finish.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {resultsCalls.map((c) => (
                      <div key={c.id} className="p-3.5 bg-white dark:bg-[#111827]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {c.contactName}
                          </span>
                          <span className="text-teal-600 dark:text-teal-400 font-medium">
                            {c.outcome || 'Completed'}
                          </span>
                        </div>
                        {c.summary && (
                          <p className="text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                            {c.summary}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* QUICK EDIT MODAL */}
      {editingCamp && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-50">
                Edit Campaign
              </h2>
              <button
                type="button"
                onClick={() => setEditingCamp(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Campaign Name
              </label>
              <input
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Goal
              </label>
              <textarea
                rows={3}
                value={editObjective}
                onChange={(e) => setEditObjective(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg p-3 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Calling Hours Start
                </label>
                <input
                  type="time"
                  value={editStart}
                  onChange={(e) => setEditStart(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Calling Hours End
                </label>
                <input
                  type="time"
                  value={editEnd}
                  onChange={(e) => setEditEnd(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingCamp(null)}
                className="px-4 py-2 text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white font-semibold rounded-lg"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
