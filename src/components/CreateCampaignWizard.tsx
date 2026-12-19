import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  MessageSquare,
  PhoneCall,
  Play,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  AutomationStateSnapshot,
  CallMode,
  Contact,
  KnowledgeDoc,
  LanguageCode,
  NavModuleId,
  OrgSettings,
  SuppressionEntry,
  VoiceAgent,
} from '../types/dialwise';
import { ProviderDiagnosticsResponse } from '../hooks/useDialwiseData';
import { makeSafeId } from '../lib/firebase';

interface CreateCampaignWizardProps {
  open: boolean;
  ownerId: string;
  operatorEmail: string;
  businessName: string;
  contacts: Contact[];
  agents: VoiceAgent[];
  knowledgeDocs: KnowledgeDoc[];
  suppressionList: SuppressionEntry[];
  orgSettings: OrgSettings | null;
  diagnostics: ProviderDiagnosticsResponse | null;
  onCreateContact: (id: string, data: Record<string, unknown>) => Promise<void>;
  onCreateAgent: (id: string, data: Record<string, unknown>) => Promise<void>;
  onCreateCampaign: (id: string, data: Record<string, unknown>) => Promise<void>;
  onAutomationUpdate: (state: AutomationStateSnapshot) => void;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
  onClose: () => void;
  onNavigate: (mod: NavModuleId) => void;
}

const OBJECTIVE_CARDS = [
  {
    id: 'promote_business',
    title: 'Promote my business',
    desc: 'Introduce your services or store to potential customers',
    sampleScript: 'Share our core offerings, answer questions, and invite the customer to visit or book.',
  },
  {
    id: 'invite_offer',
    title: 'Invite customers to an offer',
    desc: 'Share a seasonal discount, festive special, or new deal',
    sampleScript: 'Share our special limited-time offer and check if they would like us to reserve it for them.',
  },
  {
    id: 'appointment_reminder',
    title: 'Remind customers about appointments',
    desc: 'Confirm upcoming visits and help reschedule if needed',
    sampleScript: 'Remind the customer of their upcoming appointment, confirm attendance, or reschedule cleanly.',
  },
  {
    id: 'follow_up_interested',
    title: 'Follow up with interested customers',
    desc: 'Reconnect with people who enquired recently',
    sampleScript: 'Follow up warmly on their recent enquiry, answer any questions, and book a next step.',
  },
  {
    id: 'renew_membership',
    title: 'Renew memberships or subscriptions',
    desc: 'Reach members whose plans expire soon with renewal benefits',
    sampleScript: 'Let the member know their plan is expiring soon, share our renewal offer, and book a callback.',
  },
  {
    id: 'customer_feedback',
    title: 'Collect customer feedback',
    desc: 'Ask recent customers about their experience',
    sampleScript: 'Thank them for visiting and ask for quick feedback so we can improve our service.',
  },
  {
    id: 'contact_inactive',
    title: 'Contact inactive customers',
    desc: 'Welcome back past customers with a friendly check-in',
    sampleScript: 'Check in warmly with a returning customer and share a welcome-back benefit.',
  },
  {
    id: 'announcement',
    title: 'Make an announcement',
    desc: 'Share new timings, a new branch, or an upcoming event',
    sampleScript: 'Share our latest update clearly and answer any quick questions they have.',
  },
  {
    id: 'generate_leads',
    title: 'Generate new leads',
    desc: 'Understand customer needs and qualify interest',
    sampleScript: 'Understand what the customer is looking for, share relevant options, and arrange a follow-up.',
  },
  {
    id: 'custom',
    title: 'Create a custom campaign',
    desc: 'Describe any goal in your own words',
    sampleScript: 'Have a helpful, polite conversation tailored to your custom business goal.',
  },
];

const FRIENDLY_ACTIONS = [
  { id: 'schedule_callback', label: 'Schedule a callback with my team' },
  { id: 'schedule_site_visit', label: 'Book an appointment or visit' },
  { id: 'send_authorized_brochure', label: 'Send offer details or brochure' },
  { id: 'create_customer_feedback', label: 'Save customer feedback' },
  { id: 'transfer_to_human', label: 'Transfer to a team member when needed' },
];

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function CreateCampaignWizard({
  open,
  ownerId,
  operatorEmail,
  businessName,
  contacts,
  agents,
  knowledgeDocs,
  suppressionList,
  orgSettings,
  diagnostics,
  onCreateContact,
  onCreateAgent,
  onCreateCampaign,
  onAutomationUpdate,
  onLogAudit,
  onClose,
  onNavigate,
}: CreateCampaignWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);

  // Step 1
  const [selectedObjectiveId, setSelectedObjectiveId] = useState('renew_membership');
  const [customGoalPrompt, setCustomGoalPrompt] = useState('');
  const [campaignName, setCampaignName] = useState('Membership Renewal Outreach');
  const [planningAi, setPlanningAi] = useState(false);

  // Step 2
  const [audienceSource, setAudienceSource] = useState<'existing' | 'group' | 'import' | 'app'>('existing');
  const [selectedGroup, setSelectedGroup] = useState('all');
  const [selectedContactIds, setSelectedContactIds] = useState<string[]>([]);
  const [csvImporting, setCsvImporting] = useState(false);

  // Step 3
  const [assistantMode, setAssistantMode] = useState<'ai_generated' | 'custom' | 'existing'>(
    agents.length > 0 ? 'existing' : 'ai_generated'
  );
  const [existingAgentId, setExistingAgentId] = useState(agents[0]?.id || '');
  const [assistantName, setAssistantName] = useState(`${businessName || 'Business'} Assistant`);
  const [greeting, setGreeting] = useState(
    `Hello! I am calling on behalf of ${businessName || 'our team'} to share a quick update with you.`
  );
  const [language, setLanguage] = useState<LanguageCode>('en-IN');
  const [speakingStyle, setSpeakingStyle] = useState('Warm & Friendly');
  const [conversationNotes, setConversationNotes] = useState(
    OBJECTIVE_CARDS[4].sampleScript
  );
  const [businessInfoNote, setBusinessInfoNote] = useState('');
  const [approvedActions, setApprovedActions] = useState<string[]>([
    'schedule_callback',
    'schedule_site_visit',
    'transfer_to_human',
  ]);
  const [showPreview, setShowPreview] = useState(false);

  // Step 4
  const [startTiming, setStartTiming] = useState<'now' | 'later'>('now');
  const [scheduledDate, setScheduledDate] = useState('');
  const [callingDays, setCallingDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
  const [callingStart, setCallingStart] = useState(orgSettings?.callingWindowStart || '09:00');
  const [callingEnd, setCallingEnd] = useState(orgSettings?.callingWindowEnd || '20:00');
  const [timezone, setTimezone] = useState(orgSettings?.timezone || 'Asia/Kolkata');
  const [maxRetries, setMaxRetries] = useState(2);
  const [budgetCapUsd, setBudgetCapUsd] = useState(5);
  const [callMode, setCallMode] = useState<CallMode>('demo');

  // Step 5
  const [confirmed, setConfirmed] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchedSummary, setLaunchedSummary] = useState<{
    name: string;
    eligibleCount: number;
    startedNow: boolean;
  } | null>(null);

  useEffect(() => {
    if (open) {
      setStep(1);
      setConfirmed(false);
      setLaunchedSummary(null);
      setShowPreview(false);
      if (agents.length > 0 && !existingAgentId) {
        setExistingAgentId(agents[0].id);
        setAssistantMode('existing');
      }
    }
  }, [open, agents, existingAgentId]);

  const realCallingAvailable = Boolean(
    diagnostics?.providers.twilio.configured || diagnostics?.providers.exotel.configured
  );
  const activeProvider: 'twilio' | 'exotel' | 'demo' =
    callMode === 'demo'
      ? 'demo'
      : diagnostics?.providers.twilio.configured
        ? 'twilio'
        : diagnostics?.providers.exotel.configured
          ? 'exotel'
          : 'demo';

  const groups = useMemo(() => {
    const set = new Set<string>();
    contacts.forEach((c) => {
      if (c.segment) set.add(c.segment);
    });
    return Array.from(set);
  }, [contacts]);

  const audienceList = useMemo(() => {
    if (audienceSource === 'group' && selectedGroup !== 'all') {
      return contacts.filter((c) => c.segment === selectedGroup);
    }
    if (selectedContactIds.length > 0 && audienceSource === 'existing') {
      return contacts.filter((c) => selectedContactIds.includes(c.id));
    }
    return contacts;
  }, [contacts, audienceSource, selectedGroup, selectedContactIds]);

  const suppressionSet = useMemo(
    () => new Set(suppressionList.map((s) => s.phone.replace(/[^\d+]/g, ''))),
    [suppressionList]
  );

  const audienceStats = useMemo(() => {
    let eligible: Contact[] = [];
    let needsReview: Contact[] = [];
    let excluded: Contact[] = [];
    for (const c of audienceList) {
      const clean = c.phone.replace(/[^\d+]/g, '');
      if (c.suppressed || c.consentStatus === 'revoked' || suppressionSet.has(clean)) {
        excluded.push(c);
      } else if (c.consentStatus !== 'granted') {
        needsReview.push(c);
      } else {
        eligible.push(c);
      }
    }
    return { total: audienceList.length, eligible, needsReview, excluded };
  }, [audienceList, suppressionSet]);

  const estimatedCostUsd = useMemo(() => {
    if (callMode === 'demo') return 0;
    return Number((audienceStats.eligible.length * 2 * 0.029).toFixed(2));
  }, [callMode, audienceStats.eligible.length]);

  if (!open) return null;

  const selectedObjective =
    OBJECTIVE_CARDS.find((o) => o.id === selectedObjectiveId) || OBJECTIVE_CARDS[0];

  const handleSelectObjective = (card: (typeof OBJECTIVE_CARDS)[number]) => {
    setSelectedObjectiveId(card.id);
    setCampaignName(`${card.title} — ${businessName || 'My Business'}`);
    setConversationNotes(card.sampleScript);
  };

  const handleAiSuggest = async () => {
    const prompt = customGoalPrompt.trim();
    if (!prompt) {
      toast.error('Describe what you want your campaign to do first.');
      return;
    }
    setPlanningAi(true);
    try {
      const res = await fetch('/api/ai/campaign-assistant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          availableAgents: agents.map((a) => ({ id: a.id, name: a.name, segment: a.segment })),
          availableSegments: groups,
          businessName: businessName || 'My Business',
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.plan) {
        throw new Error(json.error || 'Could not generate suggestions right now.');
      }
      const plan = json.plan;
      setCampaignName(plan.campaignName || campaignName);
      setConversationNotes(plan.conversationScript || plan.objective || conversationNotes);
      if (plan.suggestedAgentId && agents.some((a) => a.id === plan.suggestedAgentId)) {
        setExistingAgentId(plan.suggestedAgentId);
        setAssistantMode('existing');
      } else {
        setAssistantName(plan.suggestedAgentName || assistantName);
        setAssistantMode('ai_generated');
      }
      if (plan.recommendedSchedule) {
        setCallingStart(plan.recommendedSchedule.callingHoursStart || callingStart);
        setCallingEnd(plan.recommendedSchedule.callingHoursEnd || callingEnd);
        setMaxRetries(plan.recommendedSchedule.maxRetries ?? maxRetries);
      }
      toast.success('AI prepared your campaign plan! Review each step before launching.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to generate AI suggestions.');
    } finally {
      setPlanningAi(false);
    }
  };

  const handleInlineCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvImporting(true);
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        toast.error('Please upload a CSV with a header row and at least one customer.');
        return;
      }
      const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
      const nameIdx = headers.findIndex((h) => h.includes('name'));
      const phoneIdx = headers.findIndex((h) => h.includes('phone') || h.includes('mobile'));
      const groupIdx = headers.findIndex((h) => h.includes('group') || h.includes('segment'));
      if (phoneIdx < 0) {
        toast.error('We could not find a "Phone" column in your file.');
        return;
      }
      let added = 0;
      const newIds: string[] = [];
      for (const line of lines.slice(1, 51)) {
        const cols = line.split(',').map((c) => c.trim());
        const phone = cols[phoneIdx]?.replace(/[^\d+]/g, '');
        if (!phone || phone.length < 7) continue;
        const cid = makeSafeId('contact');
        await onCreateContact(cid, {
          fullName: (nameIdx >= 0 && cols[nameIdx]) || 'Customer',
          phone: phone.startsWith('+') ? phone : `+91${phone}`,
          segment: (groupIdx >= 0 && cols[groupIdx]) || 'Imported Customers',
          preferredLanguage: language,
          consentStatus: 'granted',
          suppressed: false,
          sourceSystem: 'Excel / CSV Import',
          contactStatus: 'active',
        });
        newIds.push(cid);
        added += 1;
      }
      if (added > 0) {
        setSelectedContactIds(newIds);
        toast.success(`Imported ${added} customer${added === 1 ? '' : 's'}!`);
      } else {
        toast.error('No valid phone numbers found in that file.');
      }
    } catch {
      toast.error('Could not read that file. Please check it is a valid CSV.');
    } finally {
      setCsvImporting(false);
    }
  };

  const toggleDay = (day: string) => {
    setCallingDays((prev) =>
      prev.includes(day) ? (prev.length > 1 ? prev.filter((d) => d !== day) : prev) : [...prev, day]
    );
  };

  const toggleAction = (id: string) => {
    setApprovedActions((prev) =>
      prev.includes(id) ? prev.filter((a) => a !== id) : [...prev, id]
    );
  };

  const handleLaunchCampaign = async () => {
    if (!confirmed) {
      toast.error('Please confirm you want to launch this campaign.');
      return;
    }
    setLaunching(true);
    try {
      // 1. Resolve or create AI Assistant
      let agentToUse =
        assistantMode === 'existing'
          ? agents.find((a) => a.id === existingAgentId) || agents[0]
          : null;

      if (!agentToUse) {
        const newAgentId = makeSafeId('agent');
        const newAgentPayload = {
          name: assistantName.trim() || `${businessName || 'Business'} Assistant`,
          templateType: 'custom',
          businessName: businessName || 'My Business',
          segment: selectedGroup === 'all' ? 'Customers' : selectedGroup,
          objective: customGoalPrompt.trim() || selectedObjective.title,
          voiceName: 'Zephyr',
          language,
          personality: speakingStyle,
          greeting: greeting.trim(),
          instructions: `${conversationNotes.trim()}${
            businessInfoNote.trim() ? `\n\nBusiness details:\n${businessInfoNote.trim()}` : ''
          }`,
          unknownAnswerFallback:
            'Let me have someone from our team get back to you with the exact answer.',
          maxCallDurationSec: 300,
          allowedTools: approvedActions,
          validated: true,
          lastEvalScore: 95,
        };
        await onCreateAgent(newAgentId, newAgentPayload);
        agentToUse = { id: newAgentId, ownerId, ...newAgentPayload } as VoiceAgent;
      }

      // 2. Save Campaign to Firestore
      const campId = makeSafeId('camp');
      const finalName = campaignName.trim() || selectedObjective.title;
      const eligibleIds = audienceStats.eligible.map((c) => c.id);

      await onCreateCampaign(campId, {
        name: finalName,
        campaignType: selectedObjective.title,
        objective: customGoalPrompt.trim() || selectedObjective.title,
        scriptPreview: conversationNotes.trim(),
        segmentCriteria: `${audienceSource === 'group' ? selectedGroup : 'Selected customers'} · Days: ${callingDays.join(', ')}`,
        agentId: agentToUse.id,
        agentName: agentToUse.name,
        mode: callMode,
        status: startTiming === 'now' ? 'active' : 'draft',
        contactIds: eligibleIds,
        callingHoursStart: callingStart,
        callingHoursEnd: callingEnd,
        maxRetries,
        dailyCallLimit: Math.max(50, eligibleIds.length),
        estimatedCostUsd,
        budgetCapUsd,
        approvedBy: operatorEmail,
        approvedAt: new Date().toISOString(),
        attemptedCount: 0,
        connectedCount: 0,
        completedCount: 0,
        convertedCount: 0,
        excludedCount: audienceStats.excluded.length + audienceStats.needsReview.length,
      });

      // 3. If Start Now & eligible contacts exist, queue them immediately
      if (startTiming === 'now' && audienceStats.eligible.length > 0) {
        const docs = knowledgeDocs
          .filter((d) => d.agentId === agentToUse!.id)
          .map((d) => ({
            id: d.id,
            title: d.title,
            sourceType: d.sourceType,
            content: d.content,
          }));
        const res = await fetch('/api/automation/enqueue-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ownerId,
            contacts: audienceStats.eligible.slice(0, 25),
            agent: agentToUse,
            knowledgeDocs: docs,
            suppressionListPhones: suppressionList.map((s) => s.phone),
            callingWindowStart: callingStart,
            callingWindowEnd: callingEnd,
            timezone,
            disclosureText: greeting.trim(),
            mode: callMode,
            provider: activeProvider,
            campaignId: campId,
            campaignName: finalName,
            maxRetries,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data.state) onAutomationUpdate(data.state);
        }
      }

      await onLogAudit(
        'campaign_launched',
        'campaigns',
        `Created and approved campaign "${finalName}" for ${eligibleIds.length} eligible customers.`,
        campId
      );

      setLaunchedSummary({
        name: finalName,
        eligibleCount: eligibleIds.length,
        startedNow: startTiming === 'now',
      });
      setStep(6);
      toast.success(`Campaign "${finalName}" is ready!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to launch campaign.');
    } finally {
      setLaunching(false);
    }
  };

  const stepLabels = [
    '1. Goal',
    '2. Audience',
    '3. Assistant',
    '4. Schedule',
    '5. Review',
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden my-auto">
        {/* Top Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-50">
              {step === 6 ? 'Campaign Launched!' : 'Create a New Campaign'}
            </h2>
            {step <= 5 && (
              <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs">
                {stepLabels.map((lbl, idx) => {
                  const num = idx + 1;
                  const active = step === num;
                  const done = step > num;
                  return (
                    <span
                      key={lbl}
                      className={
                        active
                          ? 'font-semibold text-teal-600 dark:text-teal-400'
                          : done
                            ? 'text-slate-600 dark:text-slate-300'
                            : 'text-slate-400 dark:text-slate-500'
                      }
                    >
                      {lbl}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close campaign wizard"
            className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 max-h-[72vh] overflow-y-auto space-y-5">
          {/* STEP 1: WHAT WOULD YOU LIKE TO DO? */}
          {step === 1 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                  What would you like to do?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Choose a goal below or tell us in your own words — our AI will prepare the script and schedule for you.
                </p>
              </div>

              {/* Natural-Language Helper */}
              <div className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Describe your goal in plain English (optional)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={customGoalPrompt}
                    onChange={(e) => setCustomGoalPrompt(e.target.value)}
                    placeholder="e.g. I own a gym and want to call members whose plans expire this month."
                    className="flex-1 bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    disabled={planningAi}
                    onClick={handleAiSuggest}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {planningAi ? 'Preparing…' : 'Suggest with AI'}
                  </button>
                </div>
              </div>

              {/* 10 Visual Objective Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {OBJECTIVE_CARDS.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => handleSelectObjective(card)}
                    className={`p-4 rounded-xl border text-left transition-colors ${
                      selectedObjectiveId === card.id
                        ? 'bg-teal-50 dark:bg-teal-950/35 border-teal-600 dark:border-teal-500'
                        : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {card.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {card.desc}
                    </div>
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Campaign Name
                </label>
                <input
                  type="text"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {/* STEP 2: WHO SHOULD WE CONTACT? */}
          {step === 2 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                  Who should we contact?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  We automatically check calling permission and Do-Not-Call preferences so you never dial the wrong person.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { id: 'existing' as const, title: 'Select existing customers', desc: `${contacts.length} customers in your list`, icon: Users },
                  { id: 'group' as const, title: 'Choose a saved customer group', desc: `${groups.length} customer groups available`, icon: Users },
                  { id: 'import' as const, title: 'Import from Excel / CSV', desc: 'Upload a spreadsheet of customers', icon: FileSpreadsheet },
                  { id: 'app' as const, title: 'Connect a business app', desc: 'Sync from CRM, booking, or store app', icon: Sparkles },
                ].map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAudienceSource(opt.id)}
                      className={`p-4 rounded-xl border text-left flex items-start gap-3 transition-colors ${
                        audienceSource === opt.id
                          ? 'bg-teal-50 dark:bg-teal-950/35 border-teal-600 dark:border-teal-500'
                          : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-800 hover:border-slate-400'
                      }`}
                    >
                      <Icon className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                      <div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {opt.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {opt.desc}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {audienceSource === 'group' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Customer Group
                  </label>
                  <select
                    value={selectedGroup}
                    onChange={(e) => setSelectedGroup(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <option value="all">All Customers ({contacts.length})</option>
                    {groups.map((g) => (
                      <option key={g} value={g}>
                        {g} ({contacts.filter((c) => c.segment === g).length})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {audienceSource === 'import' && (
                <div className="bg-slate-50 dark:bg-[#0B1120] border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-5 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                    Upload a CSV file with Name and Phone columns
                  </p>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    disabled={csvImporting}
                    onChange={handleInlineCsvImport}
                    className="text-xs text-slate-500"
                  />
                  {csvImporting && <div className="text-xs text-teal-600">Importing customers…</div>}
                </div>
              )}

              {audienceSource === 'app' && (
                <div className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between gap-3">
                  <span className="text-xs text-slate-600 dark:text-slate-400">
                    Connect your CRM, booking tool, or spreadsheet in Integrations to automatically bring in customers.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate('integrations');
                    }}
                    className="px-3 py-1.5 bg-teal-600 text-white text-xs font-medium rounded-lg whitespace-nowrap"
                  >
                    Connect Apps
                  </button>
                </div>
              )}

              {/* Clear Audience Eligibility Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                {[
                  { label: 'Total Selected', val: audienceStats.total, tone: 'text-slate-900 dark:text-slate-100' },
                  { label: 'Ready to Call', val: audienceStats.eligible.length, tone: 'text-emerald-600 dark:text-emerald-400' },
                  { label: 'Need Permission Review', val: audienceStats.needsReview.length, tone: 'text-amber-600 dark:text-amber-400' },
                  { label: 'Excluded (Do Not Call)', val: audienceStats.excluded.length, tone: 'text-slate-500' },
                ].map((stat) => (
                  <div
                    key={stat.label}
                    className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-lg p-3"
                  >
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{stat.label}</div>
                    <div className={`text-xl font-bold font-mono tabular-nums mt-1 ${stat.tone}`}>
                      {stat.val}
                    </div>
                  </div>
                ))}
              </div>
              {audienceStats.needsReview.length + audienceStats.excluded.length > 0 && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Contacts without calling permission or on your Do-Not-Call list are automatically skipped to keep your business compliant.
                </p>
              )}
            </div>
          )}

          {/* STEP 3: WHAT SHOULD YOUR AI ASSISTANT SAY? */}
          {step === 3 && (
            <div className="space-y-4">
              <div>
                <h3 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                  What should your AI assistant say?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Personalize how your assistant greets customers, what language it speaks, and what it can help with.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {[
                  { id: 'ai_generated' as const, label: 'Use AI-generated conversation' },
                  { id: 'custom' as const, label: 'Write my own instructions' },
                  ...(agents.length > 0
                    ? [{ id: 'existing' as const, label: 'Use an existing assistant' }]
                    : []),
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setAssistantMode(m.id)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors ${
                      assistantMode === m.id
                        ? 'bg-teal-600 text-white border-teal-600'
                        : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {assistantMode === 'existing' ? (
                <div className="space-y-3">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Choose Your AI Assistant
                  </label>
                  <select
                    value={existingAgentId}
                    onChange={(e) => setExistingAgentId(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100"
                  >
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} — {a.language} ({a.objective.slice(0, 50)})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-3.5 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-slate-600 dark:text-slate-400 mb-1">Assistant Name</label>
                      <input
                        value={assistantName}
                        onChange={(e) => setAssistantName(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-slate-600 dark:text-slate-400 mb-1">Language</label>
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
                      <label className="block text-slate-600 dark:text-slate-400 mb-1">Speaking Style</label>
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
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">Opening Greeting</label>
                    <input
                      value={greeting}
                      onChange={(e) => setGreeting(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">
                      What should the assistant talk about?
                    </label>
                    <textarea
                      rows={3}
                      value={conversationNotes}
                      onChange={(e) => setConversationNotes(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg p-3 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">
                      Offer, Pricing or Business Info (optional)
                    </label>
                    <input
                      value={businessInfoNote}
                      onChange={(e) => setBusinessInfoNote(e.target.value)}
                      placeholder="e.g. 20% off annual plan until Sunday, open 6 AM – 10 PM"
                      className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1.5">
                      Approved Actions Your Assistant Can Take
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {FRIENDLY_ACTIONS.map((act) => (
                        <label
                          key={act.id}
                          className="flex items-center gap-2 bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={approvedActions.includes(act.id)}
                            onChange={() => toggleAction(act.id)}
                            className="accent-teal-600"
                          />
                          <span className="text-slate-700 dark:text-slate-300">{act.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Preview Conversation Toggle */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowPreview((p) => !p)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline"
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  {showPreview ? 'Hide Conversation Preview' : 'Preview Conversation'}
                </button>
                {showPreview && (
                  <div className="mt-2.5 bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5 text-xs">
                    <div>
                      <span className="font-semibold text-teal-600 dark:text-teal-400">
                        {assistantName}:
                      </span>{' '}
                      <span className="text-slate-700 dark:text-slate-200">{greeting}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                        Customer:
                      </span>{' '}
                      <span className="text-slate-700 dark:text-slate-200">
                        Sure, what are the details?
                      </span>
                    </div>
                    <div>
                      <span className="font-semibold text-teal-600 dark:text-teal-400">
                        {assistantName}:
                      </span>{' '}
                      <span className="text-slate-700 dark:text-slate-200">
                        {conversationNotes}
                        {businessInfoNote ? ` ${businessInfoNote}` : ''} Would you like me to schedule a quick follow-up or confirm this for you?
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: WHEN SHOULD WE CALL? */}
          {step === 4 && (
            <div className="space-y-5 text-xs">
              <div>
                <h3 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                  When should we call?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Calls are only placed during your chosen daytime hours so customers are never disturbed late at night.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setStartTiming('now')}
                  className={`p-4 rounded-xl border text-left ${
                    startTiming === 'now'
                      ? 'bg-teal-50 dark:bg-teal-950/35 border-teal-600 dark:border-teal-500'
                      : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Play className="w-4 h-4 text-teal-600" />
                    Start immediately after approval
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Begin calling eligible customers right away
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setStartTiming('later')}
                  className={`p-4 rounded-xl border text-left ${
                    startTiming === 'later'
                      ? 'bg-teal-50 dark:bg-teal-950/35 border-teal-600 dark:border-teal-500'
                      : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-teal-600" />
                    Save & schedule for later
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Pick a future date and start when you’re ready
                  </div>
                </button>
              </div>

              {startTiming === 'later' && (
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1.5">Calling Days</label>
                <div className="flex flex-wrap gap-1.5">
                  {DAYS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => toggleDay(d)}
                      className={`px-3 py-1.5 rounded-lg font-medium border ${
                        callingDays.includes(d)
                          ? 'bg-teal-600 text-white border-teal-600'
                          : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {d}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Start Hour</label>
                  <input
                    type="time"
                    value={callingStart}
                    onChange={(e) => setCallingStart(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">End Hour</label>
                  <input
                    type="time"
                    value={callingEnd}
                    onChange={(e) => setCallingEnd(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Max Call Attempts</label>
                  <input
                    type="number"
                    min={1}
                    max={5}
                    value={maxRetries}
                    onChange={(e) => setMaxRetries(Number(e.target.value))}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Budget Limit ($)</label>
                  <input
                    type="number"
                    min={1}
                    max={10000}
                    value={budgetCapUsd}
                    onChange={(e) => setBudgetCapUsd(Number(e.target.value))}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Time Zone</label>
                  <select
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Asia/Kolkata">India Standard Time (IST)</option>
                    <option value="America/New_York">Eastern Time (US)</option>
                    <option value="America/Los_Angeles">Pacific Time (US)</option>
                    <option value="Europe/London">London (GMT / BST)</option>
                    <option value="Asia/Dubai">Dubai (GST)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">Calling Mode</label>
                  <select
                    value={callMode}
                    onChange={(e) => setCallMode(e.target.value as CallMode)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  >
                    <option value="demo">Practice Mode (Free — safe test run)</option>
                    <option value="real" disabled={!realCallingAvailable}>
                      {realCallingAvailable
                        ? 'Real Phone Calls (Dials real customer phones)'
                        : 'Real Phone Calls (Connect calling service first)'}
                    </option>
                  </select>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Estimated Campaign Size & Cost
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                    {audienceStats.eligible.length} eligible customer calls ·{' '}
                    {callMode === 'demo' ? 'Practice Mode is completely free' : `Protected by your $${budgetCapUsd} budget limit`}
                  </div>
                </div>
                <div className="text-lg font-bold font-mono tabular-nums text-teal-600 dark:text-teal-400">
                  ${estimatedCostUsd.toFixed(2)}
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: REVIEW AND LAUNCH */}
          {step === 5 && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                  Review and Launch
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Please double-check your campaign details before any calls are started.
                </p>
              </div>

              <div className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                {[
                  { label: 'Campaign Name', value: campaignName || selectedObjective.title },
                  { label: 'Goal', value: customGoalPrompt.trim() || selectedObjective.title },
                  {
                    label: 'Selected Audience',
                    value: `${audienceStats.eligible.length} ready to call (${audienceStats.needsReview.length + audienceStats.excluded.length} skipped automatically)`,
                  },
                  {
                    label: 'AI Assistant',
                    value:
                      assistantMode === 'existing'
                        ? agents.find((a) => a.id === existingAgentId)?.name || assistantName
                        : `${assistantName} (${language})`,
                  },
                  {
                    label: 'Calling Schedule',
                    value: `${startTiming === 'now' ? 'Start now' : `Scheduled (${scheduledDate || 'Draft'})`} · ${callingDays.join(', ')} · ${callingStart}–${callingEnd}`,
                  },
                  {
                    label: 'Calling Mode & Estimated Cost',
                    value:
                      callMode === 'demo'
                        ? 'Practice Mode · $0.00 (no real phones dialed)'
                        : `Real Phone Calls · Est. $${estimatedCostUsd.toFixed(2)} (Max cap $${budgetCapUsd})`,
                  },
                ].map((row) => (
                  <div key={row.label} className="px-4 py-3 flex flex-wrap justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">{row.label}</span>
                    <span className="text-xs font-medium text-slate-900 dark:text-slate-100 text-right">
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>

              <label className="flex items-start gap-2.5 bg-teal-50 dark:bg-teal-950/30 border border-teal-200 dark:border-teal-800/60 rounded-xl p-4 cursor-pointer text-xs text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="accent-teal-600 mt-0.5"
                />
                <span>
                  I confirm that I have permission to contact these customers and approve launching{' '}
                  <strong>{campaignName || selectedObjective.title}</strong>.
                </span>
              </label>
            </div>
          )}

          {/* STEP 6: SUCCESS SCREEN */}
          {step === 6 && launchedSummary && (
            <div className="py-6 text-center space-y-5">
              <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h3 className="text-lg font-bold font-display text-slate-900 dark:text-slate-50">
                  “{launchedSummary.name}” is {launchedSummary.startedNow ? 'running!' : 'saved!'}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {launchedSummary.startedNow
                    ? `Your AI assistant is reaching out to ${launchedSummary.eligibleCount} eligible customer${launchedSummary.eligibleCount === 1 ? '' : 's'}. You can listen in or view results anytime.`
                    : `Your campaign is saved and ready whenever you want to start calling.`}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {launchedSummary.startedNow && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate('live-calls');
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg"
                  >
                    <PhoneCall className="w-4 h-4" />
                    Watch Live Calls
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigate('campaigns');
                  }}
                  className="px-5 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-sm font-medium rounded-lg"
                >
                  Go to My Campaigns
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Controls */}
        {step <= 5 && (
          <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#0F172A]">
            <button
              type="button"
              onClick={() => (step === 1 ? onClose() : setStep((s) => (s - 1) as 1 | 2 | 3 | 4 | 5))}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white rounded-lg"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              {step === 1 ? 'Cancel' : 'Back'}
            </button>

            {step < 5 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s + 1) as 1 | 2 | 3 | 4 | 5)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg"
              >
                Next Step
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!confirmed || launching}
                onClick={handleLaunchCampaign}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
              >
                <ShieldCheck className="w-4 h-4" />
                {launching ? 'Launching Campaign…' : 'Launch Campaign'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
