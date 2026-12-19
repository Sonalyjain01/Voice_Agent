import React, { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  FileSpreadsheet,
  Plus,
  Search,
  ShieldOff,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  CallRecord,
  ComplianceEvent,
  Contact,
  LanguageCode,
  SuppressionEntry,
} from '../types/dialwise';
import { makeSafeId } from '../lib/firebase';

interface SimpleContactsViewProps {
  contacts: Contact[];
  calls: CallRecord[];
  suppressionList: SuppressionEntry[];
  onCreateContact: (id: string, payload: Record<string, unknown>) => Promise<void>;
  onUpdateContact: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
  onAddSuppression: (id: string, payload: Record<string, unknown>) => Promise<void>;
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

interface ParsedCsv {
  headers: string[];
  rows: string[][];
}

const LANGUAGE_LABELS: Record<LanguageCode, string> = {
  'en-IN': 'English (India)',
  'hi-IN': 'Hindi',
  hinglish: 'Hinglish',
  'en-US': 'English (US)',
};

export function SimpleContactsView({
  contacts,
  calls,
  suppressionList,
  onCreateContact,
  onUpdateContact,
  onDeleteContact,
  onAddSuppression,
  onLogCompliance,
  onLogAudit,
}: SimpleContactsViewProps) {
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('all');
  const [selectedContactId, setSelectedContactId] = useState<string | null>(null);

  // Add Customer modal
  const [addOpen, setAddOpen] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [groupName, setGroupName] = useState('Customers');
  const [language, setLanguage] = useState<LanguageCode>('en-IN');
  const [permission, setPermission] = useState<'granted' | 'pending'>('granted');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Guided CSV Import with column mapping
  const [importOpen, setImportOpen] = useState(false);
  const [parsedCsv, setParsedCsv] = useState<ParsedCsv | null>(null);
  const [colName, setColName] = useState<number>(0);
  const [colPhone, setColPhone] = useState<number>(1);
  const [colEmail, setColEmail] = useState<number>(-1);
  const [colGroup, setColGroup] = useState<number>(-1);
  const [defaultImportGroup, setDefaultImportGroup] = useState('Imported Customers');
  const [importing, setImporting] = useState(false);

  const suppressionSet = useMemo(
    () => new Set(suppressionList.map((s) => s.phone.replace(/[^\d+]/g, ''))),
    [suppressionList]
  );

  const groups = useMemo(() => {
    const set = new Set<string>();
    contacts.forEach((c) => {
      if (c.segment) set.add(c.segment);
    });
    return Array.from(set);
  }, [contacts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (groupFilter !== 'all' && c.segment !== groupFilter) return false;
      if (!q) return true;
      return (
        c.fullName.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.segment || '').toLowerCase().includes(q) ||
        (c.company || '').toLowerCase().includes(q)
      );
    });
  }, [contacts, groupFilter, search]);

  const selectedContact = useMemo(
    () => contacts.find((c) => c.id === selectedContactId) || null,
    [contacts, selectedContactId]
  );

  const contactCalls = useMemo(() => {
    if (!selectedContact) return [];
    return calls.filter(
      (c) =>
        c.contactId === selectedContact.id ||
        c.contactName.toLowerCase() === selectedContact.fullName.toLowerCase()
    );
  }, [calls, selectedContact]);

  const getEligibility = (c: Contact): { label: string; tone: string } => {
    const clean = c.phone.replace(/[^\d+]/g, '');
    if (c.suppressed || c.consentStatus === 'revoked' || suppressionSet.has(clean)) {
      return { label: 'Do not call', tone: 'text-slate-500 dark:text-slate-400' };
    }
    if (c.consentStatus !== 'granted') {
      return { label: 'Needs permission', tone: 'text-amber-600 dark:text-amber-400' };
    }
    return { label: 'Ready to call', tone: 'text-emerald-600 dark:text-emerald-400' };
  };

  const handleAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedPhone = phone.replace(/[^\d+]/g, '');
    if (!fullName.trim() || cleanedPhone.length < 7) {
      toast.error('Please enter the customer name and a valid phone number.');
      return;
    }
    setSaving(true);
    try {
      const id = makeSafeId('contact');
      await onCreateContact(id, {
        fullName: fullName.trim(),
        phone: cleanedPhone.startsWith('+') ? cleanedPhone : `+91${cleanedPhone}`,
        email: email.trim(),
        segment: groupName.trim() || 'Customers',
        preferredLanguage: language,
        consentStatus: permission,
        suppressed: false,
        notes: notes.trim(),
        sourceSystem: 'Added Manually',
        contactStatus: 'active',
      });
      await onLogAudit('add_customer', 'contacts', `Added customer "${fullName.trim()}".`, id);
      setFullName('');
      setPhone('');
      setEmail('');
      setNotes('');
      setAddOpen(false);
      toast.success(`Added ${fullName.trim()} to your contacts.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to save customer.');
    } finally {
      setSaving(false);
    }
  };

  const handleCsvFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        toast.error('Your CSV file needs a header row and at least one customer.');
        return;
      }
      const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
      const rows = lines
        .slice(1, 201)
        .map((line) => line.split(',').map((cell) => cell.trim().replace(/^"|"$/g, '')));

      const lower = headers.map((h) => h.toLowerCase());
      const guessedName = lower.findIndex((h) => h.includes('name'));
      const guessedPhone = lower.findIndex((h) => h.includes('phone') || h.includes('mobile') || h.includes('number'));
      const guessedEmail = lower.findIndex((h) => h.includes('email'));
      const guessedGroup = lower.findIndex((h) => h.includes('group') || h.includes('segment') || h.includes('category'));

      setParsedCsv({ headers, rows });
      setColName(guessedName >= 0 ? guessedName : 0);
      setColPhone(guessedPhone >= 0 ? guessedPhone : Math.min(1, headers.length - 1));
      setColEmail(guessedEmail);
      setColGroup(guessedGroup);
    } catch {
      toast.error('Unable to read that file. Please upload a CSV file.');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmCsvImport = async () => {
    if (!parsedCsv) return;
    setImporting(true);
    try {
      let importedCount = 0;
      for (const row of parsedCsv.rows.slice(0, 100)) {
        const rawPhone = (row[colPhone] || '').replace(/[^\d+]/g, '');
        if (!rawPhone || rawPhone.length < 7) continue;
        const cid = makeSafeId('contact');
        await onCreateContact(cid, {
          fullName: (colName >= 0 && row[colName]) || 'Customer',
          phone: rawPhone.startsWith('+') ? rawPhone : `+91${rawPhone}`,
          email: colEmail >= 0 ? row[colEmail] || '' : '',
          segment:
            (colGroup >= 0 && row[colGroup]) || defaultImportGroup.trim() || 'Imported Customers',
          preferredLanguage: 'en-IN',
          consentStatus: 'granted',
          suppressed: false,
          sourceSystem: 'Spreadsheet Import',
          contactStatus: 'active',
        });
        importedCount += 1;
      }
      await onLogAudit(
        'import_customers',
        'contacts',
        `Imported ${importedCount} customers via spreadsheet.`
      );
      toast.success(`Imported ${importedCount} customer${importedCount === 1 ? '' : 's'}!`);
      setParsedCsv(null);
      setImportOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const handleMarkDoNotCall = async (contact: Contact) => {
    await onUpdateContact(contact.id, { suppressed: true, consentStatus: 'revoked' });
    await onAddSuppression(makeSafeId('supp'), {
      phone: contact.phone,
      reason: `Added to Do-Not-Call list for ${contact.fullName}`,
      source: 'manual_dnc',
    });
    await onLogCompliance(
      'opt_out_detected',
      `${contact.fullName} was added to the Do-Not-Call list.`,
      contact.fullName
    );
    toast.success(`${contact.fullName} added to your Do-Not-Call list.`);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold font-display text-slate-900 dark:text-slate-50 tracking-tight">
            Contacts
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5">
            Manage your customers, organize them into groups, and keep calling permissions clear.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setParsedCsv(null);
              setImportOpen(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-lg whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            Import CSV / Excel
          </button>
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold rounded-lg whitespace-nowrap shadow-sm"
          >
            <Plus className="w-4 h-4" />
            Add Customer
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by customer group"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
            className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-800 dark:text-slate-200"
          >
            <option value="all">All Customer Groups ({contacts.length})</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g} ({contacts.filter((c) => c.segment === g).length})
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Showing {filtered.length} customer{filtered.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, phone, group…"
            className="w-full bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg pl-8 pr-3 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
        </div>
      </div>

      {/* Contacts Table */}
      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800/90 rounded-xl overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Users className="w-8 h-8 text-slate-400 mx-auto" />
            <div className="text-sm font-medium text-slate-800 dark:text-slate-200">
              {contacts.length === 0 ? 'No customers added yet' : 'No matching customers'}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
              Add customers one by one or upload a CSV spreadsheet to start calling in minutes.
            </p>
            {contacts.length === 0 && (
              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAddOpen(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold rounded-lg"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  Add Customer
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-medium rounded-lg"
                >
                  Import CSV
                </button>
              </div>
            )}
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Customer</th>
                <th className="py-3 px-4 font-medium">Phone</th>
                <th className="py-3 px-4 font-medium">Group</th>
                <th className="py-3 px-4 font-medium">Language</th>
                <th className="py-3 px-4 font-medium">Calling Status</th>
                <th className="py-3 px-4 font-medium text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {filtered.map((contact) => {
                const elig = getEligibility(contact);
                return (
                  <tr
                    key={contact.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {contact.fullName}
                      </div>
                      {contact.company && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {contact.company}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      {contact.phone}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {contact.segment || 'Customers'}
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                      {LANGUAGE_LABELS[contact.preferredLanguage] || contact.preferredLanguage}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`font-medium ${elig.tone}`}>{elig.label}</span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedContactId(contact.id)}
                        className="text-teal-600 dark:text-teal-400 hover:underline font-medium"
                      >
                        View
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* CUSTOMER DETAILS DRAWER */}
      {selectedContact && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-lg bg-white dark:bg-[#0F172A] border-l border-slate-200 dark:border-slate-800 h-full flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-50">
                  {selectedContact.fullName}
                </h2>
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {selectedContact.phone}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedContactId(null)}
                className="p-1.5 text-slate-400 hover:text-slate-800 dark:hover:text-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-xs">
              <div className="bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Customer Group</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {selectedContact.segment || 'Customers'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Preferred Language</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {LANGUAGE_LABELS[selectedContact.preferredLanguage] || selectedContact.preferredLanguage}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Calling Eligibility</span>
                  <span className={`font-semibold ${getEligibility(selectedContact).tone}`}>
                    {getEligibility(selectedContact).label}
                  </span>
                </div>
                {selectedContact.notes && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    {selectedContact.notes}
                  </div>
                )}
              </div>

              {/* Calling Permission Controls */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Calling Permission
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateContact(selectedContact.id, {
                        consentStatus: 'granted',
                        suppressed: false,
                      }).then(() => toast.success('Calling permission confirmed.'))
                    }
                    className="px-3 py-1.5 bg-emerald-600/15 hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-300 font-medium rounded-lg"
                  >
                    Allow Calling
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMarkDoNotCall(selectedContact)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 font-medium rounded-lg"
                  >
                    <ShieldOff className="w-3.5 h-3.5" />
                    Add to Do-Not-Call List
                  </button>
                </div>
              </div>

              {/* Previous Conversations */}
              <div className="space-y-2">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Previous Calls ({contactCalls.length})
                </div>
                {contactCalls.length === 0 ? (
                  <div className="bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 text-slate-500 dark:text-slate-400">
                    No calls recorded for this customer yet.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {contactCalls.map((call) => (
                      <div
                        key={call.id}
                        className="bg-slate-50 dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {call.agentName}
                          </span>
                          <span className="text-teal-600 dark:text-teal-400 font-medium">
                            {call.outcome || 'Completed'}
                          </span>
                        </div>
                        {call.summary && (
                          <p className="text-slate-600 dark:text-slate-400">{call.summary}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    const nameToRemove = selectedContact.fullName;
                    onDeleteContact(selectedContact.id).then(() => {
                      setSelectedContactId(null);
                      toast.success(`Removed ${nameToRemove}.`);
                    });
                  }}
                  className="inline-flex items-center gap-1.5 text-red-500 hover:underline font-medium"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete Customer
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ADD CUSTOMER MODAL */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleAddCustomer}
            className="w-full max-w-lg bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-50">
                Add Customer
              </h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Customer Name
                </label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Aarav Sharma"
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Phone Number
                </label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Customer Group
                </label>
                <input
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. Gym Members, VIP Clients"
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Preferred Language
                </label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  <option value="en-IN">English (India)</option>
                  <option value="hi-IN">Hindi</option>
                  <option value="hinglish">Hinglish</option>
                  <option value="en-US">English (US)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Email (optional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Calling Permission
                </label>
                <select
                  value={permission}
                  onChange={(e) => setPermission(e.target.value as 'granted' | 'pending')}
                  className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                >
                  <option value="granted">Permission granted (Ready to call)</option>
                  <option value="pending">Needs permission review</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Notes (optional)
              </label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Prefers evening callbacks, membership renews on the 25th"
                className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="px-4 py-2 text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-60 text-white font-semibold rounded-lg"
              >
                {saving ? 'Saving…' : 'Save Customer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* GUIDED CSV IMPORT WITH COLUMN MAPPING MODAL */}
      {importOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 text-xs shadow-2xl my-auto">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-50">
                  Import Customers from CSV / Excel
                </h2>
                <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                  Upload a CSV file, match your columns, and preview before importing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 dark:bg-[#0B1120] border border-dashed border-slate-300 dark:border-slate-700 rounded-xl p-5 text-center space-y-2">
              <FileSpreadsheet className="w-6 h-6 text-teal-600 dark:text-teal-400 mx-auto" />
              <div className="font-medium text-slate-800 dark:text-slate-200">
                Choose a CSV spreadsheet from your computer
              </div>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileSelected}
                className="text-xs text-slate-500"
              />
            </div>

            {parsedCsv && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: 'Name Column', val: colName, set: setColName, allowNone: true },
                    { label: 'Phone Column', val: colPhone, set: setColPhone, allowNone: false },
                    { label: 'Email Column', val: colEmail, set: setColEmail, allowNone: true },
                    { label: 'Group Column', val: colGroup, set: setColGroup, allowNone: true },
                  ].map((m) => (
                    <div key={m.label}>
                      <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        {m.label}
                      </label>
                      <select
                        value={m.val}
                        onChange={(e) => m.set(Number(e.target.value))}
                        className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-slate-100"
                      >
                        {m.allowNone && <option value={-1}>Skip</option>}
                        {parsedCsv.headers.map((h, i) => (
                          <option key={`${h}_${i}`} value={i}>
                            {h || `Column ${i + 1}`}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Default Customer Group (if not in file)
                  </label>
                  <input
                    value={defaultImportGroup}
                    onChange={(e) => setDefaultImportGroup(e.target.value)}
                    className="w-full bg-slate-50 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-700 rounded-lg px-3 py-2 text-slate-900 dark:text-slate-100"
                  />
                </div>

                {/* Preview Table */}
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
                  <div className="px-3 py-2 bg-slate-50 dark:bg-[#0B1120] border-b border-slate-200 dark:border-slate-800 font-medium text-slate-700 dark:text-slate-300">
                    Preview ({Math.min(5, parsedCsv.rows.length)} of {parsedCsv.rows.length} rows)
                  </div>
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2 px-3">Name</th>
                        <th className="py-2 px-3">Phone</th>
                        <th className="py-2 px-3">Group</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {parsedCsv.rows.slice(0, 5).map((r, idx) => (
                        <tr key={idx}>
                          <td className="py-2 px-3 text-slate-800 dark:text-slate-200">
                            {(colName >= 0 && r[colName]) || 'Customer'}
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600 dark:text-slate-300">
                            {r[colPhone] || '—'}
                          </td>
                          <td className="py-2 px-3 text-slate-600 dark:text-slate-300">
                            {(colGroup >= 0 && r[colGroup]) || defaultImportGroup}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-4 py-2 text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!parsedCsv || importing}
                onClick={handleConfirmCsvImport}
                className="px-5 py-2 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold rounded-lg"
              >
                {importing ? 'Importing…' : `Import ${parsedCsv?.rows.length || 0} Customers`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
