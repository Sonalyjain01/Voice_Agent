import React, { useMemo, useState } from 'react';
import { Bot, CheckCircle2, FileText, Mic, Plus, Save, Search, ShieldAlert, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import {
  ALL_DIALWISE_TOOLS,
  AgentTemplateType,
  KnowledgeDoc,
  LanguageCode,
  NavModuleId,
  SegmentType,
  VoiceAgent,
} from '../types/dialwise';
import { AGENT_TEMPLATES } from '../lib/starterTemplates';
import { makeSafeId } from '../lib/firebase';

interface AgentStudioViewProps {
  agents: VoiceAgent[];
  knowledgeDocs: KnowledgeDoc[];
  onCreateAgent: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateAgent: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteAgent: (id: string) => Promise<void>;
  onCreateKnowledgeDoc: (id: string, data: Record<string, unknown>) => Promise<void>;
  onDeleteKnowledgeDoc: (id: string) => Promise<void>;
  onLogAudit: (action: string, resourceType: string, detail: string, resourceId?: string) => Promise<void>;
  onNavigate: (mod: NavModuleId) => void;
}

type StudioTab = 'overview' | 'voice' | 'instructions' | 'knowledge' | 'tools' | 'policies' | 'testing';

const PRESET_VOICES = [
  { name: 'Zephyr', note: 'Warm, articulate female voice' },
  { name: 'Kore', note: 'Clear, formal female voice' },
  { name: 'Aoede', note: 'Conversational female voice' },
  { name: 'Puck', note: 'Energetic, friendly male voice' },
  { name: 'Charon', note: 'Calm, authoritative male voice' },
  { name: 'Fenrir', note: 'Deep, steady male voice' },
];

export function AgentStudioView({
  agents,
  knowledgeDocs,
  onCreateAgent,
  onUpdateAgent,
  onDeleteAgent,
  onCreateKnowledgeDoc,
  onDeleteKnowledgeDoc,
  onLogAudit,
  onNavigate,
}: AgentStudioViewProps) {
  const [selectedId, setSelectedId] = useState<string>(agents[0]?.id || '');
  const [activeTab, setActiveTab] = useState<StudioTab>('overview');
  const [saving, setSaving] = useState(false);

  // Draft state for selected agent
  const selectedAgent = useMemo(
    () => agents.find((a) => a.id === selectedId) || agents[0] || null,
    [agents, selectedId]
  );

  const [draft, setDraft] = useState<Partial<VoiceAgent> | null>(null);
  const current = draft && draft.id === selectedAgent?.id ? { ...selectedAgent, ...draft } : selectedAgent;

  // Knowledge upload state
  const [docTitle, setDocTitle] = useState('');
  const [docSourceType, setDocSourceType] = useState<KnowledgeDoc['sourceType']>('faq');
  const [docContent, setDocContent] = useState('');
  const [ragQuery, setRagQuery] = useState('');
  const [ragResults, setRagResults] = useState<{ docTitle: string; text: string; score: number }[]>([]);

  const agentDocs = useMemo(
    () => knowledgeDocs.filter((d) => d.agentId === current?.id),
    [knowledgeDocs, current?.id]
  );

  const updateField = <K extends keyof VoiceAgent>(key: K, value: VoiceAgent[K]) => {
    if (!current) return;
    setDraft({ ...(draft && draft.id === current.id ? draft : current), id: current.id, [key]: value });
  };

  const handleCreateFromTemplate = async (tplType: AgentTemplateType) => {
    const tpl = AGENT_TEMPLATES.find((t) => t.templateType === tplType) || AGENT_TEMPLATES[0];
    const id = makeSafeId('agent');
    try {
      await onCreateAgent(id, {
        name: tpl.name,
        templateType: tpl.templateType,
        description: tpl.description,
        segment: tpl.segment,
        businessName: tpl.businessName,
        objective: tpl.objective,
        voiceName: tpl.voiceName,
        language: tpl.language,
        personality: tpl.personality,
        speakingSpeed: 1.0,
        greeting: tpl.greeting,
        instructions: tpl.instructions,
        unknownAnswerFallback: tpl.unknownAnswerFallback,
        maxCallDurationSec: tpl.maxCallDurationSec,
        silenceTimeoutSec: 8,
        allowedTools: tpl.allowedTools,
        restrictedTools: tpl.restrictedTools,
        approvalRequiredTools: tpl.approvalRequiredTools,
        validated: false,
        lastEvalScore: 0,
      });
      await onLogAudit('agent_created', 'agents', `Created agent ${tpl.name} from ${tplType} template`, id);
      setSelectedId(id);
      setDraft(null);
      toast.success(`Created agent "${tpl.name}". Run Playground evaluation to validate for campaigns.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create agent.');
    }
  };

  const handleSave = async () => {
    if (!current) return;
    setSaving(true);
    try {
      const prevVersion = Number(current.version || 1);
      const nextVersion = prevVersion + 1;
      const existingHistory = Array.isArray(selectedAgent?.versionHistory)
        ? selectedAgent.versionHistory
        : [];
      const snapshot = selectedAgent
        ? [
            {
              version: prevVersion,
              savedAt: new Date().toISOString(),
              greeting: selectedAgent.greeting,
              instructions: selectedAgent.instructions,
              voiceName: selectedAgent.voiceName,
            },
            ...existingHistory,
          ].slice(0, 12)
        : existingHistory;

      await onUpdateAgent(current.id, {
        name: current.name,
        industry: current.industry || 'Universal',
        jobRole: current.jobRole || current.segment,
        version: nextVersion,
        versionHistory: snapshot,
        templateType: current.templateType,
        description: current.description || '',
        segment: current.segment,
        businessName: current.businessName,
        objective: current.objective,
        voiceName: current.voiceName,
        language: current.language,
        personality: current.personality || 'Professional',
        speakingSpeed: Number(current.speakingSpeed || 1),
        greeting: current.greeting,
        instructions: current.instructions,
        unknownAnswerFallback: current.unknownAnswerFallback,
        maxCallDurationSec: Number(current.maxCallDurationSec || 360),
        silenceTimeoutSec: Number(current.silenceTimeoutSec || 8),
        allowedTools: current.allowedTools || [],
        restrictedTools: current.restrictedTools || [],
        approvalRequiredTools: current.approvalRequiredTools || [],
        validated: Boolean(current.validated),
        lastEvalScore: Number(current.lastEvalScore || 0),
      });
      await onLogAudit(
        'agent_updated',
        'agents',
        `Saved configuration v${nextVersion} for ${current.name}`,
        current.id
      );
      setDraft(null);
      toast.success(`Agent saved as v${nextVersion}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save agent.');
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = async (snap: {
    version: number;
    savedAt: string;
    greeting: string;
    instructions: string;
    voiceName: string;
  }) => {
    if (!current) return;
    await onUpdateAgent(current.id, {
      greeting: snap.greeting,
      instructions: snap.instructions,
      voiceName: snap.voiceName,
      version: Number(current.version || 1) + 1,
    });
    await onLogAudit(
      'agent_rollback',
      'agents',
      `Rolled back ${current.name} to snapshot v${snap.version}`,
      current.id
    );
    setDraft(null);
    toast.success(`Rolled back agent instructions & voice to v${snap.version}.`);
  };

  const handleUploadKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current || !docTitle.trim() || !docContent.trim()) return;
    try {
      const docId = makeSafeId('kdoc');
      const chunkRes = await fetch('/api/knowledge/chunk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: docId,
          title: docTitle.trim(),
          sourceType: docSourceType,
          content: docContent.trim(),
        }),
      });
      const chunkData = chunkRes.ok ? await chunkRes.json() : { chunkCount: 1 };
      const existingVersions = agentDocs.filter((d) => d.title === docTitle.trim()).length;

      await onCreateKnowledgeDoc(docId, {
        agentId: current.id,
        title: docTitle.trim(),
        sourceType: docSourceType,
        content: docContent.trim().slice(0, 49000),
        version: existingVersions + 1,
        status: 'indexed',
        chunkCount: Number(chunkData.chunkCount || 1),
      });
      await onLogAudit('knowledge_indexed', 'knowledge_docs', `Indexed "${docTitle.trim()}" (${chunkData.chunkCount} chunks)`, docId);
      setDocTitle('');
      setDocContent('');
      toast.success(`Indexed "${docTitle.trim()}" into ${chunkData.chunkCount} retrieval chunks.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to upload knowledge document.');
    }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setDocTitle(file.name.replace(/\.[^.]+$/, ''));
      setDocContent(String(reader.result || '').slice(0, 48000));
    };
    reader.readAsText(file);
  };

  const handleTestRag = async () => {
    if (!ragQuery.trim() || agentDocs.length === 0) return;
    const res = await fetch('/api/knowledge/retrieve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: ragQuery,
        docs: agentDocs.map((d) => ({
          id: d.id,
          title: d.title,
          sourceType: d.sourceType,
          content: d.content,
        })),
        topK: 3,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setRagResults(data.matches || []);
    }
  };

  const toggleToolInList = (
    listKey: 'allowedTools' | 'restrictedTools' | 'approvalRequiredTools',
    toolName: string
  ) => {
    if (!current) return;
    const list = new Set(current[listKey] || []);
    if (list.has(toolName)) list.delete(toolName);
    else list.add(toolName);
    updateField(listKey, Array.from(list));
  };

  const tabs: { id: StudioTab; label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'voice', label: 'Voice' },
    { id: 'instructions', label: 'Instructions' },
    { id: 'knowledge', label: `Knowledge (${agentDocs.length})` },
    { id: 'tools', label: 'Tools' },
    { id: 'policies', label: 'Policies' },
    { id: 'testing', label: 'Testing' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">AI Agent Studio</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure voice persona, grounded knowledge, validated tools, and safety guardrails
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {AGENT_TEMPLATES.map((tpl) => (
            <button
              key={tpl.templateType}
              type="button"
              onClick={() => handleCreateFromTemplate(tpl.templateType)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#111827] hover:bg-slate-800 border border-slate-800 text-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5 text-teal-400" />
              {tpl.segment.replace(' Leads', '')} Template
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Agent List */}
        <div className="lg:col-span-3 bg-[#111827] border border-slate-800/90 rounded-xl p-3 space-y-1.5 h-fit">
          <div className="px-2 py-1 text-xs font-medium text-slate-400">
            Configured Agents ({agents.length})
          </div>
          {agents.length === 0 ? (
            <div className="p-4 text-xs text-slate-500 text-center">
              Create an agent from any template above to begin.
            </div>
          ) : (
            agents.map((a) => {
              const active = a.id === current?.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(a.id);
                    setDraft(null);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors ${
                    active ? 'bg-teal-500/12 text-slate-50' : 'hover:bg-slate-800/60 text-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold truncate">{a.name}</span>
                    {a.validated ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    ) : (
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                    {a.segment} · {a.voiceName} · {a.language}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Agent Configuration Workspace */}
        <div className="lg:col-span-9 bg-[#111827] border border-slate-800/90 rounded-xl overflow-hidden">
          {!current ? (
            <div className="p-12 text-center space-y-2">
              <Bot className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-300">No AI Agent Selected</div>
              <p className="text-xs text-slate-500">
                Choose an existing agent or create one from the business templates above.
              </p>
            </div>
          ) : (
            <div>
              {/* Header + Save Action */}
              <div className="px-5 py-4 border-b border-slate-800/90 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold font-display text-slate-100">
                    {current.name}
                  </h2>
                  <div className="text-xs text-slate-400 mt-0.5">
                    {current.businessName} · {current.segment} ·{' '}
                    <span className={current.validated ? 'text-emerald-400' : 'text-amber-400'}>
                      {current.validated
                        ? `Validated (${current.lastEvalScore || 0}/100)`
                        : 'Needs Playground Validation'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteAgent(current.id);
                      setSelectedId('');
                      toast.success('Agent deleted.');
                    }}
                    className="p-2 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded-lg transition-colors"
                    title="Delete agent"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSave}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Saving…' : 'Save Agent'}
                  </button>
                </div>
              </div>

              {/* 7 Tabs */}
              <div className="px-5 border-b border-slate-800/90 flex items-center gap-1 overflow-x-auto">
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                      activeTab === tab.id
                        ? 'border-teal-500 text-teal-300'
                        : 'border-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Tab Content */}
              <div className="p-5 space-y-4">
                {activeTab === 'overview' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">Agent Name</span>
                      <input
                        type="text"
                        value={current.name}
                        onChange={(e) => updateField('name', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">Business Name</span>
                      <input
                        type="text"
                        value={current.businessName}
                        onChange={(e) => updateField('businessName', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">Industry / Domain</span>
                      <input
                        type="text"
                        value={current.industry || ''}
                        onChange={(e) => updateField('industry', e.target.value)}
                        placeholder="e.g. Healthcare, Banking, Education, Logistics, Custom"
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">Job Role</span>
                      <input
                        type="text"
                        value={current.jobRole || ''}
                        onChange={(e) => updateField('jobRole', e.target.value)}
                        placeholder="e.g. Patient Coordinator, Loan Advisor, SDR"
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">Target Contact Segment</span>
                      <input
                        type="text"
                        value={current.segment}
                        onChange={(e) => updateField('segment', e.target.value as SegmentType)}
                        placeholder="e.g. Patients, Candidates, EMI Reminders, Retailers"
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">Personality Style</span>
                      <input
                        type="text"
                        value={current.personality || ''}
                        onChange={(e) => updateField('personality', e.target.value)}
                        placeholder="e.g. Consultative, concise, friendly"
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </label>
                    <label className="md:col-span-2 block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">Description</span>
                      <input
                        type="text"
                        value={current.description || ''}
                        onChange={(e) => updateField('description', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </label>
                    <label className="md:col-span-2 block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">Primary Call Objective</span>
                      <textarea
                        rows={3}
                        value={current.objective}
                        onChange={(e) => updateField('objective', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </label>

                    {/* Agent Versioning & Rollback */}
                    <div className="md:col-span-2 bg-[#0B1120] border border-slate-800 rounded-lg p-4 space-y-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-200">
                          Agent Version Control & Rollback
                        </span>
                        <span className="font-mono text-teal-400">
                          Current Version: v{current.version || 1}
                        </span>
                      </div>
                      {!current.versionHistory || current.versionHistory.length === 0 ? (
                        <div className="text-xs text-slate-500">
                          Each time you click Save Agent, Dialwise snapshots the previous voice, greeting, and instructions for instant rollback.
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-800/80">
                          {current.versionHistory.slice(0, 5).map((snap, idx) => (
                            <div
                              key={`${snap.version}-${idx}`}
                              className="py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0">
                                <span className="font-mono text-slate-200">v{snap.version}</span>
                                <span className="text-slate-500 ml-2">
                                  {snap.voiceName} · {snap.savedAt.slice(0, 16).replace('T', ' ')}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleRollback(snap)}
                                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-teal-300 rounded text-[11px] font-medium"
                              >
                                Rollback
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'voice' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-slate-300">Voice AI Engine</span>
                        <input
                          type="text"
                          readOnly
                          value="Gemini Live API (gemini-4-live)"
                          className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-400"
                        />
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-slate-300">Language & Code-Switching</span>
                        <select
                          value={current.language}
                          onChange={(e) => updateField('language', e.target.value as LanguageCode)}
                          className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                        >
                          <option value="en-IN">Indian English (en-IN)</option>
                          <option value="hi-IN">Hindi (hi-IN)</option>
                          <option value="hinglish">Hinglish (Adaptive)</option>
                          <option value="en-US">US English (en-US)</option>
                        </select>
                      </label>
                      <label className="block space-y-1.5">
                        <span className="text-xs font-medium text-slate-300">
                          Speaking Pace ({current.speakingSpeed || 1.0}x)
                        </span>
                        <input
                          type="range"
                          min="0.8"
                          max="1.25"
                          step="0.05"
                          value={current.speakingSpeed || 1.0}
                          onChange={(e) => updateField('speakingSpeed', Number(e.target.value))}
                          className="w-full accent-teal-500 mt-2"
                        />
                      </label>
                    </div>
                    <div>
                      <div className="text-xs font-medium text-slate-300 mb-2">
                        Gemini Live Preset Voice
                      </div>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                        {PRESET_VOICES.map((v) => (
                          <button
                            key={v.name}
                            type="button"
                            onClick={() => updateField('voiceName', v.name)}
                            className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors ${
                              current.voiceName === v.name
                                ? 'bg-teal-500/12 border-teal-500 text-slate-50'
                                : 'bg-[#0B1120] border-slate-800 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <div className="text-xs font-semibold">{v.name}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">{v.note}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'instructions' && (
                  <div className="space-y-4">
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">
                        Transparent AI Greeting (must disclose AI assistant identity)
                      </span>
                      <textarea
                        rows={2}
                        value={current.greeting}
                        onChange={(e) => updateField('greeting', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">
                        Dynamic Conversation Strategy, Qualification & Objection Handling
                      </span>
                      <textarea
                        rows={8}
                        value={current.instructions}
                        onChange={(e) => updateField('instructions', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100 focus:outline-none focus:border-teal-500 font-sans leading-relaxed"
                      />
                    </label>
                  </div>
                )}

                {activeTab === 'knowledge' && (
                  <div className="space-y-5">
                    <form onSubmit={handleUploadKnowledge} className="space-y-3 bg-[#0B1120] border border-slate-800 rounded-lg p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-slate-200">
                          Add Grounded Knowledge Source
                        </div>
                        <label className="text-xs text-teal-400 hover:text-teal-300 cursor-pointer">
                          Import .txt / .csv / .md file
                          <input
                            type="file"
                            accept=".txt,.csv,.md,.json"
                            onChange={handleFileInput}
                            className="hidden"
                          />
                        </label>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <input
                          type="text"
                          required
                          placeholder="Document title (e.g. Price List Q4)"
                          value={docTitle}
                          onChange={(e) => setDocTitle(e.target.value)}
                          className="md:col-span-2 px-3 py-2 text-xs bg-[#111827] border border-slate-800 rounded-lg text-slate-100"
                        />
                        <select
                          value={docSourceType}
                          onChange={(e) => setDocSourceType(e.target.value as KnowledgeDoc['sourceType'])}
                          className="px-3 py-2 text-xs bg-[#111827] border border-slate-800 rounded-lg text-slate-100"
                        >
                          <option value="faq">FAQ</option>
                          <option value="catalog">Product Catalog</option>
                          <option value="pricing">Pricing Sheet</option>
                          <option value="property_sheet">Property Sheet</option>
                          <option value="policy">Company Policy</option>
                          <option value="csv">CSV Data</option>
                          <option value="txt">Text Document</option>
                        </select>
                      </div>
                      <textarea
                        rows={4}
                        required
                        placeholder="Paste verified pricing, inventory, property specs, or FAQ answers. The voice agent is strictly bounded to these facts."
                        value={docContent}
                        onChange={(e) => setDocContent(e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-[#111827] border border-slate-800 rounded-lg text-slate-100"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 text-xs font-medium bg-teal-600 hover:bg-teal-500 text-white rounded-lg"
                      >
                        Chunk & Index Document
                      </button>
                    </form>

                    {/* Indexed Documents */}
                    <div className="divide-y divide-slate-800/80 border border-slate-800/90 rounded-lg">
                      {agentDocs.length === 0 ? (
                        <div className="p-4 text-xs text-slate-500 text-center">
                          No knowledge documents indexed for this agent yet.
                        </div>
                      ) : (
                        agentDocs.map((doc) => (
                          <div key={doc.id} className="p-3.5 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs font-medium text-slate-100">
                                <FileText className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                                <span className="truncate">{doc.title}</span>
                              </div>
                              <div className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                                {doc.sourceType} · v{doc.version} · {doc.chunkCount} chunks · {doc.status}
                              </div>
                              <p className="text-xs text-slate-400 line-clamp-2 mt-1">{doc.content}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onDeleteKnowledgeDoc(doc.id)}
                              className="p-1.5 text-slate-500 hover:text-red-400 rounded"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>

                    {/* Live RAG Retrieval Tester */}
                    <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-4 space-y-3">
                      <div className="text-xs font-semibold text-slate-200">Test RAG Grounding</div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Ask a sample caller question (e.g. Is it under 95 lakhs?)"
                          value={ragQuery}
                          onChange={(e) => setRagQuery(e.target.value)}
                          className="flex-1 px-3 py-2 text-xs bg-[#111827] border border-slate-800 rounded-lg text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={handleTestRag}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 rounded-lg whitespace-nowrap"
                        >
                          <Search className="w-3.5 h-3.5" />
                          Retrieve
                        </button>
                      </div>
                      {ragResults.length > 0 && (
                        <div className="space-y-2">
                          {ragResults.map((r, i) => (
                            <div key={i} className="p-2.5 bg-[#111827] border border-slate-800 rounded text-xs">
                              <div className="text-[11px] text-teal-400 font-mono tabular-nums">
                                {r.docTitle} · relevance {r.score}
                              </div>
                              <p className="text-slate-300 mt-1">{r.text}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === 'tools' && (
                  <div className="space-y-3">
                    <p className="text-xs text-slate-400">
                      Every tool request passes through the server-side Tool Policy Gateway (Zod validation, allow-list check, approval thresholds, and tenant isolation).
                    </p>
                    <div className="overflow-x-auto border border-slate-800/90 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#0B1120] text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="px-3.5 py-2.5 font-medium">Tool Name</th>
                            <th className="px-3.5 py-2.5 font-medium text-center">Allowed</th>
                            <th className="px-3.5 py-2.5 font-medium text-center">Requires Approval</th>
                            <th className="px-3.5 py-2.5 font-medium text-center">Restricted</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80">
                          {ALL_DIALWISE_TOOLS.map((tool) => (
                            <tr key={tool} className="hover:bg-slate-800/30">
                              <td className="px-3.5 py-2 font-mono text-slate-200">{tool}</td>
                              <td className="px-3.5 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={current.allowedTools.includes(tool)}
                                  onChange={() => toggleToolInList('allowedTools', tool)}
                                  className="accent-teal-500"
                                />
                              </td>
                              <td className="px-3.5 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={(current.approvalRequiredTools || []).includes(tool)}
                                  onChange={() => toggleToolInList('approvalRequiredTools', tool)}
                                  className="accent-amber-500"
                                />
                              </td>
                              <td className="px-3.5 py-2 text-center">
                                <input
                                  type="checkbox"
                                  checked={(current.restrictedTools || []).includes(tool)}
                                  onChange={() => toggleToolInList('restrictedTools', tool)}
                                  className="accent-red-500"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {activeTab === 'policies' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <label className="md:col-span-2 block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">
                        Mandatory Unknown-Answer Fallback (prevents hallucinated quotes/promises)
                      </span>
                      <textarea
                        rows={2}
                        value={current.unknownAnswerFallback}
                        onChange={(e) => updateField('unknownAnswerFallback', e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">
                        Max Call Duration (seconds)
                      </span>
                      <input
                        type="number"
                        min={60}
                        max={3600}
                        value={current.maxCallDurationSec}
                        onChange={(e) => updateField('maxCallDurationSec', Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100"
                      />
                    </label>
                    <label className="block space-y-1.5">
                      <span className="text-xs font-medium text-slate-300">
                        Silence Timeout (seconds)
                      </span>
                      <input
                        type="number"
                        min={3}
                        max={30}
                        value={current.silenceTimeoutSec || 8}
                        onChange={(e) => updateField('silenceTimeoutSec', Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-[#0B1120] border border-slate-800 rounded-lg text-slate-100"
                      />
                    </label>
                    <div className="md:col-span-2 bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 text-xs text-slate-400 space-y-1">
                      <div className="font-medium text-slate-200">Non-Negotiable Safety Guardrails</div>
                      <div>· Transparent AI disclosure is always enforced; never impersonates a human.</div>
                      <div>· Immediate opt-out detection halts sales dialogue and appends phone to suppression list.</div>
                      <div>· Orders above ₹50,000, discounts above 10%, and payment links automatically queue for human approval.</div>
                    </div>
                  </div>
                )}

                {activeTab === 'testing' && (
                  <div className="space-y-4">
                    <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-slate-100">
                          Readiness Gate: {current.validated ? 'Approved for Campaigns' : 'Validation Required'}
                        </div>
                        <p className="text-xs text-slate-400 mt-1">
                          Test live bidirectional voice interruption and run the 15-case automated evaluation suite (including prompt-injection & opt-out tests) in the AI Playground.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate('playground')}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-teal-600 hover:bg-teal-500 text-white rounded-lg whitespace-nowrap"
                      >
                        <Mic className="w-4 h-4" />
                        Launch Voice Playground & Eval
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
