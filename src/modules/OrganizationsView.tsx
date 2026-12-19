import React, { useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Globe,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  UNIVERSAL_INDUSTRY_BLUEPRINTS,
  buildCustomIndustryBlueprint,
  type IndustryBlueprint,
} from '../lib/industryTemplates';
import { NavModuleId, Organization } from '../types/dialwise';

interface OrganizationsViewProps {
  organizations: Organization[];
  activeOrgId: string;
  seeding: boolean;
  onSelectOrg: (orgId: string) => void;
  onProvisionIndustry: (blueprint: IndustryBlueprint, customOrgName?: string) => Promise<string | null>;
  onDeleteOrg: (orgId: string) => Promise<void>;
  onResetWorkspace: () => Promise<void>;
  onNavigate: (mod: NavModuleId) => void;
}

export function OrganizationsView({
  organizations,
  activeOrgId,
  seeding,
  onSelectOrg,
  onProvisionIndustry,
  onDeleteOrg,
  onResetWorkspace,
  onNavigate,
}: OrganizationsViewProps) {
  const [customIndustry, setCustomIndustry] = useState('');
  const [customOrgName, setCustomOrgName] = useState('');
  const [launchingId, setLaunchingId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleLaunchBlueprint = async (bp: IndustryBlueprint) => {
    setLaunchingId(bp.id);
    try {
      const createdId = await onProvisionIndustry(bp);
      if (createdId) {
        onNavigate('workflows');
      }
    } finally {
      setLaunchingId(null);
    }
  };

  const handleCreateCustomIndustry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customIndustry.trim() || !customOrgName.trim()) {
      toast.error('Enter both an industry name and organization name.');
      return;
    }
    const bp = buildCustomIndustryBlueprint(customIndustry.trim(), customOrgName.trim());
    setLaunchingId('custom');
    try {
      const createdId = await onProvisionIndustry(bp, customOrgName.trim());
      if (createdId) {
        setCustomIndustry('');
        setCustomOrgName('');
        onNavigate('dashboard');
      }
    } finally {
      setLaunchingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Organizations & Industry Workspaces
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Multi-tenant workspace isolation — switch between active organizations or launch any industry in one click without code changes
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Demo Workspace
            </button>
          ) : (
            <div className="flex items-center gap-2 bg-red-950/40 border border-red-800/60 px-3 py-1.5 rounded-lg">
              <span className="text-xs text-red-200">Clear all demo orgs & records?</span>
              <button
                type="button"
                disabled={seeding}
                onClick={async () => {
                  await onResetWorkspace();
                  setConfirmReset(false);
                }}
                className="px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white text-xs rounded"
              >
                Confirm Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2 py-1 text-xs text-slate-300 hover:text-white"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Active Tenant Workspaces */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold font-display text-slate-100">
              Active Tenant Organizations ({organizations.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Selecting an organization filters Agents, Knowledge, Contacts, Workflows, Campaigns, Calls, and Actions to that tenant.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSelectOrg('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors ${
              activeOrgId === 'all'
                ? 'bg-teal-600 text-white'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
            }`}
          >
            All Organizations
          </button>
        </div>

        {organizations.length === 0 ? (
          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-6 text-center text-xs text-slate-400">
            No tenant organizations created yet. Launch any of the 12 industries below or define a custom industry.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {organizations.map((org) => {
              const active = activeOrgId === org.id;
              return (
                <div
                  key={org.id}
                  className={`p-4 rounded-xl border transition-colors flex flex-col justify-between gap-3 ${
                    active
                      ? 'bg-teal-950/20 border-teal-500/70'
                      : 'bg-[#0B1120] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-100 truncate">
                          {org.name}
                        </div>
                        <div className="text-[11px] font-mono text-teal-400 mt-0.5">
                          {org.industry}
                        </div>
                      </div>
                      {active && <CheckCircle2 className="w-4 h-4 text-teal-400 shrink-0" />}
                    </div>
                    {org.description && (
                      <p className="text-xs text-slate-400 line-clamp-2">{org.description}</p>
                    )}
                    <div className="text-[11px] font-mono text-slate-500 pt-1">
                      {org.callingWindowStart}–{org.callingWindowEnd} · {org.timezone}
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectOrg(org.id);
                        toast.success(`Switched active tenant to ${org.name}`);
                      }}
                      className={`px-3 py-1.5 text-xs font-medium rounded-lg ${
                        active
                          ? 'bg-teal-600/20 text-teal-300'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                      }`}
                    >
                      {active ? 'Active Workspace' : 'Switch Tenant'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteOrg(org.id);
                        if (active) onSelectOrg('all');
                        toast.info(`Deleted organization ${org.name}`);
                      }}
                      title="Delete organization"
                      className="p-1.5 text-slate-500 hover:text-red-400 rounded"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Zero-Code Custom Industry Creator */}
      <form
        onSubmit={handleCreateCustomIndustry}
        className="bg-[#111827] border border-indigo-500/30 rounded-xl p-5 space-y-3"
      >
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-indigo-400" />
          <h2 className="text-sm font-semibold font-display text-slate-100">
            Custom Industry Builder (No Developer Changes Needed)
          </h2>
        </div>
        <p className="text-xs text-slate-400">
          Operate in Aviation, Government, Telecom, Agriculture, Non-Profit, Automotive, or any niche vertical? Enter your domain and Dialwise auto-provisions an isolated organization, AI voice agent, knowledge base, contacts, business actions, and visual workflow.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            required
            value={customIndustry}
            onChange={(e) => setCustomIndustry(e.target.value)}
            placeholder="Custom Industry (e.g., Automotive Service, Solar Energy)"
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            required
            value={customOrgName}
            onChange={(e) => setCustomOrgName(e.target.value)}
            placeholder="Organization Name (e.g., SunGrid Solar Care)"
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <button
            type="submit"
            disabled={seeding || launchingId !== null}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            {launchingId === 'custom' ? 'Provisioning…' : 'Create Custom Industry Workspace'}
          </button>
        </div>
      </form>

      {/* 12 Universal Industry Blueprints */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-teal-400" />
          <h2 className="text-sm font-semibold font-display text-slate-100">
            12 Universal Industry Blueprints — One-Click Multi-Tenant Provisioning
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {UNIVERSAL_INDUSTRY_BLUEPRINTS.map((bp) => {
            const busy = launchingId === bp.id;
            return (
              <div
                key={bp.id}
                className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold font-display text-slate-100">
                      {bp.name}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {bp.agent.language}
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">{bp.tagline}</p>
                  <div className="pt-2 space-y-1 text-[11px] text-slate-400">
                    <div>
                      <span className="text-slate-500">Sample Org:</span>{' '}
                      <span className="text-slate-200">{bp.sampleOrgName}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">AI Agent:</span>{' '}
                      <span className="text-slate-200">{bp.agent.name}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Workflow:</span>{' '}
                      <span className="text-teal-300">{bp.workflow.name}</span>
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={seeding || launchingId !== null}
                  onClick={() => handleLaunchBlueprint(bp)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 bg-slate-800 hover:bg-teal-600 text-slate-100 text-xs font-medium rounded-lg transition-colors disabled:opacity-50"
                >
                  <Building2 className="w-3.5 h-3.5" />
                  {busy ? 'Provisioning Tenant…' : `Launch ${bp.name} Workspace`}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
