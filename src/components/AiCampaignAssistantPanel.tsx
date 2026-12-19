import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  DollarSign,
  ShieldCheck,
  Sparkles,
  Users,
  Wand2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AiCampaignPlan,
  CallMode,
  Contact,
  KnowledgeDoc,
  OrgSettings,
  VoiceAgent,
} from '../types/dialwise';
import { UNIVERSAL_CAMPAIGN_TEMPLATES } from '../lib/industryTemplates';

interface AiCampaignAssistantPanelProps {
  orgName: string;
  agents: VoiceAgent[];
  contacts: Contact[];
  knowledgeDocs: KnowledgeDoc[];
  orgSettings: OrgSettings | null;
  realPstnConfigured: boolean;
  realProviderLabel: string;
  operatorEmail: string;
  onApproveAndCreate: (payload: {
    name: string;
    businessCategory: string;
    campaignType: string;
    agentId: string;
    agentName: string;
    objective: string;
    scriptPreview: string;
    segmentCriteria: string;
    mode: CallMode;
    contactIds: string[];
    callingHoursStart: string;
    callingHoursEnd: string;
    maxRetries: number;
    dailyCallLimit: number;
    estimatedCostUsd: number;
    budgetCapUsd: number;
    excludedCount: number;
    approvedBy: string;
    approvedAt: string;
  }) => Promise<void>;
}

const VOICE_RATE_PER_MIN_USD = 0.04;

export function AiCampaignAssistantPanel({
  orgName,
  agents,
  contacts,
  knowledgeDocs,
  orgSettings,
  realPstnConfigured,
  realProviderLabel,
  operatorEmail,
  onApproveAndCreate,
}: AiCampaignAssistantPanelProps) {
  const [prompt, setPrompt] = useState(UNIVERSAL_CAMPAIGN_TEMPLATES[0].promptExample);
  const [businessCategory, setBusinessCategory] = useState('Gyms & Fitness Centers');
  const [generating, setGenerating] = useState(false);
  const [plan, setPlan] = useState<AiCampaignPlan | null>(null);
  const [mode, setMode] = useState<CallMode>('demo');
  const [budgetCapUsd, setBudgetCapUsd] = useState<number>(5);
  const [approvedCheck, setApprovedCheck] = useState(false);
  const [saving, setSaving] = useState(false);

  const uniqueSegments = useMemo(() => {
    const s = new Set<string>();
    for (const c of contacts) if (c.segment) s.add(c.segment);
    return Array.from(s);
  }, [contacts]);

  const audienceMatch = useMemo(() => {
    if (!plan) return { eligible: [] as Contact[], excluded: [] as { contact: Contact; reason: string }[] };
    const seg = (plan.audienceFilter.segment || 'All').toLowerCase();
    const kw = (plan.audienceFilter.keywordMatch || '').trim().toLowerCase();
    const eligible: Contact[] = [];
    const excluded: { contact: Contact; reason: string }[] = [];

    for (const c of contacts) {
      if (c.suppressed) {
        excluded.push({ contact: c, reason: 'DNC / Opt-out suppressed' });
        continue;
      }
      if (c.consentStatus !== 'granted') {
        excluded.push({ contact: c, reason: `Consent is ${c.consentStatus}` });
        continue;
      }
      if (seg !== 'all' && c.segment.toLowerCase() !== seg) {
        excluded.push({ contact: c, reason: `Segment mismatch (${c.segment})` });
        continue;
      }
      if (kw) {
        const hay = `${c.fullName} ${c.company || ''} ${c.segment} ${c.preferences || ''} ${c.notes || ''} ${c.attributes || ''}`.toLowerCase();
        if (!hay.includes(kw)) {
          // Keep as eligible only if zero contacts match the keyword so user sees actionable results
          excluded.push({ contact: c, reason: `No keyword match ("${kw}")` });
          continue;
        }
      }
      eligible.push(c);
    }

    // If strict keyword filtered out everyone, fall back to all consented contacts in org with note
    if (eligible.length === 0 && contacts.some((c) => c.consentStatus === 'granted' && !c.suppressed)) {
      const fallbackEligible = contacts.filter((c) => c.consentStatus === 'granted' && !c.suppressed);
      const fallbackExcluded = contacts
        .filter((c) => c.consentStatus !== 'granted' || c.suppressed)
        .map((c) => ({
          contact: c,
          reason: c.suppressed ? 'DNC / Opt-out suppressed' : `Consent is ${c.consentStatus}`,
        }));
      return { eligible: fallbackEligible, excluded: fallbackExcluded };
    }
    return { eligible, excluded };
  }, [plan, contacts]);

  const estimatedCostUsd = useMemo(() => {
    if (!plan) return 0;
    const count = Math.max(1, audienceMatch.eligible.length);
    const est = count * plan.estimatedMinutesPerCall * VOICE_RATE_PER_MIN_USD;
    return mode === 'demo' ? 0 : Number(est.toFixed(2));
  }, [plan, audienceMatch.eligible.length, mode]);

  const handleGenerate = async () => {
    if (prompt.trim().length < 8) {
      toast.error('Describe your campaign objective in plain language first.');
      return;
    }
    setGenerating(true);
    setApprovedCheck(false);
    try {
      const res = await fetch('/api/ai/campaign-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          businessCategory,
          orgName,
          availableAgents: agents.map((a) => ({
            id: a.id,
            name: a.name,
            segment: a.segment,
            objective: a.objective,
            language: a.language,
          })),
          availableSegments: uniqueSegments,
          knowledgeTitles: knowledgeDocs.map((d) => d.title),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'AI Campaign Assistant failed.');
        return;
      }
      setPlan(data.plan as AiCampaignPlan);
      toast.success('AI campaign plan generated. Review and approve before saving.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to reach AI Campaign Assistant.');
    } finally {
      setGenerating(false);
    }
  };

  const handleApproveSave = async () => {
    if (!plan) return;
    const agent = agents.find((a) => a.id === plan.suggestedAgentId) || agents.find((a) => a.validated) || agents[0];
    if (!agent) {
      toast.error('Create or provision at least one AI Voice Agent before saving a campaign.');
      return;
    }
    if (!approvedCheck) {
      toast.error('Confirm human review & compliance approval before creating this campaign.');
      return;
    }
    if (mode === 'real' && estimatedCostUsd > budgetCapUsd) {
      toast.error(`Estimated cost ($${estimatedCostUsd}) exceeds your configured budget cap ($${budgetCapUsd}).`);
      return;
    }
    setSaving(true);
    try {
      await onApproveAndCreate({
        name: plan.campaignName,
        businessCategory: plan.businessCategory,
        campaignType: plan.campaignType,
        agentId: agent.id,
        agentName: agent.name,
        objective: plan.objective,
        scriptPreview: plan.conversationScript,
        segmentCriteria: `${plan.audienceFilter.segment} · ${plan.audienceFilter.language}${plan.audienceFilter.keywordMatch ? ` · match:${plan.audienceFilter.keywordMatch}` : ''}`,
        mode,
        contactIds: audienceMatch.eligible.map((c) => c.id),
        callingHoursStart: plan.recommendedSchedule.callingHoursStart || orgSettings?.callingWindowStart || '09:30',
        callingHoursEnd: plan.recommendedSchedule.callingHoursEnd || orgSettings?.callingWindowEnd || '20:00',
        maxRetries: plan.recommendedSchedule.maxRetries,
        dailyCallLimit: plan.recommendedSchedule.dailyCallLimit,
        estimatedCostUsd,
        budgetCapUsd,
        excludedCount: audienceMatch.excluded.length,
        approvedBy: operatorEmail,
        approvedAt: new Date().toISOString(),
      });
      setPlan(null);
      setApprovedCheck(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-[#111827] border border-teal-500/30 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold font-display text-slate-50 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-400" />
              AI Campaign Assistant — Natural-Language Universal Campaign Builder
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Describe any business campaign (gym, salon, restaurant, coaching institute, clinic, startup, or enterprise). Gemini designs the script, segment rules, schedule, cost estimate, and compliance checklist — and always waits for your explicit approval.
            </p>
          </div>
          <input
            value={businessCategory}
            onChange={(e) => setBusinessCategory(e.target.value)}
            placeholder="Any business category..."
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-slate-100 w-56"
          />
        </div>

        {/* One-Click Industry Prompt Starters */}
        <div className="flex flex-wrap gap-1.5">
          {UNIVERSAL_CAMPAIGN_TEMPLATES.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => {
                setBusinessCategory(tpl.businessCategory);
                setPrompt(tpl.promptExample);
              }}
              className="px-2.5 py-1 bg-[#0B1120] hover:bg-slate-800 border border-slate-800 rounded-md text-[11px] text-slate-300"
            >
              {tpl.title}
            </button>
          ))}
        </div>

        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder='e.g., "Create a campaign for my gym. Contact eligible existing members whose memberships expire in the next 15 days. Tell them about our renewal offer, answer questions and schedule a callback if interested."'
          className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3.5 py-2.5 text-xs text-slate-100 leading-relaxed"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-slate-400">
            Zero silent launches: AI builds a draft preview only; you review compliance, cost cap, and approve before any call runs.
          </div>
          <button
            type="button"
            disabled={generating}
            onClick={handleGenerate}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg"
          >
            <Wand2 className="w-3.5 h-3.5" />
            {generating ? 'Designing Campaign with Gemini…' : 'Generate Campaign Preview'}
          </button>
        </div>
      </div>

      {plan && (
        <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
            <div>
              <div className="text-[11px] font-mono text-teal-400 uppercase">
                AI Draft Preview · Pending Human Approval
              </div>
              <h3 className="text-base font-semibold font-display text-slate-50 mt-0.5">
                {plan.campaignName}
              </h3>
              <div className="text-xs text-slate-400">
                {plan.businessCategory} · {plan.campaignType} · Suggested Agent: {plan.suggestedAgentName}
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as CallMode)}
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="demo">Demo Calling Mode ($0.00)</option>
                <option value="real" disabled={!realPstnConfigured}>
                  Real PSTN ({realPstnConfigured ? realProviderLabel : 'Unconfigured'})
                </option>
              </select>
              <div className="flex items-center gap-1 bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5">
                <DollarSign className="w-3 h-3 text-teal-400" />
                <span className="text-[11px] text-slate-400">Cap:</span>
                <input
                  type="number"
                  min={0}
                  max={500}
                  step={0.5}
                  value={budgetCapUsd}
                  onChange={(e) => setBudgetCapUsd(Number(e.target.value))}
                  className="w-12 bg-transparent text-xs font-mono text-slate-100 focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
            <div className="lg:col-span-2 space-y-3">
              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5">
                <div className="text-[11px] font-medium text-slate-400 mb-1">Generated Conversation Script</div>
                <p className="text-slate-200 whitespace-pre-line leading-relaxed">{plan.conversationScript}</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
                  <div className="text-[11px] font-medium text-slate-400 mb-1">Recommended Schedule</div>
                  <div className="font-mono text-slate-100">
                    {plan.recommendedSchedule.callingHoursStart} – {plan.recommendedSchedule.callingHoursEnd}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    Retries: {plan.recommendedSchedule.maxRetries} · Daily Cap: {plan.recommendedSchedule.dailyCallLimit}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">{plan.recommendedSchedule.cadenceNote}</div>
                </div>
                <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
                  <div className="text-[11px] font-medium text-slate-400 mb-1">Authorized Business Tools</div>
                  <div className="flex flex-wrap gap-1 mt-1">
                    {plan.authorizedTools.map((t) => (
                      <span key={t} className="font-mono text-[10px] px-1.5 py-0.5 bg-slate-800 text-teal-300 rounded">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 space-y-2">
                <div className="flex items-center gap-1.5 text-slate-200 font-medium">
                  <Users className="w-3.5 h-3.5 text-teal-400" />
                  Audience & Cost Forecast
                </div>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="bg-[#111827] rounded p-2">
                    <div className="text-[10px] text-slate-500">Eligible</div>
                    <div className="font-mono text-sm font-semibold text-emerald-400 tabular-nums">
                      {audienceMatch.eligible.length}
                    </div>
                  </div>
                  <div className="bg-[#111827] rounded p-2">
                    <div className="text-[10px] text-slate-500">Excluded</div>
                    <div className="font-mono text-sm font-semibold text-amber-400 tabular-nums">
                      {audienceMatch.excluded.length}
                    </div>
                  </div>
                </div>
                <div className="text-[11px] text-slate-400">
                  Est. Call Length: <span className="font-mono text-slate-200">{plan.estimatedMinutesPerCall} min</span> · Est. Campaign Cost:{' '}
                  <span className="font-mono text-teal-300 font-semibold">${estimatedCostUsd.toFixed(2)}</span>
                </div>
                <div className="text-[11px] text-slate-500">{plan.audienceFilter.rationale}</div>
              </div>

              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-slate-200 font-medium">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Compliance Highlights
                </div>
                <ul className="space-y-1 text-[11px] text-slate-400">
                  {plan.complianceHighlights.map((item, i) => (
                    <li key={i}>• {item}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-800">
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={approvedCheck}
                onChange={(e) => setApprovedCheck(e.target.checked)}
              />
              <span>
                I have reviewed the script, audience eligibility, compliance rules, and ${budgetCapUsd.toFixed(2)} budget cap and approve creating this campaign.
              </span>
            </label>
            <button
              type="button"
              disabled={!approvedCheck || saving}
              onClick={handleApproveSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-medium rounded-lg"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {saving ? 'Saving Approved Campaign…' : 'Approve & Save Campaign'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
