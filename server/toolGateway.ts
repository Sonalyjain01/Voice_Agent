import { Type, type FunctionDeclaration } from '@google/genai';
import { z } from 'zod';
import type { AgentPayload, KnowledgeDocPayload } from './types.ts';
import { retrieveRelevantChunks } from './knowledgeService.ts';

export const ALL_TOOL_NAMES = [
  'get_product_details',
  'search_products',
  'get_property_details',
  'check_property_availability',
  'schedule_site_visit',
  'create_order',
  'check_order_status',
  'check_delivery_status',
  'create_vendor_quote_request',
  'create_approval_request',
  'schedule_callback',
  'send_authorized_brochure',
  'send_authorized_payment_link',
  'create_customer_feedback',
  'create_followup_task',
  'transfer_to_human',
] as const;

export type DialwiseToolName = (typeof ALL_TOOL_NAMES)[number];

const HIGH_VALUE_ORDER_APPROVAL_THRESHOLD_INR = 50000;

const toolSchemas: Record<DialwiseToolName, z.ZodTypeAny> = {
  get_product_details: z.object({ productQuery: z.string().min(1).max(200) }),
  search_products: z.object({ query: z.string().min(1).max(200) }),
  get_property_details: z.object({ query: z.string().min(1).max(200) }),
  check_property_availability: z.object({
    propertyName: z.string().min(1).max(160),
    bhk: z.string().max(40).optional(),
  }),
  schedule_site_visit: z.object({
    leadName: z.string().min(1).max(120),
    propertyName: z.string().min(1).max(160),
    scheduledDate: z.string().min(3).max(40),
    budgetRange: z.string().max(80).optional(),
    bhkPreference: z.string().max(40).optional(),
    location: z.string().max(120).optional(),
  }),
  create_order: z.object({
    retailerName: z.string().min(1).max(120),
    contactName: z.string().min(1).max(120),
    itemsSummary: z.string().min(2).max(400),
    quantity: z.number().int().positive().max(100000),
    totalAmount: z.number().nonnegative().max(100000000),
    discountPercent: z.number().min(0).max(50).optional(),
  }),
  check_order_status: z.object({ orderReference: z.string().min(1).max(80) }),
  check_delivery_status: z.object({ vendorOrPoRef: z.string().min(1).max(120) }),
  create_vendor_quote_request: z.object({
    vendorName: z.string().min(1).max(120),
    itemsSummary: z.string().min(2).max(400),
    quotedAmount: z.number().nonnegative().max(100000000),
    expectedDeliveryDate: z.string().max(40).optional(),
  }),
  create_approval_request: z.object({
    requestType: z.enum([
      'high_value_order',
      'discount_request',
      'price_increase',
      'special_commitment',
      'callback_escalation',
    ]),
    title: z.string().min(3).max(160),
    details: z.string().min(5).max(800),
    amount: z.number().nonnegative().optional(),
  }),
  schedule_callback: z.object({
    contactName: z.string().min(1).max(120),
    preferredTime: z.string().min(2).max(80),
    reason: z.string().min(3).max(300),
  }),
  send_authorized_brochure: z.object({
    contactName: z.string().min(1).max(120),
    propertyOrProduct: z.string().min(2).max(160),
    channel: z.enum(['whatsapp', 'email', 'sms']),
  }),
  send_authorized_payment_link: z.object({
    contactName: z.string().min(1).max(120),
    amount: z.number().positive().max(10000000),
    invoiceRef: z.string().min(2).max(80),
  }),
  create_customer_feedback: z.object({
    contactName: z.string().min(1).max(120),
    rating: z.number().int().min(1).max(5),
    summary: z.string().min(3).max(500),
    isComplaint: z.boolean().optional(),
  }),
  create_followup_task: z.object({
    contactName: z.string().min(1).max(120),
    reason: z.string().min(3).max(400),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    dueDate: z.string().max(40).optional(),
  }),
  transfer_to_human: z.object({
    reason: z.string().min(3).max(300),
    urgency: z.enum(['normal', 'high']).default('normal'),
  }),
};

export interface PolicyToolExecutionOutput {
  status: 'executed' | 'requires_approval' | 'blocked' | 'error';
  message: string;
  data: Record<string, unknown>;
  sideEffect?: {
    collection:
      | 'orders'
      | 'site_visits'
      | 'approvals'
      | 'followup_tasks'
      | 'purchase_orders'
      | 'audit_logs';
    record: Record<string, unknown>;
  };
}

/**
 * Server-side Tool Policy Gateway:
 * Validates tool permissions, Zod schema, business approval thresholds, and RAG grounding.
 */
export function executeValidatedTool(params: {
  toolName: string;
  args: Record<string, unknown>;
  agent: AgentPayload;
  knowledgeDocs: KnowledgeDocPayload[];
  mode: 'real' | 'demo';
  callId?: string;
}): PolicyToolExecutionOutput {
  const { toolName, args, agent, knowledgeDocs, mode, callId } = params;

  if (!ALL_TOOL_NAMES.includes(toolName as DialwiseToolName)) {
    return {
      status: 'blocked',
      message: `Unknown tool "${toolName}" rejected by policy gateway.`,
      data: { allowed: false, retryable: false },
    };
  }

  const typedTool = toolName as DialwiseToolName;

  // 1. Permission checks against agent configuration
  if (agent.restrictedTools?.includes(typedTool)) {
    return {
      status: 'blocked',
      message: `Tool "${typedTool}" is explicitly restricted for agent ${agent.name}.`,
      data: { allowed: false, retryable: false },
    };
  }

  if (!agent.allowedTools.includes(typedTool) && typedTool !== 'create_followup_task' && typedTool !== 'transfer_to_human') {
    return {
      status: 'blocked',
      message: `Tool "${typedTool}" is not enabled on agent ${agent.name}.`,
      data: { allowed: false, retryable: false },
    };
  }

  // 2. Strict Zod schema validation
  const schema = toolSchemas[typedTool];
  const parsed = schema.safeParse(args);
  if (!parsed.success) {
    return {
      status: 'error',
      message: `Invalid arguments for "${typedTool}": ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
      data: { valid: false, retryable: true },
    };
  }

  const validArgs = parsed.data as Record<string, unknown>;
  const explicitlyNeedsApproval = agent.approvalRequiredTools?.includes(typedTool) ?? false;

  // 3. Domain business logic & policy enforcement
  switch (typedTool) {
    case 'get_product_details':
    case 'search_products':
    case 'get_property_details':
    case 'check_property_availability': {
      const q = String(
        validArgs.productQuery || validArgs.query || validArgs.propertyName || ''
      );
      const chunks = retrieveRelevantChunks(q, knowledgeDocs, 3);
      if (chunks.length === 0) {
        return {
          status: 'executed',
          message: 'No matching verified record found in company knowledge base.',
          data: {
            found: false,
            guidance: agent.unknownAnswerFallback,
            matches: [],
          },
        };
      }
      return {
        status: 'executed',
        message: `Found ${chunks.length} verified knowledge excerpt(s).`,
        data: {
          found: true,
          matches: chunks.map((c) => ({
            source: c.docTitle,
            excerpt: c.text,
            score: c.score,
          })),
        },
      };
    }

    case 'schedule_site_visit': {
      return {
        status: 'executed',
        message: `Site visit scheduled for ${validArgs.leadName} at ${validArgs.propertyName} on ${validArgs.scheduledDate}.`,
        data: { scheduled: true, ...validArgs },
        sideEffect: {
          collection: 'site_visits',
          record: {
            callId: callId || '',
            leadName: String(validArgs.leadName),
            propertyName: String(validArgs.propertyName),
            location: String(validArgs.location || 'TBD'),
            budgetRange: String(validArgs.budgetRange || 'Not specified'),
            bhkPreference: String(validArgs.bhkPreference || 'Not specified'),
            scheduledDate: String(validArgs.scheduledDate),
            status: 'scheduled',
            mode,
          },
        },
      };
    }

    case 'create_order': {
      const totalAmount = Number(validArgs.totalAmount);
      const discount = Number(validArgs.discountPercent || 0);
      const needsApproval =
        explicitlyNeedsApproval ||
        totalAmount > HIGH_VALUE_ORDER_APPROVAL_THRESHOLD_INR ||
        discount > 10;

      if (needsApproval) {
        return {
          status: 'requires_approval',
          message: `Order for ₹${totalAmount.toLocaleString('en-IN')} requires manager approval before confirmation (threshold ₹${HIGH_VALUE_ORDER_APPROVAL_THRESHOLD_INR.toLocaleString('en-IN')} or >10% discount).`,
          data: {
            requiresApproval: true,
            orderStatus: 'pending_approval',
            totalAmount,
          },
          sideEffect: {
            collection: 'approvals',
            record: {
              callId: callId || '',
              requestType: discount > 10 ? 'discount_request' : 'high_value_order',
              title: `Order approval: ${validArgs.retailerName} (₹${totalAmount.toLocaleString('en-IN')})`,
              details: `${validArgs.itemsSummary} · Qty: ${validArgs.quantity}${discount > 0 ? ` · Discount: ${discount}%` : ''}`,
              requestedByAgent: agent.name,
              amount: totalAmount,
              status: 'pending',
            },
          },
        };
      }

      return {
        status: 'executed',
        message: `Order confirmed for ${validArgs.retailerName} (₹${totalAmount.toLocaleString('en-IN')}).`,
        data: { confirmed: true, orderStatus: 'confirmed', totalAmount },
        sideEffect: {
          collection: 'orders',
          record: {
            callId: callId || '',
            contactName: String(validArgs.contactName),
            retailerName: String(validArgs.retailerName),
            itemsSummary: String(validArgs.itemsSummary),
            quantity: Number(validArgs.quantity),
            totalAmount,
            currency: 'INR',
            status: 'confirmed',
            mode,
          },
        },
      };
    }

    case 'create_vendor_quote_request': {
      const amount = Number(validArgs.quotedAmount);
      return {
        status: 'requires_approval',
        message: `Vendor quotation from ${validArgs.vendorName} (₹${amount.toLocaleString('en-IN')}) logged for procurement approval.`,
        data: { logged: true, requiresApproval: true },
        sideEffect: {
          collection: 'approvals',
          record: {
            callId: callId || '',
            requestType: 'price_increase',
            title: `Vendor Quote: ${validArgs.vendorName} (₹${amount.toLocaleString('en-IN')})`,
            details: `${validArgs.itemsSummary} · Expected delivery: ${validArgs.expectedDeliveryDate || 'TBD'}`,
            requestedByAgent: agent.name,
            amount,
            status: 'pending',
          },
        },
      };
    }

    case 'create_approval_request': {
      return {
        status: 'requires_approval',
        message: `Approval request "${validArgs.title}" queued for supervisor review.`,
        data: { queued: true, status: 'pending' },
        sideEffect: {
          collection: 'approvals',
          record: {
            callId: callId || '',
            requestType: String(validArgs.requestType),
            title: String(validArgs.title),
            details: String(validArgs.details),
            requestedByAgent: agent.name,
            amount: typeof validArgs.amount === 'number' ? validArgs.amount : 0,
            status: 'pending',
          },
        },
      };
    }

    case 'schedule_callback':
    case 'create_followup_task': {
      return {
        status: 'executed',
        message: `Follow-up task created for ${validArgs.contactName}.`,
        data: { created: true, ...validArgs },
        sideEffect: {
          collection: 'followup_tasks',
          record: {
            callId: callId || '',
            contactName: String(validArgs.contactName),
            reason: String(validArgs.reason),
            dueDate: String(validArgs.preferredTime || validArgs.dueDate || 'Within 24 hours'),
            priority: String(validArgs.priority || 'medium'),
            status: 'open',
          },
        },
      };
    }

    case 'send_authorized_payment_link': {
      // Never send irreversible payment requests autonomously without human approval
      return {
        status: 'requires_approval',
        message: `Payment link for invoice ${validArgs.invoiceRef} (₹${Number(validArgs.amount).toLocaleString('en-IN')}) queued for human approval before dispatch.`,
        data: { requiresApproval: true, sent: false },
        sideEffect: {
          collection: 'approvals',
          record: {
            callId: callId || '',
            requestType: 'special_commitment',
            title: `Send Payment Link: ${validArgs.contactName} (${validArgs.invoiceRef})`,
            details: `Authorized payment link dispatch requested during voice call for ₹${Number(validArgs.amount).toLocaleString('en-IN')}.`,
            requestedByAgent: agent.name,
            amount: Number(validArgs.amount),
            status: 'pending',
          },
        },
      };
    }

    case 'send_authorized_brochure': {
      return {
        status: 'executed',
        message: `Authorized brochure for ${validArgs.propertyOrProduct} queued via ${validArgs.channel} for ${validArgs.contactName}.`,
        data: { queued: true, ...validArgs },
        sideEffect: {
          collection: 'followup_tasks',
          record: {
            callId: callId || '',
            contactName: String(validArgs.contactName),
            reason: `Deliver authorized brochure (${validArgs.propertyOrProduct}) via ${validArgs.channel}`,
            dueDate: 'Immediate',
            priority: 'medium',
            status: 'open',
          },
        },
      };
    }

    case 'create_customer_feedback': {
      const isComplaint = Boolean(validArgs.isComplaint) || Number(validArgs.rating) <= 2;
      return {
        status: 'executed',
        message: isComplaint
          ? `Customer complaint recorded and escalated as high-priority support task.`
          : `Customer feedback (${validArgs.rating}/5) recorded.`,
        data: { recorded: true, escalated: isComplaint, ...validArgs },
        sideEffect: {
          collection: 'followup_tasks',
          record: {
            callId: callId || '',
            contactName: String(validArgs.contactName),
            reason: `Customer ${isComplaint ? 'Complaint' : 'Feedback'} (${validArgs.rating}/5): ${validArgs.summary}`,
            dueDate: isComplaint ? 'Today' : 'This week',
            priority: isComplaint ? 'urgent' : 'low',
            status: 'open',
          },
        },
      };
    }

    case 'transfer_to_human': {
      return {
        status: 'executed',
        message: `Escalation requested to human operator: ${validArgs.reason}`,
        data: { transferRequested: true, ...validArgs },
        sideEffect: {
          collection: 'followup_tasks',
          record: {
            callId: callId || '',
            contactName: 'Active Caller',
            reason: `Human transfer requested (${validArgs.urgency}): ${validArgs.reason}`,
            dueDate: 'Immediate',
            priority: 'urgent',
            status: 'open',
          },
        },
      };
    }

    case 'check_order_status':
    case 'check_delivery_status': {
      const ref = String(validArgs.orderReference || validArgs.vendorOrPoRef);
      const chunks = retrieveRelevantChunks(ref, knowledgeDocs, 2);
      return {
        status: 'executed',
        message:
          chunks.length > 0
            ? `Retrieved status details for ${ref}.`
            : `Reference ${ref} not found in live knowledge; logged for human confirmation.`,
        data: {
          reference: ref,
          found: chunks.length > 0,
          matches: chunks.map((c) => ({ source: c.docTitle, excerpt: c.text })),
        },
      };
    }
  }
}

/** Build Gemini Live FunctionDeclarations strictly for the agent's enabled tools. */
export function buildLiveToolDeclarations(agent: AgentPayload): FunctionDeclaration[] {
  const enabled = new Set([
    ...agent.allowedTools,
    'create_followup_task',
    'transfer_to_human',
  ]);
  for (const r of agent.restrictedTools || []) {
    enabled.delete(r);
  }

  const allDecls: Record<DialwiseToolName, FunctionDeclaration> = {
    get_product_details: {
      name: 'get_product_details',
      description: 'Look up verified product specifications and pricing from approved company knowledge.',
      parameters: {
        type: Type.OBJECT,
        properties: { productQuery: { type: Type.STRING, description: 'Product name or SKU query' } },
        required: ['productQuery'],
      },
    },
    search_products: {
      name: 'search_products',
      description: 'Search the approved company catalog for matching products.',
      parameters: {
        type: Type.OBJECT,
        properties: { query: { type: Type.STRING, description: 'Search keywords' } },
        required: ['query'],
      },
    },
    get_property_details: {
      name: 'get_property_details',
      description: 'Retrieve verified property pricing, BHK layouts, location, and possession dates.',
      parameters: {
        type: Type.OBJECT,
        properties: { query: { type: Type.STRING, description: 'Property name, location, or budget query' } },
        required: ['query'],
      },
    },
    check_property_availability: {
      name: 'check_property_availability',
      description: 'Check approved availability for a property and BHK configuration.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          propertyName: { type: Type.STRING },
          bhk: { type: Type.STRING },
        },
        required: ['propertyName'],
      },
    },
    schedule_site_visit: {
      name: 'schedule_site_visit',
      description: 'Schedule a verified property site visit for a qualified lead.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          leadName: { type: Type.STRING },
          propertyName: { type: Type.STRING },
          scheduledDate: { type: Type.STRING, description: 'Date and time e.g. 2026-12-20 11:00' },
          budgetRange: { type: Type.STRING },
          bhkPreference: { type: Type.STRING },
          location: { type: Type.STRING },
        },
        required: ['leadName', 'propertyName', 'scheduledDate'],
      },
    },
    create_order: {
      name: 'create_order',
      description: 'Create a validated retail order. Orders above INR 50,000 or >10% discount route for approval.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          retailerName: { type: Type.STRING },
          contactName: { type: Type.STRING },
          itemsSummary: { type: Type.STRING },
          quantity: { type: Type.INTEGER },
          totalAmount: { type: Type.NUMBER },
          discountPercent: { type: Type.NUMBER },
        },
        required: ['retailerName', 'contactName', 'itemsSummary', 'quantity', 'totalAmount'],
      },
    },
    check_order_status: {
      name: 'check_order_status',
      description: 'Check the status of an existing retailer order.',
      parameters: {
        type: Type.OBJECT,
        properties: { orderReference: { type: Type.STRING } },
        required: ['orderReference'],
      },
    },
    check_delivery_status: {
      name: 'check_delivery_status',
      description: 'Check vendor shipment or purchase order delivery status.',
      parameters: {
        type: Type.OBJECT,
        properties: { vendorOrPoRef: { type: Type.STRING } },
        required: ['vendorOrPoRef'],
      },
    },
    create_vendor_quote_request: {
      name: 'create_vendor_quote_request',
      description: 'Record a supplier quotation or price update for procurement approval.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          vendorName: { type: Type.STRING },
          itemsSummary: { type: Type.STRING },
          quotedAmount: { type: Type.NUMBER },
          expectedDeliveryDate: { type: Type.STRING },
        },
        required: ['vendorName', 'itemsSummary', 'quotedAmount'],
      },
    },
    create_approval_request: {
      name: 'create_approval_request',
      description: 'Request human manager approval for discounts, price changes, or special commitments.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          requestType: {
            type: Type.STRING,
            enum: ['high_value_order', 'discount_request', 'price_increase', 'special_commitment', 'callback_escalation'],
          },
          title: { type: Type.STRING },
          details: { type: Type.STRING },
          amount: { type: Type.NUMBER },
        },
        required: ['requestType', 'title', 'details'],
      },
    },
    schedule_callback: {
      name: 'schedule_callback',
      description: 'Schedule a human or AI callback at a time requested by the caller.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          contactName: { type: Type.STRING },
          preferredTime: { type: Type.STRING },
          reason: { type: Type.STRING },
        },
        required: ['contactName', 'preferredTime', 'reason'],
      },
    },
    send_authorized_brochure: {
      name: 'send_authorized_brochure',
      description: 'Queue an approved brochure for delivery over WhatsApp, email, or SMS.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          contactName: { type: Type.STRING },
          propertyOrProduct: { type: Type.STRING },
          channel: { type: Type.STRING, enum: ['whatsapp', 'email', 'sms'] },
        },
        required: ['contactName', 'propertyOrProduct', 'channel'],
      },
    },
    send_authorized_payment_link: {
      name: 'send_authorized_payment_link',
      description: 'Queue an authorized payment link for human approval prior to sending.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          contactName: { type: Type.STRING },
          amount: { type: Type.NUMBER },
          invoiceRef: { type: Type.STRING },
        },
        required: ['contactName', 'amount', 'invoiceRef'],
      },
    },
    create_customer_feedback: {
      name: 'create_customer_feedback',
      description: 'Record customer satisfaction rating and feedback or escalate a complaint.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          contactName: { type: Type.STRING },
          rating: { type: Type.INTEGER },
          summary: { type: Type.STRING },
          isComplaint: { type: Type.BOOLEAN },
        },
        required: ['contactName', 'rating', 'summary'],
      },
    },
    create_followup_task: {
      name: 'create_followup_task',
      description: 'Create a human follow-up task when information is unavailable or requires team confirmation.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          contactName: { type: Type.STRING },
          reason: { type: Type.STRING },
          priority: { type: Type.STRING, enum: ['low', 'medium', 'high', 'urgent'] },
          dueDate: { type: Type.STRING },
        },
        required: ['contactName', 'reason'],
      },
    },
    transfer_to_human: {
      name: 'transfer_to_human',
      description: 'Escalate and transfer the call to a human specialist when requested or required.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          reason: { type: Type.STRING },
          urgency: { type: Type.STRING, enum: ['normal', 'high'] },
        },
        required: ['reason'],
      },
    },
  };

  return Array.from(enabled)
    .filter((name): name is DialwiseToolName => name in allDecls)
    .map((name) => allDecls[name]);
}
