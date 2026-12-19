import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  CheckCircle2,
  Link2,
  Plug,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { MarketplaceConnectorRecord } from '../types/dialwise';
import { makeSafeId } from '../lib/firebase';

interface MarketplaceViewProps {
  connectors: MarketplaceConnectorRecord[];
  onSaveConnector: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onDeleteConnector: (id: string) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
}

type ConnectorCategory = MarketplaceConnectorRecord['category'];

interface CatalogConnector {
  slug: string;
  name: string;
  category: ConnectorCategory;
  description: string;
  defaultAuth: MarketplaceConnectorRecord['authType'];
  defaultScopes: string[];
  sampleEndpoint: string;
}

const CATEGORIES: ('All' | ConnectorCategory)[] = [
  'All',
  'CRM',
  'ERP',
  'HRMS',
  'Booking',
  'Payments',
  'Calendar',
  'Support',
  'E-Commerce',
  'Communication',
  'Custom REST API',
  'Webhooks',
];

const CONNECTOR_CATALOG: CatalogConnector[] = [
  {
    slug: 'salesforce',
    name: 'Salesforce CRM',
    category: 'CRM',
    description: 'Sync leads, contacts, call transcripts, and disposition outcomes.',
    defaultAuth: 'oauth2',
    defaultScopes: ['contacts:read', 'leads:write', 'activities:write'],
    sampleEndpoint: 'https://your-instance.salesforce.com/services/data/v61.0',
  },
  {
    slug: 'hubspot',
    name: 'HubSpot CRM',
    category: 'CRM',
    description: 'Enroll lifecycle segments into AI voice campaigns and log call notes.',
    defaultAuth: 'oauth2',
    defaultScopes: ['crm.objects.contacts.read', 'crm.objects.deals.write'],
    sampleEndpoint: 'https://api.hubapi.com/crm/v3',
  },
  {
    slug: 'zoho_crm',
    name: 'Zoho CRM',
    category: 'CRM',
    description: 'Two-way lead qualification and follow-up synchronization.',
    defaultAuth: 'oauth2',
    defaultScopes: ['ZohoCRM.modules.ALL'],
    sampleEndpoint: 'https://www.zohoapis.in/crm/v6',
  },
  {
    slug: 'sap_s4hana',
    name: 'SAP S/4HANA ERP',
    category: 'ERP',
    description: 'Automate vendor purchase order updates, dealer follow-ups, and invoice status.',
    defaultAuth: 'api_key_secret_manager',
    defaultScopes: ['po:read', 'vendor:update'],
    sampleEndpoint: 'https://erp.example.com/sap/opu/odata',
  },
  {
    slug: 'tally_prime',
    name: 'TallyPrime / Accounting',
    category: 'ERP',
    description: 'Trigger polite payment reminder calls for overdue receivables.',
    defaultAuth: 'bearer_server_env',
    defaultScopes: ['receivables:read', 'payment_promise:write'],
    sampleEndpoint: 'https://connector.example.com/tally/v1',
  },
  {
    slug: 'workday',
    name: 'Workday HCM',
    category: 'HRMS',
    description: 'Screen job applicants and coordinate interview availability by phone.',
    defaultAuth: 'oauth2',
    defaultScopes: ['recruiting:read', 'interviews:write'],
    sampleEndpoint: 'https://wd5.myworkday.com/ccx/api/v1',
  },
  {
    slug: 'bamboohr',
    name: 'BambooHR',
    category: 'HRMS',
    description: 'Automate onboarding check-ins and candidate pre-screening calls.',
    defaultAuth: 'api_key_secret_manager',
    defaultScopes: ['applicants:read', 'notes:write'],
    sampleEndpoint: 'https://api.bamboohr.com/api/gateway.php',
  },
  {
    slug: 'calendly',
    name: 'Calendly',
    category: 'Booking',
    description: 'Book, reschedule, and remind customers of confirmed consultation slots.',
    defaultAuth: 'oauth2',
    defaultScopes: ['scheduled_events:read', 'invitees:write'],
    sampleEndpoint: 'https://api.calendly.com',
  },
  {
    slug: 'mindbody',
    name: 'Mindbody (Gyms & Salons)',
    category: 'Booking',
    description: 'Membership renewals, class bookings, and salon appointment reminders.',
    defaultAuth: 'api_key_secret_manager',
    defaultScopes: ['memberships:read', 'appointments:write'],
    sampleEndpoint: 'https://api.mindbodyonline.com/public/v6',
  },
  {
    slug: 'practo',
    name: 'Practo / Clinic HMS',
    category: 'Booking',
    description: 'Patient appointment confirmations, lab report alerts, and post-visit follow-ups.',
    defaultAuth: 'api_key_secret_manager',
    defaultScopes: ['appointments:read', 'patients:notify'],
    sampleEndpoint: 'https://api.practo.com/v1',
  },
  {
    slug: 'stripe',
    name: 'Stripe Billing',
    category: 'Payments',
    description: 'Send authorized payment links and recover failed subscription renewals.',
    defaultAuth: 'api_key_secret_manager',
    defaultScopes: ['payment_links:write', 'invoices:read'],
    sampleEndpoint: 'https://api.stripe.com/v1',
  },
  {
    slug: 'razorpay',
    name: 'Razorpay',
    category: 'Payments',
    description: 'Generate UPI/card payment links for renewals, fees, and COD-to-prepaid offers.',
    defaultAuth: 'api_key_secret_manager',
    defaultScopes: ['payment_links:write', 'subscriptions:read'],
    sampleEndpoint: 'https://api.razorpay.com/v1',
  },
  {
    slug: 'google_calendar',
    name: 'Google Calendar',
    category: 'Calendar',
    description: 'Check real-time team availability and create confirmed callback invites.',
    defaultAuth: 'oauth2',
    defaultScopes: ['calendar.events'],
    sampleEndpoint: 'https://www.googleapis.com/calendar/v3',
  },
  {
    slug: 'zendesk',
    name: 'Zendesk Support',
    category: 'Support',
    description: 'Resolve tickets over voice, log transcripts, and escalate urgent cases.',
    defaultAuth: 'oauth2',
    defaultScopes: ['tickets:read', 'tickets:write'],
    sampleEndpoint: 'https://your-subdomain.zendesk.com/api/v2',
  },
  {
    slug: 'freshdesk',
    name: 'Freshdesk',
    category: 'Support',
    description: 'Inbound/outbound support triage and automated CSAT voice surveys.',
    defaultAuth: 'api_key_secret_manager',
    defaultScopes: ['tickets:write', 'contacts:read'],
    sampleEndpoint: 'https://your-domain.freshdesk.com/api/v2',
  },
  {
    slug: 'shopify',
    name: 'Shopify',
    category: 'E-Commerce',
    description: 'COD verification calls, delivery confirmation, and abandoned cart recovery.',
    defaultAuth: 'oauth2',
    defaultScopes: ['read_orders', 'write_orders', 'read_customers'],
    sampleEndpoint: 'https://your-store.myshopify.com/admin/api/2025-01',
  },
  {
    slug: 'woocommerce',
    name: 'WooCommerce',
    category: 'E-Commerce',
    description: 'Order status voice updates, return coordination, and festive promotions.',
    defaultAuth: 'api_key_secret_manager',
    defaultScopes: ['orders:read', 'orders:write'],
    sampleEndpoint: 'https://your-store.com/wp-json/wc/v3',
  },
  {
    slug: 'whatsapp_business',
    name: 'WhatsApp Business Cloud',
    category: 'Communication',
    description: 'Send post-call brochures, location pins, and approved payment links.',
    defaultAuth: 'bearer_server_env',
    defaultScopes: ['messages:send'],
    sampleEndpoint: 'https://graph.facebook.com/v20.0',
  },
  {
    slug: 'slack',
    name: 'Slack Notifications',
    category: 'Communication',
    description: 'Alert human teams immediately on escalations, hot leads, or approvals.',
    defaultAuth: 'webhook_hmac',
    defaultScopes: ['chat:write'],
    sampleEndpoint: 'https://hooks.slack.com/services/...',
  },
  {
    slug: 'custom_rest_api',
    name: 'Custom REST API Connector',
    category: 'Custom REST API',
    description: 'Connect any internal ERP, hospital HMS, salon POS, or restaurant booking API.',
    defaultAuth: 'bearer_server_env',
    defaultScopes: ['custom:execute'],
    sampleEndpoint: 'https://api.yourbusiness.com/v1',
  },
  {
    slug: 'custom_webhook',
    name: 'Custom HMAC Webhook',
    category: 'Webhooks',
    description: 'Push signed real-time call transcripts and extracted intents to any HTTPS endpoint.',
    defaultAuth: 'webhook_hmac',
    defaultScopes: ['events:push'],
    sampleEndpoint: 'https://api.yourbusiness.com/webhooks/dialwise',
  },
];

export function MarketplaceView({
  connectors,
  onSaveConnector,
  onDeleteConnector,
  onLogAudit,
}: MarketplaceViewProps) {
  const [category, setCategory] = useState<'All' | ConnectorCategory>('All');
  const [search, setSearch] = useState('');
  const [configuring, setConfiguring] = useState<CatalogConnector | null>(null);
  const [endpointUrl, setEndpointUrl] = useState('');
  const [authType, setAuthType] = useState<MarketplaceConnectorRecord['authType']>('oauth2');
  const [syncDirection, setSyncDirection] =
    useState<MarketplaceConnectorRecord['syncDirection']>('bidirectional');
  const [scopesText, setScopesText] = useState('');
  const [saving, setSaving] = useState(false);

  const connectedMap = useMemo(() => {
    const map = new Map<string, MarketplaceConnectorRecord>();
    connectors.forEach((c) => map.set(c.connectorSlug, c));
    return map;
  }, [connectors]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return CONNECTOR_CATALOG.filter((item) => {
      if (category !== 'All' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  const openConfigure = (item: CatalogConnector) => {
    const existing = connectedMap.get(item.slug);
    setConfiguring(item);
    setEndpointUrl(existing?.endpointUrl || item.sampleEndpoint);
    setAuthType(existing?.authType || item.defaultAuth);
    setSyncDirection(existing?.syncDirection || 'bidirectional');
    setScopesText((existing?.scopes || item.defaultScopes).join(', '));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configuring) return;
    if (!endpointUrl.trim().startsWith('https://')) {
      toast.error('Connector endpoint must use HTTPS.');
      return;
    }
    setSaving(true);
    try {
      const existing = connectedMap.get(configuring.slug);
      const id = existing?.id || makeSafeId('conn');
      const scopes = scopesText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await onSaveConnector(id, {
        connectorSlug: configuring.slug,
        displayName: configuring.name,
        category: configuring.category,
        status: 'connected',
        endpointUrl: endpointUrl.trim(),
        authType,
        scopes,
        syncDirection,
        lastSyncAt: new Date().toISOString(),
      });
      await onLogAudit(
        'marketplace_connector_connected',
        'integration_connectors',
        `Connected ${configuring.name} (${configuring.category}) via ${authType}.`,
        id
      );
      toast.success(`Connected ${configuring.name}`);
      setConfiguring(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save connector.');
    } finally {
      setSaving(false);
    }
  };

  const handleDisconnect = async (rec: MarketplaceConnectorRecord) => {
    try {
      await onDeleteConnector(rec.id);
      await onLogAudit(
        'marketplace_connector_disconnected',
        'integration_connectors',
        `Disconnected ${rec.displayName}.`,
        rec.id
      );
      toast.info(`Disconnected ${rec.displayName}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to disconnect.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Universal Integration Marketplace
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Connect CRMs, ERPs, HRMS, booking systems, payment gateways, e-commerce stores, and custom REST APIs into reusable AI voice tools and workflows.
          </p>
        </div>
        <div className="text-xs font-mono text-teal-400 bg-[#111827] border border-slate-800 rounded-lg px-3 py-2">
          {connectors.length} Active Connector{connectors.length === 1 ? '' : 's'}
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium ${
                category === cat
                  ? 'bg-teal-600 text-white'
                  : 'bg-[#111827] border border-slate-800 text-slate-400 hover:text-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search connectors…"
            className="w-full bg-[#111827] border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100"
          />
        </div>
      </div>

      {/* Connector Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {filteredCatalog.map((item) => {
          const connected = connectedMap.get(item.slug);
          return (
            <div
              key={item.slug}
              className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-lg bg-[#0B1120] border border-slate-800 flex items-center justify-center text-teal-400">
                      <Plug className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-100">{item.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">{item.category}</div>
                    </div>
                  </div>
                  {connected && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-400">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Connected
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">{item.description}</p>
                {connected && (
                  <div className="text-[11px] font-mono text-slate-400 bg-[#0B1120] border border-slate-800 rounded px-2.5 py-1.5 truncate">
                    {connected.syncDirection} · {connected.endpointUrl}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-slate-800/80 text-xs">
                <button
                  type="button"
                  onClick={() => openConfigure(item)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-medium ${
                    connected
                      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                      : 'bg-teal-600 hover:bg-teal-500 text-white'
                  }`}
                >
                  {connected ? <Settings2 className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
                  {connected ? 'Configure' : 'Connect'}
                </button>
                {connected && (
                  <button
                    type="button"
                    onClick={() => handleDisconnect(connected)}
                    className="p-1.5 text-slate-500 hover:text-red-400 rounded"
                    title="Disconnect connector"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Configure Modal */}
      {configuring && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-lg bg-[#111827] border border-slate-700 rounded-2xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold font-display text-slate-50">
                  Configure {configuring.name}
                </h2>
                <p className="text-[11px] text-slate-400">{configuring.category} Connector</p>
              </div>
              <button
                type="button"
                onClick={() => setConfiguring(null)}
                className="p-1 text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-slate-400 mb-1">HTTPS Endpoint Base URL</label>
                <input
                  type="url"
                  required
                  value={endpointUrl}
                  onChange={(e) => setEndpointUrl(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-[11px]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Credential Strategy</label>
                  <select
                    value={authType}
                    onChange={(e) =>
                      setAuthType(e.target.value as MarketplaceConnectorRecord['authType'])
                    }
                    className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                  >
                    <option value="oauth2">OAuth 2.0 (Server Token Store)</option>
                    <option value="api_key_secret_manager">Secret Manager API Key</option>
                    <option value="bearer_server_env">Server Env Bearer Token</option>
                    <option value="webhook_hmac">Signed HMAC Webhook</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Sync Direction</label>
                  <select
                    value={syncDirection}
                    onChange={(e) =>
                      setSyncDirection(
                        e.target.value as MarketplaceConnectorRecord['syncDirection']
                      )
                    }
                    className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100"
                  >
                    <option value="bidirectional">Bidirectional</option>
                    <option value="inbound">Inbound Only</option>
                    <option value="outbound">Outbound Only</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-400 mb-1">Authorized Scopes (comma-separated)</label>
                <input
                  type="text"
                  value={scopesText}
                  onChange={(e) => setScopesText(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-slate-100 font-mono text-[11px]"
                />
              </div>

              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 text-[11px] text-slate-400 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
                <span>
                  Connector metadata and authorized scopes are stored in Firestore. Raw third-party secrets are kept exclusively in server-side environment variables or Secret Manager.
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfiguring(null)}
                className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-medium rounded-lg"
              >
                {saving ? 'Saving…' : 'Save & Connect'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
