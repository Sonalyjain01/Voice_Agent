import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  GitBranch,
  Play,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AutomationStateSnapshot,
  CallMode,
  Contact,
  KnowledgeDoc,
  NavModuleId,
  OrgSettings,
  Organization,
  SuppressionEntry,
  VoiceAgent,
  WorkflowDefinition,
  WorkflowNode,
  WorkflowNodeType,
} from '../types/dialwise';
import { ProviderDiagnosticsResponse } from '../hooks/useDialwiseData';
import { makeSafeId } from '../lib/firebase';

interface WorkflowBuilderViewProps {
  ownerId: string;
  activeOrg: Organization | null;
  orgSettings: OrgSettings | null;
  diagnostics: ProviderDiagnosticsResponse | null;
  workflows: WorkflowDefinition[];
  agents: VoiceAgent[];
  contacts: Contact[];
  knowledgeDocs: KnowledgeDoc[];
  suppressionList: SuppressionEntry[];
  onAutomationUpdate: (snap: AutomationStateSnapshot) => void;
  onCreateWorkflow: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateWorkflow: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteWorkflow: (id: string) => Promise<void>;
  onLogAudit: (action: string, resourceType: string, detail: string, resourceId?: string) => Promise<void>;
  onNavigate: (mod: NavModuleId) => void;
}

const NODE_CATALOG: {
  type: WorkflowNodeType;
  label: string;
  category: 'Trigger' | 'Audience & Gate' | 'Voice AI' | 'Action & Control';
  defaultConfig: Record<string, string | number | boolean>;
}[] = [
  { type: 'start_trigger', label: 'Start / Rule Trigger', category: 'Trigger', defaultConfig: { rule: 'Manual or rule-based start' } },
  { type: 'schedule_trigger', label: 'Schedule Trigger', category: 'Trigger', defaultConfig: { schedule: 'Daily 09:30 Asia/Kolkata' } },
  { type: 'event_trigger', label: 'Business Event Trigger', category: 'Trigger', defaultConfig: { eventName: 'new_contact_registered' } },
  { type: 'contact_source', label: 'Contact Source', category: 'Audience & Gate', defaultConfig: { source: 'Connected Firestore CRM' } },
  { type: 'contact_filter', label: 'Contact Filter', category: 'Audience & Gate', defaultConfig: { segment: 'All' } },
  { type: 'consent_validation', label: 'Consent & DNC Gate', category: 'Audience & Gate', defaultConfig: { strictCompliance: true } },
  { type: 'condition', label: 'Condition Branch', category: 'Audience & Gate', defaultConfig: { minContacts: 1 } },
  { type: 'ai_agent', label: 'AI Voice Agent', category: 'Voice AI', defaultConfig: { agentId: '' } },
  { type: 'knowledge_retrieval', label: 'Knowledge Retrieval (RAG)', category: 'Voice AI', defaultConfig: { query: 'policy pricing schedule' } },
  { type: 'make_phone_call', label: 'Make Phone Call', category: 'Voice AI', defaultConfig: { maxRetries: 2 } },
  { type: 'execute_business_tool', label: 'Execute Business Tool', category: 'Action & Control', defaultConfig: { actionName: 'update_crm_record' } },
  { type: 'human_approval', label: 'Human Approval Gate', category: 'Action & Control', defaultConfig: { requirePreApproval: false } },
  { type: 'human_handoff', label: 'Human Handoff / Escalate', category: 'Action & Control', defaultConfig: { channel: 'Live Operator Queue' } },
  { type: 'wait_delay', label: 'Wait / Delay', category: 'Action & Control', defaultConfig: { delay: '15 minutes' } },
  { type: 'retry', label: 'Retry Policy', category: 'Action & Control', defaultConfig: { retryPolicy: 'Retry up to 2x after 30m if unanswered' } },
  { type: 'update_record', label: 'Update Business Record', category: 'Action & Control', defaultConfig: { actionName: 'Sync outcome to CRM' } },
  { type: 'send_notification', label: 'Send Notification', category: 'Action & Control', defaultConfig: { channel: 'Email & Operations Feed' } },
  { type: 'end_workflow', label: 'End Workflow', category: 'Action & Control', defaultConfig: { logAudit: true } },
];

interface WorkflowRunTrace {
  workflowId: string;
  workflowName: string;
  overallStatus: 'completed' | 'blocked' | 'pending_approval';
  executedAt: string;
  totalContactsEvaluated: number;
  eligibleContactsCount: number;
  blockedContactsCount: number;
  enqueuedCallIds: string[];
  nodeLogs: {
    nodeId: string;
    nodeType: WorkflowNodeType;
    label: string;
    status: 'passed' | 'blocked' | 'pending_approval' | 'executed' | 'skipped';
    detail: string;
    durationMs: number;
  }[];
}

export function WorkflowBuilderView({
  ownerId,
  activeOrg,
  orgSettings,
  diagnostics,
  workflows,
  agents,
  contacts,
  knowledgeDocs,
  suppressionList,
  onAutomationUpdate,
  onCreateWorkflow,
  onUpdateWorkflow,
  onDeleteWorkflow,
  onLogAudit,
  onNavigate,
}: WorkflowBuilderViewProps) {
  const [selectedId, setSelectedId] = useState<string>(workflows[0]?.id || '');
  const [selectedNodeId, setSelectedNodeId] = useState<string>('');
  const [draft, setDraft] = useState<WorkflowDefinition | null>(null);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [runMode, setRunMode] = useState<CallMode>('demo');
  const [lastTrace, setLastTrace] = useState<WorkflowRunTrace | null>(null);

  const twilioConfigured = Boolean(diagnostics?.providers.twilio.configured);
  const exotelConfigured = Boolean(diagnostics?.providers.exotel.configured);
  const realPstnConfigured = twilioConfigured || exotelConfigured;
  const preferredProvider =
    activeOrg?.defaultTelephonyProvider || orgSettings?.defaultTelephonyProvider;
  const realProvider: 'twilio' | 'exotel' =
    preferredProvider === 'exotel' && exotelConfigured
      ? 'exotel'
      : preferredProvider === 'twilio' && twilioConfigured
        ? 'twilio'
        : twilioConfigured
          ? 'twilio'
          : 'exotel';

  const selectedWorkflow = useMemo(
    () => workflows.find((w) => w.id === selectedId) || workflows[0] || null,
    [workflows, selectedId]
  );

  const current = draft && draft.id === selectedWorkflow?.id ? draft : selectedWorkflow;

  const ensureDraft = (): WorkflowDefinition | null => {
    if (!current) return null;
    if (draft && draft.id === current.id) return draft;
    return { ...current, nodes: current.nodes.map((n) => ({ ...n, config: { ...n.config } })) };
  };

  const handleCreateStarterWorkflow = async () => {
    const id = makeSafeId('wf');
    const firstAgent = agents[0];
    const nodes: WorkflowNode[] = [
      { id: 'n1', type: 'event_trigger', label: 'Business Event Trigger', config: { eventName: 'new_contact_registered' } },
      { id: 'n2', type: 'contact_source', label: 'Contact Source', config: { source: 'Connected Firestore CRM' } },
      { id: 'n3', type: 'contact_filter', label: 'Contact Filter', config: { segment: 'All' } },
      { id: 'n4', type: 'consent_validation', label: '8-Rule Consent & DNC Gate', config: { strictCompliance: true } },
      { id: 'n5', type: 'ai_agent', label: 'Assign AI Agent', config: { agentId: firstAgent?.id || '' } },
      { id: 'n6', type: 'knowledge_retrieval', label: 'Knowledge Retrieval (RAG)', config: { query: firstAgent?.objective || 'policy pricing' } },
      { id: 'n7', type: 'make_phone_call', label: 'Make Phone Call', config: { maxRetries: 2 } },
      { id: 'n8', type: 'execute_business_tool', label: 'Execute Business Tool', config: { actionName: 'update_record' } },
      { id: 'n9', type: 'end_workflow', label: 'End Workflow', config: { logAudit: true } },
    ];
    await onCreateWorkflow(id, {
      industry: activeOrg?.industry || 'Cross-Industry',
      name: `${activeOrg?.name || 'Universal'} Autonomous Voice Flow`,
      description: 'Detect registered contacts, verify consent/DNC, ground AI voice agent, place call, and execute business action.',
      triggerType: 'event',
      enabled: true,
      version: 1,
      nodes,
      lastRunStatus: 'ready',
      runCount: 0,
    });
    await onLogAudit('workflow_created', 'workflows', `Created visual workflow (${nodes.length} nodes).`, id);
    setSelectedId(id);
    setDraft(null);
    toast.success('Created visual workflow.');
  };

  const handleAddNode = (type: WorkflowNodeType) => {
    const base = ensureDraft();
    if (!base) return;
    if (base.nodes.length >= 28) {
      toast.error('Workflows support up to 28 nodes.');
      return;
    }
    const meta = NODE_CATALOG.find((c) => c.type === type);
    const newNode: WorkflowNode = {
      id: `n_${Date.now().toString(36)}`,
      type,
      label: meta?.label || type,
      config: { ...(meta?.defaultConfig || {}) },
    };
    // Insert right before end_workflow if one exists
    const endIdx = base.nodes.findIndex((n) => n.type === 'end_workflow');
    const nextNodes = [...base.nodes];
    if (endIdx >= 0 && type !== 'end_workflow') {
      nextNodes.splice(endIdx, 0, newNode);
    } else {
      nextNodes.push(newNode);
    }
    setDraft({ ...base, nodes: nextNodes });
    setSelectedNodeId(newNode.id);
  };

  const handleMoveNode = (idx: number, dir: -1 | 1) => {
    const base = ensureDraft();
    if (!base) return;
    const target = idx + dir;
    if (target < 0 || target >= base.nodes.length) return;
    const copy = [...base.nodes];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    setDraft({ ...base, nodes: copy });
  };

  const handleRemoveNode = (nodeId: string) => {
    const base = ensureDraft();
    if (!base) return;
    setDraft({ ...base, nodes: base.nodes.filter((n) => n.id !== nodeId) });
    if (selectedNodeId === nodeId) setSelectedNodeId('');
  };

  const handleUpdateNodeConfig = (nodeId: string, key: string, value: string | number | boolean) => {
    const base = ensureDraft();
    if (!base) return;
    setDraft({
      ...base,
      nodes: base.nodes.map((n) =>
        n.id === nodeId ? { ...n, config: { ...n.config, [key]: value } } : n
      ),
    });
  };

  const handleUpdateNodeLabel = (nodeId: string, label: string) => {
    const base = ensureDraft();
    if (!base) return;
    setDraft({
      ...base,
      nodes: base.nodes.map((n) => (n.id === nodeId ? { ...n, label } : n)),
    });
  };

  const handleSave = async () => {
    if (!current) return;
    setSaving(true);
    try {
      const nextVersion = (current.version || 1) + 1;
      await onUpdateWorkflow(current.id, {
        name: current.name,
        description: current.description || '',
        triggerType: current.triggerType,
        enabled: current.enabled,
        version: nextVersion,
        nodes: current.nodes,
      });
      await onLogAudit(
        'workflow_updated',
        'workflows',
        `Saved workflow "${current.name}" (v${nextVersion}, ${current.nodes.length} nodes).`,
        current.id
      );
      setDraft(null);
      toast.success(`Saved workflow v${nextVersion}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save workflow.');
    } finally {
      setSaving(false);
    }
  };

  const handleExecute = async (dryRun: boolean) => {
    if (!current) return;
    setRunning(true);
    try {
      const agentNode = current.nodes.find((n) => n.type === 'ai_agent');
      const assignedAgent =
        agents.find((a) => a.id === String(agentNode?.config.agentId || '')) || agents[0] || null;
      const scopedDocs = knowledgeDocs
        .filter((d) => !assignedAgent || d.agentId === assignedAgent.id)
        .map((d) => ({ id: d.id, title: d.title, sourceType: d.sourceType, content: d.content }));

      const res = await fetch('/api/workflows/execute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerId,
          workflowId: current.id,
          workflowName: current.name,
          nodes: current.nodes,
          contacts: contacts.map((c) => ({
            id: c.id,
            fullName: c.fullName,
            phone: c.phone,
            segment: c.segment,
            consentStatus: c.consentStatus,
            suppressed: c.suppressed,
          })),
          agent: assignedAgent,
          knowledgeDocs: scopedDocs,
          suppressionListPhones: suppressionList.map((s) => s.phone),
          callingWindowStart: activeOrg?.callingWindowStart || orgSettings?.callingWindowStart || '09:00',
          callingWindowEnd: activeOrg?.callingWindowEnd || orgSettings?.callingWindowEnd || '21:00',
          timezone: activeOrg?.timezone || orgSettings?.timezone || 'Asia/Kolkata',
          disclosureText:
            activeOrg?.disclosureText ||
            orgSettings?.disclosureText ||
            'Hello, I am an AI calling assistant calling on behalf of our organization.',
          mode: runMode,
          provider: runMode === 'demo' ? 'demo' : realProvider,
          dryRun,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Workflow execution failed.');
        return;
      }
      const trace = (data.report || data) as WorkflowRunTrace;
      setLastTrace(trace);
      if (data.automation) {
        onAutomationUpdate(data.automation);
      }
      await onUpdateWorkflow(current.id, {
        lastRunStatus: dryRun ? `dry_run:${trace.overallStatus}` : trace.overallStatus,
        lastRunAt: trace.executedAt,
        runCount: (current.runCount || 0) + 1,
      });
      await onLogAudit(
        dryRun ? 'workflow_dry_run' : 'workflow_executed',
        'workflows',
        `${dryRun ? 'Dry-run' : 'Executed'} "${current.name}": ${trace.overallStatus} (${trace.eligibleContactsCount} eligible, ${trace.enqueuedCallIds.length} queued).`,
        current.id
      );
      if (trace.overallStatus === 'completed') {
        toast.success(
          dryRun
            ? `Dry-run passed: ${trace.eligibleContactsCount} eligible contact(s).`
            : `Workflow executed: ${trace.enqueuedCallIds.length} call(s) queued.`
        );
      } else if (trace.overallStatus === 'pending_approval') {
        toast.warning('Workflow paused at Human Approval Gate.');
      } else {
        toast.warning('Workflow halted by compliance or filter gate. Inspect node trace.');
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to execute workflow.');
    } finally {
      setRunning(false);
    }
  };

  const activeNode = current?.nodes.find((n) => n.id === selectedNodeId) || null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Visual No-Code Workflow Builder
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Assemble autonomous calling pipelines across all 18 node types with real compliance validation, RAG grounding, and Smart Call Queue execution
          </p>
        </div>
        <button
          type="button"
          onClick={handleCreateStarterWorkflow}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New Visual Workflow
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Saved Workflows List */}
        <div className="lg:col-span-3 space-y-4">
          <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-3 space-y-1.5">
            <div className="px-2 py-1 text-xs font-medium text-slate-400">
              Workflows ({workflows.length})
            </div>
            {workflows.length === 0 ? (
              <div className="p-4 text-xs text-slate-500 text-center">
                Create a workflow or launch an Industry Workspace in Organizations.
              </div>
            ) : (
              workflows.map((wf) => {
                const active = wf.id === current?.id;
                return (
                  <button
                    key={wf.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(wf.id);
                      setDraft(null);
                      setSelectedNodeId('');
                      setLastTrace(null);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-lg transition-colors ${
                      active ? 'bg-teal-500/12 text-slate-50' : 'hover:bg-slate-800/60 text-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{wf.name}</span>
                      <span className="text-[10px] font-mono text-teal-400">v{wf.version}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                      {wf.triggerType} · {wf.nodes.length} nodes · {wf.enabled ? 'Active' : 'Paused'}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* 18-Node Palette */}
          {current && (
            <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-3 space-y-2">
              <div className="px-1 text-xs font-semibold text-slate-300">
                Add Node Palette (18 Types)
              </div>
              <div className="max-h-80 overflow-y-auto space-y-1 pr-1">
                {NODE_CATALOG.map((item) => (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => handleAddNode(item.type)}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg bg-[#0B1120] hover:bg-slate-800 border border-slate-800/80 text-xs flex items-center justify-between gap-2"
                  >
                    <span className="text-slate-200 truncate">{item.label}</span>
                    <Plus className="w-3 h-3 text-teal-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Visual Pipeline Canvas & Inspector */}
        <div className="lg:col-span-9 space-y-4">
          {!current ? (
            <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-12 text-center space-y-2">
              <GitBranch className="w-8 h-8 text-slate-600 mx-auto" />
              <div className="text-sm font-medium text-slate-300">No Workflow Selected</div>
              <p className="text-xs text-slate-500">
                Create a new visual workflow or launch any industry blueprint from Organizations.
              </p>
            </div>
          ) : (
            <>
              {/* Workflow Toolbar */}
              <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex-1 min-w-[220px] grid grid-cols-1 md:grid-cols-3 gap-2">
                    <input
                      value={current.name}
                      onChange={(e) => {
                        const base = ensureDraft();
                        if (base) setDraft({ ...base, name: e.target.value });
                      }}
                      className="md:col-span-2 bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-100"
                    />
                    <select
                      value={current.triggerType}
                      onChange={(e) => {
                        const base = ensureDraft();
                        if (base)
                          setDraft({
                            ...base,
                            triggerType: e.target.value as WorkflowDefinition['triggerType'],
                          });
                      }}
                      className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
                    >
                      <option value="event">Trigger: Business Event</option>
                      <option value="schedule">Trigger: Schedule</option>
                      <option value="rule">Trigger: Condition Rule</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={runMode}
                      onChange={(e) => setRunMode(e.target.value as CallMode)}
                      className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-200"
                    >
                      <option value="demo">Demo Mode</option>
                      <option value="real" disabled={!realPstnConfigured}>
                        Real PSTN {realPstnConfigured ? `(${realProvider === 'exotel' ? 'Exotel' : 'Twilio'})` : '(Unconfigured)'}
                      </option>
                    </select>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => handleExecute(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium rounded-lg"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                      Dry-Run Test
                    </button>
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => handleExecute(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {running ? 'Running…' : 'Execute Live'}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleSave}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium rounded-lg"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteWorkflow(current.id);
                        setSelectedId('');
                        setDraft(null);
                        toast.info('Workflow deleted.');
                      }}
                      className="p-1.5 text-slate-400 hover:text-red-400 rounded-lg"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Pipeline Nodes + Selected Node Config */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-7 bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-slate-300 mb-2">
                    Visual Execution Graph ({current.nodes.length} Nodes)
                  </div>
                  {current.nodes.map((node, idx) => {
                    const selected = selectedNodeId === node.id;
                    const traceEntry = lastTrace?.nodeLogs.find((l) => l.nodeId === node.id);
                    return (
                      <div key={node.id} className="space-y-1.5">
                        <div
                          onClick={() => setSelectedNodeId(node.id)}
                          className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                            selected
                              ? 'bg-teal-950/25 border-teal-500'
                              : 'bg-[#0B1120] border-slate-800 hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] font-mono text-slate-500">
                                  #{idx + 1}
                                </span>
                                <span className="text-xs font-semibold text-slate-100 truncate">
                                  {node.label}
                                </span>
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                                {node.type}
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              {traceEntry && (
                                <span
                                  className={`text-[10px] font-mono px-1.5 py-0.5 rounded ${
                                    traceEntry.status === 'passed' || traceEntry.status === 'executed'
                                      ? 'text-emerald-400'
                                      : traceEntry.status === 'pending_approval'
                                        ? 'text-amber-400'
                                        : 'text-red-400'
                                  }`}
                                >
                                  {traceEntry.status}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMoveNode(idx, -1);
                                }}
                                className="p-1 text-slate-500 hover:text-slate-200"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMoveNode(idx, 1);
                                }}
                                className="p-1 text-slate-500 hover:text-slate-200"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleRemoveNode(node.id);
                                }}
                                className="p-1 text-slate-500 hover:text-red-400"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                          {traceEntry && (
                            <div className="text-[11px] text-slate-400 mt-1.5 pt-1.5 border-t border-slate-800/80">
                              {traceEntry.detail}
                            </div>
                          )}
                        </div>
                        {idx < current.nodes.length - 1 && (
                          <div className="flex justify-center text-slate-600 text-xs">↓</div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Right Column: Node Inspector & Execution Trace Summary */}
                <div className="lg:col-span-5 space-y-4">
                  <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-3">
                    <div className="text-xs font-semibold text-slate-200">Node Configuration</div>
                    {!activeNode ? (
                      <div className="text-xs text-slate-500 py-4">
                        Click any node on the canvas to configure its parameters, segment filter, agent assignment, or approval policy.
                      </div>
                    ) : (
                      <div className="space-y-3 text-xs">
                        <div>
                          <label className="block text-slate-400 mb-1">Node Label</label>
                          <input
                            value={activeNode.label}
                            onChange={(e) => handleUpdateNodeLabel(activeNode.id, e.target.value)}
                            className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="block text-slate-400 mb-1">Node Type</label>
                          <div className="font-mono text-teal-400 bg-[#0B1120] border border-slate-800 rounded-lg px-3 py-1.5">
                            {activeNode.type}
                          </div>
                        </div>

                        {activeNode.type === 'ai_agent' && (
                          <div>
                            <label className="block text-slate-400 mb-1">Assigned Voice Agent</label>
                            <select
                              value={String(activeNode.config.agentId || '')}
                              onChange={(e) =>
                                handleUpdateNodeConfig(activeNode.id, 'agentId', e.target.value)
                              }
                              className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                            >
                              <option value="">Auto-select first org agent</option>
                              {agents.map((a) => (
                                <option key={a.id} value={a.id}>
                                  {a.name} ({a.language})
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        {activeNode.type === 'human_approval' && (
                          <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(activeNode.config.requirePreApproval)}
                              onChange={(e) =>
                                handleUpdateNodeConfig(
                                  activeNode.id,
                                  'requirePreApproval',
                                  e.target.checked
                                )
                              }
                            />
                            <span>Pause workflow for mandatory human pre-approval before dialing</span>
                          </label>
                        )}

                        {Object.entries(activeNode.config)
                          .filter(([k]) => k !== 'agentId' && k !== 'requirePreApproval')
                          .map(([key, val]) => (
                            <div key={key}>
                              <label className="block text-slate-400 mb-1 capitalize">{key}</label>
                              <input
                                value={String(val)}
                                onChange={(e) =>
                                  handleUpdateNodeConfig(activeNode.id, key, e.target.value)
                                }
                                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-slate-100"
                              />
                            </div>
                          ))}
                      </div>
                    )}
                  </div>

                  {lastTrace && (
                    <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-200">Last Execution Result</span>
                        {lastTrace.overallStatus === 'completed' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-mono">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            COMPLETED
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-amber-400 font-mono">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            {lastTrace.overallStatus.toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                        <div className="bg-[#0B1120] border border-slate-800 rounded p-2">
                          <div className="text-[10px] text-slate-500">Evaluated</div>
                          <div className="font-mono text-sm text-slate-100 tabular-nums">
                            {lastTrace.totalContactsEvaluated}
                          </div>
                        </div>
                        <div className="bg-[#0B1120] border border-slate-800 rounded p-2">
                          <div className="text-[10px] text-slate-500">Eligible</div>
                          <div className="font-mono text-sm text-emerald-400 tabular-nums">
                            {lastTrace.eligibleContactsCount}
                          </div>
                        </div>
                        <div className="bg-[#0B1120] border border-slate-800 rounded p-2">
                          <div className="text-[10px] text-slate-500">Queued Calls</div>
                          <div className="font-mono text-sm text-teal-400 tabular-nums">
                            {lastTrace.enqueuedCallIds.length}
                          </div>
                        </div>
                      </div>
                      {lastTrace.enqueuedCallIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => onNavigate('campaigns')}
                          className="w-full py-1.5 bg-teal-600/20 hover:bg-teal-600/30 text-teal-300 rounded-lg font-medium mt-1"
                        >
                          Inspect Smart Call Queue
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
