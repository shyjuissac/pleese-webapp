import { useState, useEffect, useRef } from 'react';
import { Plus, Pencil, Archive, RotateCcw, Upload, Download, Trash2 } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import DataTable, { Column } from '../components/DataTable';
import Modal from '../components/Modal';
import ConfirmModal from '../components/ConfirmModal';
import { StatusBadge } from '../components/Badges';
import { useToast } from '../components/Toast';
import type { Packaging as PackagingType, Supplier, StatusType, VatStatus } from '../types/database';

const DEFAULT_CATEGORIES = ['Boxes', 'Bags', 'Labels', 'Tubs & Pots', 'Boards & Bases', 'Tissue & Wrap', 'Tape & Fasteners', 'General'];

const EMPTY_FORM = {
  name: '', category: 'General', supplier_id: '', pack_quantity: '' as unknown as number,
  pack_price: '' as unknown as number, vat_status: 'zero' as VatStatus, notes: '', status: 'active' as StatusType,
};

export default function Packaging() {
  const toast = useToast();
  const [items, setItems] = useState<PackagingType[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState<PackagingType | null>(null);
  const [editing, setEditing] = useState<PackagingType | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | StatusType>('active');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    const [pkgRes, supRes, settingsRes] = await Promise.all([
      supabase.from('packaging').select('*, supplier:suppliers(id,name)').eq('business_id', BUSINESS_ID).order('name'),
      supabase.from('suppliers').select('id, name').eq('business_id', BUSINESS_ID).eq('status', 'active').order('name'),
      supabase.from('settings').select('key, value').eq('business_id', BUSINESS_ID).eq('key', 'packaging_categories').maybeSingle(),
    ]);
    setItems(pkgRes.data ?? []);
    setSuppliers((supRes.data ?? []) as Supplier[]);
    if (settingsRes.data?.value) {
      setCategories(settingsRes.data.value.split(',').map((c: string) => c.trim()).filter(Boolean));
    }
    setLoading(false);
  }

  function validate() {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Name is required';
    if (!form.pack_quantity || Number(form.pack_quantity) <= 0) errs.pack_quantity = 'Must be greater than 0';
    if (String(form.pack_price).trim() === '' || Number(form.pack_price) < 0) errs.pack_price = 'Pack price is required';
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function openNew() {
    setEditing(null);
    setForm({ ...EMPTY_FORM });
    setFormErrors({});
    setModalOpen(true);
  }

  function openEdit(p: PackagingType) {
    setEditing(p);
    setForm({ name: p.name, category: p.category || 'General', supplier_id: p.supplier_id ?? '', pack_quantity: p.pack_quantity, pack_price: p.pack_price, vat_status: p.vat_status, notes: p.notes ?? '', status: p.status });
    setFormErrors({});
    setModalOpen(true);
  }

  async function save() {
    if (!validate()) return;
    setSaving(true);
    const packQty = Number(form.pack_quantity);
    const packPrice = Number(form.pack_price);
    const costPerItem = packPrice / packQty;
    const payload = {
      business_id: BUSINESS_ID, supplier_id: form.supplier_id || null,
      name: form.name.trim(), category: form.category,
      pack_quantity: packQty, pack_price: packPrice, cost_per_item: costPerItem,
      vat_status: form.vat_status, notes: form.notes || null, status: form.status,
      updated_at: new Date().toISOString(),
    };
    if (editing) {
      await supabase.from('packaging').update(payload).eq('id', editing.id);
      toast.success('Packaging updated', editing.name);
    } else {
      await supabase.from('packaging').insert(payload);
      toast.success('Packaging added', form.name);
    }
    setSaving(false);
    setModalOpen(false);
    load();
  }

  async function toggleArchive(p: PackagingType) {
    const newStatus = p.status === 'archived' ? 'active' : 'archived';
    await supabase.from('packaging').update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', p.id);
    toast.success(newStatus === 'archived' ? 'Item archived' : 'Item restored', p.name);
    load();
  }

  async function deleteItem() {
    if (!deleteConfirm) return;
    const { error } = await supabase.from('packaging').delete().eq('id', deleteConfirm.id);
    if (error) { toast.error('Cannot delete item', 'It may be used in one or more recipes.'); }
    else { toast.success('Packaging deleted', deleteConfirm.name); }
    setDeleteConfirm(null);
    load();
  }

  function handleCsvImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const text = evt.target?.result as string;
      const lines = text.split('\n').filter(Boolean);
      if (lines.length < 2) { toast.error('Import failed', 'CSV appears empty'); return; }
      const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/"/g, ''));
      let imported = 0;
      for (const line of lines.slice(1)) {
        const values = line.split(',').map(v => v.trim().replace(/"/g, ''));
        const row: Record<string, string> = {};
        headers.forEach((h, i) => { row[h] = values[i] ?? ''; });
        if (!row.name) continue;
        const qty = parseFloat(row.pack_quantity) || 1;
        const price = parseFloat(row.pack_price) || 0;
        await supabase.from('packaging').insert({
          business_id: BUSINESS_ID, name: row.name, category: row.category || 'General',
          pack_quantity: qty, pack_price: price, cost_per_item: price / qty,
          vat_status: row.vat_status || 'zero', notes: row.notes || null, status: 'active',
        });
        imported++;
      }
      toast.success(`${imported} item${imported !== 1 ? 's' : ''} imported`);
      load();
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function exportCsv() {
    const headers = ['name', 'category', 'pack_quantity', 'pack_price', 'cost_per_item', 'vat_status', 'notes', 'status'];
    const rows = items.map(p => [p.name, p.category || '', p.pack_quantity, p.pack_price, p.cost_per_item, p.vat_status, p.notes ?? '', p.status]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${v}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'packaging.csv';
    a.click();
  }

  const filtered = items.filter(i => {
    if (statusFilter !== 'all' && i.status !== statusFilter) return false;
    if (categoryFilter !== 'all' && (i.category || 'General') !== categoryFilter) return false;
    return true;
  });
  const uniqueCategories = ['all', ...Array.from(new Set(items.map(i => i.category || 'General'))).sort()];
  const costPreview = Number(form.pack_quantity) > 0 ? Number(form.pack_price) / Number(form.pack_quantity) : 0;

  const columns: Column<PackagingType>[] = [
    { key: 'name', header: 'Item', sortable: true, render: (p) => (
      <div>
        <div className="font-semibold text-slate-900">{p.name}</div>
        <div className="text-xs text-slate-400 mt-0.5">{p.category || 'General'}</div>
      </div>
    )},
    { key: 'supplier', header: 'Supplier', render: (p) => (p as any).supplier?.name ? <span className="text-sm text-slate-600">{(p as any).supplier.name}</span> : <span className="text-slate-300 text-sm">—</span> },
    { key: 'pack_quantity', header: 'Pack Qty', sortable: true, render: (p) => <span className="font-mono text-sm">{Number(p.pack_quantity).toFixed(0)}</span> },
    { key: 'pack_price', header: 'Pack Price', sortable: true, render: (p) => <span className="font-mono text-sm">£{Number(p.pack_price).toFixed(4)}</span> },
    { key: 'cost_per_item', header: 'Cost / Item', sortable: true, render: (p) => (
      <span className="font-mono text-sm font-semibold text-slate-900">£{Number(p.cost_per_item).toFixed(6)}</span>
    )},
    { key: 'vat_status', header: 'VAT', render: (p) => (
      <span className={`text-xs px-2 py-0.5 rounded-md font-semibold ${p.vat_status === 'zero' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
        {p.vat_status === 'zero' ? '0%' : p.vat_status === 'standard' ? '20%' : 'Exempt'}
      </span>
    )},
    { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
    { key: 'actions', header: '', className: 'w-24', render: (p) => (
      <div className="flex items-center gap-0.5 justify-end" onClick={e => e.stopPropagation()}>
        <button onClick={() => openEdit(p)} className="btn-icon"><Pencil size={13} /></button>
        <button onClick={() => toggleArchive(p)} className="btn-icon">{p.status === 'archived' ? <RotateCcw size={13} /> : <Archive size={13} />}</button>
        <button onClick={() => setDeleteConfirm(p)} className="btn-icon hover:text-rose-600 hover:bg-rose-50"><Trash2 size={13} /></button>
      </div>
    )},
  ];

  return (
    <div className="p-8">
      <div className="page-header">
        <div>
          <h1 className="page-title">Packaging</h1>
          <p className="page-subtitle">Manage packaging items used in recipes</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={exportCsv}><Download size={14} />Export</button>
          <button className="btn-secondary" onClick={() => fileRef.current?.click()}><Upload size={14} />Import CSV</button>
          <input type="file" accept=".csv" ref={fileRef} className="hidden" onChange={handleCsvImport} />
          <button className="btn-primary" onClick={openNew}><Plus size={15} />Add Packaging</button>
        </div>
      </div>

      <div className="card p-6">
        {loading ? <div className="py-12 text-center text-slate-400">Loading…</div> : (
          <DataTable
            data={filtered}
            columns={columns}
            searchKeys={['name', 'category']}
            searchPlaceholder="Search packaging…"
            emptyMessage="No packaging items match your filters."
            filters={
              <div className="flex items-center gap-2">
                <select className="select w-36" value={statusFilter} onChange={e => setStatusFilter(e.target.value as 'all' | StatusType)}>
                  <option value="all">All status</option>
                  <option value="active">Active</option>
                  <option value="archived">Archived</option>
                </select>
                <select className="select w-44" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
                  {uniqueCategories.map(c => <option key={c} value={c}>{c === 'all' ? 'All categories' : c}</option>)}
                </select>
              </div>
            }
          />
        )}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? `Edit — ${editing.name}` : 'Add Packaging Item'} size="md"
        footer={<>
          <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
          <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : editing ? 'Save Changes' : 'Add Item'}</button>
        </>}
      >
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="label">Item name *</label>
            <input className={`input ${formErrors.name ? 'ring-2 ring-rose-400 border-transparent' : ''}`} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Kraft Cake Box 6 inch" autoFocus />
            {formErrors.name && <p className="field-error">{formErrors.name}</p>}
          </div>
          <div>
            <label className="label">Category</label>
            <select className="select" value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Supplier</label>
            <select className="select" value={form.supplier_id} onChange={e => setForm(f => ({ ...f, supplier_id: e.target.value }))}>
              <option value="">— None —</option>
              {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Pack quantity (items) *</label>
            <input className={`input ${formErrors.pack_quantity ? 'ring-2 ring-rose-400 border-transparent' : ''}`} type="number" min="1" step="1" value={form.pack_quantity} onChange={e => setForm(f => ({ ...f, pack_quantity: e.target.value as unknown as number }))} placeholder="e.g. 50" />
            {formErrors.pack_quantity && <p className="field-error">{formErrors.pack_quantity}</p>}
          </div>
          <div>
            <label className="label">Pack price (£) *</label>
            <input className={`input ${formErrors.pack_price ? 'ring-2 ring-rose-400 border-transparent' : ''}`} type="number" min="0" step="0.01" value={form.pack_price} onChange={e => setForm(f => ({ ...f, pack_price: e.target.value as unknown as number }))} placeholder="e.g. 12.50" />
            {formErrors.pack_price && <p className="field-error">{formErrors.pack_price}</p>}
          </div>
          <div>
            <label className="label">VAT status</label>
            <select className="select" value={form.vat_status} onChange={e => setForm(f => ({ ...f, vat_status: e.target.value as VatStatus }))}>
              <option value="zero">Zero rated (0%)</option>
              <option value="standard">Standard (20%)</option>
              <option value="exempt">Exempt</option>
            </select>
          </div>
          <div>
            <label className="label">Status</label>
            <select className="select" value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value as StatusType }))}>
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          <div className="col-span-2">
            <label className="label">Notes</label>
            <textarea className="input resize-none" rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Size, material, supplier notes…" />
          </div>
          <div className="col-span-2 bg-gradient-to-r from-slate-50 to-slate-50 rounded-xl p-4 border border-slate-100">
            <p className="section-label text-slate-400 mb-1">Cost per item</p>
            <span className="text-2xl font-bold text-slate-900">£{costPreview.toFixed(6)}</span>
          </div>
        </div>
      </Modal>

      <ConfirmModal
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={deleteItem}
        title="Delete packaging item?"
        message={`"${deleteConfirm?.name}" will be permanently deleted. Items used in recipes cannot be deleted.`}
        confirmLabel="Delete"
        destructive
      />
    </div>
  );
}
