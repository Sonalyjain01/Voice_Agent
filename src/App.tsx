import React, { useEffect, useMemo, useState } from 'react';
import { Toaster, toast } from 'sonner';
import {
  HelpCircle,
  Menu,
  PhoneCall,
  RefreshCw,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Sidebar } from './components/Sidebar';
import { OnboardingWizard } from './components/OnboardingWizard';
import { CreateCampaignWizard } from './components/CreateCampaignWizard';
import { DialwiseGuide } from './components/DialwiseGuide';
import { useDialwiseData } from './hooks/useDialwiseData';
import { usePortalAuth, type PortalType } from './hooks/usePortalAuth';
import { signInWithGoogle, signOutUser } from './lib/firebase';
import { NavModuleId } from './types/dialwise';
import { DashboardView } from './modules/DashboardView';
import { SimpleCampaignsView } from './modules/SimpleCampaignsView';
import { SimpleAssistantsView } from './modules/SimpleAssistantsView';
import { SimpleContactsView } from './modules/SimpleContactsView';
import { SimpleLiveCallsView } from './modules/SimpleLiveCallsView';
import { CallHistoryView } from './modules/CallHistoryView';
import { SimpleInsightsView } from './modules/SimpleInsightsView';
import { SimpleIntegrationsView } from './modules/SimpleIntegrationsView';
import { SimpleSettingsView } from './modules/SimpleSettingsView';
import { BusinessAutoCallingView } from './modules/BusinessAutoCallingView';
import { DeveloperConsoleShell } from './modules/DeveloperConsoleShell';
import { DialwiseLandingView, PortalAuthFormView } from './modules/PortalAuthViews';

const PAGE_TITLES: Partial<Record<NavModuleId, string>> = {
  dashboard: 'Home',
  campaigns: 'My Campaigns',
  agents: 'AI Assistants',
  knowledge: 'AI Assistants',
  playground: 'AI Assistants',
  contacts: 'Customers & Contacts',
  'auto-calling': 'Automatic Calling',
  'live-calls': 'Active Calls',
  'call-history': 'Call History',
  analytics: 'Business Insights',
  integrations: 'Connect Your Apps',
  marketplace: 'Connect Your Apps',
  settings: 'Settings',
};

function DialwiseShell() {
  const portalAuth = usePortalAuth();
  const data = useDialwiseData();
  const [activeModule, setActiveModule] = useState<NavModuleId>('dashboard');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('dialwise_theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('dialwise_theme', theme);
  }, [theme]);

  // Enforce strict route <-> active portal synchronization when authenticated
  useEffect(() => {
    if (!portalAuth.authReady || !portalAuth.portalUser) return;
    const userPortal = portalAuth.portalUser.portal;
    const p = portalAuth.pathname;
    if (userPortal === 'business' && (p === '/' || p.startsWith('/developer') || p === '/business/login' || p === '/business/register')) {
      portalAuth.navigate('/business/dashboard', true);
    } else if (userPortal === 'developer' && (p === '/' || p.startsWith('/business') || p === '/developer/login' || p === '/developer/register')) {
      portalAuth.navigate('/developer/dashboard', true);
    }
  }, [portalAuth.authReady, portalAuth.portalUser, portalAuth.pathname, portalAuth.navigate]);

  const activeLiveCount = useMemo(
    () =>
      data.liveCalls.filter(
        (c) => !['COMPLETED', 'FAILED', 'CANCELLED', 'BUSY', 'NO_ANSWER'].includes(c.status)
      ).length,
    [data.liveCalls]
  );

  const attentionCount = useMemo(() => {
    const pendingApprovals = data.approvals.filter((a) => a.status === 'pending').length;
    const openTasks = data.followupTasks.filter((t) => t.status !== 'done').length;
    return pendingApprovals + openTasks;
  }, [data.approvals, data.followupTasks]);

  // Strict RBAC: Only users with genuine Developer Portal membership see the switcher
  const canAccessDeveloperPortal = Boolean(portalAuth.portalUser?.hasDeveloperAccess);

  const handleGoogleContinue = async (targetPortal: PortalType) => {
    const cred = await signInWithGoogle();
    const fbUser = cred.user;
    if (!fbUser || !fbUser.email) {
      throw new Error('Google sign-in did not return an email address.');
    }
    await portalAuth.syncFirebaseSession({
      uid: fbUser.uid,
      email: fbUser.email,
      displayName: fbUser.displayName || fbUser.email.split('@')[0],
      portal: targetPortal,
    });
    toast.success(
      targetPortal === 'business'
        ? 'Signed in to Dialwise Business Portal.'
        : 'Signed in to Dialwise Developer Portal.'
    );
  };

  const handleSignOutAll = async () => {
    await portalAuth.logout();
    if (data.user) {
      await signOutUser().catch(() => undefined);
    }
    toast.success('Signed out securely.');
  };

  if (!portalAuth.authReady || !data.authReady) {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-300 flex items-center justify-center">
        <div className="text-sm text-slate-400">Opening Dialwise…</div>
      </div>
    );
  }

  // Unauthenticated Routes: Landing + Dedicated Business/Developer Registration & Login
  if (!portalAuth.portalUser) {
    const p = portalAuth.pathname;
    if (p === '/business/register') {
      return (
        <PortalAuthFormView
          portal="business"
          mode="register"
          onNavigate={portalAuth.navigate}
          onRegisterBusiness={portalAuth.registerBusiness}
          onLoginBusiness={portalAuth.loginBusiness}
          onRegisterDeveloper={portalAuth.registerDeveloper}
          onLoginDeveloper={portalAuth.loginDeveloper}
          onRequestPasswordReset={portalAuth.requestPasswordReset}
          onGoogleContinue={handleGoogleContinue}
        />
      );
    }
    if (p === '/business/login' || p === '/business/dashboard') {
      return (
        <PortalAuthFormView
          portal="business"
          mode="login"
          onNavigate={portalAuth.navigate}
          onRegisterBusiness={portalAuth.registerBusiness}
          onLoginBusiness={portalAuth.loginBusiness}
          onRegisterDeveloper={portalAuth.registerDeveloper}
          onLoginDeveloper={portalAuth.loginDeveloper}
          onRequestPasswordReset={portalAuth.requestPasswordReset}
          onGoogleContinue={handleGoogleContinue}
        />
      );
    }
    if (p === '/developer/register') {
      return (
        <PortalAuthFormView
          portal="developer"
          mode="register"
          onNavigate={portalAuth.navigate}
          onRegisterBusiness={portalAuth.registerBusiness}
          onLoginBusiness={portalAuth.loginBusiness}
          onRegisterDeveloper={portalAuth.registerDeveloper}
          onLoginDeveloper={portalAuth.loginDeveloper}
          onRequestPasswordReset={portalAuth.requestPasswordReset}
          onGoogleContinue={handleGoogleContinue}
        />
      );
    }
    if (p === '/developer/login' || p === '/developer/dashboard') {
      return (
        <PortalAuthFormView
          portal="developer"
          mode="login"
          onNavigate={portalAuth.navigate}
          onRegisterBusiness={portalAuth.registerBusiness}
          onLoginBusiness={portalAuth.loginBusiness}
          onRegisterDeveloper={portalAuth.registerDeveloper}
          onLoginDeveloper={portalAuth.loginDeveloper}
          onRequestPasswordReset={portalAuth.requestPasswordReset}
          onGoogleContinue={handleGoogleContinue}
        />
      );
    }
    return <DialwiseLandingView onNavigate={portalAuth.navigate} />;
  }

  // Authenticated Developer Portal (Completely Separate Experience)
  if (portalAuth.portalUser.portal === 'developer') {
    return (
      <DeveloperConsoleShell
        data={data}
        portalUser={portalAuth.portalUser}
        portalFetch={portalAuth.portalFetch}
        onSwitchToBusiness={
          portalAuth.portalUser.hasBusinessAccess
            ? async () => {
                await portalAuth.switchPortal({ portal: 'business' });
              }
            : undefined
        }
        onToggleMfa={portalAuth.toggleMfa}
        onVerifyEmail={portalAuth.verifyEmail}
        onSignOut={handleSignOutAll}
      />
    );
  }

  // Authenticated Business Portal (Simplified, Non-Technical Experience)
  const portalUser = portalAuth.portalUser;
  const ownerId = data.user?.uid || portalUser.orgId;
  const userDisplayName = portalUser.fullName || data.profile?.displayName || data.user?.displayName || '';
  const userEmail = portalUser.email || data.user?.email || '';
  const businessDisplayName =
    data.activeOrg?.name || portalUser.orgName || data.orgSettings?.orgName || 'My Business';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex">
      <Sidebar
        activeModule={activeModule}
        onSelect={setActiveModule}
        onCreateCampaign={() => setWizardOpen(true)}
        onEnterDeveloperMode={async () => {
          try {
            await portalAuth.switchPortal({ portal: 'developer' });
          } catch (err) {
            toast.error(err instanceof Error ? err.message : 'Developer Portal access requires a developer account.');
          }
        }}
        canAccessDeveloperPortal={canAccessDeveloperPortal}
        liveCallCount={activeLiveCount}
        attentionCount={attentionCount}
        userEmail={userEmail}
        userDisplayName={userDisplayName}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onSignOut={handleSignOutAll}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Single-Row Business Top Bar */}
        <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800/90 bg-white/85 dark:bg-[#0F172A]/85 backdrop-blur flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              {PAGE_TITLES[activeModule] || 'Dialwise'}
            </span>
            <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 truncate">
              · {businessDisplayName}
            </span>
            {data.organizations.length > 1 && (
              <select
                aria-label="Switch business workspace"
                value={data.activeOrgId}
                onChange={(e) => data.setActiveOrgId(e.target.value)}
                className="hidden sm:block bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-800 dark:text-slate-200 max-w-[200px] truncate"
              >
                <option value="all">All Businesses ({data.organizations.length})</option>
                {data.organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => data.refreshAll()}
              disabled={data.loading}
              title="Refresh data"
              aria-label="Refresh data"
              className="p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${data.loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={() => setGuideOpen((v) => !v)}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
            >
              <HelpCircle className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
              Help
            </button>

            {activeLiveCount > 0 && activeModule !== 'live-calls' && (
              <button
                type="button"
                onClick={() => setActiveModule('live-calls')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                Active Calls ({activeLiveCount})
              </button>
            )}
          </div>
        </header>

        {/* Main Screen Workspace */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1320px] w-full mx-auto">
          {activeModule === 'dashboard' && (
            <DashboardView
              activeOrg={data.activeOrg}
              userDisplayName={userDisplayName}
              agents={data.agents}
              contacts={data.contacts}
              campaigns={data.campaigns}
              calls={data.calls}
              liveCalls={data.liveCalls}
              actionRecords={data.actionRecords}
              orders={data.orders}
              siteVisits={data.siteVisits}
              approvals={data.approvals}
              followupTasks={data.followupTasks}
              diagnostics={data.diagnostics}
              seeding={data.seeding}
              onStartOnboarding={() => setOnboardingOpen(true)}
              onCreateCampaign={() => setWizardOpen(true)}
              onSeedStarter={data.seedStarterWorkspace}
              onNavigate={setActiveModule}
            />
          )}

          {activeModule === 'campaigns' && (
            <SimpleCampaignsView
              ownerId={ownerId}
              campaigns={data.campaigns}
              contacts={data.contacts}
              agents={data.agents}
              calls={data.calls}
              knowledgeDocs={data.knowledgeDocs}
              suppressionList={data.suppressionList}
              orgSettings={data.orgSettings}
              diagnostics={data.diagnostics}
              onAutomationUpdate={data.setAutomationState}
              onCreateCampaign={(id, payload) => data.createOwnedDoc('campaigns', id, payload)}
              onUpdateCampaign={(id, patch) => data.updateOwnedDoc('campaigns', id, patch)}
              onDeleteCampaign={(id) => data.deleteOwnedDoc('campaigns', id)}
              onLogAudit={data.logAudit}
              onOpenWizard={() => setWizardOpen(true)}
              onNavigate={setActiveModule}
            />
          )}

          {(activeModule === 'agents' ||
            activeModule === 'knowledge' ||
            activeModule === 'playground') && (
            <SimpleAssistantsView
              key={activeModule}
              businessName={businessDisplayName}
              agents={data.agents}
              campaigns={data.campaigns}
              knowledgeDocs={data.knowledgeDocs}
              geminiConfigured={Boolean(data.diagnostics?.providers.geminiLive.configured)}
              initialTab={
                activeModule === 'knowledge'
                  ? 'business-info'
                  : activeModule === 'playground'
                    ? 'test'
                    : 'assistants'
              }
              onCreateAgent={(id, payload) => data.createOwnedDoc('agents', id, payload)}
              onUpdateAgent={(id, patch) => data.updateOwnedDoc('agents', id, patch)}
              onDeleteAgent={(id) => data.deleteOwnedDoc('agents', id)}
              onCreateKnowledgeDoc={(id, payload) =>
                data.createOwnedDoc('knowledge_docs', id, payload)
              }
              onDeleteKnowledgeDoc={(id) => data.deleteOwnedDoc('knowledge_docs', id)}
              onPersistSideEffect={data.persistToolSideEffect}
              onLogAudit={data.logAudit}
            />
          )}

          {activeModule === 'contacts' && (
            <SimpleContactsView
              contacts={data.contacts}
              calls={data.calls}
              suppressionList={data.suppressionList}
              onCreateContact={(id, payload) => data.createOwnedDoc('contacts', id, payload)}
              onUpdateContact={(id, patch) => data.updateOwnedDoc('contacts', id, patch)}
              onDeleteContact={(id) => data.deleteOwnedDoc('contacts', id)}
              onAddSuppression={(id, payload) =>
                data.createOwnedDoc('suppression_list', id, payload, false)
              }
              onLogCompliance={data.logComplianceEvent}
              onLogAudit={data.logAudit}
            />
          )}

          {activeModule === 'auto-calling' && (
            <BusinessAutoCallingView
              portalFetch={portalAuth.portalFetch}
              agents={data.agents}
              onRefreshLiveCalls={() => data.refreshAll()}
            />
          )}

          {activeModule === 'live-calls' && (
            <SimpleLiveCallsView
              ownerId={ownerId}
              operatorEmail={userEmail}
              liveCalls={data.liveCalls}
              contacts={data.contacts}
              agents={data.agents}
              knowledgeDocs={data.knowledgeDocs}
              suppressionList={data.suppressionList}
              orgSettings={data.orgSettings}
              diagnostics={data.diagnostics}
              onSaveCompletedCall={data.saveCompletedLiveCall}
              onCreateFollowupTask={(id, payload) =>
                data.createOwnedDoc('followup_tasks', id, payload)
              }
              onLogCompliance={data.logComplianceEvent}
              onLogAudit={data.logAudit}
            />
          )}

          {activeModule === 'call-history' && (
            <CallHistoryView
              calls={data.calls}
              agents={data.agents}
              onUpdateCall={(id, patch) => data.updateOwnedDoc('calls', id, patch)}
              onNavigate={setActiveModule}
            />
          )}

          {activeModule === 'analytics' && (
            <SimpleInsightsView
              calls={data.calls}
              campaigns={data.campaigns}
              actionRecords={data.actionRecords}
              orders={data.orders}
              siteVisits={data.siteVisits}
              followupTasks={data.followupTasks}
            />
          )}

          {(activeModule === 'integrations' || activeModule === 'marketplace') && (
            <SimpleIntegrationsView
              connectors={data.marketplaceConnectors}
              diagnostics={data.diagnostics}
              canAccessDeveloperPortal={canAccessDeveloperPortal}
              onSaveConnector={(id, payload) =>
                data.createOwnedDoc('integration_connectors', id, payload)
              }
              onDeleteConnector={(id) => data.deleteOwnedDoc('integration_connectors', id)}
              onEnterDeveloperPortal={() => {
                portalAuth.switchPortal({ portal: 'developer' }).catch(() => undefined);
              }}
              onLogAudit={data.logAudit}
            />
          )}

          {(activeModule === 'settings' ||
            activeModule === 'organizations' ||
            activeModule === 'approvals' ||
            activeModule === 'compliance' ||
            activeModule === 'team' ||
            activeModule === 'usage-billing' ||
            activeModule === 'business-actions') && (
            <SimpleSettingsView
              ownerId={ownerId}
              operatorEmail={userEmail}
              orgSettings={data.orgSettings}
              organizations={data.organizations}
              activeOrgId={data.activeOrgId}
              approvals={data.approvals}
              followupTasks={data.followupTasks}
              suppressionList={data.suppressionList}
              teamMembers={data.teamMembers}
              calls={data.calls}
              onSelectOrg={data.setActiveOrgId}
              onStartOnboarding={() => setOnboardingOpen(true)}
              onSaveSettings={(id, isNew, payload) =>
                isNew
                  ? data.createOwnedDoc('org_settings', id, payload)
                  : data.updateOwnedDoc('org_settings', id, payload)
              }
              onDecideApproval={(id, patch) => data.updateOwnedDoc('approvals', id, patch)}
              onUpdateTask={(id, patch) => data.updateOwnedDoc('followup_tasks', id, patch)}
              onAddSuppression={(id, payload) =>
                data.createOwnedDoc('suppression_list', id, payload, false)
              }
              onDeleteSuppression={(id) => data.deleteOwnedDoc('suppression_list', id)}
              onLogAudit={data.logAudit}
            />
          )}
        </main>
      </div>

      {/* Guided First-Time Business Setup Wizard */}
      <OnboardingWizard
        open={onboardingOpen}
        seeding={data.seeding}
        onClose={() => setOnboardingOpen(false)}
        onProvisionIndustry={data.provisionIndustryOrganization}
        onLaunchCampaignWizard={() => setWizardOpen(true)}
      />

      {/* 5-Step Guided Campaign Creation Wizard */}
      <CreateCampaignWizard
        open={wizardOpen}
        ownerId={ownerId}
        operatorEmail={userEmail}
        businessName={businessDisplayName}
        contacts={data.contacts}
        agents={data.agents}
        knowledgeDocs={data.knowledgeDocs}
        suppressionList={data.suppressionList}
        orgSettings={data.orgSettings}
        diagnostics={data.diagnostics}
        onCreateContact={(id, payload) => data.createOwnedDoc('contacts', id, payload)}
        onCreateAgent={(id, payload) => data.createOwnedDoc('agents', id, payload)}
        onCreateCampaign={(id, payload) => data.createOwnedDoc('campaigns', id, payload)}
        onAutomationUpdate={data.setAutomationState}
        onLogAudit={data.logAudit}
        onClose={() => setWizardOpen(false)}
        onNavigate={setActiveModule}
      />

      {/* Friendly In-App Dialwise Guide Copilot */}
      <DialwiseGuide
        open={guideOpen}
        onToggle={() => setGuideOpen((v) => !v)}
        campaigns={data.campaigns}
        agents={data.agents}
        contacts={data.contacts}
        calls={data.calls}
        onCreateCampaign={() => setWizardOpen(true)}
        onNavigate={setActiveModule}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DialwiseShell />
      <Toaster theme="system" position="bottom-right" richColors />
    </ErrorBoundary>
  );
}
