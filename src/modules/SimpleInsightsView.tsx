import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CalendarCheck,
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  ActionRecord,
  BusinessOrder,
  CallRecord,
  Campaign,
  FollowupTask,
  SiteVisit,
} from '../types/dialwise';

interface SimpleInsightsViewProps {
  calls: CallRecord[];
  campaigns: Campaign[];
  actionRecords: ActionRecord[];
  orders: BusinessOrder[];
  siteVisits: SiteVisit[];
  followupTasks: FollowupTask[];
}

const PIE_COLORS = ['#0D9488', '#6366F1', '#F59E0B', '#64748B'];

export function SimpleInsightsView({
  calls,
  campaigns,
  actionRecords,
  orders,
  siteVisits,
  followupTasks,
}: SimpleInsightsViewProps) {
  const [period, setPeriod] = useState<'7d' | '30d' | 'all'>('30d');

  const filteredCalls = useMemo(() => {
    if (period === 'all') return calls;
    const cutoff = Date.now() - (period === '7d' ? 7 : 30) * 86400000;
    return calls.filter((c) => {
      if (!c.createdAt) return true;
      if (typeof c.createdAt === 'object' && c.createdAt !== null && 'seconds' in c.createdAt) {
        return Number((c.createdAt as { seconds: number }).seconds) * 1000 >= cutoff;
      }
      const ts = new Date(String(c.createdAt)).getTime();
      return Number.isNaN(ts) || ts >= cutoff;
    });
  }, [calls, period]);

  const stats = useMemo(() => {
    const reached = filteredCalls.filter((c) =>
      ['ANSWERED', 'CONVERSATION_ACTIVE', 'COMPLETED', 'TRANSFERRED', 'ESCALATED'].includes(
        c.status
      )
    ).length;

    const interested = filteredCalls.filter((c) => {
      const txt = `${c.outcome || ''} ${c.intent || ''}`.toLowerCase();
      return (
        txt.includes('interest') ||
        txt.includes('book') ||
        txt.includes('visit') ||
        txt.includes('callback') ||
        c.sentiment === 'positive'
      );
    }).length;

    const appointments =
      siteVisits.length +
      campaigns.reduce((sum, c) => sum + (c.appointmentsBooked || 0), 0);

    const tasksCompleted =
      actionRecords.filter((a) => a.status === 'executed' || a.status === 'completed').length +
      orders.length +
      siteVisits.length +
      followupTasks.filter((t) => t.status === 'done').length;

    const realMinutes = filteredCalls
      .filter((c) => c.mode === 'real')
      .reduce((sum, c) => sum + Math.max(1, Math.ceil((c.durationSec || 0) / 60)), 0);
    const estimatedSpendUsd = Number((realMinutes * 0.029).toFixed(2));

    const pendingFollowups = followupTasks.filter((t) => t.status !== 'done').length;

    return {
      reached,
      interested,
      appointments,
      tasksCompleted,
      estimatedSpendUsd,
      pendingFollowups,
    };
  }, [filteredCalls, campaigns, actionRecords, orders, siteVisits, followupTasks]);

  const outcomeBreakdown = useMemo(() => {
    let interested = 0;
    let booked = 0;
    let callback = 0;
    let other = 0;
    for (const c of filteredCalls) {
      const txt = `${c.outcome || ''} ${c.intent || ''}`.toLowerCase();
      if (txt.includes('book') || txt.includes('visit') || txt.includes('order')) booked += 1;
      else if (txt.includes('callback')) callback += 1;
      else if (txt.includes('interest') || c.sentiment === 'positive') interested += 1;
      else other += 1;
    }
    return [
      { name: 'Interested', value: interested },
      { name: 'Booked', value: booked },
      { name: 'Callback', value: callback },
      { name: 'Other / No Answer', value: other },
    ];
  }, [filteredCalls]);

  const campaignPerformance = useMemo(() => {
    return campaigns
      .map((c) => {
        const contacted = c.attemptedCount || 0;
        const interested = (c.interestedCount || 0) + (c.convertedCount || 0);
        const rate = contacted > 0 ? Math.round((interested / contacted) * 100) : 0;
        return {
          id: c.id,
          name: c.name,
          shortName: c.name.length > 18 ? `${c.name.slice(0, 18)}…` : c.name,
          contacted,
          interested,
          rate,
        };
      })
      .sort((a, b) => b.interested - a.interested || b.contacted - a.contacted)
      .slice(0, 6);
  }, [campaigns]);

  const handleDownloadReport = () => {
    const lines = [
      ['Metric', 'Value'].join(','),
      ['Customers Reached', stats.reached].join(','),
      ['Showed Interest', stats.interested].join(','),
      ['Appointments Booked', stats.appointments].join(','),
      ['Tasks Completed', stats.tasksCompleted].join(','),
      ['Estimated Campaign Spend (USD)', `$${stats.estimatedSpendUsd.toFixed(2)}`].join(','),
      ['Pending Follow-ups', stats.pendingFollowups].join(','),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dialwise-business-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50 tracking-tight">
            Business Insights
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Clear answers on how your campaigns are reaching customers and driving real results.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-slate-100 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl">
            {[
              { id: '7d' as const, label: '7 Days' },
              { id: '30d' as const, label: '30 Days' },
              { id: 'all' as const, label: 'All Time' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                  period === p.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-50 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleDownloadReport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Download Report
          </button>
        </div>
      </div>

      {/* 6 Clear Business Outcome Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        {[
          { label: 'Customers Reached', value: stats.reached, icon: Users },
          { label: 'Showed Interest', value: stats.interested, icon: UserCheck },
          { label: 'Appointments Booked', value: stats.appointments, icon: CalendarCheck },
          { label: 'Tasks Completed', value: stats.tasksCompleted, icon: CheckCircle2 },
          {
            label: 'Estimated Spend',
            value: `$${stats.estimatedSpendUsd.toFixed(2)}`,
            icon: DollarSign,
          },
          { label: 'Pending Follow-ups', value: stats.pendingFollowups, icon: Clock },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5"
            >
              <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
                <span className="text-xs font-medium">{item.label}</span>
                <Icon className="w-4 h-4 text-teal-600 dark:text-teal-400" />
              </div>
              <div className="mt-2 text-2xl sm:text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-50">
                {item.value}
              </div>
            </div>
          );
        })}
      </div>

      {/* 2 Clean Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Best-Performing Campaigns
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customers contacted vs interested responses per campaign
            </p>
          </div>
          {campaignPerformance.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-500">
              Launch a campaign to see performance comparisons here.
            </div>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={campaignPerformance} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                  <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#94A3B8' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94A3B8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0F172A',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      fontSize: '12px',
                      color: '#F8FAFC',
                    }}
                  />
                  <Bar dataKey="contacted" name="Contacted" fill="#0D9488" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="interested" name="Interested" fill="#6366F1" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="lg:col-span-5 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 space-y-3">
          <div>
            <h2 className="text-base font-semibold font-display text-slate-900 dark:text-slate-100">
              Customer Outcomes
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              How customers responded across completed calls
            </p>
          </div>
          {filteredCalls.length === 0 ? (
            <div className="h-60 flex items-center justify-center text-xs text-slate-500">
              Completed call outcomes will display here.
            </div>
          ) : (
            <div className="h-64 flex flex-col justify-between">
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={outcomeBreakdown}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={44}
                      outerRadius={70}
                      paddingAngle={3}
                    >
                      {outcomeBreakdown.map((entry, index) => (
                        <Cell key={entry.name} fill={PIE_COLORS[index % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0F172A',
                        border: '1px solid #334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#F8FAFC',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                {outcomeBreakdown.map((item, idx) => (
                  <div key={item.name} className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      />
                      {item.name}
                    </span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
