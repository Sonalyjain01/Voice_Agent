import React, { useState } from 'react';
import { toast } from 'sonner';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  CheckCircle2,
  Code2,
  CreditCard,
  Database,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Package,
  Plug,
  RefreshCw,
  ScrollText,
  Settings,
  ShieldCheck,
  Users,
  Webhook,
} from 'lucide-react';
import { NavModuleId } from '../types/dialwise';
import { useDialwiseData } from '../hooks/useDialwiseData';
import type { PortalUser } from '../hooks/usePortalAuth';
import { DeveloperPortalView } from './DeveloperPortalView';
import { WidgetStudioView } from './WidgetStudioView';
import { DeveloperDocsView } from './DeveloperDocsView';
import { DatabaseConnectionsView } from './DatabaseConnectionsView';
import { AuditLogsView, IntegrationsView } from './GovernanceViews';
import { WorkflowBuilderView } from './WorkflowBuilderView';
import { BusinessActionCenterView, UsageBillingView } from './UniversalModulesView';

type DevTabId =
  | 'overview'
  | 'api-keys'
  | 'db-connections'
  | 'customer-sync'
  | 'widget-studio'
  | 'workflows'
  | 'docs'
  | 'sdks'
  | 'webhooks'
  | 'billing'
  | 'audit'
  | 'settings';

interface DeveloperConsoleShellProps {
  data: ReturnType<typeof useDialwiseData>;
  portalUser: PortalUser;
  portalFetch: (input: string, init?: RequestInit) => Promise<Response>;
  onSwitchToBusiness?: () => Promise<void>;
  onToggleMfa: (enabled: boolean) => Promise<void>;
  onVerifyEmail: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

const DEV_NAV: { id: DevTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'api-keys', label: 'My Applications', icon: KeyRound },
  { id: 'db-connections', label: 'Database Connections', icon: Database },
  { id: 'customer-sync', label: 'Customer Sync', icon: Users },
  { id: 'widget-studio', label: 'AI Assistants', icon: Bot },
  { id: 'workflows', label: 'Campaign Integrations', icon: GitBranch },
  { id: 'docs', label: 'API Documentation', icon: BookOpen },
  { id: 'sdks', label: 'SDK Downloads', icon: Package },
  { id: 'webhooks', label: 'Webhooks', icon: Webhook },
  { id: 'billing', label: 'Usage & Billing', icon: CreditCard },
  { id: 'audit', label: 'Logs & Activity', icon: ScrollText },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function DeveloperConsoleShell({
  data,
  portalUser,
  portalFetch,
  onSwitchToBusiness,
  onToggleMfa,
  onVerifyEmail,
  onSignOut,
}: DeveloperConsoleShellProps) {
  const [activeTab, setActiveTab] = useState<DevTabId>('overview');
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const ownerId = data.user?.uid || portalUser.orgId;
  const operatorEmail = portalUser.email;

  const handleLegacyNav = (mod: NavModuleId) => {
    if (mod === 'widget-studio') setActiveTab('widget-studio');
    else if (mod === 'dev-docs') setActiveTab('docs');
    else if (mod === 'developer-portal') setActiveTab('api-keys');
    else if (mod === 'integrations') setActiveTab('audit');
    else if (mod === 'workflows') setActiveTab('workflows');
    else if (mod === 'business-actions') setActiveTab('webhooks');
    else if (mod === 'audit-logs') setActiveTab('audit');
    else setActiveTab('overview');
  };

  return (
    <div className="dark min-h-screen bg-[#0B1120] text-slate-100 flex flex-col lg:flex-row">
      {/* Dedicated Sticky Developer Sidebar (All 12 Module 9 Sections) */}
      <aside className="w-full lg:w-[258px] lg:h-screen lg:sticky lg:top-0 shrink-0 bg-[#0F172A] border-b lg:border-b-0 lg:border-r border-slate-800 flex flex-col">
        <div className="h-14 px-4 flex items-center justify-between border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-indigo-600 flex items-center justify-center text-white shrink-0">
              <Code2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm text-slate-50 truncate">
                Dialwise Developer
              </div>
              <div className="text-[10px] font-mono text-indigo-400 truncate">
                {portalUser.orgName}
              </div>
            </div>
          </div>
        </div>

        {/* Strict Portal Separation: Switcher ONLY shown when user holds genuine Business membership */}
        {portalUser.hasBusinessAccess && onSwitchToBusiness && (
          <div className="p-3 border-b border-slate-800 shrink-0">
            <button
              type="button"
              onClick={onSwitchToBusiness}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium rounded-lg transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Switch to Business Portal
            </button>
          </div>
        )}

        <nav className="flex lg:flex-col overflow-x-auto lg:overflow-y-auto p-2.5 gap-1 flex-1">
          {DEV_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-indigo-600/20 text-indigo-300'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/60'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex items-center justify-between gap-2 p-3 border-t border-slate-800 shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-200 truncate">{portalUser.fullName}</div>
            <div className="text-[11px] font-mono text-slate-500 truncate">{portalUser.role}</div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            title="Sign out"
            className="p-1.5 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-md"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Technical Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 px-6 border-b border-slate-800 bg-[#0F172A]/85 backdrop-blur flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm font-semibold text-slate-100 truncate">
              {DEV_NAV.find((n) => n.id === activeTab)?.label}
            </span>
            <span className="hidden sm:inline text-xs font-mono text-slate-500">
              {portalUser.orgId}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                data.refreshAll();
                data.fetchServerStatus();
              }}
              disabled={data.loading}
              title="Refresh developer data"
              className="p-2 text-slate-400 hover:text-slate-100 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${data.loading ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="lg:hidden px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 rounded-lg"
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-[1440px] w-full mx-auto">
          {/* 1. OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold font-display text-slate-50">
                    Welcome, {portalUser.fullName}
                  </h1>
                  <p className="text-xs text-slate-400 mt-1">
                    Workspace: <strong className="text-slate-200">{portalUser.orgName}</strong> · Role:{' '}
                    <code className="text-indigo-300">{portalUser.role}</code>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveTab('api-keys')}
                    className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold rounded-lg"
                  >
                    Create Application
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('db-connections')}
                    className="px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg"
                  >
                    Connect Customer Database
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
                  <KeyRound className="w-5 h-5 text-indigo-400" />
                  <h2 className="text-sm font-semibold text-slate-100">1. Register Your Application</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Generate Sandbox and Production API keys with domain allowlists, least-privilege scopes, and rate limits.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('api-keys')}
                    className="text-xs font-medium text-indigo-400 hover:text-indigo-300"
                  >
                    Open My Applications →
                  </button>
                </div>

                <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
                  <Database className="w-5 h-5 text-teal-400" />
                  <h2 className="text-sm font-semibold text-slate-100">2. Connect Customer Database</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Link PostgreSQL, MySQL, MongoDB, Firebase, Supabase, or your website backend via server-side connectors or SDK events.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('db-connections')}
                    className="text-xs font-medium text-teal-400 hover:text-teal-300"
                  >
                    Configure Database Connector →
                  </button>
                </div>

                <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3">
                  <Package className="w-5 h-5 text-emerald-400" />
                  <h2 className="text-sm font-semibold text-slate-100">3. Sync & Trigger AI Calls via SDK</h2>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Use <code className="text-slate-200">dialwise.contacts.upsert()</code> and{' '}
                    <code className="text-slate-200">dialwise.events.publish()</code> from your backend to automate consent-verified calls.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('docs')}
                    className="text-xs font-medium text-emerald-400 hover:text-emerald-300"
                  >
                    View API & SDK Docs →
                  </button>
                </div>
              </div>

              <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-2 text-xs">
                <div className="font-semibold text-slate-100 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-400" />
                  Security & Portal Isolation Guarantees
                </div>
                <p className="text-slate-400 leading-relaxed">
                  Your Developer Portal session is isolated to organization <code className="text-slate-200">{portalUser.orgId}</code>. Private API keys and database credentials are masked after creation and never exposed to browser clients or separate business workspaces.
                </p>
              </div>
            </div>
          )}

          {/* 2. MY APPLICATIONS */}
          {activeTab === 'api-keys' && (
            <DeveloperPortalView
              ownerId={ownerId}
              operatorEmail={operatorEmail}
              developerApps={data.developerApps}
              developerWebhooks={data.developerWebhooks}
              onSaveApp={(id, payload) => data.createOwnedDoc('developer_apps', id, payload)}
              onUpdateApp={(id, patch) => data.updateOwnedDoc('developer_apps', id, patch)}
              onSaveWebhook={(id, payload) =>
                data.createOwnedDoc('developer_webhooks', id, payload)
              }
              onDeleteWebhook={(id) => data.deleteOwnedDoc('developer_webhooks', id)}
              onLogAudit={data.logAudit}
              onNavigate={handleLegacyNav}
            />
          )}

          {/* 3. DATABASE CONNECTIONS */}
          {activeTab === 'db-connections' && (
            <DatabaseConnectionsView
              initialMode="connections"
              portalFetch={portalFetch}
              developerApps={data.developerApps}
            />
          )}

          {/* 4. CUSTOMER SYNC */}
          {activeTab === 'customer-sync' && (
            <DatabaseConnectionsView
              initialMode="sync"
              portalFetch={portalFetch}
              developerApps={data.developerApps}
            />
          )}

          {/* 5. AI ASSISTANTS & EMBEDDED WIDGETS */}
          {activeTab === 'widget-studio' && (
            <WidgetStudioView
              ownerId={ownerId}
              developerApps={data.developerApps}
              agents={data.agents}
              voiceWidgets={data.voiceWidgets}
              onCreateWidget={(id, payload) => data.createOwnedDoc('voice_widgets', id, payload)}
              onDeleteWidget={(id) => data.deleteOwnedDoc('voice_widgets', id)}
              onLogAudit={data.logAudit}
              onNavigate={handleLegacyNav}
            />
          )}

          {/* 6. CAMPAIGN INTEGRATIONS & WORKFLOWS */}
          {activeTab === 'workflows' && (
            <WorkflowBuilderView
              ownerId={ownerId}
              activeOrg={data.activeOrg}
              orgSettings={data.orgSettings}
              diagnostics={data.diagnostics}
              workflows={data.workflows}
              agents={data.agents}
              contacts={data.contacts}
              knowledgeDocs={data.knowledgeDocs}
              suppressionList={data.suppressionList}
              onAutomationUpdate={data.setAutomationState}
              onCreateWorkflow={(id, payload) => data.createOwnedDoc('workflows', id, payload)}
              onUpdateWorkflow={(id, patch) => data.updateOwnedDoc('workflows', id, patch)}
              onDeleteWorkflow={(id) => data.deleteOwnedDoc('workflows', id)}
              onLogAudit={data.logAudit}
              onNavigate={handleLegacyNav}
            />
          )}

          {/* 7 & 8. API DOCUMENTATION & SDK DOWNLOADS */}
          {(activeTab === 'docs' || activeTab === 'sdks') && (
            <DeveloperDocsView
              key={activeTab}
              ownerId={ownerId}
              developerApps={data.developerApps}
              agents={data.agents}
            />
          )}

          {/* 9. WEBHOOKS & CUSTOM ACTIONS */}
          {activeTab === 'webhooks' && (
            <div className="space-y-6">
              <DeveloperPortalView
                ownerId={ownerId}
                operatorEmail={operatorEmail}
                developerApps={data.developerApps}
                developerWebhooks={data.developerWebhooks}
                onSaveApp={(id, payload) => data.createOwnedDoc('developer_apps', id, payload)}
                onUpdateApp={(id, patch) => data.updateOwnedDoc('developer_apps', id, patch)}
                onSaveWebhook={(id, payload) =>
                  data.createOwnedDoc('developer_webhooks', id, payload)
                }
                onDeleteWebhook={(id) => data.deleteOwnedDoc('developer_webhooks', id)}
                onLogAudit={data.logAudit}
                onNavigate={handleLegacyNav}
              />
              <BusinessActionCenterView
                activeOrg={data.activeOrg}
                businessActions={data.businessActions}
                actionRecords={data.actionRecords}
                orders={data.orders}
                siteVisits={data.siteVisits}
                vendors={data.vendors}
                purchaseOrders={data.purchaseOrders}
                onCreateActionDef={(id, payload) =>
                  data.createOwnedDoc('business_actions', id, payload)
                }
                onUpdateActionDef={(id, patch) => data.updateOwnedDoc('business_actions', id, patch)}
                onDeleteActionDef={(id) => data.deleteOwnedDoc('business_actions', id)}
                onCreateActionRecord={(id, payload) =>
                  data.createOwnedDoc('action_records', id, payload)
                }
                onCreateApproval={(id, payload) => data.createOwnedDoc('approvals', id, payload)}
                onCreateOrder={(id, payload) => data.createOwnedDoc('orders', id, payload)}
                onUpdateOrder={(id, patch) => data.updateOwnedDoc('orders', id, patch)}
                onDeleteOrder={(id) => data.deleteOwnedDoc('orders', id)}
                onCreateVisit={(id, payload) => data.createOwnedDoc('site_visits', id, payload)}
                onUpdateVisit={(id, patch) => data.updateOwnedDoc('site_visits', id, patch)}
                onDeleteVisit={(id) => data.deleteOwnedDoc('site_visits', id)}
                onCreateVendor={(id, payload) => data.createOwnedDoc('vendors', id, payload)}
                onUpdateVendor={(id, patch) => data.updateOwnedDoc('vendors', id, patch)}
                onDeleteVendor={(id) => data.deleteOwnedDoc('vendors', id)}
                onCreatePO={(id, payload) => data.createOwnedDoc('purchase_orders', id, payload)}
                onUpdatePO={(id, patch) => data.updateOwnedDoc('purchase_orders', id, patch)}
                onDeletePO={(id) => data.deleteOwnedDoc('purchase_orders', id)}
                onLogAudit={data.logAudit}
              />
            </div>
          )}

          {/* 10. USAGE & BILLING */}
          {activeTab === 'billing' && (
            <UsageBillingView
              organizations={data.organizations}
              calls={data.allCalls}
              workflows={data.workflows}
              actionRecords={data.actionRecords}
              developerApps={data.developerApps}
              voiceWidgets={data.voiceWidgets}
            />
          )}

          {/* 11. LOGS & ACTIVITY + CALLING DIAGNOSTICS */}
          {activeTab === 'audit' && (
            <div className="space-y-6">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowDiagnostics(false)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                    !showDiagnostics
                      ? 'bg-indigo-600 text-white'
                      : 'bg-[#111827] text-slate-400 hover:text-slate-100'
                  }`}
                >
                  Activity & Audit Logs
                </button>
                <button
                  type="button"
                  onClick={() => setShowDiagnostics(true)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                    showDiagnostics
                      ? 'bg-indigo-600 text-white'
                      : 'bg-[#111827] text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <Plug className="w-3.5 h-3.5" />
                  Telephony & Voice Diagnostics
                </button>
              </div>
              {showDiagnostics ? (
                <IntegrationsView
                  diagnostics={data.diagnostics}
                  onRefreshStatus={data.fetchServerStatus}
                />
              ) : (
                <AuditLogsView auditLogs={data.auditLogs} />
              )}
            </div>
          )}

          {/* 12. DEVELOPER ACCOUNT & SECURITY SETTINGS */}
          {activeTab === 'settings' && (
            <div className="max-w-2xl space-y-5">
              <div>
                <h1 className="text-xl font-semibold font-display text-slate-50">
                  Developer Account & Security Settings
                </h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  Manage your developer workspace profile, multi-factor authentication, and verified identity.
                </p>
              </div>

              <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="text-slate-500">Full Name</div>
                    <div className="text-slate-100 font-medium mt-0.5">{portalUser.fullName}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Email</div>
                    <div className="text-slate-100 font-mono mt-0.5">{portalUser.email}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Organization / Workspace</div>
                    <div className="text-slate-100 font-medium mt-0.5">{portalUser.orgName}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Assigned Developer Role</div>
                    <div className="text-indigo-300 font-mono mt-0.5">{portalUser.role}</div>
                  </div>
                </div>
              </div>

              <div className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4 text-xs">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-slate-100">Email Verification</div>
                    <div className="text-slate-400 mt-0.5">
                      {portalUser.emailVerified
                        ? 'Your developer email is verified.'
                        : 'Verify your developer email to enable production API key issuance.'}
                    </div>
                  </div>
                  {portalUser.emailVerified ? (
                    <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                      <CheckCircle2 className="w-4 h-4" /> Verified
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await onVerifyEmail();
                        toast.success('Email marked verified.');
                      }}
                      className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white font-medium rounded-lg"
                    >
                      Verify Now
                    </button>
                  )}
                </div>

                <div className="border-t border-slate-800 pt-4 flex items-center justify-between gap-4">
                  <div>
                    <div className="font-semibold text-slate-100">Multi-Factor Authentication (MFA)</div>
                    <div className="text-slate-400 mt-0.5">
                      Protect API key rotation and database connector changes with MFA.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await onToggleMfa(!portalUser.mfaEnabled);
                      toast.success(portalUser.mfaEnabled ? 'MFA disabled.' : 'MFA enabled.');
                    }}
                    className={`px-3 py-1.5 rounded-lg font-medium ${
                      portalUser.mfaEnabled
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/40'
                        : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                    }`}
                  >
                    {portalUser.mfaEnabled ? 'MFA Enabled (Disable)' : 'Enable MFA'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
