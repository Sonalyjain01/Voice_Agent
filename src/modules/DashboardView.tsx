import React, { useMemo } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  CheckCircle2,
  Clock,
  PhoneCall,
  Plus,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  ActionRecord,
  ApprovalRequest,
  BusinessOrder,
  CallRecord,
  Campaign,
  Contact,
  FollowupTask,
  LiveOpsCall,
  NavModuleId,
  Organization,
  SiteVisit,
  VoiceAgent,
} from '../types/dialwise';
import { ProviderDiagnosticsResponse } from '../hooks/useDialwiseData';

interface DashboardViewProps {
  activeOrg: Organization | null;
  userDisplayName: string;
  agents: VoiceAgent[];
  contacts: Contact[];
  campaigns: Campaign[];
  calls: CallRecord[];
  liveCalls: LiveOpsCall[];
  actionRecords: ActionRecord[];
  orders: BusinessOrder[];
  siteVisits: SiteVisit[];
  approvals: ApprovalRequest[];
  followupTasks: FollowupTask[];
  diagnostics: ProviderDiagnosticsResponse | null;
  seeding: boolean;
  onStartOnboarding: () => void;
  onCreateCampaign: () => void;
  onSeedStarter: () => void;
  onNavigate: (mod: NavModuleId) => void;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function friendlyCampaignStatus(status: Campaign['status']): { label: string; tone: string } {
  switch (status) {
    case 'active':
      return { label: 'Running', tone: 'text-emerald-600 dark:text-emerald-400' };
    case 'paused':
      return { label: 'Paused', tone: 'text-amber-600 dark:text-amber-400' };
    case 'completed':
      return { label: 'Completed', tone: 'text-teal-600 dark:text-teal-400' };
    default:
      return { label: 'Draft', tone: 'text-slate-500 dark:text-slate-400' };
  }
}

export function DashboardView({
  activeOrg,
  userDisplayName,
  agents,
  contacts,
  campaigns,
  calls,
  liveCalls,
  actionRecords,
  orders,
  siteVisits,
  approvals,
  followupTasks,
  diagnostics,
  seeding,
  onStartOnboarding,
  onCreateCampaign,
  onSeedStarter,
  onNavigate,
}: DashboardViewProps) {
  const firstName = (userDisplayName || '').split(' ')[0];

  const activeLiveCalls = useMemo(
    () =>
      liveCalls.filter(
        (c) => !['COMPLETED', 'FAILED', 'CANCELLED', 'BUSY', 'NO_ANSWER'].includes(c.status)
      ),
    [liveCalls]
  );

  const metrics = useMemo(() => {
    const callsMade = calls.length + activeLiveCalls.length;
    const reached = calls.filter((c) =>
      ['ANSWERED', 'CONVERSATION_ACTIVE', 'COMPLETED', 'TRANSFERRED', 'ESCALATED'].includes(
        c.status
      )
    ).length;
    const interested = calls.filter((c) => {
      const text = `${c.outcome || ''} ${c.intent || ''}`.toLowerCase();
      return (
        text.includes('interest') ||
        text.includes('book') ||
        text.includes('convert') ||
        text.includes('visit') ||
        text.includes('callback') ||
        c.sentiment === 'positive'
      );
    }).length;
    const tasksCompleted =
      actionRecords.filter((a) => a.status === 'executed' || a.status === 'completed').length +
      siteVisits.length +
      orders.length +
      followupTasks.filter((t) => t.status === 'done').length;

    return { callsMade, reached, interested, tasksCompleted };
  }, [calls, activeLiveCalls, actionRecords, siteVisits, orders, followupTasks]);

  const attentionItems = useMemo(() => {
    const items: {
      id: string;
      title: string;
      detail: string;
      actionLabel: string;
      target: NavModuleId;
    }[] = [];

    const draftCampaigns = campaigns.filter((c) => c.status === 'draft' && !c.approvedAt);
    if (draftCampaigns.length > 0) {
      items.push({
        id: 'draft_campaigns',
        title: `${draftCampaigns.length} campaign${draftCampaigns.length > 1 ? 's' : ''} awaiting review`,
        detail: `"${draftCampaigns[0].name}" is ready for your approval before calling starts.`,
        actionLabel: 'Review',
        target: 'campaigns',
      });
    }

    const pendingApprovals = approvals.filter((a) => a.status === 'pending');
    if (pendingApprovals.length > 0) {
      items.push({
        id: 'pending_approvals',
        title: `${pendingApprovals.length} customer request${pendingApprovals.length > 1 ? 's' : ''} need your approval`,
        detail: pendingApprovals[0].title,
        actionLabel: 'Review',
        target: 'settings',
      });
    }

    const pendingConsent = contacts.filter((c) => c.consentStatus === 'pending' && !c.suppressed);
    if (pendingConsent.length > 0) {
      items.push({
        id: 'pending_consent',
        title: `${pendingConsent.length} contact${pendingConsent.length > 1 ? 's' : ''} need permission review`,
        detail: 'Confirm calling permission before adding them to an outbound campaign.',
        actionLabel: 'View Contacts',
        target: 'contacts',
      });
    }

    const openFollowups = followupTasks.filter((t) => t.status !== 'done');
    if (openFollowups.length > 0) {
      items.push({
        id: 'open_followups',
        title: `${openFollowups.length} follow-up${openFollowups.length > 1 ? 's' : ''} due`,
        detail: `${openFollowups[0].contactName}: ${openFollowups[0].reason}`,
        actionLabel: 'Open',
        target: 'settings',
      });
    }

    const callingConnected = Boolean(
      diagnostics?.providers.twilio.configured || diagnostics?.providers.exotel.configured
    );
    if (!callingConnected) {
      items.push({
        id: 'calling_service',
        title: 'Practice mode is active for phone calls',
        detail: 'Connect a calling service anytime in Integrations to dial real customer phones.',
        actionLabel: 'Connect',
        target: 'integrations',
      });
    }

    return items.slice(0, 4);
  }, [campaigns, approvals, contacts, followupTasks, diagnostics]);

  const recentActivity = useMemo(() => {
    const events: { id: string; title: string; subtitle: string; kind: 'call' | 'task' | 'campaign' }[] = [];

    for (const lc of activeLiveCalls.slice(0, 2)) {
      events.push({
        id: `live_${lc.id}`,
        title: `Speaking with ${lc.contactName}`,
        subtitle: `${lc.agentName} · Call in progress`,
        kind: 'call',
      });
    }
    for (const c of calls.slice(0, 4)) {
      const outcome = c.outcome || (c.status === 'COMPLETED' ? 'Conversation completed' : 'Attempted call');
      events.push({
        id: `call_${c.id}`,
        title: `${c.contactName} — ${outcome}`,
        subtitle: `${c.agentName} · ${c.mode === 'demo' ? 'Practice call' : 'Phone call'}`,
        kind: 'call',
      });
    }
    for (const sv of siteVisits.slice(0, 2)) {
      events.push({
        id: `visit_${sv.id}`,
        title: `Appointment booked for ${sv.leadName}`,
        subtitle: `${sv.propertyName} · ${sv.scheduledDate}`,
        kind: 'task',
      });
    }
    for (const camp of campaigns.slice(0, 2)) {
      events.push({
        id: `camp_${camp.id}`,
        title: `Campaign "${camp.name}"`,
        subtitle: `${friendlyCampaignStatus(camp.status).label} · ${camp.contactIds?.length || 0} customers`,
        kind: 'campaign',
      });
    }
    return events.slice(0, 6);
  }, [activeLiveCalls, calls, siteVisits, campaigns]);

  const isBrandNew = agents.length === 0 && campaigns.length === 0;

  return (
    <div className="space-y-8">
      {/* Greeting & Single Dominant Primary CTA */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold font-display text-slate-900 dark:text-slate-50 tracking-tight">
            {getTimeGreeting()}
            {firstName ? `, ${firstName}` : ''}! Welcome to Dialwise.
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {activeOrg
              ? `${activeOrg.name} — Manage your AI calling campaigns and customer conversations from one place.`
              : 'Manage your AI calling campaigns and customer conversations from one place.'}
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateCampaign}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shadow-sm"
        >
          <Plus className="w-4 h-4" />
          {campaigns.length === 0 ? 'Create Your First Campaign' : 'Create Campaign'}
        </button>
      </div>

      {/* Gentle Guided Setup Banner for First-Time Users */}
      {isBrandNew && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-wrap items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-2xl">
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Let’s get your first AI calling assistant ready in 2 minutes
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Tell us your business name and what you want to automate — whether it’s gym membership renewals, salon appointment reminders, restaurant offers, or customer follow-ups. No technical setup required.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onStartOnboarding}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-4 h-4" />
              Start Guided Setup
            </button>
            <button
              type="button"
              disabled={seeding}
              onClick={onSeedStarter}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-sm font-medium rounded-lg transition-colors whitespace-nowrap"
            >
              {seeding ? 'Loading Sample Business…' : 'Try Sample Data'}
            </button>
          </div>
        </div>
      )}

      {/* Exactly Four Simple Metric Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Calls Made',
            value: metrics.callsMade,
            note: activeLiveCalls.length > 0 ? `${activeLiveCalls.length} active right now` : 'Total customer calls',
            icon: PhoneCall,
          },
          {
            label: 'Customers Reached',
            value: metrics.reached,
            note:
              metrics.callsMade > 0
                ? `${Math.round((metrics.reached / metrics.callsMade) * 100)}% answered`
                : 'Answered conversations',
            icon: Users,
          },
          {
            label: 'Interested Customers',
            value: metrics.interested,
            note: 'Positive & follow-up leads',
            icon: UserCheck,
          },
          {
            label: 'Tasks Completed',
            value: metrics.tasksCompleted,
            note: 'Bookings, orders & follow-ups',
            icon: CalendarCheck,
          },
        ].map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-medium">{kpi.label}</span>
                <Icon className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              </div>
              <div className="mt-2.5 text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {kpi.value}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{kpi.note}</div>
            </div>
          );
        })}
      </div>

      {/* Main Content Split: Your Campaigns + Right Column (Needs Attention & Recent Activity) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Your Campaigns */}
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                Your Campaigns
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Active and recent outreach campaigns
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('campaigns')}
              className="inline-flex items-center gap-1 text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline whitespace-nowrap"
            >
              View All
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {campaigns.length === 0 ? (
            <div className="py-10 text-center space-y-3 border-t border-slate-200 dark:border-slate-800">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                You haven’t launched a campaign yet.
              </p>
              <button
                type="button"
                onClick={onCreateCampaign}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Create Your First Campaign
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {campaigns.slice(0, 4).map((camp) => {
                const total = Math.max(camp.contactIds?.length || 0, camp.attemptedCount || 0);
                const contacted = camp.attemptedCount || 0;
                const interested = (camp.interestedCount || 0) + (camp.convertedCount || 0);
                const pct = total > 0 ? Math.min(100, Math.round((contacted / total) * 100)) : 0;
                const statusInfo = friendlyCampaignStatus(camp.status);

                return (
                  <div key={camp.id} className="py-4 first:pt-2 last:pb-0 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onNavigate('campaigns')}
                          className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-teal-600 dark:hover:text-teal-400 text-left truncate block"
                        >
                          {camp.name}
                        </button>
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                          {camp.objective}
                        </p>
                      </div>
                      <span className={`text-xs font-medium shrink-0 ${statusInfo.tone}`}>
                        {statusInfo.label}
                      </span>
                    </div>

                    <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-teal-600 dark:bg-teal-500 transition-all"
                        style={{ width: `${Math.max(pct, camp.status === 'active' ? 8 : 0)}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        {contacted} of {total} customers contacted
                      </span>
                      <span>
                        {interested} interested · {camp.mode === 'demo' ? 'Practice mode' : 'Phone calls'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Column: Needs Your Attention + Recent Activity */}
        <div className="lg:col-span-5 space-y-6">
          {/* Needs Your Attention */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-6 space-y-3">
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Needs Your Attention
            </h2>

            {attentionItems.length === 0 ? (
              <div className="py-4 flex items-center gap-2.5 text-sm text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Everything looks good! Nothing needs your review right now.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {attentionItems.map((item) => (
                  <div key={item.id} className="py-3 first:pt-1 last:pb-0 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                        {item.title}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {item.detail}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate(item.target)}
                      className="text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline shrink-0 pt-0.5"
                    >
                      {item.actionLabel}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recent Activity */}
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                Recent Activity
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('call-history')}
                className="text-xs font-medium text-teal-600 dark:text-teal-400 hover:underline"
              >
                Call History
              </button>
            </div>

            {recentActivity.length === 0 ? (
              <div className="py-5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
                <Clock className="w-4 h-4 shrink-0" />
                <span>Calls, bookings, and campaign updates will appear here as they happen.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {recentActivity.map((ev) => (
                  <div key={ev.id} className="py-2.5 first:pt-1 last:pb-0">
                    <div className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                      {ev.title}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      {ev.subtitle}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
