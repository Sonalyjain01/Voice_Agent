import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CreditCard,
  FileText,
  Play,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  ActionRecord,
  BusinessActionDefinition,
  BusinessOrder,
  CallRecord,
  KnowledgeDoc,
  Organization,
  PurchaseOrder,
  SiteVisit,
  VendorRecord,
  VoiceAgent,
  WorkflowDefinition,
} from '../types/dialwise';
import { makeSafeId } from '../lib/firebase';
import {
  OrdersView,
  PurchaseOrdersView,
  SiteVisitsView,
  VendorsView,
} from './BusinessWorkflowsView';

/* ============================================================================
 * 1. DEDICATED KNOWLEDGE BASE HUB
 * ========================================================================== */

interface KnowledgeBaseViewProps {
  activeOrg: Organization | null;
  agents: VoiceAgent[];
  knowledgeDocs: KnowledgeDoc[];
  onCreateDoc: (id: string, data: Record<string, unknown>) => Promise<void>;
  onDeleteDoc: (id: string) => Promise<void>;
  onLogAudit: (action: string, resourceType: string, detail: string, resourceId?: string) => Promise<void>;
}

export function KnowledgeBaseView({
  activeOrg,
  agents,
  knowledgeDocs,
  onCreateDoc,
  onDeleteDoc,
  onLogAudit,
}: KnowledgeBaseViewProps) {
  const [title, setTitle] = useState('');
  const [agentId, setAgentId] = useState(agents[0]?.id || 'org_shared');
  const [sourceType, setSourceType] = useState('faq');
  const [content, setContent] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [matches, setMatches] = useState<{ title: string; text: string; score: number }[]>([]);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setTitle(file.name.replace(/\.[^.]+$/, ''));
      setContent(String(reader.result || '').slice(0, 48000));
    };
    reader.readAsText(file);
  };

  const handleIndexDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim()) return;
    const id = makeSafeId('kdoc');
    const chunkRes = await fetch('/api/knowledge/chunk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, title: title.trim(), sourceType, content: content.trim() }),
    });
    const chunkData = chunkRes.ok ? await chunkRes.json() : { chunkCount: 1 };
    const prevVersions = knowledgeDocs.filter((d) => d.title === title.trim()).length;

    await onCreateDoc(id, {
      industry: activeOrg?.industry || 'Universal',
      agentId: agentId || agents[0]?.id || 'org_shared',
      title: title.trim(),
      sourceType,
      content: content.trim().slice(0, 49000),
      version: prevVersions + 1,
      status: 'indexed',
      chunkCount: Number(chunkData.chunkCount || 1),
    });
    await onLogAudit('knowledge_doc_indexed', 'knowledge_docs', `Indexed "${title.trim()}" (v${prevVersions + 1}).`, id);
    setTitle('');
    setContent('');
    toast.success(`Indexed "${title.trim()}" into ${chunkData.chunkCount} grounded chunks.`);
  };

  const handleRetrieve = async () => {
    if (!searchQuery.trim() || knowledgeDocs.length === 0) return;
    const res = await fetch('/api/knowledge/retrieve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: searchQuery,
        docs: knowledgeDocs.map((d) => ({
          id: d.id,
          title: d.title,
          sourceType: d.sourceType,
          content: d.content,
        })),
        topK: 4,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setMatches(
        (data.matches || []).map((m: { docTitle?: string; title?: string; text: string; score: number }) => ({
          title: m.title || m.docTitle || 'Document',
          text: m.text,
          score: m.score,
        }))
      );
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold font-display text-slate-50">
          Knowledge Base & Grounded RAG Hub
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Tenant-isolated organization documents, pricing sheets, policies, and FAQs that ground every AI voice conversation
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <form
          onSubmit={handleIndexDoc}
          className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3 h-fit"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Upload / Index Document
            </h2>
            <label className="text-xs text-teal-400 hover:text-teal-300 cursor-pointer">
              Import .txt / .csv / .md / .json
              <input
                type="file"
                accept=".txt,.csv,.md,.json"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
          </div>
          <input
            required
            placeholder="Document Title (e.g., 2026 Service Policy & Pricing)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={agentId}
              onChange={(e) => setAgentId(e.target.value)}
              className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="org_shared">Org-Wide Shared Knowledge</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id}>
                  Agent: {a.name}
                </option>
              ))}
            </select>
            <select
              value={sourceType}
              onChange={(e) => setSourceType(e.target.value)}
              className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-slate-100"
            >
              <option value="faq">FAQ / Q&A</option>
              <option value="policy">Policy / SOP</option>
              <option value="pricing">Pricing Sheet</option>
              <option value="catalog">Product / Service Catalog</option>
              <option value="csv">Structured CSV</option>
              <option value="txt">Text / Transcript</option>
            </select>
          </div>
          <textarea
            required
            rows={6}
            placeholder="Paste verified facts, schedules, SLAs, or FAQs. AI voice agents strictly cite this content and refuse to guess."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full bg-[#0B1120] border border-slate-700 rounded-lg p-3 text-xs text-slate-100"
          />
          <button
            type="submit"
            className="w-full py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
          >
            Chunk & Index to Tenant Knowledge Base
          </button>
        </form>

        <div className="lg:col-span-7 space-y-4">
          {/* Semantic Retrieval Tester */}
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
              <BookOpen className="w-4 h-4 text-teal-400" />
              Live Grounding & Retrieval Tester
            </div>
            <div className="flex gap-2">
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ask any caller question to verify exact knowledge chunks retrieved…"
                className="flex-1 bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
              />
              <button
                type="button"
                onClick={handleRetrieve}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium rounded-lg whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5" />
                Retrieve
              </button>
            </div>
            {matches.length > 0 && (
              <div className="space-y-2">
                {matches.map((m, idx) => (
                  <div key={idx} className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 text-xs">
                    <div className="text-[11px] font-mono text-teal-400">
                      {m.title} · score {m.score}
                    </div>
                    <p className="text-slate-300 mt-1">{m.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Indexed Documents */}
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl divide-y divide-slate-800/80">
            <div className="px-4 py-3 text-xs font-semibold text-slate-300">
              Indexed Documents ({knowledgeDocs.length})
            </div>
            {knowledgeDocs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No documents indexed for this organization yet.
              </div>
            ) : (
              knowledgeDocs.map((doc) => (
                <div key={doc.id} className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                      <FileText className="w-3.5 h-3.5 text-teal-400 shrink-0" />
                      <span className="truncate">{doc.title}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                      {doc.sourceType} · v{doc.version} · {doc.chunkCount} chunks · {doc.status}
                    </div>
                    <p className="text-xs text-slate-400 line-clamp-2 mt-1">{doc.content}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteDoc(doc.id).then(() => toast.info('Document removed.'))}
                    className="p-1.5 text-slate-500 hover:text-red-400 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
 * 2. UNIVERSAL BUSINESS ACTION CENTER (8 CATEGORIES + LEGACY RECORDS TABS)
 * ========================================================================== */

const ACTION_CATEGORIES: BusinessActionDefinition['category'][] = [
  'Customer Management',
  'Scheduling',
  'Sales & Marketing',
  'Finance',
  'Support',
  'HR',
  'Operations',
  'Custom Integration',
];

interface BusinessActionCenterViewProps {
  activeOrg: Organization | null;
  businessActions: BusinessActionDefinition[];
  actionRecords: ActionRecord[];
  orders: BusinessOrder[];
  siteVisits: SiteVisit[];
  vendors: VendorRecord[];
  purchaseOrders: PurchaseOrder[];
  onCreateActionDef: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateActionDef: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteActionDef: (id: string) => Promise<void>;
  onCreateActionRecord: (id: string, data: Record<string, unknown>) => Promise<void>;
  onCreateApproval: (id: string, data: Record<string, unknown>) => Promise<void>;
  onCreateOrder: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateOrder: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteOrder: (id: string) => Promise<void>;
  onCreateVisit: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateVisit: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteVisit: (id: string) => Promise<void>;
  onCreateVendor: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateVendor: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteVendor: (id: string) => Promise<void>;
  onCreatePO: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdatePO: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeletePO: (id: string) => Promise<void>;
  onLogAudit: (action: string, resourceType: string, detail: string, resourceId?: string) => Promise<void>;
}

export function BusinessActionCenterView(props: BusinessActionCenterViewProps) {
  const [tab, setTab] = useState<'universal' | 'records' | 'orders' | 'visits' | 'vendors' | 'pos'>('universal');
  const [showNew, setShowNew] = useState(false);
  const [testContact, setTestContact] = useState('Registered Contact');
  const [testPayload, setTestPayload] = useState('{"slot":"Tomorrow 11:00 AM","notes":"Confirmed via AI"}');

  const [form, setForm] = useState({
    displayName: '',
    category: 'Scheduling' as BusinessActionDefinition['category'],
    description: '',
    requiresApproval: false,
    webhookUrl: '',
  });

  const handleCreateAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.displayName.trim() || !form.description.trim()) return;
    const slug = form.displayName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .slice(0, 60);
    const id = makeSafeId('act');
    await props.onCreateActionDef(id, {
      industry: props.activeOrg?.industry || 'Universal',
      name: slug || id,
      displayName: form.displayName.trim(),
      category: form.category,
      description: form.description.trim(),
      requiresApproval: form.requiresApproval,
      enabled: true,
      webhookUrl: form.webhookUrl.trim(),
      inputFields: ['contactName', 'notes'],
    });
    await props.onLogAudit('business_action_created', 'business_actions', `Defined universal action "${form.displayName.trim()}" (${form.category}).`, id);
    setForm({ displayName: '', category: 'Scheduling', description: '', requiresApproval: false, webhookUrl: '' });
    setShowNew(false);
    toast.success('Business action added to Tool Policy Gateway.');
  };

  const handleTestExecute = async (action: BusinessActionDefinition) => {
    let parsedInputs: Record<string, unknown> = {};
    try {
      parsedInputs = JSON.parse(testPayload || '{}');
    } catch {
      parsedInputs = { notes: testPayload };
    }
    const res = await fetch('/api/tools/execute-universal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action,
        contactName: testContact || 'Registered Contact',
        inputs: parsedInputs,
        mode: 'demo',
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      toast.error(data.error || 'Action execution failed.');
      return;
    }

    const recId = makeSafeId('arec');
    await props.onCreateActionRecord(recId, {
      industry: props.activeOrg?.industry || 'Universal',
      ...data.record,
    });

    if (data.approvalRequest) {
      await props.onCreateApproval(makeSafeId('appr'), {
        ...data.approvalRequest,
        requestedByAgent: 'Universal Action Engine',
      });
      toast.warning(data.message);
    } else if (data.status === 'blocked') {
      toast.error(data.message);
    } else {
      toast.success(data.message);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Universal Business Actions & Records
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Configure domain-independent actions across 8 categories with SSRF-protected webhooks, human approval gates, and structured action records
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center p-1 bg-[#111827] border border-slate-800 rounded-lg overflow-x-auto">
            {[
              { id: 'universal', label: `Action Engine (${props.businessActions.length})` },
              { id: 'records', label: `Action Records (${props.actionRecords.length})` },
              { id: 'orders', label: `Orders (${props.orders.length})` },
              { id: 'visits', label: `Site Visits (${props.siteVisits.length})` },
              { id: 'vendors', label: `Vendors (${props.vendors.length})` },
              { id: 'pos', label: `POs (${props.purchaseOrders.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                  tab === t.id ? 'bg-teal-600 text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'universal' && (
            <button
              type="button"
              onClick={() => setShowNew((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Action
            </button>
          )}
        </div>
      </div>

      {tab === 'universal' && (
        <div className="space-y-4">
          {showNew && (
            <form
              onSubmit={handleCreateAction}
              className="bg-[#111827] border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs"
            >
              <input
                required
                placeholder="Action Display Name (e.g., Book Lab Test, Issue Refund)"
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
              <select
                value={form.category}
                onChange={(e) =>
                  setForm({
                    ...form,
                    category: e.target.value as BusinessActionDefinition['category'],
                  })
                }
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              >
                {ACTION_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="Description of what this authorized business tool executes"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="md:col-span-2 bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
              />
              <input
                placeholder="Optional HTTPS Webhook URL (SSRF-guarded; private IPs/HTTP blocked)"
                value={form.webhookUrl}
                onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })}
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono"
              />
              <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.requiresApproval}
                  onChange={(e) => setForm({ ...form, requiresApproval: e.target.checked })}
                />
                <span>Require human approval before finalizing</span>
              </label>
              <div className="md:col-span-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNew(false)}
                  className="px-3 py-1.5 bg-slate-800 text-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 bg-teal-600 hover:bg-teal-500 text-white font-medium rounded-lg"
                >
                  Register Action
                </button>
              </div>
            </form>
          )}

          {/* Interactive Test Inputs */}
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Test Contact Name</label>
              <input
                value={testContact}
                onChange={(e) => setTestContact(e.target.value)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-slate-400 mb-1">Test Action Payload (JSON)</label>
              <input
                value={testPayload}
                onChange={(e) => setTestPayload(e.target.value)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {props.businessActions.length === 0 ? (
              <div className="md:col-span-2 bg-[#111827] border border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
                No universal business actions configured yet. Launch an Industry Workspace or click New Action.
              </div>
            ) : (
              props.businessActions.map((act) => (
                <div
                  key={act.id}
                  className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Zap className="w-3.5 h-3.5 text-teal-400" />
                          <span className="text-sm font-semibold text-slate-100">
                            {act.displayName}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {act.category} · {act.name}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-mono ${
                          act.requiresApproval ? 'text-amber-400' : 'text-emerald-400'
                        }`}
                      >
                        {act.requiresApproval ? 'Approval Gate' : 'Auto-Execute'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{act.description}</p>
                    {act.webhookUrl && (
                      <div className="text-[11px] font-mono text-indigo-300 truncate">
                        Webhook: {act.webhookUrl}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleTestExecute(act)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white font-medium rounded-lg"
                      >
                        <Play className="w-3 h-3" />
                        Test Execute
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          props.onUpdateActionDef(act.id, { enabled: !act.enabled })
                        }
                        className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg"
                      >
                        {act.enabled ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => props.onDeleteActionDef(act.id)}
                      className="p-1.5 text-slate-500 hover:text-red-400 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'records' && (
        <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-3 px-4 font-medium">Action</th>
                <th className="py-3 px-4 font-medium">Category</th>
                <th className="py-3 px-4 font-medium">Contact</th>
                <th className="py-3 px-4 font-medium">Summary</th>
                <th className="py-3 px-4 font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80">
              {props.actionRecords.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-500">
                    Executed business actions from AI calls and workflows appear here.
                  </td>
                </tr>
              ) : (
                props.actionRecords.map((rec) => (
                  <tr key={rec.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4 font-medium text-slate-100">{rec.actionName}</td>
                    <td className="py-3 px-4 text-slate-400">{rec.category}</td>
                    <td className="py-3 px-4 text-slate-200">{rec.contactName}</td>
                    <td className="py-3 px-4 text-slate-300 max-w-md truncate">{rec.summary}</td>
                    <td className="py-3 px-4 font-mono capitalize text-teal-400">{rec.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'orders' && (
        <OrdersView
          orders={props.orders}
          onCreateOrder={props.onCreateOrder}
          onUpdateOrder={props.onUpdateOrder}
          onDeleteOrder={props.onDeleteOrder}
        />
      )}

      {tab === 'visits' && (
        <SiteVisitsView
          siteVisits={props.siteVisits}
          onCreateVisit={props.onCreateVisit}
          onUpdateVisit={props.onUpdateVisit}
          onDeleteVisit={props.onDeleteVisit}
        />
      )}

      {tab === 'vendors' && (
        <VendorsView
          vendors={props.vendors}
          onCreateVendor={props.onCreateVendor}
          onUpdateVendor={props.onUpdateVendor}
          onDeleteVendor={props.onDeleteVendor}
        />
      )}

      {tab === 'pos' && (
        <PurchaseOrdersView
          purchaseOrders={props.purchaseOrders}
          onCreatePO={props.onCreatePO}
          onUpdatePO={props.onUpdatePO}
          onDeletePO={props.onDeletePO}
        />
      )}
    </div>
  );
}

/* ============================================================================
 * 3. COMMERCIAL PRICING, METERING & BUDGET SAFEGUARDS (MODULE J)
 * ========================================================================== */

interface UsageBillingViewProps {
  organizations: Organization[];
  calls: CallRecord[];
  workflows: WorkflowDefinition[];
  actionRecords: ActionRecord[];
  developerApps?: { id: string; name: string; totalRequests?: number; totalVoiceMinutes?: number }[];
  voiceWidgets?: { id: string }[];
}

const PRICING_PRESETS = [
  {
    planId: 'starter_saas' as const,
    planName: 'Starter SaaS',
    monthlyBaseUsd: 0,
    voiceRatePerMinUsd: 0.029,
    apiRatePer1kUsd: 0.25,
    sdkSessionRateUsd: 0.01,
    campaignFeePer100CallsUsd: 0.5,
    monthlyBudgetCapUsd: 5,
    autoPauseOnBudgetCap: true,
  },
  {
    planId: 'growth_saas' as const,
    planName: 'Growth Business SaaS',
    monthlyBaseUsd: 49,
    voiceRatePerMinUsd: 0.024,
    apiRatePer1kUsd: 0.2,
    sdkSessionRateUsd: 0.008,
    campaignFeePer100CallsUsd: 0.35,
    monthlyBudgetCapUsd: 250,
    autoPauseOnBudgetCap: true,
  },
  {
    planId: 'developer_payg' as const,
    planName: 'Developer API & SDK Pay-As-You-Go',
    monthlyBaseUsd: 0,
    voiceRatePerMinUsd: 0.022,
    apiRatePer1kUsd: 0.15,
    sdkSessionRateUsd: 0.006,
    campaignFeePer100CallsUsd: 0.3,
    monthlyBudgetCapUsd: 100,
    autoPauseOnBudgetCap: true,
  },
  {
    planId: 'enterprise' as const,
    planName: 'Enterprise Multi-Tenant',
    monthlyBaseUsd: 299,
    voiceRatePerMinUsd: 0.018,
    apiRatePer1kUsd: 0.1,
    sdkSessionRateUsd: 0.004,
    campaignFeePer100CallsUsd: 0.2,
    monthlyBudgetCapUsd: 2500,
    autoPauseOnBudgetCap: true,
  },
  {
    planId: 'white_label' as const,
    planName: 'White-Label Platform Partner',
    monthlyBaseUsd: 499,
    voiceRatePerMinUsd: 0.015,
    apiRatePer1kUsd: 0.08,
    sdkSessionRateUsd: 0.003,
    campaignFeePer100CallsUsd: 0.15,
    monthlyBudgetCapUsd: 5000,
    autoPauseOnBudgetCap: true,
  },
];

export function UsageBillingView({
  organizations,
  calls,
  workflows,
  actionRecords,
  developerApps = [],
  voiceWidgets = [],
}: UsageBillingViewProps) {
  const [pricing, setPricing] = useState(() => {
    try {
      const saved = localStorage.getItem('dialwise_commercial_pricing_v1');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore storage failure
    }
    return {
      ...PRICING_PRESETS[0],
      whiteLabelBrandName: '',
    };
  });

  const [simContacts, setSimContacts] = useState(250);
  const [simAvgMin, setSimAvgMin] = useState(2.0);
  const [simApiRequests, setSimApiRequests] = useState(5000);
  const [simSdkSessions, setSimSdkSessions] = useState(200);

  const updatePricing = (patch: Partial<typeof pricing>) => {
    setPricing((prev: typeof pricing) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem('dialwise_commercial_pricing_v1', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const stats = useMemo(() => {
    const totalSeconds = calls.reduce((acc, c) => acc + (c.durationSec || 0), 0);
    const totalMinutes = Math.round((totalSeconds / 60) * 10) / 10;
    const realMinutes =
      Math.round(
        (calls
          .filter((c) => c.mode === 'real')
          .reduce((acc, c) => acc + (c.durationSec || 0), 0) /
          60) *
          10
      ) / 10;
    const demoMinutes = Math.max(0, Math.round((totalMinutes - realMinutes) * 10) / 10);
    const workflowRuns = workflows.reduce((acc, w) => acc + (w.runCount || 0), 0);
    const apiRequestsTotal = developerApps.reduce((acc, a) => acc + (a.totalRequests || 0), 0);

    const voiceUsageUsd = realMinutes * pricing.voiceRatePerMinUsd;
    const apiUsageUsd = (apiRequestsTotal / 1000) * pricing.apiRatePer1kUsd;
    const estimatedUsd = Number((pricing.monthlyBaseUsd + voiceUsageUsd + apiUsageUsd).toFixed(2));
    const budgetCap = Math.max(1, Number(pricing.monthlyBudgetCapUsd || 5));
    const budgetPct = Math.min(100, Math.round((estimatedUsd / budgetCap) * 100));
    const overBudget = estimatedUsd > budgetCap;

    const forecastVoiceUsd = simContacts * simAvgMin * pricing.voiceRatePerMinUsd;
    const forecastCampUsd = (simContacts / 100) * pricing.campaignFeePer100CallsUsd;
    const forecastApiUsd = (simApiRequests / 1000) * pricing.apiRatePer1kUsd;
    const forecastSdkUsd = simSdkSessions * pricing.sdkSessionRateUsd;
    const forecastTotalUsd = Number(
      (
        pricing.monthlyBaseUsd +
        forecastVoiceUsd +
        forecastCampUsd +
        forecastApiUsd +
        forecastSdkUsd
      ).toFixed(2)
    );

    return {
      totalMinutes,
      realMinutes,
      demoMinutes,
      workflowRuns,
      apiRequestsTotal,
      estimatedUsd,
      budgetCap,
      budgetPct,
      overBudget,
      forecastTotalUsd,
    };
  }, [calls, workflows, developerApps, pricing, simContacts, simAvgMin, simApiRequests, simSdkSessions]);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold font-display text-slate-50">
          Commercial Pricing, Usage Metering & Budget Guard
        </h1>
        <p className="text-xs text-slate-400 mt-0.5">
          Configure SaaS, per-minute voice, API, SDK session, campaign, Enterprise, and White-Label pricing with hard spending caps.
        </p>
      </div>

      {/* Live Consumption Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'Total Voice Minutes', value: `${stats.totalMinutes} min` },
          { label: 'Billable PSTN Min', value: `${stats.realMinutes} min` },
          { label: 'Workflow Runs', value: String(stats.workflowRuns) },
          { label: 'Developer Apps / Widgets', value: `${developerApps.length} / ${voiceWidgets.length}` },
          { label: 'Business Actions', value: String(actionRecords.length) },
        ].map((k) => (
          <div key={k.label} className="bg-[#111827] border border-slate-800/90 rounded-lg p-4">
            <div className="text-xs text-slate-400">{k.label}</div>
            <div className="text-lg font-mono font-semibold text-slate-100 tabular-nums mt-1">
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Budget Cap Bar */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-teal-400" />
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Current Period Estimate ({pricing.planName}) vs Hard Budget Cap
            </h2>
          </div>
          <span
            className={`font-mono text-sm tabular-nums ${
              stats.overBudget ? 'text-red-400' : 'text-teal-400'
            }`}
          >
            ${stats.estimatedUsd.toFixed(2)} / ${stats.budgetCap.toFixed(2)}
          </span>
        </div>
        <div className="h-2.5 bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all ${stats.overBudget ? 'bg-red-500' : 'bg-teal-500'}`}
            style={{ width: `${Math.max(2, stats.budgetPct)}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span>
            Cloud Run scale-to-zero + Firestore Free Tier · Demo calls incur $0 PSTN charges ({stats.demoMinutes} demo min)
          </span>
          <span
            className={`inline-flex items-center gap-1 ${
              stats.overBudget ? 'text-red-400' : 'text-emerald-400'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {pricing.autoPauseOnBudgetCap
              ? stats.overBudget
                ? 'Budget Cap Reached — Billable Calls Auto-Paused'
                : 'Auto-Pause Safeguard Active'
              : 'Alert-Only Mode'}
          </span>
        </div>
      </div>

      {/* Pricing Plan Selector + Custom Rate Table + Estimator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4 text-xs">
          <h2 className="text-sm font-semibold font-display text-slate-100">
            Configurable Commercial Pricing Engine
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {PRICING_PRESETS.map((preset) => (
              <button
                key={preset.planId}
                type="button"
                onClick={() => updatePricing(preset)}
                className={`p-3 rounded-lg border text-left transition-colors ${
                  pricing.planId === preset.planId
                    ? 'bg-teal-500/12 border-teal-500/60 text-slate-100'
                    : 'bg-[#0B1120] border-slate-800 text-slate-400 hover:border-slate-700'
                }`}
              >
                <div className="font-semibold text-slate-100">{preset.planName}</div>
                <div className="font-mono text-[11px] text-teal-400 mt-1">
                  ${preset.monthlyBaseUsd}/mo · ${preset.voiceRatePerMinUsd}/min
                </div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block text-slate-400 mb-1">Base Plan ($/mo)</label>
              <input
                type="number"
                min={0}
                step={1}
                value={pricing.monthlyBaseUsd}
                onChange={(e) => updatePricing({ monthlyBaseUsd: Math.max(0, Number(e.target.value)) })}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Voice Rate ($/min)</label>
              <input
                type="number"
                min={0}
                step={0.001}
                value={pricing.voiceRatePerMinUsd}
                onChange={(e) =>
                  updatePricing({ voiceRatePerMinUsd: Math.max(0, Number(e.target.value)) })
                }
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">API Rate ($/1k req)</label>
              <input
                type="number"
                min={0}
                step={0.01}
                value={pricing.apiRatePer1kUsd}
                onChange={(e) =>
                  updatePricing({ apiRatePer1kUsd: Math.max(0, Number(e.target.value)) })
                }
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">SDK Session ($/ses)</label>
              <input
                type="number"
                min={0}
                step={0.001}
                value={pricing.sdkSessionRateUsd}
                onChange={(e) =>
                  updatePricing({ sdkSessionRateUsd: Math.max(0, Number(e.target.value)) })
                }
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Campaign ($/100 calls)</label>
              <input
                type="number"
                min={0}
                step={0.05}
                value={pricing.campaignFeePer100CallsUsd}
                onChange={(e) =>
                  updatePricing({
                    campaignFeePer100CallsUsd: Math.max(0, Number(e.target.value)),
                  })
                }
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Monthly Hard Cap ($)</label>
              <input
                type="number"
                min={1}
                step={1}
                value={pricing.monthlyBudgetCapUsd}
                onChange={(e) =>
                  updatePricing({ monthlyBudgetCapUsd: Math.max(1, Number(e.target.value)) })
                }
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(pricing.autoPauseOnBudgetCap)}
                onChange={(e) => updatePricing({ autoPauseOnBudgetCap: e.target.checked })}
                className="accent-teal-500"
              />
              <span>Auto-pause billable real calls when monthly hard budget cap is reached</span>
            </label>
            {pricing.planId === 'white_label' && (
              <input
                type="text"
                value={pricing.whiteLabelBrandName || ''}
                onChange={(e) => updatePricing({ whiteLabelBrandName: e.target.value })}
                placeholder="White-Label Partner Brand Name"
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
              />
            )}
          </div>
        </div>

        {/* Interactive Cost Simulator */}
        <div className="lg:col-span-5 bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4 text-xs">
          <h2 className="text-sm font-semibold font-display text-slate-100">
            Pre-Launch Campaign & API Cost Forecaster
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Campaign Calls</label>
              <input
                type="number"
                min={0}
                value={simContacts}
                onChange={(e) => setSimContacts(Math.max(0, Number(e.target.value)))}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Avg Call Duration (min)</label>
              <input
                type="number"
                min={0.5}
                step={0.5}
                value={simAvgMin}
                onChange={(e) => setSimAvgMin(Math.max(0.5, Number(e.target.value)))}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">API Calls / Month</label>
              <input
                type="number"
                min={0}
                step={500}
                value={simApiRequests}
                onChange={(e) => setSimApiRequests(Math.max(0, Number(e.target.value)))}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Web/Mobile SDK Sessions</label>
              <input
                type="number"
                min={0}
                step={50}
                value={simSdkSessions}
                onChange={(e) => setSimSdkSessions(Math.max(0, Number(e.target.value)))}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100 font-mono"
              />
            </div>
          </div>

          <div className="bg-[#0B1120] border border-slate-800 rounded-xl p-4 space-y-2">
            <div className="text-slate-400">Projected Monthly Total ({pricing.planName})</div>
            <div className="text-2xl font-mono font-bold text-teal-400 tabular-nums">
              ${stats.forecastTotalUsd.toFixed(2)}{' '}
              <span className="text-xs font-normal text-slate-500">/ month</span>
            </div>
            <div className="text-[11px] text-slate-400">
              {stats.forecastTotalUsd > stats.budgetCap
                ? `Exceeds current $${stats.budgetCap} budget cap by $${(stats.forecastTotalUsd - stats.budgetCap).toFixed(2)}. Adjust cap or switch to Demo mode for testing.`
                : `Fits within your $${stats.budgetCap} monthly budget safeguard.`}
            </div>
          </div>
        </div>
      </div>

      {/* Tenant Organization Metering */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold font-display text-slate-100">
          Tenant Organization Metering ({organizations.length})
        </h2>
        <div className="divide-y divide-slate-800/80 text-xs">
          {organizations.length === 0 ? (
            <div className="py-4 text-slate-500">
              Provision one or more organizations to inspect per-tenant call minutes.
            </div>
          ) : (
            organizations.map((org) => {
              const orgCalls = calls.filter((c) => c.orgId === org.id);
              const mins =
                Math.round(
                  (orgCalls.reduce((acc, c) => acc + (c.durationSec || 0), 0) / 60) * 10
                ) / 10;
              return (
                <div key={org.id} className="py-2.5 flex items-center justify-between">
                  <div>
                    <span className="font-medium text-slate-100">{org.name}</span>
                    <span className="text-slate-500 ml-2 font-mono">[{org.industry}]</span>
                  </div>
                  <div className="font-mono text-slate-300 tabular-nums">
                    {orgCalls.length} calls · {mins} min · $
                    {(mins * pricing.voiceRatePerMinUsd).toFixed(2)} est.
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

