import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Download,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  AutomationStateSnapshot,
  CallMode,
  CallRecord,
  Campaign,
  ComplianceEvent,
  Contact,
  KnowledgeDoc,
  LanguageCode,
  NavModuleId,
  OrgSettings,
  SegmentType,
  SuppressionEntry,
  VoiceAgent,
} from '../types/dialwise';
import { ProviderDiagnosticsResponse } from '../hooks/useDialwiseData';
import { makeSafeId } from '../lib/firebase';
import { UNIVERSAL_CAMPAIGN_OBJECTIVES } from '../lib/industryTemplates';
import { AutonomousCallingPanel } from '../components/AutonomousCallingPanel';
import { AiCampaignAssistantPanel } from '../components/AiCampaignAssistantPanel';

const DEFAULT_SEGMENTS: SegmentType[] = [
  'Registered Customers',
  'Patients',
  'Candidates',
  'EMI Reminders',
  'Admission Leads',
  'Property Leads',
  'Retailers',
  'Vendors',
];

/* ============================================================================
 * CONTACTS CRM MODULE
 * ========================================================================== */

interface ContactsViewProps {
  contacts: Contact[];
  calls: CallRecord[];
  suppressionList: SuppressionEntry[];
  onCreateContact: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateContact: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
  onAddSuppression: (id: string, data: Record<string, unknown>) => Promise<void>;
  onLogCompliance: (
    eventType: ComplianceEvent['eventType'],
    detail: string,
    contactName?: string,
    phoneMasked?: string
  ) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
}

export function ContactsView({
  contacts,
  calls,
  suppressionList,
  onCreateContact,
  onUpdateContact,
  onDeleteContact,
  onAddSuppression,
  onLogCompliance,
  onLogAudit,
}: ContactsViewProps) {
  const [segmentFilter, setSegmentFilter] = useState<'All' | SegmentType>('All');
  const [search, setSearch] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [drawerContactId, setDrawerContactId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const dynamicSegments = useMemo(() => {
    const set = new Set<string>(contacts.map((c) => c.segment).filter(Boolean));
    if (set.size === 0) DEFAULT_SEGMENTS.slice(0, 4).forEach((s) => set.add(s));
    return Array.from(set);
  }, [contacts]);

  const [form, setForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    company: '',
    segment: 'Registered Customers' as SegmentType,
    sourceSystem: 'Manual / CRM Sync',
    preferredLanguage: 'en-IN' as LanguageCode,
    consentStatus: 'granted' as 'granted' | 'pending' | 'revoked',
    preferences: '',
    notes: '',
  });

  const suppressedPhoneSet = useMemo(
    () => new Set(suppressionList.map((s) => s.phone.replace(/[^\d+]/g, ''))),
    [suppressionList]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (segmentFilter !== 'All' && c.segment !== segmentFilter) return false;
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.company || '').toLowerCase().includes(q) ||
        c.segment.toLowerCase().includes(q)
      );
    });
  }, [contacts, segmentFilter, search]);

  const drawerContact = useMemo(
    () => contacts.find((c) => c.id === drawerContactId) || null,
    [contacts, drawerContactId]
  );

  const drawerCalls = useMemo(
    () =>
      drawerContact
        ? calls.filter(
            (call) =>
              call.contactId === drawerContact.id || call.contactName === drawerContact.fullName
          )
        : [],
    [calls, drawerContact]
  );

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPhone = form.phone.replace(/[^\d+]/g, '');
    if (!form.fullName.trim() || cleanedPhone.length < 7) {
      toast.error('Enter a valid full name and E.164 phone number (e.g., +919820112233).');
      return;
    }
    if (contacts.some((c) => c.phone.replace(/[^\d+]/g, '') === cleanedPhone)) {
      toast.error('A contact with this phone number already exists.');
      return;
    }
    const id = makeSafeId('contact');
    await onCreateContact(id, {
      fullName: form.fullName.trim(),
      phone: cleanedPhone.startsWith('+') ? cleanedPhone : `+${cleanedPhone}`,
      email: form.email.trim(),
      company: form.company.trim(),
      segment: form.segment.trim() || 'Registered Customers',
      sourceSystem: form.sourceSystem.trim() || 'Manual / CRM Sync',
      preferredLanguage: form.preferredLanguage,
      consentStatus: form.consentStatus,
      suppressed: suppressedPhoneSet.has(cleanedPhone),
      preferences: form.preferences.trim(),
      notes: form.notes.trim(),
    });
    await onLogAudit('create_contact', 'contact', `Added contact ${form.fullName.trim()} (${form.segment}).`, id);
    setForm({
      fullName: '',
      phone: '',
      email: '',
      company: '',
      segment: dynamicSegments[0] || 'Registered Customers',
      sourceSystem: 'Manual / CRM Sync',
      preferredLanguage: 'en-IN',
      consentStatus: 'granted',
      preferences: '',
      notes: '',
    });
    setShowAdd(false);
    toast.success('Contact saved to Firestore.');
  };

  const handleSuppress = async (contact: Contact) => {
    await onUpdateContact(contact.id, { suppressed: true, consentStatus: 'revoked' });
    await onAddSuppression(makeSafeId('supp'), {
      phone: contact.phone,
      reason: `Manual operator suppression for ${contact.fullName}`,
      source: 'manual_dnc',
    });
    await onLogCompliance(
      'dnc_blocked',
      `Contact ${contact.fullName} added to DNC suppression list by operator.`,
      contact.fullName,
      contact.phone.slice(0, 4) + '****' + contact.phone.slice(-2)
    );
    toast.warning(`${contact.fullName} added to DNC Suppression List.`);
  };

  const handleToggleConsent = async (contact: Contact) => {
    const next =
      contact.consentStatus === 'granted'
        ? 'pending'
        : contact.consentStatus === 'pending'
          ? 'revoked'
          : 'granted';
    await onUpdateContact(contact.id, {
      consentStatus: next,
      suppressed: next === 'granted' ? false : contact.suppressed,
    });
    toast.info(`Updated consent status for ${contact.fullName} to ${next}.`);
  };

  const handleCsvImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) {
      toast.error('CSV must include a header row and at least one contact row.');
      return;
    }

    const existingPhones = new Set(contacts.map((c) => c.phone.replace(/[^\d+]/g, '')));
    let imported = 0;
    let skipped = 0;

    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
      const [fullName, rawPhone, segmentRaw, langRaw, company, consentRaw] = cols;
      const phone = (rawPhone || '').replace(/[^\d+]/g, '');
      if (!fullName || phone.length < 7 || existingPhones.has(phone)) {
        skipped++;
        continue;
      }
      const segment: SegmentType = segmentRaw?.trim() || 'Registered Customers';
      const preferredLanguage: LanguageCode = ['en-IN', 'hi-IN', 'hinglish', 'en-US'].includes(langRaw)
        ? (langRaw as LanguageCode)
        : 'en-IN';
      const consentStatus: 'granted' | 'pending' | 'revoked' = ['granted', 'pending', 'revoked'].includes(
        consentRaw
      )
        ? (consentRaw as 'granted' | 'pending' | 'revoked')
        : 'pending';

      await onCreateContact(makeSafeId('contact'), {
        fullName,
        phone: phone.startsWith('+') ? phone : `+${phone}`,
        segment,
        preferredLanguage,
        company: company || '',
        consentStatus,
        suppressed: suppressedPhoneSet.has(phone),
        notes: 'Imported via CSV',
      });
      existingPhones.add(phone);
      imported++;
    }

    if (fileInputRef.current) fileInputRef.current.value = '';
    toast.success(`CSV import complete: ${imported} imported, ${skipped} skipped/duplicate.`);
  };

  const handleCsvExport = () => {
    const header = 'fullName,phone,segment,preferredLanguage,company,consentStatus,suppressed';
    const rows = filtered.map((c) =>
      [c.fullName, c.phone, c.segment, c.preferredLanguage, c.company || '', c.consentStatus, c.suppressed]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',')
    );
    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `dialwise-contacts-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">Contacts & Segments</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Universal consent-tracked stakeholder directory across any connected CRM, EHR, ERP, HRMS, or custom industry database
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={handleCsvImport}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import CSV
          </button>
          <button
            type="button"
            onClick={handleCsvExport}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-teal-600 hover:bg-teal-500 text-white rounded-lg whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Contact
          </button>
        </div>
      </div>

      {/* Add Contact Form */}
      {showAdd && (
        <form
          onSubmit={handleAddContact}
          className="bg-[#111827] border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-4 gap-3"
        >
          <input
            required
            placeholder="Full Name *"
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            required
            placeholder="Phone E.164 (e.g. +919820112233) *"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
          />
          <input
            placeholder="Company / Organization"
            value={form.company}
            onChange={(e) => setForm({ ...form, company: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            placeholder="Segment (e.g. Patients, Candidates, Customers)"
            value={form.segment}
            onChange={(e) => setForm({ ...form, segment: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <select
            value={form.preferredLanguage}
            onChange={(e) => setForm({ ...form, preferredLanguage: e.target.value as LanguageCode })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          >
            <option value="en-IN">English (India)</option>
            <option value="hi-IN">Hindi</option>
            <option value="hinglish">Hinglish</option>
            <option value="en-US">English (US)</option>
          </select>
          <select
            value={form.consentStatus}
            onChange={(e) =>
              setForm({
                ...form,
                consentStatus: e.target.value as 'granted' | 'pending' | 'revoked',
              })
            }
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          >
            <option value="granted">Consent: Granted</option>
            <option value="pending">Consent: Pending</option>
            <option value="revoked">Consent: Revoked</option>
          </select>
          <input
            placeholder="Preferences / Context"
            value={form.preferences}
            onChange={(e) => setForm({ ...form, preferences: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className="flex-1 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
            >
              Save Contact
            </button>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-lg"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Filter Tabs & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-[#111827] border border-slate-800 rounded-lg overflow-x-auto">
          {(['All', ...dynamicSegments] as const).map((seg) => (
            <button
              key={seg}
              type="button"
              onClick={() => setSegmentFilter(seg)}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                segmentFilter === seg
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {seg}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, company…"
            className="w-full bg-[#111827] border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500"
          />
        </div>
      </div>

      {/* Contacts Table */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-3 px-4 font-medium">Contact</th>
              <th className="py-3 px-4 font-medium">Phone</th>
              <th className="py-3 px-4 font-medium">Segment</th>
              <th className="py-3 px-4 font-medium">Language</th>
              <th className="py-3 px-4 font-medium">Consent</th>
              <th className="py-3 px-4 font-medium">DNC Status</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500">
                  No contacts match this filter. Add contacts or load Starter Data from Dashboard.
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => setDrawerContactId(c.id)}
                      className="text-left group"
                    >
                      <div className="font-medium text-slate-100 group-hover:text-teal-300">
                        {c.fullName}
                      </div>
                      {(c.company || c.sourceSystem) && (
                        <div className="text-[11px] text-slate-500">
                          {[c.company, c.sourceSystem].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </button>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-300">{c.phone}</td>
                  <td className="py-3 px-4 text-slate-300">{c.segment}</td>
                  <td className="py-3 px-4 font-mono text-slate-400">{c.preferredLanguage}</td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => handleToggleConsent(c)}
                      className={`font-medium capitalize hover:underline ${
                        c.consentStatus === 'granted'
                          ? 'text-emerald-400'
                          : c.consentStatus === 'pending'
                            ? 'text-amber-400'
                            : 'text-red-400'
                      }`}
                    >
                      {c.consentStatus}
                    </button>
                  </td>
                  <td className="py-3 px-4">
                    {c.suppressed ? (
                      <span className="text-red-400 font-medium">Suppressed (DNC)</span>
                    ) : (
                      <span className="text-slate-400">Callable</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {!c.suppressed && (
                        <button
                          type="button"
                          onClick={() => handleSuppress(c)}
                          title="Add to DNC Suppression List"
                          className="p-1.5 text-amber-400 hover:bg-slate-800 rounded"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteContact(c.id).then(() => toast.info('Contact deleted.'))}
                        title="Delete contact"
                        className="p-1.5 text-slate-400 hover:text-red-400 hover:bg-slate-800 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Contact Detail Drawer */}
      {drawerContact && (
        <div className="fixed inset-0 z-40 bg-black/60 flex justify-end">
          <div className="w-full max-w-md bg-[#0F172A] border-l border-slate-800 h-full flex flex-col">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold font-display text-slate-100">
                  {drawerContact.fullName}
                </h2>
                <div className="text-xs font-mono text-slate-400">{drawerContact.phone}</div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerContactId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
              <div className="grid grid-cols-2 gap-3 bg-[#111827] border border-slate-800 rounded-lg p-3">
                <div>
                  <div className="text-slate-500">Segment</div>
                  <div className="text-slate-200 mt-0.5">{drawerContact.segment}</div>
                </div>
                <div>
                  <div className="text-slate-500">Language</div>
                  <div className="text-slate-200 font-mono mt-0.5">
                    {drawerContact.preferredLanguage}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Consent</div>
                  <div className="text-slate-200 capitalize mt-0.5">
                    {drawerContact.consentStatus}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Suppression</div>
                  <div className="text-slate-200 mt-0.5">
                    {drawerContact.suppressed ? 'DNC Blocked' : 'Active'}
                  </div>
                </div>
              </div>

              {drawerContact.preferences && (
                <div>
                  <div className="text-slate-400 font-medium mb-1">Preferences</div>
                  <div className="bg-[#111827] border border-slate-800 rounded-lg p-3 text-slate-300">
                    {drawerContact.preferences}
                  </div>
                </div>
              )}

              <div>
                <div className="text-slate-400 font-medium mb-2">
                  Past Call History ({drawerCalls.length})
                </div>
                {drawerCalls.length === 0 ? (
                  <div className="text-slate-500 bg-[#111827] border border-slate-800 rounded-lg p-3">
                    No archived calls recorded for this contact yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {drawerCalls.map((call) => (
                      <div
                        key={call.id}
                        className="bg-[#111827] border border-slate-800 rounded-lg p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-slate-200">{call.agentName}</span>
                          <span className="font-mono text-[11px] text-teal-400">
                            {call.mode.toUpperCase()} · {call.status}
                          </span>
                        </div>
                        {call.summary && <p className="text-slate-400">{call.summary}</p>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * CAMPAIGNS MODULE
 * ========================================================================== */

interface CampaignsViewProps {
  ownerId: string;
  operatorEmail: string;
  campaigns: Campaign[];
  calls: CallRecord[];
  contacts: Contact[];
  agents: VoiceAgent[];
  knowledgeDocs: KnowledgeDoc[];
  suppressionList: SuppressionEntry[];
  orgSettings: OrgSettings | null;
  diagnostics: ProviderDiagnosticsResponse | null;
  automationState: AutomationStateSnapshot | null;
  onAutomationUpdate: (snap: AutomationStateSnapshot) => void;
  onCreateCampaign: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateCampaign: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteCampaign: (id: string) => Promise<void>;
  onLogCompliance: (
    eventType: ComplianceEvent['eventType'],
    detail: string,
    contactName?: string,
    phoneMasked?: string
  ) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
  onNavigate: (mod: NavModuleId) => void;
}

const CAMPAIGN_TYPES: Campaign['campaignType'][] = UNIVERSAL_CAMPAIGN_OBJECTIVES;

export function CampaignsView({
  ownerId,
  operatorEmail,
  campaigns,
  calls,
  contacts,
  agents,
  knowledgeDocs,
  suppressionList,
  orgSettings,
  diagnostics,
  automationState,
  onAutomationUpdate,
  onCreateCampaign,
  onUpdateCampaign,
  onDeleteCampaign,
  onLogCompliance,
  onLogAudit,
  onNavigate,
}: CampaignsViewProps) {
  const [activeTab, setActiveTab] = useState<'assistant' | 'autonomous' | 'campaigns'>('assistant');
  const [showBuilder, setShowBuilder] = useState(false);
  const [dispatchingId, setDispatchingId] = useState<string | null>(null);
  const [segFilterSegment, setSegFilterSegment] = useState('All');
  const [segFilterLang, setSegFilterLang] = useState('All');
  const [segFilterKeyword, setSegFilterKeyword] = useState('');

  const [form, setForm] = useState({
    name: '',
    businessCategory: 'Any Business / Custom',
    campaignType: 'Membership Renewal' as Campaign['campaignType'],
    agentId: agents.find((a) => a.validated)?.id || agents[0]?.id || '',
    objective: '',
    mode: 'demo' as CallMode,
    contactIds: [] as string[],
    callingHoursStart: orgSettings?.callingWindowStart || '09:00',
    callingHoursEnd: orgSettings?.callingWindowEnd || '21:00',
    maxRetries: 2,
    dailyCallLimit: 100,
    budgetCapUsd: 5,
  });

  const twilioConfigured = Boolean(diagnostics?.providers.twilio.configured);
  const exotelConfigured = Boolean(diagnostics?.providers.exotel.configured);
  const realPstnConfigured = twilioConfigured || exotelConfigured;
  const realProvider: 'twilio' | 'exotel' =
    orgSettings?.defaultTelephonyProvider === 'exotel' && exotelConfigured
      ? 'exotel'
      : orgSettings?.defaultTelephonyProvider === 'twilio' && twilioConfigured
        ? 'twilio'
        : twilioConfigured
          ? 'twilio'
          : 'exotel';

  const uniqueContactSegments = useMemo(() => {
    const s = new Set<string>();
    for (const c of contacts) if (c.segment) s.add(c.segment);
    return Array.from(s).sort();
  }, [contacts]);

  const segmentedContacts = useMemo(() => {
    const kw = segFilterKeyword.trim().toLowerCase();
    return contacts.filter((c) => {
      if (segFilterSegment !== 'All' && c.segment !== segFilterSegment) return false;
      if (segFilterLang !== 'All' && c.preferredLanguage !== segFilterLang) return false;
      if (kw) {
        const hay = `${c.fullName} ${c.company || ''} ${c.segment} ${c.preferences || ''} ${c.notes || ''} ${c.attributes || ''} ${c.contactStatus || ''}`.toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [contacts, segFilterSegment, segFilterLang, segFilterKeyword]);

  const selectedAgent = agents.find((a) => a.id === form.agentId);
  const compliancePreview = useMemo(() => {
    const selectedContacts = contacts.filter((c) => form.contactIds.includes(c.id));
    const eligible = selectedContacts.filter((c) => c.consentStatus === 'granted' && !c.suppressed);
    const blocked = selectedContacts.length - eligible.length;
    const estCostUsd = form.mode === 'demo' ? 0 : Number((eligible.length * 2.5 * 0.04).toFixed(2));
    return { total: selectedContacts.length, eligible: eligible.length, blocked, estCostUsd };
  }, [contacts, form.contactIds, form.mode]);

  const toggleContact = (id: string) => {
    setForm((prev) => ({
      ...prev,
      contactIds: prev.contactIds.includes(id)
        ? prev.contactIds.filter((c) => c !== id)
        : [...prev.contactIds, id],
    }));
  };

  const handleCreateCampaign = async (e: React.FormEvent) => {
    e.preventDefault();
    const agent = agents.find((a) => a.id === form.agentId);
    if (!form.name.trim() || !agent) {
      toast.error('Provide a campaign name and select a validated AI agent.');
      return;
    }
    if (!agent.validated) {
      toast.error('Unvalidated agents cannot be assigned to campaigns. Validate in AI Playground first.');
      return;
    }
    if (form.contactIds.length === 0) {
      toast.error('Select at least one target contact.');
      return;
    }
    if (form.mode === 'real' && !realPstnConfigured) {
      toast.error('No Real PSTN provider (Twilio or Exotel) is configured on the server. Use Demo Mode or configure Integrations.');
      return;
    }

    if (form.mode === 'real' && compliancePreview.estCostUsd > form.budgetCapUsd) {
      toast.error(`Estimated cost ($${compliancePreview.estCostUsd}) exceeds budget cap ($${form.budgetCapUsd}).`);
      return;
    }

    const id = makeSafeId('camp');
    await onCreateCampaign(id, {
      name: form.name.trim(),
      businessCategory: form.businessCategory.trim() || 'Universal Business',
      campaignType: form.campaignType,
      agentId: agent.id,
      agentName: agent.name,
      objective: form.objective.trim() || agent.objective,
      segmentCriteria: `${segFilterSegment} · ${segFilterLang}${segFilterKeyword ? ` · match:${segFilterKeyword}` : ''}`,
      mode: form.mode,
      status: 'active',
      contactIds: form.contactIds,
      callingHoursStart: form.callingHoursStart,
      callingHoursEnd: form.callingHoursEnd,
      maxRetries: Number(form.maxRetries) || 2,
      dailyCallLimit: Number(form.dailyCallLimit) || 100,
      estimatedCostUsd: compliancePreview.estCostUsd,
      budgetCapUsd: Number(form.budgetCapUsd) || 5,
      approvedBy: operatorEmail,
      approvedAt: new Date().toISOString(),
      excludedCount: compliancePreview.blocked,
      attemptedCount: 0,
      connectedCount: 0,
      completedCount: 0,
      convertedCount: 0,
    });
    await onLogAudit(
      'create_campaign',
      'campaign',
      `Created ${form.mode.toUpperCase()} campaign "${form.name.trim()}" (${form.contactIds.length} contacts, est $${compliancePreview.estCostUsd}).`,
      id
    );
    setShowBuilder(false);
    setForm({
      name: '',
      businessCategory: 'Any Business / Custom',
      campaignType: 'Membership Renewal',
      agentId: agents.find((a) => a.validated)?.id || '',
      objective: '',
      mode: 'demo',
      contactIds: [],
      callingHoursStart: orgSettings?.callingWindowStart || '09:00',
      callingHoursEnd: orgSettings?.callingWindowEnd || '21:00',
      maxRetries: 2,
      dailyCallLimit: 100,
      budgetCapUsd: 5,
    });
    toast.success('Campaign created and ready to dispatch.');
  };

  const handleDispatchCampaign = async (campaign: Campaign) => {
    const agent = agents.find((a) => a.id === campaign.agentId);
    if (!agent) {
      toast.error('Assigned AI agent no longer exists.');
      return;
    }
    setDispatchingId(campaign.id);
    let launched = 0;
    let blocked = 0;

    try {
      const targetContacts = contacts.filter((c) => campaign.contactIds.includes(c.id));
      const agentDocs = knowledgeDocs
        .filter((d) => d.agentId === agent.id)
        .map((d) => ({ id: d.id, title: d.title, sourceType: d.sourceType, content: d.content }));

      for (const contact of targetContacts.slice(0, 5)) {
        const callId = makeSafeId('call');
        const res = await fetch('/api/telephony/call', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            callId,
            ownerId,
            campaignId: campaign.id,
            campaignName: campaign.name,
            contactId: contact.id,
            contactName: contact.fullName,
            phone: contact.phone,
            segment: contact.segment,
            consentStatus: contact.consentStatus,
            suppressed: contact.suppressed,
            suppressionListPhones: suppressionList.map((s) => s.phone),
            callingWindowStart: campaign.callingHoursStart || orgSettings?.callingWindowStart || '09:00',
            callingWindowEnd: campaign.callingHoursEnd || orgSettings?.callingWindowEnd || '21:00',
            timezone: orgSettings?.timezone || 'Asia/Kolkata',
            disclosureText:
              orgSettings?.disclosureText ||
              'Hello, I am an AI calling assistant calling on behalf of our organization.',
            mode: campaign.mode,
            provider: campaign.mode === 'demo' ? 'demo' : realProvider,
            agent,
            knowledgeDocs: agentDocs,
          }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          launched++;
        } else {
          blocked++;
          await onLogCompliance(
            'consent_missing',
            `Campaign "${campaign.name}" skipped ${contact.fullName}: ${data.error || 'Compliance blocked'}`,
            contact.fullName
          );
        }
      }

      await onUpdateCampaign(campaign.id, {
        status: 'active',
        attemptedCount: (campaign.attemptedCount || 0) + launched,
        connectedCount: (campaign.connectedCount || 0) + (campaign.mode === 'demo' ? launched : 0),
      });
      await onLogAudit(
        'dispatch_campaign',
        'campaign',
        `Dispatched campaign "${campaign.name}": ${launched} launched, ${blocked} compliance-blocked.`,
        campaign.id
      );

      if (launched > 0) {
        toast.success(`Launched ${launched} call(s) (${blocked} blocked). Opening Live Calls…`);
        onNavigate('live-calls');
      } else {
        toast.warning(`All ${blocked} contact(s) were blocked by compliance rules.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Campaign dispatch failed.');
    } finally {
      setDispatchingId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Autonomous Calling & Campaigns
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Automated CRM contact detection, event-triggered smart call queues, unanswered retry management, and batch campaigns
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="inline-flex items-center p-1 bg-[#111827] border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setActiveTab('assistant')}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                activeTab === 'assistant'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              AI Campaign Assistant
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('autonomous')}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                activeTab === 'autonomous'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Auto-Detection & Queue
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('campaigns')}
              className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                activeTab === 'campaigns'
                  ? 'bg-teal-600 text-white'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              Campaigns & Analytics ({campaigns.length})
            </button>
          </div>
          {activeTab === 'campaigns' && (
            <button
              type="button"
              onClick={() => setShowBuilder((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-teal-600 hover:bg-teal-500 text-white rounded-lg whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              New Campaign
            </button>
          )}
        </div>
      </div>

      {activeTab === 'assistant' ? (
        <AiCampaignAssistantPanel
          orgName={orgSettings?.orgName || 'Universal Business Workspace'}
          agents={agents}
          contacts={contacts}
          knowledgeDocs={knowledgeDocs}
          orgSettings={orgSettings}
          realPstnConfigured={realPstnConfigured}
          realProviderLabel={realProvider === 'exotel' ? 'Exotel' : 'Twilio'}
          operatorEmail={operatorEmail}
          onApproveAndCreate={async (payload) => {
            const id = makeSafeId('camp');
            await onCreateCampaign(id, {
              ...payload,
              status: 'active',
              attemptedCount: 0,
              connectedCount: 0,
              completedCount: 0,
              convertedCount: 0,
            });
            await onLogAudit(
              'ai_campaign_approved',
              'campaign',
              `Approved AI-designed campaign "${payload.name}" (${payload.businessCategory}, ${payload.contactIds.length} eligible contacts, cap $${payload.budgetCapUsd}).`,
              id
            );
            toast.success(`Approved and saved "${payload.name}".`);
            setActiveTab('campaigns');
          }}
        />
      ) : activeTab === 'autonomous' ? (
        <AutonomousCallingPanel
          ownerId={ownerId}
          contacts={contacts}
          agents={agents}
          knowledgeDocs={knowledgeDocs}
          suppressionList={suppressionList}
          orgSettings={orgSettings}
          diagnostics={diagnostics}
          automationState={automationState}
          onAutomationUpdate={onAutomationUpdate}
          onLogCompliance={onLogCompliance}
          onLogAudit={onLogAudit}
          onNavigate={onNavigate}
        />
      ) : (
        <>
          {showBuilder && (
        <form
          onSubmit={handleCreateCampaign}
          className="bg-[#111827] border border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Campaign Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g., Bangalore 3BHK Weekend Visits"
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Campaign Type</label>
              <select
                value={form.campaignType}
                onChange={(e) =>
                  setForm({ ...form, campaignType: e.target.value as Campaign['campaignType'] })
                }
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
              >
                {CAMPAIGN_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Assigned AI Agent *</label>
              <select
                value={form.agentId}
                onChange={(e) => setForm({ ...form, agentId: e.target.value })}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
              >
                <option value="">Select agent…</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} {a.validated ? '✓ Validated' : '⚠ Unvalidated'}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Campaign Objective</label>
              <input
                value={form.objective}
                onChange={(e) => setForm({ ...form, objective: e.target.value })}
                placeholder="Qualify leads, confirm orders, or gather CSAT feedback"
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Execution Mode</label>
              <select
                value={form.mode}
                onChange={(e) => setForm({ ...form, mode: e.target.value as CallMode })}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
              >
                <option value="demo">Demo Calling Mode</option>
                <option value="real" disabled={!realPstnConfigured}>
                  Real PSTN Mode {realPstnConfigured ? `(${realProvider === 'exotel' ? 'Exotel' : 'Twilio'} Ready)` : '(Provider Unconfigured)'}
                </option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Daily Call Limit</label>
              <input
                type="number"
                min={1}
                max={1000}
                value={form.dailyCallLimit}
                onChange={(e) => setForm({ ...form, dailyCallLimit: Number(e.target.value) })}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
              />
            </div>
          </div>

          {/* Dynamic Multi-Condition Customer Segmentation */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] text-slate-400">
                Dynamic Audience Segmentation ({segmentedContacts.length} matched · {form.contactIds.length} selected)
              </label>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({
                    ...prev,
                    contactIds: segmentedContacts
                      .filter((c) => c.consentStatus === 'granted' && !c.suppressed)
                      .map((c) => c.id),
                  }))
                }
                className="text-[11px] text-teal-400 hover:text-teal-300"
              >
                Select All Compliant Matched Contacts
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
              <select
                value={segFilterSegment}
                onChange={(e) => setSegFilterSegment(e.target.value)}
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="All">All Segments</option>
                {uniqueContactSegments.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select
                value={segFilterLang}
                onChange={(e) => setSegFilterLang(e.target.value)}
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              >
                <option value="All">All Languages</option>
                <option value="en-IN">en-IN</option>
                <option value="hi-IN">hi-IN</option>
                <option value="hinglish">hinglish</option>
                <option value="en-US">en-US</option>
              </select>
              <input
                value={segFilterKeyword}
                onChange={(e) => setSegFilterKeyword(e.target.value)}
                placeholder="Location, membership, CRM field..."
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              />
              <input
                value={form.businessCategory}
                onChange={(e) => setForm({ ...form, businessCategory: e.target.value })}
                placeholder="Business category (Gym, Salon...)"
                className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div className="max-h-40 overflow-y-auto bg-[#0B1120] border border-slate-800 rounded-lg divide-y divide-slate-800/70">
              {segmentedContacts.map((c) => {
                const checked = form.contactIds.includes(c.id);
                return (
                  <label
                    key={c.id}
                    className="flex items-center justify-between px-3 py-2 text-xs cursor-pointer hover:bg-slate-800/40"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleContact(c.id)}
                        className="rounded border-slate-700"
                      />
                      <span className="text-slate-200">{c.fullName}</span>
                      <span className="text-slate-500 font-mono">{c.phone}</span>
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {c.segment} · {c.preferredLanguage} ·{' '}
                      {c.suppressed
                        ? 'DNC Blocked'
                        : c.consentStatus === 'granted'
                          ? 'Consent OK'
                          : `Consent: ${c.consentStatus}`}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Pre-launch Compliance & Cost Estimator Gate */}
          <div className="bg-[#0B1120] border border-slate-800 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3">
              {selectedAgent?.validated ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              )}
              <span className="text-slate-300">
                Pre-Launch Gate:{' '}
                <strong className="text-emerald-400 font-mono">{compliancePreview.eligible}</strong>{' '}
                eligible ·{' '}
                <strong className="text-amber-400 font-mono">{compliancePreview.blocked}</strong>{' '}
                excluded · Est. Cost:{' '}
                <strong className="text-teal-300 font-mono">${compliancePreview.estCostUsd.toFixed(2)}</strong>{' '}
                (Cap ${form.budgetCapUsd})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-teal-600 hover:bg-teal-500 text-white font-medium rounded-lg"
              >
                Approve & Create Campaign
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Campaign List with 14-Metric Analytics */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {campaigns.length === 0 ? (
          <div className="md:col-span-2 bg-[#111827] border border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
            No campaigns yet. Use the AI Campaign Assistant tab or click New Campaign to build one for any business.
          </div>
        ) : (
          campaigns.map((camp) => {
            const campCalls = calls.filter((c) => c.campaignId === camp.id);
            const answered = Math.max(
              camp.connectedCount || 0,
              campCalls.filter((c) => c.status === 'COMPLETED' || c.status === 'ANSWERED').length
            );
            const attempted = Math.max(camp.attemptedCount || 0, campCalls.length);
            const unanswered = Math.max(0, attempted - answered);
            const interested = Math.max(
              camp.interestedCount || 0,
              campCalls.filter((c) => c.sentiment === 'positive').length
            );
            const optOuts = Math.max(
              camp.optOutsCount || 0,
              campCalls.filter((c) => c.optOutDetected).length
            );
            const escalations = Math.max(
              camp.escalationsCount || 0,
              campCalls.filter((c) => c.humanTakeover || c.status === 'ESCALATED').length
            );
            const converted = Math.max(camp.convertedCount || 0, camp.appointmentsBooked || 0);
            const completionPct =
              camp.contactIds.length > 0
                ? Math.min(100, Math.round((attempted / camp.contactIds.length) * 100))
                : 0;
            const totalEstCost = camp.mode === 'demo' ? 0 : camp.estimatedCostUsd ?? Number((answered * 0.1).toFixed(2));
            const costPerOutcome = converted > 0 ? totalEstCost / converted : totalEstCost;

            return (
              <div
                key={camp.id}
                className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold font-display text-slate-100">
                        {camp.name}
                      </h2>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {camp.businessCategory || camp.industry || 'Universal'} · {camp.campaignType} · Agent: {camp.agentName}
                      </div>
                    </div>
                    <div className="text-right text-[11px] font-mono">
                      <div
                        className={
                          camp.mode === 'real' ? 'text-teal-400 font-medium' : 'text-amber-400 font-medium'
                        }
                      >
                        {camp.mode === 'real' ? 'REAL PSTN' : 'DEMO MODE'}
                      </div>
                      <div className="text-slate-500 capitalize">{camp.status}</div>
                    </div>
                  </div>
                  <p className="text-xs text-slate-400">{camp.objective}</p>
                  {camp.segmentCriteria && (
                    <div className="text-[11px] font-mono text-slate-500">
                      Audience: {camp.segmentCriteria}
                    </div>
                  )}

                  {/* Full 14-Metric Campaign Analytics Grid */}
                  <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-800/80 text-center text-[11px]">
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Eligible</div>
                      <div className="font-mono text-slate-100 tabular-nums">{camp.contactIds.length}</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Excluded</div>
                      <div className="font-mono text-amber-400 tabular-nums">{camp.excludedCount || 0}</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Initiated</div>
                      <div className="font-mono text-slate-200 tabular-nums">{attempted}</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Answered</div>
                      <div className="font-mono text-teal-400 tabular-nums">{answered}</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Unanswered</div>
                      <div className="font-mono text-slate-400 tabular-nums">{unanswered}</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Interested</div>
                      <div className="font-mono text-emerald-400 tabular-nums">{interested}</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Converted</div>
                      <div className="font-mono text-emerald-300 tabular-nums">{converted}</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Callbacks/Appts</div>
                      <div className="font-mono text-indigo-300 tabular-nums">
                        {(camp.appointmentsBooked || 0) + (camp.callbacksScheduled || 0)}
                      </div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Opt-Outs</div>
                      <div className="font-mono text-red-400 tabular-nums">{optOuts}</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Escalations</div>
                      <div className="font-mono text-amber-300 tabular-nums">{escalations}</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Completion</div>
                      <div className="font-mono text-slate-200 tabular-nums">{completionPct}%</div>
                    </div>
                    <div className="bg-[#0B1120] rounded p-1.5">
                      <div className="text-[9px] text-slate-500">Cost/Outcome</div>
                      <div className="font-mono text-teal-300 tabular-nums">${costPerOutcome.toFixed(2)}</div>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={dispatchingId === camp.id || camp.status === 'paused'}
                      onClick={() => handleDispatchCampaign(camp)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {dispatchingId === camp.id ? 'Dispatching…' : 'Dispatch Calls'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateCampaign(camp.id, {
                          status: camp.status === 'paused' ? 'active' : 'paused',
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      {camp.status === 'paused' ? 'Resume' : 'Pause'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDeleteCampaign(camp.id).then(() => toast.info('Campaign removed.'))}
                    className="p-1.5 text-slate-500 hover:text-red-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
        </>
      )}
    </div>
  );
}
