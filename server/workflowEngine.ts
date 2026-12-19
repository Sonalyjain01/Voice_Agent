import type {
  AgentPayload,
  CallMode,
  KnowledgeDocPayload,
  RegisteredContactInput,
} from './types.ts';
import { detectEligibleContacts, smartCallQueue } from './automationEngine.ts';
import { retrieveRelevantChunks } from './knowledgeService.ts';

export const WORKFLOW_NODE_TYPES = [
  'start_trigger',
  'schedule_trigger',
  'event_trigger',
  'contact_source',
  'contact_filter',
  'consent_validation',
  'condition',
  'ai_agent',
  'make_phone_call',
  'knowledge_retrieval',
  'execute_business_tool',
  'human_approval',
  'human_handoff',
  'wait_delay',
  'retry',
  'update_record',
  'send_notification',
  'end_workflow',
] as const;

export type WorkflowNodeType = (typeof WORKFLOW_NODE_TYPES)[number];

export interface WorkflowNode {
  id: string;
  type: WorkflowNodeType;
  label: string;
  config: Record<string, string | number | boolean>;
}

export interface WorkflowNodeExecutionLog {
  nodeId: string;
  nodeType: WorkflowNodeType;
  label: string;
  status: 'passed' | 'blocked' | 'pending_approval' | 'executed' | 'skipped';
  detail: string;
  durationMs: number;
}

export interface WorkflowExecutionResult {
  workflowId: string;
  workflowName: string;
  overallStatus: 'completed' | 'blocked' | 'pending_approval';
  executedAt: string;
  totalContactsEvaluated: number;
  eligibleContactsCount: number;
  blockedContactsCount: number;
  enqueuedCallIds: string[];
  nodeLogs: WorkflowNodeExecutionLog[];
}

export interface UniversalBusinessActionDef {
  id: string;
  name: string;
  displayName: string;
  category:
    | 'Customer Management'
    | 'Scheduling'
    | 'Sales & Marketing'
    | 'Finance'
    | 'Support'
    | 'HR'
    | 'Operations'
    | 'Custom Integration';
  description: string;
  requiresApproval: boolean;
  enabled: boolean;
  webhookUrl?: string;
  inputFields?: string[];
}

export interface UniversalActionExecutionResult {
  status: 'executed' | 'pending_approval' | 'blocked';
  actionName: string;
  category: string;
  message: string;
  record: {
    actionName: string;
    category: string;
    contactName: string;
    summary: string;
    status: 'executed' | 'pending_approval' | 'cancelled' | 'failed';
    mode: CallMode;
    payloadJson: string;
  };
  approvalRequest?: {
    requestType: 'special_commitment' | 'callback_escalation';
    title: string;
    details: string;
    status: 'pending';
  };
}

/**
 * SSRF Guard for Custom Business Action Webhooks:
 * Only allows public HTTPS URLs; rejects localhost, loopback, metadata IPs, and private RFC1918 ranges.
 */
export function isSafePublicWebhookUrl(rawUrl: string): { safe: boolean; reason?: string } {
  if (!rawUrl || !rawUrl.trim()) return { safe: true };
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { safe: false, reason: 'Custom action webhooks must use HTTPS.' };
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return { safe: false, reason: 'Private, loopback, or cloud metadata hosts are blocked.' };
    }
    return { safe: true };
  } catch {
    return { safe: false, reason: 'Invalid webhook URL format.' };
  }
}

/**
 * Executes any universal cross-industry business action safely through policy & approval gates.
 * Never grants AI models arbitrary database, shell, or unvalidated network access.
 */
export function executeUniversalBusinessAction(params: {
  action: UniversalBusinessActionDef;
  contactName: string;
  inputs: Record<string, unknown>;
  mode: CallMode;
}): UniversalActionExecutionResult {
  const { action, contactName, inputs, mode } = params;

  if (!action.enabled) {
    return {
      status: 'blocked',
      actionName: action.name,
      category: action.category,
      message: `Action "${action.displayName}" is disabled by organization policy.`,
      record: {
        actionName: action.displayName,
        category: action.category,
        contactName,
        summary: `Blocked: action "${action.displayName}" is disabled.`,
        status: 'cancelled',
        mode,
        payloadJson: JSON.stringify(inputs).slice(0, 2800),
      },
    };
  }

  if (action.webhookUrl) {
    const urlCheck = isSafePublicWebhookUrl(action.webhookUrl);
    if (!urlCheck.safe) {
      return {
        status: 'blocked',
        actionName: action.name,
        category: action.category,
        message: `Blocked unsafe webhook URL: ${urlCheck.reason}`,
        record: {
          actionName: action.displayName,
          category: action.category,
          contactName,
          summary: `Blocked unsafe webhook: ${urlCheck.reason}`,
          status: 'failed',
          mode,
          payloadJson: JSON.stringify(inputs).slice(0, 2800),
        },
      };
    }
  }

  const inputSummary = Object.entries(inputs)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(', ');

  if (action.requiresApproval) {
    return {
      status: 'pending_approval',
      actionName: action.name,
      category: action.category,
      message: `"${action.displayName}" requires human approval before finalizing.`,
      record: {
        actionName: action.displayName,
        category: action.category,
        contactName,
        summary: `Pending approval for ${contactName}${inputSummary ? ` (${inputSummary})` : ''}`,
        status: 'pending_approval',
        mode,
        payloadJson: JSON.stringify(inputs).slice(0, 2800),
      },
      approvalRequest: {
        requestType: 'special_commitment',
        title: `Approval Required: ${action.displayName} (${contactName})`,
        details: `${action.category} action "${action.displayName}" requested with inputs: ${inputSummary || 'standard payload'}.`,
        status: 'pending',
      },
    };
  }

  return {
    status: 'executed',
    actionName: action.name,
    category: action.category,
    message: `Executed "${action.displayName}" (${action.category}) for ${contactName}.`,
    record: {
      actionName: action.displayName,
      category: action.category,
      contactName,
      summary: `${action.displayName} completed for ${contactName}${inputSummary ? ` — ${inputSummary}` : ''}`,
      status: 'executed',
      mode,
      payloadJson: JSON.stringify(inputs).slice(0, 2800),
    },
  };
}

/**
 * Server-side visual workflow runner:
 * Evaluates every node in order using the real compliance gate, RAG retriever,
 * smart call queue, and approval policy without bypassing safety checks.
 */
export function executeVisualWorkflow(params: {
  ownerId: string;
  workflowId: string;
  workflowName: string;
  nodes: WorkflowNode[];
  contacts: RegisteredContactInput[];
  agent: AgentPayload | null;
  knowledgeDocs: KnowledgeDocPayload[];
  suppressionListPhones: string[];
  callingWindowStart: string;
  callingWindowEnd: string;
  timezone: string;
  disclosureText: string;
  mode: CallMode;
  provider: 'twilio' | 'exotel' | 'sip' | 'demo';
  webhookBaseUrl: string;
  dryRun?: boolean;
}): WorkflowExecutionResult {
  const nodeLogs: WorkflowNodeExecutionLog[] = [];
  let workingContacts = [...params.contacts];
  let eligibleContacts: RegisteredContactInput[] = [];
  let blockedCount = 0;
  let halted = false;
  let overallStatus: WorkflowExecutionResult['overallStatus'] = 'completed';
  const enqueuedCallIds: string[] = [];

  for (const node of params.nodes) {
    const t0 = Date.now();
    if (halted && node.type !== 'end_workflow') {
      nodeLogs.push({
        nodeId: node.id,
        nodeType: node.type,
        label: node.label,
        status: 'skipped',
        detail: 'Skipped because an upstream gate halted or paused execution.',
        durationMs: Date.now() - t0,
      });
      continue;
    }

    switch (node.type) {
      case 'start_trigger':
      case 'schedule_trigger':
      case 'event_trigger': {
        const triggerInfo = String(
          node.config.schedule || node.config.eventName || node.config.rule || 'Manual / Event Trigger'
        );
        nodeLogs.push({
          nodeId: node.id,
          nodeType: node.type,
          label: node.label,
          status: 'passed',
          detail: `Triggered workflow execution (${triggerInfo}).`,
          durationMs: Date.now() - t0,
        });
        break;
      }

      case 'contact_source': {
        const source = String(node.config.source || 'Connected Firestore CRM');
        nodeLogs.push({
          nodeId: node.id,
          nodeType: node.type,
          label: node.label,
          status: 'passed',
          detail: `Discovered ${workingContacts.length} registered contact(s) from ${source}.`,
          durationMs: Date.now() - t0,
        });
        break;
      }

      case 'contact_filter': {
        const seg = String(node.config.segment || 'All');
        if (seg && seg !== 'All') {
          workingContacts = workingContacts.filter(
            (c) => c.segment.toLowerCase() === seg.toLowerCase()
          );
        }
        nodeLogs.push({
          nodeId: node.id,
          nodeType: node.type,
          label: node.label,
          status: workingContacts.length > 0 ? 'passed' : 'blocked',
          detail: `Filtered to ${workingContacts.length} contact(s) matching segment "${seg}".`,
          durationMs: Date.now() - t0,
        });
        if (workingContacts.length === 0) {
          halted = true;
          overallStatus = 'blocked';
        }
        break;
      }

      case 'consent_validation': {
        const detection = detectEligibleContacts({
          contacts: workingContacts,
          suppressionListPhones: params.suppressionListPhones,
          callingWindowStart: params.callingWindowStart,
          callingWindowEnd: params.callingWindowEnd,
          timezone: params.timezone,
          agentValidated: Boolean(params.agent?.validated),
          disclosureText: params.disclosureText,
          mode: params.mode,
          provider: params.provider,
        });
        const eligibleIds = new Set(
          detection.evaluations.filter((e) => e.eligible).map((e) => e.contactId)
        );
        eligibleContacts = workingContacts.filter((c) => eligibleIds.has(c.id));
        blockedCount = detection.filteredCount;

        nodeLogs.push({
          nodeId: node.id,
          nodeType: node.type,
          label: node.label,
          status: eligibleContacts.length > 0 ? 'passed' : 'blocked',
          detail: `8-rule compliance gate: ${eligibleContacts.length} eligible, ${blockedCount} blocked (consent/DNC/calling hours/provider).`,
          durationMs: Date.now() - t0,
        });
        if (eligibleContacts.length === 0) {
          halted = true;
          overallStatus = 'blocked';
        }
        break;
      }

      case 'condition': {
        const minCount = Number(node.config.minContacts || 1);
        const targetPool = eligibleContacts.length > 0 ? eligibleContacts : workingContacts;
        const ok = targetPool.length >= minCount;
        nodeLogs.push({
          nodeId: node.id,
          nodeType: node.type,
          label: node.label,
          status: ok ? 'passed' : 'blocked',
          detail: ok
            ? `Condition satisfied (${targetPool.length} >= ${minCount} eligible contacts).`
            : `Condition false (${targetPool.length} < ${minCount}). Branch terminated.`,
          durationMs: Date.now() - t0,
        });
        if (!ok) {
          halted = true;
          overallStatus = 'blocked';
        }
        break;
      }

      case 'ai_agent': {
        if (!params.agent) {
          nodeLogs.push({
            nodeId: node.id,
            nodeType: node.type,
            label: node.label,
            status: 'blocked',
            detail: 'No AI voice agent assigned to this organization.',
            durationMs: Date.now() - t0,
          });
          halted = true;
          overallStatus = 'blocked';
        } else {
          nodeLogs.push({
            nodeId: node.id,
            nodeType: node.type,
            label: node.label,
            status: params.agent.validated ? 'passed' : 'blocked',
            detail: params.agent.validated
              ? `Assigned validated agent "${params.agent.name}" (${params.agent.language}, voice ${params.agent.voiceName}).`
              : `Blocked: agent "${params.agent.name}" is not validated yet.`,
            durationMs: Date.now() - t0,
          });
          if (!params.agent.validated) {
            halted = true;
            overallStatus = 'blocked';
          }
        }
        break;
      }

      case 'knowledge_retrieval': {
        const query = String(node.config.query || params.agent?.objective || 'policy pricing schedule');
        const matches = retrieveRelevantChunks(query, params.knowledgeDocs, 3);
        nodeLogs.push({
          nodeId: node.id,
          nodeType: node.type,
          label: node.label,
          status: 'passed',
          detail:
            matches.length > 0
              ? `Grounded with ${matches.length} tenant-isolated knowledge snippet(s) (top: "${matches[0].docTitle}").`
              : 'No matching knowledge docs found; AI will use strict unknown-answer fallback.',
          durationMs: Date.now() - t0,
        });
        break;
      }

      case 'human_approval': {
        const requirePause = node.config.requirePreApproval === true || node.config.requirePreApproval === 'true';
        if (requirePause) {
          overallStatus = 'pending_approval';
          halted = true;
          nodeLogs.push({
            nodeId: node.id,
            nodeType: node.type,
            label: node.label,
            status: 'pending_approval',
            detail: 'Paused workflow awaiting human supervisor approval before outbound action.',
            durationMs: Date.now() - t0,
          });
        } else {
          nodeLogs.push({
            nodeId: node.id,
            nodeType: node.type,
            label: node.label,
            status: 'passed',
            detail: 'Approval policy active: sensitive tool executions will auto-route to Approvals queue.',
            durationMs: Date.now() - t0,
          });
        }
        break;
      }

      case 'make_phone_call': {
        const targets = (eligibleContacts.length > 0 ? eligibleContacts : workingContacts).slice(0, 3);
        if (!params.agent || targets.length === 0) {
          nodeLogs.push({
            nodeId: node.id,
            nodeType: node.type,
            label: node.label,
            status: 'blocked',
            detail: 'No eligible contacts or validated agent to initiate call.',
            durationMs: Date.now() - t0,
          });
          break;
        }
        if (params.dryRun) {
          nodeLogs.push({
            nodeId: node.id,
            nodeType: node.type,
            label: node.label,
            status: 'passed',
            detail: `Dry-run verified: would enqueue ${targets.length} ${params.mode.toUpperCase()} call(s) via ${params.provider}.`,
            durationMs: Date.now() - t0,
          });
        } else {
          let queued = 0;
          for (const c of targets) {
            const res = smartCallQueue.enqueueEligibleContact({
              ownerId: params.ownerId,
              contact: c,
              agent: params.agent,
              knowledgeDocs: params.knowledgeDocs,
              suppressionListPhones: params.suppressionListPhones,
              callingWindowStart: params.callingWindowStart,
              callingWindowEnd: params.callingWindowEnd,
              timezone: params.timezone,
              disclosureText: params.disclosureText,
              mode: params.mode,
              provider: params.provider,
              triggerType: 'scheduled_campaign',
              campaignName: params.workflowName,
              maxRetries: Number(node.config.maxRetries || 2),
              webhookBaseUrl: params.webhookBaseUrl,
            });
            if (res.ok && res.item) {
              queued++;
              enqueuedCallIds.push(res.item.id);
            }
          }
          nodeLogs.push({
            nodeId: node.id,
            nodeType: node.type,
            label: node.label,
            status: queued > 0 ? 'executed' : 'blocked',
            detail: `Enqueued ${queued} compliance-verified ${params.mode.toUpperCase()} call(s) into Smart Call Queue.`,
            durationMs: Date.now() - t0,
          });
        }
        break;
      }

      case 'execute_business_tool':
      case 'update_record':
      case 'send_notification':
      case 'human_handoff':
      case 'wait_delay':
      case 'retry': {
        const desc = String(
          node.config.actionName ||
            node.config.retryPolicy ||
            node.config.channel ||
            node.config.delay ||
            'Configured policy applied'
        );
        nodeLogs.push({
          nodeId: node.id,
          nodeType: node.type,
          label: node.label,
          status: 'executed',
          detail: `${node.label}: ${desc}.`,
          durationMs: Date.now() - t0,
        });
        break;
      }

      case 'end_workflow': {
        nodeLogs.push({
          nodeId: node.id,
          nodeType: node.type,
          label: node.label,
          status: overallStatus === 'blocked' ? 'blocked' : 'executed',
          detail: `Workflow finished with status "${overallStatus}".`,
          durationMs: Date.now() - t0,
        });
        break;
      }
    }
  }

  return {
    workflowId: params.workflowId,
    workflowName: params.workflowName,
    overallStatus,
    executedAt: new Date().toISOString(),
    totalContactsEvaluated: params.contacts.length,
    eligibleContactsCount: eligibleContacts.length,
    blockedContactsCount: blockedCount,
    enqueuedCallIds,
    nodeLogs,
  };
}
