import React from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  Code2,
  History,
  Home,
  LogOut,
  Megaphone,
  Moon,
  PhoneCall,
  Plug,
  Plus,
  Settings,
  Sun,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { NavModuleId } from '../types/dialwise';

interface SidebarProps {
  activeModule: NavModuleId;
  onSelect: (id: NavModuleId) => void;
  onCreateCampaign: () => void;
  onEnterDeveloperMode: () => void;
  canAccessDeveloperPortal: boolean;
  liveCallCount: number;
  attentionCount: number;
  userEmail: string;
  userDisplayName: string;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onSignOut: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeModule,
  onSelect,
  onCreateCampaign,
  onEnterDeveloperMode,
  canAccessDeveloperPortal,
  liveCallCount,
  attentionCount,
  userEmail,
  userDisplayName,
  theme,
  onToggleTheme,
  onSignOut,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: {
    id: NavModuleId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }[] = [
    { id: 'dashboard', label: 'Home', icon: Home },
    { id: 'campaigns', label: 'My Campaigns', icon: Megaphone, count: liveCallCount > 0 ? liveCallCount : undefined },
    { id: 'agents', label: 'AI Assistants', icon: Bot },
    { id: 'contacts', label: 'Customers & Contacts', icon: Users },
    { id: 'auto-calling', label: 'Automatic Calling', icon: Zap },
    { id: 'call-history', label: 'Call History', icon: History },
    { id: 'analytics', label: 'Business Insights', icon: BarChart3 },
    { id: 'integrations', label: 'Connect Your Apps', icon: Plug },
    { id: 'settings', label: 'Settings', icon: Settings, count: attentionCount > 0 ? attentionCount : undefined },
  ];

  const isNavActive = (itemId: NavModuleId) => {
    if (activeModule === itemId) return true;
    if (itemId === 'agents' && (activeModule === 'knowledge' || activeModule === 'playground')) return true;
    if (itemId === 'call-history' && activeModule === 'live-calls') return true;
    if (itemId === 'integrations' && activeModule === 'marketplace') return true;
    if (
      itemId === 'settings' &&
      ['organizations', 'approvals', 'compliance', 'team', 'usage-billing', 'business-actions'].includes(
        activeModule
      )
    ) {
      return true;
    }
    return false;
  };

  const handleNavClick = (id: NavModuleId) => {
    onSelect(id);
    onCloseMobile();
  };

  const sidebarContent = (
    <aside className="w-[248px] shrink-0 bg-white dark:bg-[#0F172A] border-r border-slate-200 dark:border-slate-800/90 flex flex-col h-full">
      {/* Brand Header */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/90 shrink-0">
        <button
          type="button"
          onClick={() => handleNavClick('dashboard')}
          className="flex items-center gap-2.5 text-left"
        >
          <div className="w-7 h-7 rounded-lg bg-teal-600 flex items-center justify-center text-white shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <span className="font-display font-bold text-base tracking-tight text-slate-900 dark:text-slate-50 whitespace-nowrap">
            Dialwise
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-md"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Prominent Primary Action */}
      <div className="px-3.5 pt-4 pb-2">
        <button
          type="button"
          onClick={() => {
            onCreateCampaign();
            onCloseMobile();
          }}
          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shadow-sm"
        >
          <Plus className="w-4 h-4 shrink-0" />
          Create Campaign
        </button>
      </div>

      {/* Clean 8-Item Main Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-1" aria-label="Main navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-[14px] font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-teal-600/12 text-teal-700 dark:text-teal-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-teal-600 dark:text-teal-400' : 'text-slate-400 dark:text-slate-500'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span className="font-mono text-xs tabular-nums text-teal-700 dark:text-teal-300 shrink-0">
                  {item.count}
                </span>
              )}
            </button>
          );
        })}

        {/* Active Live Calls shortcut only when calls are running */}
        {liveCallCount > 0 && (
          <div className="pt-3 mt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => handleNavClick('live-calls')}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors ${
                activeModule === 'live-calls'
                  ? 'bg-teal-600 text-white'
                  : 'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 hover:bg-teal-100 dark:hover:bg-teal-950'
              }`}
            >
              <span className="inline-flex items-center gap-2">
                <PhoneCall className="w-3.5 h-3.5" />
                Active Calls Now
              </span>
              <span className="font-mono tabular-nums">{liveCallCount}</span>
            </button>
          </div>
        )}
      </nav>

      {/* Footer: Theme Toggle, Separated Developer Portal Entry, Account */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800/90 space-y-2 shrink-0">
        {canAccessDeveloperPortal && (
          <button
            type="button"
            onClick={() => {
              onEnterDeveloperMode();
              onCloseMobile();
            }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60 transition-colors"
          >
            <Code2 className="w-3.5 h-3.5 shrink-0" />
            <span>Developer Portal</span>
          </button>
        )}

        <div className="flex items-center justify-between gap-2 px-2 py-1.5">
          <div className="min-w-0">
            <div className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
              {userDisplayName || userEmail}
            </div>
            <div className="text-[11px] text-slate-500 truncate">{userEmail}</div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <div className="hidden lg:block h-screen sticky top-0 shrink-0">{sidebarContent}</div>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
