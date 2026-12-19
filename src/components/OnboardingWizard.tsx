import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ArrowRight, CheckCircle2, Sparkles, X } from 'lucide-react';
import {
  UNIVERSAL_INDUSTRY_BLUEPRINTS,
  buildCustomIndustryBlueprint,
  type IndustryBlueprint,
} from '../lib/industryTemplates';

interface OnboardingWizardProps {
  open: boolean;
  seeding: boolean;
  onClose: () => void;
  onProvisionIndustry: (blueprint: IndustryBlueprint, customOrgName?: string) => Promise<string | null>;
  onLaunchCampaignWizard: () => void;
}

const BUSINESS_TYPE_CHOICES = [
  { id: 'gyms_fitness', label: 'Gym & Fitness Center', desc: 'Renewals, trial follow-ups & class offers' },
  { id: 'beauty_salons', label: 'Beauty Salon & Parlour', desc: 'Appointment reminders & festive packages' },
  { id: 'restaurants_cafes', label: 'Restaurant & Cafe', desc: 'Table confirmations & special offers' },
  { id: 'coaching_institutes', label: 'Coaching & Education', desc: 'Admissions, batch reminders & fee follow-ups' },
  { id: 'healthcare', label: 'Clinic & Hospital', desc: 'Patient reminders & post-visit care' },
  { id: 'retail_ecommerce', label: 'Shop & E-Commerce', desc: 'Order updates, offers & customer feedback' },
  { id: 'real_estate', label: 'Real Estate', desc: 'Buyer follow-ups & site visit bookings' },
  { id: 'hr_recruitment', label: 'HR & Recruitment', desc: 'Candidate screening & interview scheduling' },
  { id: 'custom', label: 'Another Business Type', desc: 'Tell us your business and we’ll tailor it' },
];

const AUTOMATION_GOALS = [
  'Remind customers about appointments',
  'Renew memberships or subscriptions',
  'Promote an offer or discount',
  'Follow up with interested customers',
  'Collect customer feedback',
  'Answer incoming customer questions',
];

export function OnboardingWizard({
  open,
  seeding,
  onClose,
  onProvisionIndustry,
  onLaunchCampaignWizard,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [businessName, setBusinessName] = useState('');
  const [businessTypeId, setBusinessTypeId] = useState('gyms_fitness');
  const [customCategory, setCustomCategory] = useState('');
  const [automationGoal, setAutomationGoal] = useState(AUTOMATION_GOALS[1]);
  const [businessDetails, setBusinessDetails] = useState('');
  const [doneOrgName, setDoneOrgName] = useState('');

  useEffect(() => {
    if (open) {
      setStep(1);
      setBusinessName('');
      setCustomCategory('');
      setBusinessDetails('');
      setDoneOrgName('');
    }
  }, [open]);

  if (!open) return null;

  const handleFinishSetup = async () => {
    const cleanName = businessName.trim() || 'My Business';
    const found = UNIVERSAL_INDUSTRY_BLUEPRINTS.find((b) => b.id === businessTypeId);
    const selectedChoice = BUSINESS_TYPE_CHOICES.find((c) => c.id === businessTypeId);
    const baseBlueprint: IndustryBlueprint =
      found ||
      buildCustomIndustryBlueprint(
        businessTypeId === 'custom'
          ? customCategory.trim() || 'Local Business'
          : selectedChoice?.label || 'Local Business',
        cleanName
      );

    const blueprint: IndustryBlueprint = {
      ...baseBlueprint,
      agent: {
        ...baseBlueprint.agent,
        objective: automationGoal,
      },
      knowledgeDoc: businessDetails.trim()
        ? {
            ...baseBlueprint.knowledgeDoc,
            title: `${cleanName} — Business Information`,
            content: `${businessDetails.trim()}\n\n${baseBlueprint.knowledgeDoc.content}`,
          }
        : baseBlueprint.knowledgeDoc,
    };

    const orgId = await onProvisionIndustry(blueprint, cleanName);
    if (orgId) {
      setDoneOrgName(cleanName);
      setStep(3);
      toast.success(`${cleanName} is ready!`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6 my-auto shadow-2xl">
        {/* Header & Progress */}
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-medium text-teal-600 dark:text-teal-400">
              Step {step} of 3
            </div>
            <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-50">
              {step === 1 && "Welcome to Dialwise. Let's get your AI calling assistant ready."}
              {step === 2 && 'Share a few details about your business (Optional)'}
              {step === 3 && `${doneOrgName} is all set!`}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close setup guide"
            className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Simple 3-bar Progress Indicator */}
        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className={`h-1.5 rounded-full transition-colors ${
                step >= n ? 'bg-teal-600 dark:bg-teal-500' : 'bg-slate-200 dark:bg-slate-800'
              }`}
            />
          ))}
        </div>

        {/* STEP 1: Essential Business Questions */}
        {step === 1 && (
          <div className="space-y-5 text-sm">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                1. What is your business name?
              </label>
              <input
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                placeholder="e.g. PulseFit Gym, Glow Beauty Studio, Spice Garden Cafe"
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3.5 py-2.5 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                2. What type of business do you run?
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {BUSINESS_TYPE_CHOICES.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBusinessTypeId(b.id)}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      businessTypeId === b.id
                        ? 'bg-teal-50 dark:bg-teal-950/40 border-teal-600 dark:border-teal-500'
                        : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-800 hover:border-slate-400 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {b.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                      {b.desc}
                    </div>
                  </button>
                ))}
              </div>
              {businessTypeId === 'custom' && (
                <input
                  type="text"
                  value={customCategory}
                  onChange={(e) => setCustomCategory(e.target.value)}
                  placeholder="Enter your business category (e.g. Pet Grooming, Car Service)"
                  className="mt-2.5 w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
                3. What do you want to automate first?
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {AUTOMATION_GOALS.map((goal) => (
                  <button
                    key={goal}
                    type="button"
                    onClick={() => setAutomationGoal(goal)}
                    className={`px-3 py-2 rounded-lg border text-xs text-left transition-colors ${
                      automationGoal === goal
                        ? 'bg-teal-600 text-white border-teal-600 font-medium'
                        : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                    }`}
                  >
                    {goal}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={onClose}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
              >
                Skip for now
              </button>
              <button
                type="button"
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg"
              >
                Continue
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 2: Optional Business Info */}
        {step === 2 && (
          <div className="space-y-4 text-sm">
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Add your offers, timings, services, or common customer questions so your AI assistant can answer accurately. You can skip this and add documents later.
            </p>
            <textarea
              rows={5}
              value={businessDetails}
              onChange={(e) => setBusinessDetails(e.target.value)}
              placeholder="Example: Open 6 AM to 10 PM daily. Annual gym renewal is ₹8,999 (20% off this month) with 2 free personal training sessions."
              className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-xl p-3.5 text-sm text-slate-900 dark:text-slate-100"
            />

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Back
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={seeding}
                  onClick={handleFinishSetup}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white text-sm font-semibold rounded-lg"
                >
                  <Sparkles className="w-4 h-4" />
                  {seeding ? 'Setting up your workspace…' : 'Create My AI Assistant'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STEP 3: Ready */}
        {step === 3 && (
          <div className="space-y-5 py-2">
            <div className="flex items-start gap-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 rounded-xl p-4">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="text-sm text-slate-700 dark:text-slate-200 space-y-1">
                <div className="font-semibold">Your business workspace and AI assistant are ready.</div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  We created your AI assistant, saved your business information, and added sample contacts so you can test right away.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-sm font-medium rounded-lg"
              >
                Explore Dashboard
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLaunchCampaignWizard();
                }}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg"
              >
                Create Your First Campaign
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
