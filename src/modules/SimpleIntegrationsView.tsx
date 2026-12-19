import React, { useState } from 'react';
import { toast } from 'sonner';
import {
  Briefcase,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  Globe,
  PhoneCall,
  Plug,
  ShoppingBag,
  Users,
  X,
} from 'lucide-react';
import { MarketplaceConnectorRecord } from '../types/dialwise';
import { ProviderDiagnosticsResponse } from '../hooks/useDialwiseData';
import { makeSafeId } from '../lib/firebase';

interface SimpleIntegrationsViewProps {
  connectors: MarketplaceConnectorRecord[];
  diagnostics: ProviderDiagnosticsResponse | null;
  canAccessDeveloperPortal: boolean;
  onSaveConnector: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDeleteConnector: (id: string) => Promise<void>;
  onEnterDeveloperPortal: () => void;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
}

const APP_CATALOG = [
  {
    slug: 'crm_leads',
    name: 'CRM & Leads',
    category: 'CRM' as const,
    desc: 'Sync leads and update customer notes automatically after every call.',
    icon: Users,
  },
  {
    slug: 'google_calendar',
    name: 'Google Calendar',
    category: 'Calendar' as const,
    desc: 'Let your AI assistant check openings and book customer appointments.',
    icon: Calendar,
  },
  {
    slug: 'business_website',
    name: 'Your Business Website',
    category: 'Communication' as const,
    desc: 'Add a friendly "Talk to Us" voice assistant button to your website.',
    icon: Globe,
  },
  {
    slug: 'excel_sheets',
    name: 'Excel & Google Sheets',
    category: 'CRM' as const,
    desc: 'Import customer spreadsheets and keep campaign results synced.',
    icon: FileSpreadsheet,
  },
  {
    slug: 'booking_systems',
    name: 'Booking & Appointments',
    category: 'Booking' as const,
    desc: 'Connect salon, clinic, restaurant, or fitness booking software.',
    icon: Calendar,
  },
  {
    slug: 'online_store',
    name: 'Online Store & Orders',
    category: 'E-Commerce' as const,
    desc: 'Send order updates, delivery confirmations, and customer check-ins.',
    icon: ShoppingBag,
  },
  {
    slug: 'hr_recruiting',
    name: 'HR & Recruiting Software',
    category: 'HRMS' as const,
    desc: 'Screen job applicants and schedule interviews with hiring managers.',
    icon: Briefcase,
  },
  {
    slug: 'custom_app',
    name: 'Custom Business App',
    category: 'Custom REST API' as const,
    desc: 'Connect your own internal tool or software to Dialwise.',
    icon: Plug,
  },
];

export function SimpleIntegrationsView({
  connectors,
  diagnostics,
  canAccessDeveloperPortal,
  onSaveConnector,
  onDeleteConnector,
  onEnterDeveloperPortal,
  onLogAudit,
}: SimpleIntegrationsViewProps) {
  const [configuringApp, setConfiguringApp] = useState<(typeof APP_CATALOG)[number] | null>(null);
  const [appUrl, setAppUrl] = useState('');
  const [saving, setSaving] = useState(false);

  const callingReady = Boolean(
    diagnostics?.providers.twilio.configured || diagnostics?.providers.exotel.configured
  );

  const findConnected = (slug: string) =>
    connectors.find((c) => c.connectorSlug === slug && c.status === 'connected');

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configuringApp) return;
    setSaving(true);
    try {
      const id = makeSafeId('conn');
      await onSaveConnector(id, {
        connectorSlug: configuringApp.slug,
        displayName: configuringApp.name,
        category: configuringApp.category,
        status: 'connected',
        endpointUrl: appUrl.trim() || '',
        authType: 'oauth2',
        scopes: ['contacts.read', 'events.write'],
        syncDirection: 'bidirectional',
        lastSyncAt: new Date().toISOString(),
      });
      await onLogAudit(
        'connect_app',
        'integration_connectors',
        `Connected business app "${configuringApp.name}".`,
        id
      );
      toast.success(`Connected ${configuringApp.name}!`);
      setAppUrl('');
      setConfiguringApp(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to connect app.');
    } finally {
      setSaving(false);
    }
  };

  const handleDisconnect = async (conn: MarketplaceConnectorRecord) => {
    await onDeleteConnector(conn.id);
    await onLogAudit(
      'disconnect_app',
      'integration_connectors',
      `Disconnected "${conn.displayName}".`,
      conn.id
    );
    toast.info(`Disconnected ${conn.displayName}.`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50 tracking-tight">
          Connect Your Apps
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
          Link the everyday business tools you already use so Dialwise can keep everything up to date automatically.
        </p>
      </div>

      {/* Calling Service Simple Status Banner */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-600/12 text-teal-600 dark:text-teal-400 flex items-center justify-center shrink-0">
            <PhoneCall className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Phone Calling Service
              </h2>
              <span
                className={`text-xs font-semibold ${
                  callingReady
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {callingReady ? 'Ready for Real Phone Calls' : 'Practice Mode Active'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 max-w-2xl">
              {callingReady
                ? 'Your calling service is connected. You can choose between Practice Calls and Real Phone Calls when launching campaigns.'
                : 'You can run unlimited Practice Calls right now. An administrator can connect a phone calling provider anytime from the Developer Portal.'}
            </p>
          </div>
        </div>

        {canAccessDeveloperPortal && (
          <button
            type="button"
            onClick={onEnterDeveloperPortal}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium rounded-lg whitespace-nowrap"
          >
            Manage in Developer Portal
          </button>
        )}
      </div>

      {/* Visual App Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {APP_CATALOG.map((app) => {
          const Icon = app.icon;
          const existing = findConnected(app.slug);
          return (
            <div
              key={app.slug}
              className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-teal-600 dark:text-teal-400 flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  {existing && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Connected
                    </span>
                  )}
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {app.name}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    {app.desc}
                  </p>
                </div>
              </div>

              <div>
                {existing ? (
                  <button
                    type="button"
                    onClick={() => handleDisconnect(existing)}
                    className="w-full py-2 text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg"
                  >
                    Disconnect
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAppUrl('');
                      setConfiguringApp(app);
                    }}
                    className="w-full py-2 text-xs font-semibold bg-teal-600 hover:bg-teal-500 text-white rounded-lg"
                  >
                    Connect
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Simple Guided Connect Modal */}
      {configuringApp && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConnect}
            className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-50">
                Connect {configuringApp.name}
              </h2>
              <button
                type="button"
                onClick={() => setConfiguringApp(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
              {configuringApp.desc}
            </p>
            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                App or Website Link (optional)
              </label>
              <input
                value={appUrl}
                onChange={(e) => setAppUrl(e.target.value)}
                placeholder="https://yourbusiness.com"
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfiguringApp(null)}
                className="px-4 py-2 text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold rounded-lg"
              >
                {saving ? 'Connecting…' : 'Confirm Connection'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
