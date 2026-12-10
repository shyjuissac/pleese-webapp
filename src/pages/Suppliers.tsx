import { useState, useEffect } from 'react';
import { Plus, Pencil, Archive, RotateCcw, ExternalLink, Trash2, Package } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import DataTable, { Column } from '../components/DataTable';
import Modal from '../components/Modal';
import ConfirmModal from '../components/ConfirmModal';
import { StatusBadge } from '../components/Badges';
import { useToast } from '../components/Toast';
import type { Supplier, StatusType } from '../types/database';

interface SupplierForm {
  name: string; contact_name: string; email: string; phone: string; website: string;
  min_order_value: number | null; delivery_cost: number | null;
  lead_time_days: number | null; notes: string; status: StatusType;
}

const EMPTY: SupplierForm = {
  name: '', contact_name: '', email: '', phone: '', website: '',
  min_order_value: null, delivery_cost: null, lead_time_days: null, notes: '', status: 'active',
};

export default function Suppliers() {
  const toast = useToast();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [ingredientStats, setIngredientStats] = useState<Record<string, { count: number; totalValue: number }>>({});
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<Supplier | null>(null);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [form, setForm] = useState<SupplierForm>({ ...EMPTY });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | StatusType>('all');

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    const [suppRes, ingRes] = await Promise.all([
      supabase.from('suppliers').select('*').eq('business_id', BUSINESS_ID).order('name'),
      supabase.from('ingredients').select('supplier_id, pack_price').eq('business_id', BUSINESS_ID).eq('status', 'active'),
    ]);
    setSuppliers(suppRes.data ?? []);
    // Build ingredient stats per supplier
    const stats: Record<string, { count: number; totalValue: number }> = {};
    (ingRes.data ?? []).forEach((i: any) => {
      if (!i.supplier_id) return;
      if (!stats[i.supplier_id]) stats[i.supplier_id] = { count: 0, totalValue: 0 };
      stats[i.supplier_id].count++;
      stats[i.supplier_id].totalValue += Number(i.pack_price) || 0;
    });
    setIngredientStats(stats);
    setLoading(false);
  }

  function validate() {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Supplier name is required';
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function openNew() {
    setEditing(null);
    setForm({ ...EMPTY });
    setFormErrors({});
    setModalOpen(true);
  }

  function openEdit(s: Supplier) {
    setEditing(s);
    setForm({ name: s.name, contact_name: s.contact_name ?? '', email: s.email ?? '', phone: s.phone ?? '', website: s.website ?? '', min_order_value: s.min_order_value, delivery_cost: s.delivery_cost, lead_time_days: s.lead_time_days ?? null, notes: s.notes ?? '', status: s.status });
    setFormErrors({});
    setModalOpen(true);
  }

  async function save() {
    if (!validate()) return;
    setSaving(true);
    const payload = {
      business_id: BUSINESS_ID, name: form.name.trim(),
      contact_name: form.contact_name || null, email: form.email || null,
      phone: form.phone || null, website: form.website || null,
      min_order_value: form.min_order_value, delivery_cost: form.delivery_cost,
      lead_time_days: form.lead_time_days,
      notes: form.notes || null, status: form.status,
      updated_at: new Date().toISOString(),
    };
    if (editing) {
      await supabase.from('suppliers').update(payload).eq('id', editing.id);
      toast.success('Supplier updated', editing.name);
    } else {
      await supabase.from('suppliers').insert(payload);
      toast.success('Supplier added', form.name);
    }
    setSaving(false);
    setModalOpen(false);
    load();
  }

  async function toggleArchive(s: Supplier) {
    const newStatus = s.status === 'archived' ? 'active' : 'archived';
    await supabase.from('suppliers').update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', s.id);
    toast.success(newStatus === 'archived' ? 'Supplier archived' : 'Supplier restored', s.name);
    load();
  }

  async function deleteSupplier() {
    if (!deleteConfirm) return;
    const { error } = await supabase.from('suppliers').delete().eq('id', deleteConfirm.id);
    if (error) { toast.error('Cannot delete supplier', 'It may be linked to ingredients or packaging.'); }
    else { toast.success('Supplier deleted', deleteConfirm.name); }
    setDeleteConfirm(null);
    load();
  }

  const filtered = statusFilter === 'all' ? suppliers : suppliers.filter(s => s.status === statusFilter);

  const columns: Column<Supplier>[] = [
    { key: 'name', header: 'Supplier', sortable: true, render: (s) => (
      <div>
        <div className="font-semibold text-slate-900">{s.name}</div>
        {s.contact_name && <div className="text-xs text-slate-400">{s.contact_name}</div>}
      </div>
    )},
    { key: 'email', header: 'Email', render: (s) => s.email
      ? <a href={`mailto:${s.email}`} className="text-rose-600 hover:underline text-sm" onClick={e => e.stopPropagation()}>{s.email}</a>
      : <span className="text-slate-300 text-sm">—</span>
    },
    { key: 'phone', header: 'Phone', render: (s) => s.phone ? <span className="text-sm text-slate-600">{s.phone}</span> : <span className="text-slate-300 text-sm">—</span> },
    { key: 'min_order_value', header: 'Min. Order', sortable: true, render: (s) => s.min_order_value != null ? <span className="font-mono text-sm">£{Number(s.min_order_value).toFixed(2)}</span> : <span className="text-slate-300 text-sm">—</span> },
    { key: 'delivery_cost', header: 'Delivery', sortable: true, render: (s) => s.delivery_cost != null ? <span className="font-mono text-sm">£{Number(s.delivery_cost).toFixed(2)}</span> : <span className="text-slate-300 text-sm">—</span> },
    { key: 'lead_time_days', header: 'Lead Time', render: (s) => s.lead_time_days != null ? <span className="text-sm text-slate-600">{s.lead_time_days}d</span> : <span className="text-slate-300 text-sm">—</span> },
    { key: 'website', header: 'Website', render: (s) => s.website
      ? <a href={s.website} target="_blank" rel="noreferrer" className="text-rose-600 hover:underline flex items-center gap-1 text-sm" onClick={e => e.stopPropagation()}>Visit <ExternalLink size={11} /></a>
      : <span className="text-slate-300 text-sm">—</span>
    },
    { key: 'ingredients', header: 'Ingredients', render: (s) => {
      const stat = ingredientStats[s.id];
      if (!stat) return <span className="text-slate-300 text-sm">0</span>;
      return (
        <div>
          <span className="flex items-center gap-1.5 text-sm text-slate-700">
            <Package size={12} className="text-slate-400" />
            <span className="font-medium">{stat.count}</span>
          </span>
          <span className="text-xs text-slate-400">£{stat.totalValue.toFixed(2)} total</span>
        </div>
      );
    }},
    { key: 'status', header: 'Status', render: (s) => <StatusBadge status={s.status} /> },
    { key: 'actions', header: '', className: 'w-24', render: (s) => (
      <div className="flex items-center gap-0.5 justify-end" onClick={e => e.stopPropagation()}>
        <button onClick={() => openEdit(s)} className="btn-icon"><Pencil size={13} /></button>
        <button onClick={() => toggleArchive(s)} className="btn-icon">
          {s.status === 'archived' ? <RotateCcw size={13} /> : <Archive size={13} />}
        </button>
        <button onClick={() => setDeleteConfirm(s)} className="btn-icon hover:text-rose-600 hover:bg-rose-50"><Trash2 size={13} /></button>
      </div>
    )},
  ];

  return (
    <div className="p-8">
      <div className="page-header">
        <div>
          <h1 className="page-title">Suppliers</h1>
          <p className="page-subtitle">Manage your ingredient and packaging suppliers</p>
        </div>
        <button className="btn-primary" onClick={openNew}><Plus size={15} />Add Supplier</button>
      </div>

      <div className="card p-6">
        {loading ? (
          <div className="py-12 text-center text-slate-400">Loading…</div>
        ) : suppliers.length === 0 ? (
          <EmptyState
            title="No suppliers yet"
            message="Add your first supplier to start linking ingredients and packaging."
            action="Add Supplier"
            onAction={openNew}
          />
        ) : (
          <DataTable
            data={filtered}
            columns={columns}
            searchKeys={['name', 'contact_name', 'email']}
            searchPlaceholder="Search suppliers…"
            emptyMessage="No suppliers match your search."
            filters={
              <select className="select w-36" value={statusFilter} onChange={e => setStatusFilter(e.target.value as 'all' | StatusType)}>
                <option value="all">All status</option>
                <option value="active">Active</option>
                <option value="archived">Archived</option>
              </select>
            }
          />
        )}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit — ${editing.name}` : 'Add Supplier'} size="lg"
        footer={<>
          <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : editing ? 'Save Changes' : 'Add Supplier'}</button>
        </>}
      >
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="label">Supplier name *</label>
            <input className={`input ${formErrors.name ? 'ring-2 ring-rose-400 border-transparent' : ''}`} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Brakes Food Service" autoFocus />
            {formErrors.name && <p className="field-error">{formErrors.name}</p>}
          </div>
          <div>
            <label className="label">Contact name</label>
            <input className="input" value={form.contact_name ?? ''} onChange={e => setForm(f => ({ ...f, contact_name: e.target.value }))} placeholder="e.g. Sarah Jones" />
          </div>
          <div>
            <label className="label">Email</label>
            <input className="input" type="email" value={form.email ?? ''} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="orders@supplier.co.uk" />
          </div>
          <div>
            <label className="label">Phone</label>
            <input className="input" value={form.phone ?? ''} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} placeholder="01234 567890" />
          </div>
          <div>
            <label className="label">Website</label>
            <input className="input" value={form.website ?? ''} onChange={e => setForm(f => ({ ...f, website: e.target.value }))} placeholder="https://supplier.co.uk" />
          </div>
          <div>
            <label className="label">Min. order value (£)</label>
            <input className="input" type="number" min="0" step="0.01" value={form.min_order_value ?? ''} onChange={e => setForm(f => ({ ...f, min_order_value: e.target.value ? Number(e.target.value) : null }))} placeholder="0.00" />
          </div>
          <div>
            <label className="label">Delivery cost (£)</label>
            <input className="input" type="number" min="0" step="0.01" value={form.delivery_cost ?? ''} onChange={e => setForm(f => ({ ...f, delivery_cost: e.target.value ? Number(e.target.value) : null }))} placeholder="0.00" />
          </div>
          <div>
            <label className="label">Lead time (days)</label>
            <input className="input" type="number" min="0" step="1" value={form.lead_time_days ?? ''} onChange={e => setForm(f => ({ ...f, lead_time_days: e.target.value ? Number(e.target.value) : null }))} placeholder="e.g. 3" />
          </div>
          <div className="col-span-2">
            <label className="label">Notes</label>
            <textarea className="input resize-none" rows={2} value={form.notes ?? ''} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Lead times, ordering process, account details…" />
          </div>
          <div>
            <label className="label">Status</label>
            <select className="select" value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as StatusType }))}>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={deleteSupplier}
        title="Delete supplier?"
        message={`"${deleteConfirm?.name}" will be permanently deleted. Ingredients and packaging linked to this supplier will have their supplier cleared.`}
        confirmLabel="Delete"
        destructive
      />
    </div>
  );
}

function EmptyState({ title, message, action, onAction }: { title: string; message: string; action: string; onAction: () => void }) {
  return (
    <div className="text-center py-16">
      <div className="w-14 h-14 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto mb-4">
        <Truck size={24} className="text-slate-400" />
      </div>
      <h3 className="text-base font-semibold text-slate-800 mb-1">{title}</h3>
      <p className="text-sm text-slate-400 mb-5 max-w-xs mx-auto">{message}</p>
      <button className="btn-primary" onClick={onAction}><Plus size={15} />{action}</button>
    </div>
  );
}

function Truck({ size, className }: { size: number; className?: string }) {
  return <svg width={size} height={size} className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 17H3a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v3"/><rect width="9" height="11" x="11" y="11" rx="1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg>;
}
