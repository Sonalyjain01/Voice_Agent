import React, { useEffect, useState } from 'react';
import { toast } from 'sonner';
import {
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {
  ApprovalRequest,
  CallRecord,
  FollowupTask,
  OrgSettings,
  Organization,
  SuppressionEntry,
  UserProfile,
} from '../types/dialwise';
import { makeSafeId } from '../lib/firebase';

interface SimpleSettingsViewProps {
  ownerId: string;
  operatorEmail: string;
  orgSettings: OrgSettings | null;
  organizations: Organization[];
  activeOrgId: string;
  approvals: ApprovalRequest[];
  followupTasks: FollowupTask[];
  suppressionList: SuppressionEntry[];
  teamMembers: UserProfile[];
  calls: CallRecord[];
  onSelectOrg: (orgId: string) => void;
  onStartOnboarding: () => void;
  onSaveSettings: (id: string, isNew: boolean, payload: Record<string, unknown>) => Promise<void>;
  onDecideApproval: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onUpdateTask: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onAddSuppression: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDeleteSuppression: (id: string) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
}

const ROLE_LABELS: Record<UserProfile['role'], string> = {
  admin: 'Owner / Administrator',
  supervisor: 'Team Manager',
  operator: 'Team Member',
  viewer: 'View Only',
};

export function SimpleSettingsView({
  ownerId,
  operatorEmail,
  orgSettings,
  organizations,
  activeOrgId,
  approvals,
  followupTasks,
  suppressionList,
  teamMembers,
  calls,
  onSelectOrg,
  onStartOnboarding,
  onSaveSettings,
  onDecideApproval,
  onUpdateTask,
  onAddSuppression,
  onDeleteSuppression,
  onLogAudit,
}: SimpleSettingsViewProps) {
  const [tab, setTab] = useState<'business' | 'approvals' | 'safety' | 'budget' | 'team' | 'workspaces'>('business');

  // Business Profile state
  const [orgName, setOrgName] = useState(orgSettings?.orgName || 'My Business');
  const [timezone, setTimezone] = useState(orgSettings?.timezone || 'Asia/Kolkata');
  const [startHour, setStartHour] = useState(orgSettings?.callingWindowStart || '09:00');
  const [endHour, setEndHour] = useState(orgSettings?.callingWindowEnd || '20:00');
  const [disclosureText, setDisclosureText] = useState(
    orgSettings?.disclosureText ||
      'Hello, I am an AI calling assistant calling on behalf of our business.'
  );
  const [recordingEnabled, setRecordingEnabled] = useState(Boolean(orgSettings?.recordingEnabled));
  const [dltId, setDltId] = useState(orgSettings?.dltEntityId || '');
  const [showRegional, setShowRegional] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    if (!orgSettings) return;
    setOrgName(orgSettings.orgName || 'My Business');
    setTimezone(orgSettings.timezone || 'Asia/Kolkata');
    setStartHour(orgSettings.callingWindowStart || '09:00');
    setEndHour(orgSettings.callingWindowEnd || '20:00');
    setDisclosureText(
      orgSettings.disclosureText ||
        'Hello, I am an AI calling assistant calling on behalf of our business.'
    );
    setRecordingEnabled(Boolean(orgSettings.recordingEnabled));
    setDltId(orgSettings.dltEntityId || '');
  }, [orgSettings]);

  // Do-Not-Call quick add
  const [dncPhone, setDncPhone] = useState('');
  const [dncReason, setDncReason] = useState('Customer requested not to be called');

  // Monthly budget preference (saved locally for quick business planning)
  const [monthlyCap, setMonthlyCap] = useState(() => {
    const saved = localStorage.getItem('dialwise_monthly_budget_cap');
    return saved ? Number(saved) || 50 : 50;
  });

  const pendingApprovalsCount = approvals.filter((a) => a.status === 'pending').length;
  const openTasksCount = followupTasks.filter((t) => t.status !== 'done').length;

  const estimatedSpend = Number(
    (
      calls
        .filter((c) => c.mode === 'real')
        .reduce((sum, c) => sum + Math.max(1, Math.ceil((c.durationSec || 0) / 60)), 0) * 0.029
    ).toFixed(2)
  );

  const handleSaveBusinessProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const id = orgSettings?.id || `settings_${ownerId.slice(0, 12)}`;
      await onSaveSettings(id, !orgSettings, {
        orgName: orgName.trim() || 'My Business',
        timezone,
        callingWindowStart: startHour,
        callingWindowEnd: endHour,
        jurisdiction: orgSettings?.jurisdiction || 'Local Calling Guidelines',
        dltEntityId: dltId.trim(),
        recordingEnabled,
        disclosureText: disclosureText.trim(),
        defaultTelephonyProvider: orgSettings?.defaultTelephonyProvider || 'demo',
      });
      await onLogAudit('update_settings', 'org_settings', `Updated business profile and calling hours.`, id);
      toast.success('Business settings saved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddDnc = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = dncPhone.replace(/[^\d+]/g, '');
    if (cleaned.length < 7) {
      toast.error('Enter a valid phone number.');
      return;
    }
    await onAddSuppression(makeSafeId('supp'), {
      phone: cleaned.startsWith('+') ? cleaned : `+91${cleaned}`,
      reason: dncReason.trim() || 'Added manually',
      source: 'manual_dnc',
    });
    setDncPhone('');
    toast.success('Number added to your Do-Not-Call list.');
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50 tracking-tight">
          Settings
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Manage your business hours, approvals, Do-Not-Call list, budget, and workspaces.
        </p>
      </div>

      {/* Clean Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
        {[
          { id: 'business' as const, label: 'Business Profile' },
          {
            id: 'approvals' as const,
            label: `Approvals & Follow-ups${pendingApprovalsCount + openTasksCount > 0 ? ` (${pendingApprovalsCount + openTasksCount})` : ''}`,
          },
          { id: 'safety' as const, label: 'Do-Not-Call List' },
          { id: 'budget' as const, label: 'Plan & Budget' },
          { id: 'team' as const, label: 'Team' },
          { id: 'workspaces' as const, label: 'Business Workspaces' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              tab === t.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: BUSINESS PROFILE & HOURS */}
      {tab === 'business' && (
        <form
          onSubmit={handleSaveBusinessProfile}
          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-2xl space-y-4 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Business Name
              </label>
              <input
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Time Zone
              </label>
              <select
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              >
                <option value="Asia/Kolkata">India (IST)</option>
                <option value="America/New_York">US Eastern</option>
                <option value="America/Los_Angeles">US Pacific</option>
                <option value="Europe/London">UK (London)</option>
                <option value="Asia/Dubai">UAE (Dubai)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Earliest Calling Time
              </label>
              <input
                type="time"
                value={startHour}
                onChange={(e) => setStartHour(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Latest Calling Time
              </label>
              <input
                type="time"
                value={endHour}
                onChange={(e) => setEndHour(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
              Standard AI Introduction
            </label>
            <input
              value={disclosureText}
              onChange={(e) => setDisclosureText(e.target.value)}
              className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
            />
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={recordingEnabled}
              onChange={(e) => setRecordingEnabled(e.target.checked)}
              className="accent-teal-600"
            />
            <span className="text-slate-700 dark:text-slate-300">
              Save call recordings for quality review (customers are informed automatically)
            </span>
          </label>

          {/* Optional Collapsible Regional Registration */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setShowRegional((v) => !v)}
              className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 font-medium"
            >
              {showRegional ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              Regional Calling Registration (Optional)
            </button>
            {showRegional && (
              <div className="mt-3">
                <label className="block text-slate-600 dark:text-slate-400 mb-1">
                  Business Sender / Registration ID
                </label>
                <input
                  value={dltId}
                  onChange={(e) => setDltId(e.target.value)}
                  placeholder="Optional regional telecom business ID"
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold rounded-lg"
          >
            <Save className="w-4 h-4" />
            {savingProfile ? 'Saving…' : 'Save Settings'}
          </button>
        </form>
      )}

      {/* TAB 2: APPROVALS & FOLLOW-UPS */}
      {tab === 'approvals' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Requests Awaiting Approval ({pendingApprovalsCount})
            </h2>
            {approvals.length === 0 ? (
              <p className="text-slate-500 dark:text-slate-400">
                No customer requests waiting for approval right now.
              </p>
            ) : (
              <div className="space-y-3">
                {approvals.map((app) => (
                  <div
                    key={app.id}
                    className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {app.title}
                      </div>
                      <span
                        className={`font-medium capitalize ${
                          app.status === 'approved'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : app.status === 'rejected'
                              ? 'text-red-500'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {app.status}
                      </span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-400">{app.details}</p>
                    {app.status === 'pending' && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            onDecideApproval(app.id, {
                              status: 'approved',
                              decidedBy: operatorEmail,
                            }).then(() => toast.success('Request approved.'))
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-medium rounded-lg"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onDecideApproval(app.id, {
                              status: 'rejected',
                              decidedBy: operatorEmail,
                            }).then(() => toast.info('Request declined.'))
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium rounded-lg"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Decline
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Follow-Up Reminders ({openTasksCount} open)
            </h2>
            {followupTasks.length === 0 ? (
              <p className="text-slate-500 dark:text-slate-400">
                No follow-up reminders yet.
              </p>
            ) : (
              <div className="space-y-3">
                {followupTasks.map((task) => (
                  <div
                    key={task.id}
                    className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-start justify-between gap-3"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {task.contactName}
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 mt-0.5">{task.reason}</p>
                    </div>
                    {task.status !== 'done' ? (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateTask(task.id, { status: 'done' }).then(() =>
                            toast.success('Marked as done.')
                          )
                        }
                        className="px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white font-medium rounded-lg shrink-0"
                      >
                        Mark Done
                      </button>
                    ) : (
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium shrink-0">
                        Done
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: DO-NOT-CALL SAFETY LIST */}
      {tab === 'safety' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-2xl space-y-5 text-xs">
          <div className="flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                Do-Not-Call List
              </h2>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                Numbers on this list are automatically skipped across every campaign. Anyone who asks not to be called during a conversation is also added automatically.
              </p>
            </div>
          </div>

          <form onSubmit={handleAddDnc} className="flex flex-wrap gap-2">
            <input
              value={dncPhone}
              onChange={(e) => setDncPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="flex-1 min-w-[180px] bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
            />
            <input
              value={dncReason}
              onChange={(e) => setDncReason(e.target.value)}
              placeholder="Reason"
              className="flex-1 min-w-[180px] bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white font-semibold rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Number
            </button>
          </form>

          {suppressionList.length === 0 ? (
            <div className="text-slate-500 dark:text-slate-400 py-3">
              No blocked numbers right now.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
              {suppressionList.map((entry) => (
                <div
                  key={entry.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 bg-slate-50/50 dark:bg-[#0B1120]/60"
                >
                  <div>
                    <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                      {entry.phone}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {entry.reason}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onDeleteSuppression(entry.id).then(() =>
                        toast.info('Removed from Do-Not-Call list.')
                      )
                    }
                    className="p-1 text-slate-400 hover:text-red-500"
                    title="Remove"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: PLAN & BUDGET */}
      {tab === 'budget' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-2xl space-y-5 text-xs">
          <div className="flex items-start gap-3">
            <CreditCard className="w-5 h-5 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                Plan & Monthly Budget
              </h2>
              <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                Practice calls are free. Set a comfortable monthly spending cap for real phone calls.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-slate-500 dark:text-slate-400">Estimated Spend This Month</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50 mt-1">
                ${estimatedSpend.toFixed(2)}
              </div>
            </div>
            <div className="bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-slate-500 dark:text-slate-400">Monthly Spending Limit</div>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-lg font-mono text-slate-500">$</span>
                <input
                  type="number"
                  min={5}
                  max={5000}
                  value={monthlyCap}
                  onChange={(e) => {
                    const v = Number(e.target.value) || 50;
                    setMonthlyCap(v);
                    localStorage.setItem('dialwise_monthly_budget_cap', String(v));
                  }}
                  className="w-24 bg-white dark:bg-[#111827] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1 text-base font-bold font-mono text-slate-900 dark:text-slate-50"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: TEAM */}
      {tab === 'team' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-2xl space-y-4 text-xs">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Team Access
            </h2>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            {teamMembers.map((member) => (
              <div
                key={member.id}
                className="px-4 py-3 flex items-center justify-between gap-3 bg-slate-50/50 dark:bg-[#0B1120]/60"
              >
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {member.displayName || member.email}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {member.email}
                  </div>
                </div>
                <span className="text-teal-600 dark:text-teal-400 font-medium">
                  {ROLE_LABELS[member.role] || 'Team Member'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 6: BUSINESS WORKSPACES */}
      {tab === 'workspaces' && (
        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6 max-w-2xl space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
                Your Business Workspaces
              </h2>
            </div>
            <button
              type="button"
              onClick={onStartOnboarding}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white font-semibold rounded-lg"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Set Up Another Business
            </button>
          </div>

          <div className="space-y-2">
            <button
              type="button"
              onClick={() => onSelectOrg('all')}
              className={`w-full text-left px-4 py-3 rounded-xl border transition-colors ${
                activeOrgId === 'all'
                  ? 'bg-teal-50 dark:bg-teal-950/35 border-teal-600 dark:border-teal-500'
                  : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                All Businesses ({organizations.length})
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                View campaigns, assistants, and contacts across all workspaces
              </div>
            </button>
            {organizations.map((org) => (
              <button
                key={org.id}
                type="button"
                onClick={() => onSelectOrg(org.id)}
                className={`w-full text-left px-4 py-3 rounded-xl border transition-colors ${
                  activeOrgId === org.id
                    ? 'bg-teal-50 dark:bg-teal-950/35 border-teal-600 dark:border-teal-500'
                    : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="font-semibold text-slate-900 dark:text-slate-100">{org.name}</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{org.industry}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
