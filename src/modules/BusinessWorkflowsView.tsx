import React, { useState } from 'react';
import { Check, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  ApprovalRequest,
  BusinessOrder,
  CallMode,
  FollowupTask,
  PurchaseOrder,
  SiteVisit,
  VendorRecord,
} from '../types/dialwise';
import { makeSafeId } from '../lib/firebase';

/* ============================================================================
 * ORDERS VIEW
 * ========================================================================== */

interface OrdersViewProps {
  orders: BusinessOrder[];
  onCreateOrder: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateOrder: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteOrder: (id: string) => Promise<void>;
}

export function OrdersView({
  orders,
  onCreateOrder,
  onUpdateOrder,
  onDeleteOrder,
}: OrdersViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    contactName: '',
    retailerName: '',
    itemsSummary: '',
    quantity: 10,
    totalAmount: 18500,
    currency: 'INR',
    mode: 'demo' as CallMode,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.contactName.trim() || !form.retailerName.trim() || !form.itemsSummary.trim()) return;
    await onCreateOrder(makeSafeId('ord'), {
      ...form,
      status: form.totalAmount > 50000 ? 'pending_approval' : 'confirmed',
    });
    setShowForm(false);
    setForm({
      contactName: '',
      retailerName: '',
      itemsSummary: '',
      quantity: 10,
      totalAmount: 18500,
      currency: 'INR',
      mode: 'demo',
    });
    toast.success('Retail order saved.');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">Retail & Wholesale Orders</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Orders captured by AI calling agents or operators (orders above ₹50,000 require approval)
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New Order
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#111827] border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-6 gap-3"
        >
          <input
            required
            placeholder="Contact Name *"
            value={form.contactName}
            onChange={(e) => setForm({ ...form, contactName: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            required
            placeholder="Retailer / Store *"
            value={form.retailerName}
            onChange={(e) => setForm({ ...form, retailerName: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            required
            placeholder="Items Summary *"
            value={form.itemsSummary}
            onChange={(e) => setForm({ ...form, itemsSummary: e.target.value })}
            className="md:col-span-2 bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            type="number"
            min={1}
            placeholder="Amount (INR)"
            value={form.totalAmount}
            onChange={(e) => setForm({ ...form, totalAmount: Number(e.target.value) })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
          />
          <button
            type="submit"
            className="py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
          >
            Save Order
          </button>
        </form>
      )}

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-3 px-4 font-medium">Retailer / Contact</th>
              <th className="py-3 px-4 font-medium">Items</th>
              <th className="py-3 px-4 font-medium">Qty</th>
              <th className="py-3 px-4 font-medium">Total</th>
              <th className="py-3 px-4 font-medium">Mode</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {orders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500">
                  No orders yet. Orders created via AI Voice Playground or Live Calls appear here.
                </td>
              </tr>
            ) : (
              orders.map((ord) => (
                <tr key={ord.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-100">{ord.retailerName}</div>
                    <div className="text-[11px] text-slate-500">{ord.contactName}</div>
                  </td>
                  <td className="py-3 px-4 text-slate-300">{ord.itemsSummary}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-300">{ord.quantity}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-100">
                    {ord.currency} {ord.totalAmount.toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 font-mono text-[11px] uppercase text-slate-400">
                    {ord.mode}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={ord.status}
                      onChange={(e) => onUpdateOrder(ord.id, { status: e.target.value })}
                      className="bg-[#0B1120] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
                    >
                      <option value="pending_approval">pending_approval</option>
                      <option value="confirmed">confirmed</option>
                      <option value="dispatched">dispatched</option>
                      <option value="cancelled">cancelled</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteOrder(ord.id)}
                      className="p-1.5 text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================================================================
 * SITE VISITS VIEW
 * ========================================================================== */

interface SiteVisitsViewProps {
  siteVisits: SiteVisit[];
  onCreateVisit: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateVisit: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteVisit: (id: string) => Promise<void>;
}

export function SiteVisitsView({
  siteVisits,
  onCreateVisit,
  onUpdateVisit,
  onDeleteVisit,
}: SiteVisitsViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    leadName: '',
    propertyName: 'Horizon Greens, Whitefield',
    location: 'Whitefield, Bangalore',
    budgetRange: '₹95L – ₹1.2Cr',
    bhkPreference: '3 BHK',
    scheduledDate: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    mode: 'demo' as CallMode,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.leadName.trim() || !form.propertyName.trim()) return;
    await onCreateVisit(makeSafeId('visit'), {
      ...form,
      status: 'scheduled',
    });
    setShowForm(false);
    setForm({ ...form, leadName: '' });
    toast.success('Property site visit scheduled.');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">Property Site Visits</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Qualified real estate buyer visits booked autonomously by AI agents
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Schedule Visit
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#111827] border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-6 gap-3"
        >
          <input
            required
            placeholder="Lead Name *"
            value={form.leadName}
            onChange={(e) => setForm({ ...form, leadName: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            required
            placeholder="Property Name *"
            value={form.propertyName}
            onChange={(e) => setForm({ ...form, propertyName: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            placeholder="Budget Range"
            value={form.budgetRange}
            onChange={(e) => setForm({ ...form, budgetRange: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            placeholder="BHK (e.g. 3 BHK)"
            value={form.bhkPreference}
            onChange={(e) => setForm({ ...form, bhkPreference: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            type="date"
            value={form.scheduledDate}
            onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
          />
          <button
            type="submit"
            className="py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
          >
            Confirm Visit
          </button>
        </form>
      )}

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-3 px-4 font-medium">Lead</th>
              <th className="py-3 px-4 font-medium">Property</th>
              <th className="py-3 px-4 font-medium">BHK / Budget</th>
              <th className="py-3 px-4 font-medium">Visit Date</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {siteVisits.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-500">
                  No site visits booked yet.
                </td>
              </tr>
            ) : (
              siteVisits.map((v) => (
                <tr key={v.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-medium text-slate-100">{v.leadName}</td>
                  <td className="py-3 px-4">
                    <div className="text-slate-200">{v.propertyName}</div>
                    {v.location && <div className="text-[11px] text-slate-500">{v.location}</div>}
                  </td>
                  <td className="py-3 px-4 text-slate-300">
                    {v.bhkPreference || '—'} · {v.budgetRange || '—'}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-200">
                    {v.scheduledDate}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={v.status}
                      onChange={(e) => onUpdateVisit(v.id, { status: e.target.value })}
                      className="bg-[#0B1120] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
                    >
                      <option value="scheduled">scheduled</option>
                      <option value="completed">completed</option>
                      <option value="rescheduled">rescheduled</option>
                      <option value="cancelled">cancelled</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteVisit(v.id)}
                      className="p-1.5 text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================================================================
 * VENDORS VIEW
 * ========================================================================== */

interface VendorsViewProps {
  vendors: VendorRecord[];
  onCreateVendor: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdateVendor: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeleteVendor: (id: string) => Promise<void>;
}

export function VendorsView({
  vendors,
  onCreateVendor,
  onUpdateVendor,
  onDeleteVendor,
}: VendorsViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    vendorName: '',
    contactPerson: '',
    phone: '',
    category: 'Packaging & Logistics',
    deliveryStatus: 'on_track' as VendorRecord['deliveryStatus'],
    latestQuoteAmount: 45000,
    expectedDeliveryDate: new Date(Date.now() + 172800000).toISOString().slice(0, 10),
    notes: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.vendorName.trim() || !form.contactPerson.trim() || !form.phone.trim()) return;
    await onCreateVendor(makeSafeId('vendor'), form);
    setShowForm(false);
    setForm({ ...form, vendorName: '', contactPerson: '', phone: '', notes: '' });
    toast.success('Vendor saved.');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Vendors & Supplier Coordination
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Track vendor quotes, dispatch dates, and procurement follow-up statuses
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Vendor
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#111827] border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-6 gap-3"
        >
          <input
            required
            placeholder="Vendor Name *"
            value={form.vendorName}
            onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            required
            placeholder="Contact Person *"
            value={form.contactPerson}
            onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            required
            placeholder="Phone (+91...) *"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
          />
          <input
            placeholder="Category"
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            type="number"
            placeholder="Quote (INR)"
            value={form.latestQuoteAmount}
            onChange={(e) => setForm({ ...form, latestQuoteAmount: Number(e.target.value) })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
          />
          <button
            type="submit"
            className="py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
          >
            Save Vendor
          </button>
        </form>
      )}

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-3 px-4 font-medium">Vendor</th>
              <th className="py-3 px-4 font-medium">Phone</th>
              <th className="py-3 px-4 font-medium">Category</th>
              <th className="py-3 px-4 font-medium">Latest Quote</th>
              <th className="py-3 px-4 font-medium">Expected Delivery</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {vendors.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500">
                  No vendors added yet.
                </td>
              </tr>
            ) : (
              vendors.map((v) => (
                <tr key={v.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4">
                    <div className="font-medium text-slate-100">{v.vendorName}</div>
                    <div className="text-[11px] text-slate-500">{v.contactPerson}</div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-300">{v.phone}</td>
                  <td className="py-3 px-4 text-slate-300">{v.category || 'General'}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-200">
                    {v.latestQuoteAmount ? `₹${v.latestQuoteAmount.toLocaleString('en-IN')}` : '—'}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                    {v.expectedDeliveryDate || '—'}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={v.deliveryStatus}
                      onChange={(e) => onUpdateVendor(v.id, { deliveryStatus: e.target.value })}
                      className="bg-[#0B1120] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
                    >
                      <option value="on_track">on_track</option>
                      <option value="confirmed">confirmed</option>
                      <option value="delayed">delayed</option>
                      <option value="quote_pending">quote_pending</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteVendor(v.id)}
                      className="p-1.5 text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================================================================
 * PURCHASE ORDERS VIEW
 * ========================================================================== */

interface PurchaseOrdersViewProps {
  purchaseOrders: PurchaseOrder[];
  onCreatePO: (id: string, data: Record<string, unknown>) => Promise<void>;
  onUpdatePO: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onDeletePO: (id: string) => Promise<void>;
}

export function PurchaseOrdersView({
  purchaseOrders,
  onCreatePO,
  onUpdatePO,
  onDeletePO,
}: PurchaseOrdersViewProps) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    poNumber: `PO-${Math.floor(4100 + Math.random() * 800)}`,
    vendorName: '',
    itemsSummary: '',
    amount: 55000,
    expectedDate: new Date(Date.now() + 259200000).toISOString().slice(0, 10),
    status: 'issued' as PurchaseOrder['status'],
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.poNumber.trim() || !form.vendorName.trim() || !form.itemsSummary.trim()) return;
    await onCreatePO(makeSafeId('po'), form);
    setShowForm(false);
    setForm({
      poNumber: `PO-${Math.floor(4100 + Math.random() * 800)}`,
      vendorName: '',
      itemsSummary: '',
      amount: 55000,
      expectedDate: new Date(Date.now() + 259200000).toISOString().slice(0, 10),
      status: 'issued',
    });
    toast.success('Purchase Order created.');
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">Purchase Orders</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Active supplier POs monitored by Dialwise vendor follow-up agents
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          New PO
        </button>
      </div>

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="bg-[#111827] border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-6 gap-3"
        >
          <input
            required
            placeholder="PO Number *"
            value={form.poNumber}
            onChange={(e) => setForm({ ...form, poNumber: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
          />
          <input
            required
            placeholder="Vendor Name *"
            value={form.vendorName}
            onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            required
            placeholder="Items Summary *"
            value={form.itemsSummary}
            onChange={(e) => setForm({ ...form, itemsSummary: e.target.value })}
            className="md:col-span-2 bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            type="number"
            placeholder="Amount (INR)"
            value={form.amount}
            onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
          />
          <button
            type="submit"
            className="py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
          >
            Create PO
          </button>
        </form>
      )}

      <div className="bg-[#111827] border border-slate-800/90 rounded-xl overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-slate-400">
              <th className="py-3 px-4 font-medium">PO Number</th>
              <th className="py-3 px-4 font-medium">Vendor</th>
              <th className="py-3 px-4 font-medium">Items</th>
              <th className="py-3 px-4 font-medium">Amount</th>
              <th className="py-3 px-4 font-medium">Expected Date</th>
              <th className="py-3 px-4 font-medium">Status</th>
              <th className="py-3 px-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {purchaseOrders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center text-slate-500">
                  No purchase orders recorded yet.
                </td>
              </tr>
            ) : (
              purchaseOrders.map((po) => (
                <tr key={po.id} className="hover:bg-slate-800/30">
                  <td className="py-3 px-4 font-mono font-medium text-teal-300">{po.poNumber}</td>
                  <td className="py-3 px-4 text-slate-100">{po.vendorName}</td>
                  <td className="py-3 px-4 text-slate-300">{po.itemsSummary}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-100">
                    ₹{po.amount.toLocaleString('en-IN')}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-300">
                    {po.expectedDate || '—'}
                  </td>
                  <td className="py-3 px-4">
                    <select
                      value={po.status}
                      onChange={(e) => onUpdatePO(po.id, { status: e.target.value })}
                      className="bg-[#0B1120] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
                    >
                      <option value="draft">draft</option>
                      <option value="pending_approval">pending_approval</option>
                      <option value="issued">issued</option>
                      <option value="delivered">delivered</option>
                      <option value="delayed">delayed</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onDeletePO(po.id)}
                      className="p-1.5 text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ============================================================================
 * APPROVALS & FOLLOW-UP TASKS VIEW
 * ========================================================================== */

interface ApprovalsViewProps {
  operatorEmail: string;
  approvals: ApprovalRequest[];
  followupTasks: FollowupTask[];
  onCreateApproval: (id: string, data: Record<string, unknown>) => Promise<void>;
  onDecideApproval: (
    id: string,
    patch: { status: 'approved' | 'rejected'; decisionNote: string; decidedBy: string }
  ) => Promise<void>;
  onUpdateTask: (id: string, patch: Record<string, unknown>) => Promise<void>;
  onLogAudit: (
    action: string,
    resourceType: string,
    detail: string,
    resourceId?: string
  ) => Promise<void>;
}

export function ApprovalsView({
  operatorEmail,
  approvals,
  followupTasks,
  onCreateApproval,
  onDecideApproval,
  onUpdateTask,
  onLogAudit,
}: ApprovalsViewProps) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [showNew, setShowNew] = useState(false);
  const [newForm, setNewForm] = useState({
    requestType: 'high_value_order' as ApprovalRequest['requestType'],
    title: '',
    details: '',
    amount: 75000,
  });

  const handleDecision = async (req: ApprovalRequest, decision: 'approved' | 'rejected') => {
    const decisionNote = (notes[req.id] || '').trim() || `Marked ${decision} by ${operatorEmail}`;
    await onDecideApproval(req.id, {
      status: decision,
      decisionNote,
      decidedBy: operatorEmail,
    });
    await onLogAudit(
      `approval_${decision}`,
      'approval',
      `${decision.toUpperCase()} "${req.title}": ${decisionNote}`,
      req.id
    );
    toast.success(`Approval request ${decision}.`);
  };

  const handleCreateManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.title.trim() || !newForm.details.trim()) return;
    await onCreateApproval(makeSafeId('appr'), {
      requestType: newForm.requestType,
      title: newForm.title.trim(),
      details: newForm.details.trim(),
      amount: Number(newForm.amount) || 0,
      requestedByAgent: 'Manual Operator Escalation',
      status: 'pending',
    });
    setShowNew(false);
    setNewForm({ requestType: 'high_value_order', title: '', details: '', amount: 75000 });
    toast.success('Approval request queued.');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold font-display text-slate-50">
            Human-in-the-Loop Approvals & Follow-Ups
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            High-value orders (&gt;₹50,000), discounts (&gt;10%), payment links, and escalations routed by the Tool Policy Gateway
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          Create Request
        </button>
      </div>

      {showNew && (
        <form
          onSubmit={handleCreateManual}
          className="bg-[#111827] border border-slate-800 rounded-xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3"
        >
          <select
            value={newForm.requestType}
            onChange={(e) =>
              setNewForm({ ...newForm, requestType: e.target.value as ApprovalRequest['requestType'] })
            }
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          >
            <option value="high_value_order">High-Value Order</option>
            <option value="discount_request">Discount Request</option>
            <option value="price_increase">Vendor Price Increase</option>
            <option value="special_commitment">Special Commitment</option>
            <option value="callback_escalation">Callback Escalation</option>
          </select>
          <input
            required
            placeholder="Title *"
            value={newForm.title}
            onChange={(e) => setNewForm({ ...newForm, title: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            required
            placeholder="Details *"
            value={newForm.details}
            onChange={(e) => setNewForm({ ...newForm, details: e.target.value })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100"
          />
          <input
            type="number"
            placeholder="Amount (INR)"
            value={newForm.amount}
            onChange={(e) => setNewForm({ ...newForm, amount: Number(e.target.value) })}
            className="bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-100 font-mono"
          />
          <button
            type="submit"
            className="py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg"
          >
            Queue Approval
          </button>
        </form>
      )}

      {/* Approvals Queue */}
      <div className="space-y-3">
        {approvals.length === 0 ? (
          <div className="bg-[#111827] border border-slate-800 rounded-xl p-8 text-center text-xs text-slate-500">
            No approval requests pending. Test a high-value order or discount in AI Playground to see automatic approval routing.
          </div>
        ) : (
          approvals.map((req) => (
            <div
              key={req.id}
              className="bg-[#111827] border border-slate-800/90 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-semibold text-slate-100">{req.title}</span>
                  <span className="font-mono text-[11px] text-slate-400">
                    ({req.requestType.replace(/_/g, ' ')})
                  </span>
                  {typeof req.amount === 'number' && req.amount > 0 && (
                    <span className="font-mono tabular-nums text-teal-400">
                      ₹{req.amount.toLocaleString('en-IN')}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-400">{req.details}</p>
                {req.status !== 'pending' && (
                  <div className="text-[11px] text-slate-400 pt-1">
                    Decision:{' '}
                    <strong
                      className={req.status === 'approved' ? 'text-emerald-400' : 'text-red-400'}
                    >
                      {req.status.toUpperCase()}
                    </strong>{' '}
                    by {req.decidedBy || 'operator'} — {req.decisionNote}
                  </div>
                )}
              </div>

              {req.status === 'pending' && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <input
                    value={notes[req.id] || ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                    placeholder="Decision note…"
                    className="bg-[#0B1120] border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 w-52"
                  />
                  <button
                    type="button"
                    onClick={() => handleDecision(req, 'approved')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium rounded-lg"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDecision(req, 'rejected')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 bg-red-600/90 hover:bg-red-500 text-white text-xs font-medium rounded-lg"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Follow-up Tasks Section */}
      <div className="bg-[#111827] border border-slate-800/90 rounded-xl p-5 space-y-3">
        <h2 className="text-sm font-semibold font-display text-slate-100">
          Follow-Up Tasks ({followupTasks.length})
        </h2>
        {followupTasks.length === 0 ? (
          <div className="text-xs text-slate-500">No follow-up tasks created yet.</div>
        ) : (
          <div className="divide-y divide-slate-800/80">
            {followupTasks.map((task) => (
              <div key={task.id} className="py-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-medium text-slate-100">
                    {task.contactName}{' '}
                    <span className="text-[11px] font-mono text-amber-400 uppercase ml-1">
                      [{task.priority}]
                    </span>
                  </div>
                  <div className="text-slate-400 mt-0.5">{task.reason}</div>
                </div>
                <select
                  value={task.status}
                  onChange={(e) => onUpdateTask(task.id, { status: e.target.value })}
                  className="bg-[#0B1120] border border-slate-700 rounded px-2 py-1 text-xs text-slate-200"
                >
                  <option value="open">open</option>
                  <option value="in_progress">in_progress</option>
                  <option value="done">done</option>
                </select>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
