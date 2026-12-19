import { getAiClient, hasGeminiApiKey } from './geminiClient.ts';
import type { AgentPayload } from './types.ts';

export interface CampaignAssistantRequest {
  prompt: string;
  businessCategory?: string;
  orgName?: string;
  availableAgents: Pick<AgentPayload, 'id' | 'name' | 'segment' | 'objective' | 'language'>[];
  availableSegments: string[];
  knowledgeTitles: string[];
}

export interface CampaignAssistantPlan {
  campaignName: string;
  businessCategory: string;
  campaignType: string;
  objective: string;
  suggestedAgentId: string;
  suggestedAgentName: string;
  conversationScript: string;
  audienceFilter: {
    segment: string;
    language: string;
    keywordMatch: string;
    consentOnly: boolean;
    rationale: string;
  };
  recommendedSchedule: {
    callingHoursStart: string;
    callingHoursEnd: string;
    maxRetries: number;
    dailyCallLimit: number;
    cadenceNote: string;
  };
  authorizedTools: string[];
  complianceHighlights: string[];
  estimatedMinutesPerCall: number;
  requiresApproval: true;
  generatedBy: 'gemini' | 'fallback';
}

const PLAN_SCHEMA = {
  type: 'object',
  properties: {
    campaignName: { type: 'string' },
    businessCategory: { type: 'string' },
    campaignType: { type: 'string' },
    objective: { type: 'string' },
    suggestedAgentId: { type: 'string' },
    suggestedAgentName: { type: 'string' },
    conversationScript: { type: 'string' },
    audienceFilter: {
      type: 'object',
      properties: {
        segment: { type: 'string' },
        language: { type: 'string' },
        keywordMatch: { type: 'string' },
        consentOnly: { type: 'boolean' },
        rationale: { type: 'string' },
      },
      required: ['segment', 'language', 'keywordMatch', 'consentOnly', 'rationale'],
    },
    recommendedSchedule: {
      type: 'object',
      properties: {
        callingHoursStart: { type: 'string' },
        callingHoursEnd: { type: 'string' },
        maxRetries: { type: 'number' },
        dailyCallLimit: { type: 'number' },
        cadenceNote: { type: 'string' },
      },
      required: ['callingHoursStart', 'callingHoursEnd', 'maxRetries', 'dailyCallLimit', 'cadenceNote'],
    },
    authorizedTools: {
      type: 'array',
      items: { type: 'string' },
    },
    complianceHighlights: {
      type: 'array',
      items: { type: 'string' },
    },
    estimatedMinutesPerCall: { type: 'number' },
  },
  required: [
    'campaignName',
    'businessCategory',
    'campaignType',
    'objective',
    'suggestedAgentId',
    'suggestedAgentName',
    'conversationScript',
    'audienceFilter',
    'recommendedSchedule',
    'authorizedTools',
    'complianceHighlights',
    'estimatedMinutesPerCall',
  ],
};

export async function generateAiCampaignPlan(
  req: CampaignAssistantRequest
): Promise<CampaignAssistantPlan> {
  if (!hasGeminiApiKey()) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const ai = getAiClient();
  const agentCatalog = req.availableAgents
    .map((a) => `- id="${a.id}" | name="${a.name}" | segment="${a.segment}" | lang="${a.language}" | objective="${a.objective}"`)
    .join('\n');

  const input = [
    `Organization: ${req.orgName || 'Universal Business Workspace'}`,
    `Business Category Hint: ${req.businessCategory || 'Infer from user instruction'}`,
    `Available Segments in CRM: ${req.availableSegments.join(', ') || 'Registered Customers'}`,
    `Uploaded Knowledge Docs: ${req.knowledgeTitles.join(', ') || 'None uploaded yet'}`,
    `Available AI Agents:\n${agentCatalog || '(No agents yet — suggest a descriptive agent name and leave suggestedAgentId empty)'}`,
    `\nUser Campaign Instruction:\n"""${req.prompt.trim()}"""`,
  ].join('\n');

  const systemInstruction = [
    'You are the Dialwise AI Campaign Architect for a universal multi-industry AI voice calling platform.',
    'Convert the user natural-language instruction into a complete, compliant, ready-to-review voice campaign configuration.',
    'Choose the best matching existing agent id from Available AI Agents when possible; if none matches, pick the first available agent id or empty string and propose a clear suggestedAgentName.',
    'Use callingHoursStart and callingHoursEnd in HH:MM 24-hour format (e.g., 09:30 and 20:00) inside legal daytime calling windows.',
    'Write a concise, natural, AI-disclosed opening + value-pitch + CTA conversationScript that never impersonates a human and honors opt-outs.',
    'Set audienceFilter.consentOnly to true always. Pick a segment from Available Segments in CRM or "All".',
    'Pick authorizedTools only from: schedule_callback, create_followup_task, send_authorized_brochure, send_authorized_payment_link, create_customer_feedback, create_approval_request, transfer_to_human, create_order, schedule_site_visit.',
    'Provide 3 to 5 clear complianceHighlights (consent check, DNC suppression, daytime calling hours, AI disclosure, human approval before launch).',
    'Return strictly valid JSON matching the schema.',
  ].join(' ');

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: PLAN_SCHEMA,
    },
    store: false,
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('AI Campaign Assistant returned an empty response.');
  }

  const parsed = JSON.parse(rawText) as Omit<CampaignAssistantPlan, 'requiresApproval' | 'generatedBy'>;
  const matchedAgent =
    req.availableAgents.find((a) => a.id === parsed.suggestedAgentId) || req.availableAgents[0];

  return {
    ...parsed,
    suggestedAgentId: matchedAgent?.id || parsed.suggestedAgentId || '',
    suggestedAgentName: matchedAgent?.name || parsed.suggestedAgentName || 'Custom Voice Agent',
    audienceFilter: {
      ...parsed.audienceFilter,
      consentOnly: true,
    },
    recommendedSchedule: {
      callingHoursStart: /^[0-2]\d:[0-5]\d$/.test(parsed.recommendedSchedule?.callingHoursStart || '')
        ? parsed.recommendedSchedule.callingHoursStart
        : '09:30',
      callingHoursEnd: /^[0-2]\d:[0-5]\d$/.test(parsed.recommendedSchedule?.callingHoursEnd || '')
        ? parsed.recommendedSchedule.callingHoursEnd
        : '20:00',
      maxRetries: Math.min(5, Math.max(0, Number(parsed.recommendedSchedule?.maxRetries ?? 2))),
      dailyCallLimit: Math.min(5000, Math.max(1, Number(parsed.recommendedSchedule?.dailyCallLimit ?? 100))),
      cadenceNote: parsed.recommendedSchedule?.cadenceNote || 'Compliant daytime calling schedule',
    },
    estimatedMinutesPerCall: Math.max(0.5, Math.min(15, Number(parsed.estimatedMinutesPerCall || 2.5))),
    requiresApproval: true,
    generatedBy: 'gemini',
  };
}
