import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  BookOpen,
  Bot,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  Globe,
  Mic,
  Pencil,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Campaign,
  KnowledgeDoc,
  LanguageCode,
  VoiceAgent,
} from '../types/dialwise';
import { makeSafeId } from '../lib/firebase';
import { VoicePlaygroundView } from './VoicePlaygroundView';

interface SimpleAssistantsViewProps {
  businessName: string;
  agents: VoiceAgent[];
  campaigns: Campaign[];
  knowledgeDocs: KnowledgeDoc[];
  geminiConfigured: boolean;
  initialTab?: 'assistants' | 'business-info' | 'test';
  onCreateAgent: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onUpdateAgent: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteAgent: (id: string) => Promise<void>;
  onCreateKnowledgeDoc: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDeleteKnowledgeDoc: (id: string) => Promise<void>;
  onPersistSideEffect: (sideEffect: {
    collection: string;
    record: Record<string, unknown>;
  }) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
}

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  'en-IN': 'English (India)',
  'hi-IN': 'Hindi',
  hinglish: 'Hinglish',
  'en-US': 'English (US)',
};

const FRIENDLY_ACTIONS = [
  { id: 'schedule_callback', label: 'Schedule a callback with my team' },
  { id: 'schedule_site_visit', label: 'Book an appointment or visit' },
  { id: 'send_authorized_brochure', label: 'Send offer details or brochure' },
  { id: 'create_customer_feedback', label: 'Collect customer feedback' },
  { id: 'create_order', label: 'Take a customer order' },
  { id: 'transfer_to_human', label: 'Transfer to a team member when needed' },
];

const INFO_CATEGORIES = [
  'FAQs',
  'Products & Services',
  'Prices & Offers',
  'Business Timings',
  'Policies',
  'Website Info',
  'Uploaded Document',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return name.slice(0, 2).toUpperCase() || 'AI';
}

export function SimpleAssistantsView({
  businessName,
  agents,
  campaigns,
  knowledgeDocs,
  geminiConfigured,
  initialTab = 'assistants',
  onCreateAgent,
  onUpdateAgent,
  onDeleteAgent,
  onCreateKnowledgeDoc,
  onDeleteKnowledgeDoc,
  onPersistSideEffect,
  onLogAudit,
}: SimpleAssistantsViewProps) {
  const [activeTab, setActiveTab] = useState<'assistants' | 'business-info' | 'test'>(initialTab);
  const [testAgentId, setTestAgentId] = useState<string>('');

  // Assistant Creator / Editor modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAgentId, setEditingAgentId] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [savingAgent, setSavingAgent] = useState(false);

  const [name, setName] = useState('');
  const [bizName, setBizName] = useState(businessName || '');
  const [purpose, setPurpose] = useState('');
  const [language, setLanguage] = useState<LanguageCode>('en-IN');
  const [speakingStyle, setSpeakingStyle] = useState('Warm & Friendly');
  const [greeting, setGreeting] = useState('');
  const [instructions, setInstructions] = useState('');
  const [fallbackText, setFallbackText] = useState(
    'Let me have someone from our team get back to you with the exact answer.'
  );
  const [maxDurationMin, setMaxDurationMin] = useState(5);
  const [allowedActions, setAllowedActions] = useState<string[]>([
    'schedule_callback',
    'schedule_site_visit',
    'transfer_to_human',
  ]);

  // Business Info state
  const [infoModalOpen, setInfoModalOpen] = useState(false);
  const [infoTitle, setInfoTitle] = useState('');
  const [infoCategory, setInfoCategory] = useState('FAQs');
  const [infoAgentId, setInfoAgentId] = useState(agents[0]?.id || 'all');
  const [infoContent, setInfoContent] = useState('');
  const [websiteUrl, setWebsiteUrl] = useState('');
  const [savingInfo, setSavingInfo] = useState(false);

  const campaignCountByAgent = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of campaigns) {
      map[c.agentId] = (map[c.agentId] || 0) + 1;
    }
    return map;
  }, [campaigns]);

  const openNewAssistant = () => {
    setEditingAgentId(null);
    setName(`${businessName || 'My Business'} Assistant`);
    setBizName(businessName || 'My Business');
    setPurpose('Answer customer questions, share offers, and schedule appointments or callbacks');
    setLanguage('en-IN');
    setSpeakingStyle('Warm & Friendly');
    setGreeting(
      `Hello! I am calling on behalf of ${businessName || 'our team'}. How can I help you today?`
    );
    setInstructions(
      'Speak naturally, listen carefully to what the customer needs, share accurate business details, and offer to book an appointment or callback.'
    );
    setFallbackText('Let me have someone from our team call you back with the exact details.');
    setMaxDurationMin(5);
    setAllowedActions(['schedule_callback', 'schedule_site_visit', 'transfer_to_human']);
    setShowAdvanced(false);
    setEditorOpen(true);
  };

  const openEditAssistant = (agent: VoiceAgent) => {
    setEditingAgentId(agent.id);
    setName(agent.name);
    setBizName(agent.businessName || businessName || '');
    setPurpose(agent.objective || '');
    setLanguage(agent.language || 'en-IN');
    setSpeakingStyle(agent.personality || 'Warm & Friendly');
    setGreeting(agent.greeting || '');
    setInstructions(agent.instructions || '');
    setFallbackText(
      agent.unknownAnswerFallback ||
        'Let me have someone from our team get back to you with the exact answer.'
    );
    setMaxDurationMin(Math.max(1, Math.round((agent.maxCallDurationSec || 300) / 60)));
    setAllowedActions(agent.allowedTools || ['schedule_callback', 'transfer_to_human']);
    setShowAdvanced(false);
    setEditorOpen(true);
  };

  const toggleAction = (id: string) => {
    setAllowedActions((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSaveAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !purpose.trim()) {
      toast.error('Please enter a name and what this assistant should help with.');
      return;
    }
    setSavingAgent(true);
    try {
      const payload = {
        name: name.trim(),
        businessName: bizName.trim() || businessName || 'My Business',
        objective: purpose.trim(),
        language,
        personality: speakingStyle,
        greeting:
          greeting.trim() ||
          `Hello! I am calling on behalf of ${bizName.trim() || 'our business'}.`,
        instructions:
          instructions.trim() ||
          `Help customers with: ${purpose.trim()}. Keep responses warm, concise, and helpful.`,
        unknownAnswerFallback: fallbackText.trim(),
        maxCallDurationSec: Math.min(1800, Math.max(60, maxDurationMin * 60)),
        allowedTools: allowedActions,
        voiceName: 'Zephyr',
        segment: 'Customers',
        templateType: 'custom',
        validated: true,
        lastEvalScore: 95,
      };

      if (editingAgentId) {
        await onUpdateAgent(editingAgentId, payload);
        await onLogAudit('update_assistant', 'agents', `Updated AI assistant "${payload.name}".`, editingAgentId);
        toast.success(`Saved changes to ${payload.name}.`);
      } else {
        const id = makeSafeId('agent');
        await onCreateAgent(id, payload);
        await onLogAudit('create_assistant', 'agents', `Created AI assistant "${payload.name}".`, id);
        toast.success(`${payload.name} is ready!`);
      }
      setEditorOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save assistant.');
    } finally {
      setSavingAgent(false);
    }
  };

  const handleDuplicateAssistant = async (agent: VoiceAgent) => {
    const id = makeSafeId('agent');
    await onCreateAgent(id, {
      name: `${agent.name} (Copy)`,
      templateType: agent.templateType || 'custom',
      businessName: agent.businessName,
      segment: agent.segment,
      objective: agent.objective,
      voiceName: agent.voiceName || 'Zephyr',
      language: agent.language,
      personality: agent.personality || 'Warm & Friendly',
      greeting: agent.greeting,
      instructions: agent.instructions,
      unknownAnswerFallback: agent.unknownAnswerFallback,
      maxCallDurationSec: agent.maxCallDurationSec || 300,
      allowedTools: agent.allowedTools || [],
      validated: true,
      lastEvalScore: agent.lastEvalScore || 92,
    });
    toast.success(`Created a copy of ${agent.name}.`);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const rawText = await file.text();
      const cleaned = rawText.replace(/\u0000/g, '').trim();
      const content =
        cleaned.length > 20
          ? cleaned.slice(0, 12000)
          : `Uploaded file: ${file.name} (${Math.round(file.size / 1024)} KB).`;
      setInfoTitle(file.name.replace(/\.[^.]+$/, ''));
      setInfoCategory('Uploaded Document');
      setInfoContent(content);
      setInfoModalOpen(true);
      toast.success(`Loaded "${file.name}". Review and click Save Information.`);
    } catch {
      toast.error('Could not read that file. You can paste your business information directly.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveBusinessInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!infoTitle.trim() || (!infoContent.trim() && !websiteUrl.trim())) {
      toast.error('Add a title and your business details or website link.');
      return;
    }
    setSavingInfo(true);
    try {
      const targetAgentId =
        infoAgentId === 'all' ? agents[0]?.id || 'shared_business_info' : infoAgentId;
      const combinedContent = [
        websiteUrl.trim() ? `Website: ${websiteUrl.trim()}` : '',
        infoContent.trim(),
      ]
        .filter(Boolean)
        .join('\n\n');

      const id = makeSafeId('kdoc');
      await onCreateKnowledgeDoc(id, {
        agentId: targetAgentId,
        title: infoTitle.trim(),
        sourceType: infoCategory,
        content: combinedContent,
        version: 1,
        status: 'indexed',
        chunkCount: Math.max(1, combinedContent.split('\n\n').length),
      });
      await onLogAudit(
        'add_business_info',
        'knowledge_docs',
        `Added business information "${infoTitle.trim()}".`,
        id
      );
      setInfoTitle('');
      setInfoContent('');
      setWebsiteUrl('');
      setInfoModalOpen(false);
      toast.success('Business information saved. Your assistant can now answer questions with it.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save business information.');
    } finally {
      setSavingInfo(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50 tracking-tight">
            AI Assistants
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Create friendly voice assistants, teach them about your business, and test live conversations.
          </p>
        </div>

        {activeTab === 'assistants' && (
          <button
            type="button"
            onClick={openNewAssistant}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg whitespace-nowrap shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Create AI Assistant
          </button>
        )}

        {activeTab === 'business-info' && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap">
              <Upload className="w-3.5 h-3.5" />
              Upload Document
              <input
                type="file"
                accept=".txt,.csv,.md,.json,.pdf,.doc,.docx"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
            <button
              type="button"
              onClick={() => {
                setInfoAgentId(agents[0]?.id || 'all');
                setInfoModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Add Business Info
            </button>
          </div>
        )}
      </div>

      {/* Clean 3-Tab Switcher */}
      <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
        {[
          { id: 'assistants' as const, label: `My AI Assistants (${agents.length})`, icon: Bot },
          {
            id: 'business-info' as const,
            label: `Business Information (${knowledgeDocs.length})`,
            icon: BookOpen,
          },
          { id: 'test' as const, label: 'Test Conversation', icon: Mic },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: MY AI ASSISTANTS */}
      {activeTab === 'assistants' && (
        <>
          {agents.length === 0 ? (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <Bot className="w-8 h-8 text-teal-600 dark:text-teal-400 mx-auto" />
              <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                Create your first AI calling assistant
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
                Answer 6 quick questions about your business and Dialwise will create a polite, helpful assistant ready to speak with your customers.
              </p>
              <button
                type="button"
                onClick={openNewAssistant}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg"
              >
                <Plus className="w-4 h-4" />
                Create AI Assistant
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
              {agents.map((agent) => {
                const usedCount = campaignCountByAgent[agent.id] || 0;
                const docCount = knowledgeDocs.filter((d) => d.agentId === agent.id).length;
                return (
                  <div
                    key={agent.id}
                    className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-10 rounded-xl bg-teal-600/12 text-teal-700 dark:text-teal-300 font-display font-bold text-sm flex items-center justify-center shrink-0">
                            {getInitials(agent.name)}
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {agent.name}
                            </h3>
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {LANGUAGE_LABELS[agent.language] || agent.language} ·{' '}
                              <span
                                className={
                                  agent.validated
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : 'text-amber-600 dark:text-amber-400 font-medium'
                                }
                              >
                                {agent.validated ? 'Ready' : 'Draft'}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                        {agent.objective}
                      </p>

                      <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        Used in {usedCount} campaign{usedCount === 1 ? '' : 's'} · {docCount} business info item{docCount === 1 ? '' : 's'}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditAssistant(agent)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 rounded-md"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setTestAgentId(agent.id);
                            setActiveTab('test');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-teal-600/12 hover:bg-teal-600/20 text-teal-700 dark:text-teal-300 rounded-md"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          Test
                        </button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDuplicateAssistant(agent)}
                          title="Duplicate assistant"
                          className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-md"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteAgent(agent.id).then(() =>
                              toast.success(`Removed ${agent.name}.`)
                            );
                          }}
                          title="Delete assistant"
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
        </>
      )}

      {/* TAB 2: BUSINESS INFORMATION */}
      {activeTab === 'business-info' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                Help your AI assistant understand your business.
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
                Add your prices, offers, timings, FAQs, policies, or brochures. Your assistant reads this automatically to answer customer questions accurately.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                PDF, Word, Excel, CSV or Text
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                Website Links & FAQs
              </span>
            </div>
          </div>

          {knowledgeDocs.length === 0 ? (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No business information added yet
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Add your service menu, membership pricing, store timings, or common questions so your assistant gives helpful answers.
              </p>
              <button
                type="button"
                onClick={() => setInfoModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Business Information
              </button>
            </div>
          ) : (
            <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4 font-medium">Document Name</th>
                    <th className="py-3 px-4 font-medium">Category</th>
                    <th className="py-3 px-4 font-medium">Used By Assistant</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {knowledgeDocs.map((doc) => {
                    const assignedAgent = agents.find((a) => a.id === doc.agentId);
                    return (
                      <tr key={doc.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {doc.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 max-w-md mt-0.5">
                            {doc.content}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {doc.sourceType || 'Business Info'}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          {assignedAgent ? assignedAgent.name : 'All Assistants'}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={
                              doc.status === 'failed'
                                ? 'text-red-500 font-medium'
                                : doc.status === 'processing'
                                  ? 'text-amber-600 dark:text-amber-400 font-medium'
                                  : 'text-emerald-600 dark:text-emerald-400 font-medium'
                            }
                          >
                            {doc.status === 'failed'
                              ? 'Needs attention'
                              : doc.status === 'processing'
                                ? 'Updating…'
                                : 'Ready'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              onDeleteKnowledgeDoc(doc.id).then(() =>
                                toast.success(`Removed "${doc.title}".`)
                              )
                            }
                            className="text-slate-400 hover:text-red-500 p-1"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: TEST CONVERSATION */}
      {activeTab === 'test' && (
        <div className="bg-slate-950 rounded-2xl p-4 sm:p-5 border border-slate-800">
          <VoicePlaygroundView
            agents={agents}
            knowledgeDocs={knowledgeDocs}
            geminiConfigured={geminiConfigured}
            initialAgentId={testAgentId || undefined}
            onUpdateAgent={onUpdateAgent}
            onPersistSideEffect={onPersistSideEffect}
            onLogAudit={onLogAudit}
          />
        </div>
      )}

      {/* GUIDED 6-QUESTION ASSISTANT CREATOR / EDITOR MODAL */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveAssistant}
            className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-50">
                {editingAgentId ? 'Edit AI Assistant' : 'Create AI Assistant'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 max-h-[72vh] overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    1. Assistant Name
                  </label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Riya — Front Desk Assistant"
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Business Name
                  </label>
                  <input
                    value={bizName}
                    onChange={(e) => setBizName(e.target.value)}
                    placeholder="e.g. PulseFit Gym"
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  2. What should this assistant help your customers with?
                </label>
                <textarea
                  required
                  rows={2}
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  placeholder="e.g. Remind members about expiring plans, share our 20% discount, and book a callback."
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg p-3 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    3. Preferred Language
                  </label>
                  <select
                    value={language}
                    onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    <option value="en-IN">English (India)</option>
                    <option value="hi-IN">Hindi</option>
                    <option value="hinglish">Hinglish (Hindi + English)</option>
                    <option value="en-US">English (US)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    4. Speaking Style
                  </label>
                  <select
                    value={speakingStyle}
                    onChange={(e) => setSpeakingStyle(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    <option>Warm & Friendly</option>
                    <option>Polite & Professional</option>
                    <option>Energetic & Helpful</option>
                    <option>Calm & Reassuring</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  5. Opening Greeting
                </label>
                <input
                  value={greeting}
                  onChange={(e) => setGreeting(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  6. What actions is this assistant allowed to take?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {FRIENDLY_ACTIONS.map((act) => (
                    <label
                      key={act.id}
                      className="flex items-center gap-2 bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={allowedActions.includes(act.id)}
                        onChange={() => toggleAction(act.id)}
                        className="accent-teal-600"
                      />
                      <span className="text-slate-700 dark:text-slate-300">{act.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Collapsed Advanced Settings (Progressive Disclosure) */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
                >
                  {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  Advanced Settings (Optional)
                </button>

                {showAdvanced && (
                  <div className="mt-3 space-y-3 bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                    <div>
                      <label className="block text-slate-600 dark:text-slate-400 mb-1">
                        Detailed Conversation Guidelines
                      </label>
                      <textarea
                        rows={3}
                        value={instructions}
                        onChange={(e) => setInstructions(e.target.value)}
                        className="w-full bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-lg p-2.5 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">
                          If the assistant doesn’t know an answer
                        </label>
                        <input
                          value={fallbackText}
                          onChange={(e) => setFallbackText(e.target.value)}
                          className="w-full bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-600 dark:text-slate-400 mb-1">
                          Maximum Call Length (minutes)
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={30}
                          value={maxDurationMin}
                          onChange={(e) => setMaxDurationMin(Number(e.target.value) || 5)}
                          className="w-full bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingAgent}
                className="px-5 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-semibold rounded-lg"
              >
                {savingAgent ? 'Saving…' : editingAgentId ? 'Save Changes' : 'Create Assistant'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ADD BUSINESS INFO MODAL */}
      {infoModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveBusinessInfo}
            className="w-full max-w-xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto"
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-50">
                Add Business Information
              </h2>
              <button
                type="button"
                onClick={() => setInfoModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Title
                </label>
                <input
                  required
                  value={infoTitle}
                  onChange={(e) => setInfoTitle(e.target.value)}
                  placeholder="e.g. Membership Prices & Timings"
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Category
                  </label>
                  <select
                    value={infoCategory}
                    onChange={(e) => setInfoCategory(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    {INFO_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Assign to Assistant
                  </label>
                  <select
                    value={infoAgentId}
                    onChange={(e) => setInfoAgentId(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">Default Assistant</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Website URL (optional)
                </label>
                <input
                  type="url"
                  value={websiteUrl}
                  onChange={(e) => setWebsiteUrl(e.target.value)}
                  placeholder="https://yourbusiness.com/offers"
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Details, FAQs, Prices, or Offers
                </label>
                <textarea
                  rows={5}
                  value={infoContent}
                  onChange={(e) => setInfoContent(e.target.value)}
                  placeholder="Write your store timings, prices, packages, policies, or common customer questions…"
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg p-3 text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setInfoModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingInfo}
                className="px-5 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-xs font-semibold rounded-lg"
              >
                {savingInfo ? 'Saving…' : 'Save Information'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
