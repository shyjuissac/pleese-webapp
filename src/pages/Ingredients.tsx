import { useState, useEffect, useRef } from 'react';
import { Plus, Pencil, Archive, RotateCcw, TrendingUp, Upload, Download, Trash2, Tag, CheckSquare, Square, X, AlertCircle, ChevronDown } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import DataTable, { Column } from '../components/DataTable';
import Modal from '../components/Modal';
import ConfirmModal from '../components/ConfirmModal';
import { StatusBadge, WarningTag } from '../components/Badges';
import { calcPricePerBaseUnit, getBaseUnit } from '../lib/calculations';
import { useToast } from '../components/Toast';
import type { Ingredient, Supplier, StatusType, PackUnit, VatStatus } from '../types/database';

const UNITS: PackUnit[] = ['g', 'kg', 'ml', 'L', 'each'];
const DEFAULT_CATEGORIES = ['Dairy', 'Flour & Grains', 'Sugars & Sweeteners', 'Fats & Oils', 'Eggs', 'Fruit & Purees', 'Nuts & Seeds', 'Chocolate & Cocoa', 'Flavourings & Extracts', 'Raising Agents', 'Spices', 'General'];

const EMPTY_FORM = {
  name: '', category: 'General', supplier_id: '', supplier_product_code: '',
  pack_size: '' as unknown as number, pack_unit: 'g' as PackUnit,
  pack_price: '' as unknown as number, vat_status: 'zero' as VatStatus,
  wastage_percentage: 0, notes: '', status: 'active' as StatusType,
};

function freshnessDot(lastUpdated: string, status: StatusType): { color: string; label: string } | null {
  if (status !== 'active') return null;
  const days = Math.floor((Date.now() - new Date(lastUpdated).getTime()) / 86400000);
  if (days <= 7) return { color: 'bg-emerald-400', label: `Updated ${days}d ago` };
  if (days <= 30) return { color: 'bg-amber-400', label: `Updated ${days}d ago` };
  return { color: 'bg-rose-400', label: `${days}d — stale` };
}

export default function Ingredients() {
  const toast = useToast();
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [categories, setCategories] = useState<string[]>(DEFAULT_CATEGORIES);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [historyModal, setHistoryModal] = useState<Ingredient | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [deleteConfirm, setDeleteConfirm] = useState<Ingredient | null>(null);
  const [bulkDeleteConfirm, setBulkDeleteConfirm] = useState(false);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkField, setBulkField] = useState<'category' | 'supplier_id' | 'vat_status' | 'wastage_percentage'>('category');
  const [bulkValue, setBulkValue] = useState('');
  const [editing, setEditing] = useState<Ingredient | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | StatusType>('active');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [supplierFilter, setSupplierFilter] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { load(); }, []);

  async function load() {
    setLoading(true);
    const [ingRes, supRes, settingsRes] = await Promise.all([
      supabase.from('ingredients').select('*, supplier:suppliers(id, name)').eq('business_id', BUSINESS_ID).order('name'),
      supabase.from('suppliers').select('id, name').eq('business_id', BUSINESS_ID).eq('status', 'active').order('name'),
      supabase.from('settings').select('key, value').eq('business_id', BUSINESS_ID).eq('key', 'ingredient_categories').maybeSingle(),
    ]);
    setIngredients(ingRes.data ?? []);
    setSuppliers((supRes.data ?? []) as Supplier[]);
    if (settingsRes.data?.value) {
      setCategories(settingsRes.data.value.split(',').map((c: string) => c.trim()).filter(Boolean));
    }
    setSelected(new Set());
    setLoading(false);
  }

  function validate() {
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Ingredient name is required';
    if (!form.pack_size || Number(form.pack_size) <= 0) errs.pack_size = 'Must be greater than 0';
    if (String(form.pack_price).trim() === '' || Number(form.pack_price) < 0) errs.pack_price = 'Pack price is required';
    // Duplicate detection (only for new ingredients)
    if (!editing) {
      const nameLower = form.name.trim().toLowerCase();
      const dup = ingredients.find(i => i.name.toLowerCase() === nameLower);
      if (dup) errs.name = `"${dup.name}" already exists (status: ${dup.status})`;
    }
    setFormErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function openNew() {
    setEditing(null);
    setForm({ ...EMPTY_FORM });
    setFormErrors({});
    setModalOpen(true);
  }

  function openEdit(i: Ingredient) {
    setEditing(i);
    setForm({
      name: i.name, category: i.category || 'General', supplier_id: i.supplier_id ?? '',
      supplier_product_code: i.supplier_product_code ?? '', pack_size: i.pack_size,
      pack_unit: i.pack_unit, pack_price: i.pack_price, vat_status: i.vat_status,
      wastage_percentage: i.wastage_percentage, notes: i.notes ?? '', status: i.status,
    });
    setFormErrors({});
    setModalOpen(true);
  }

  async function openHistory(i: Ingredient) {
    setHistoryModal(i);
    const { data } = await supabase.from('ingredient_price_history').select('*').eq('ingredient_id', i.id).order('changed_at', { ascending: false });
    setHistory(data ?? []);
  }

  async function save() {
    if (!validate()) return;
    setSaving(true);
    const packSize = Number(form.pack_size);
    const packPrice = Number(form.pack_price);
    const ppbu = calcPricePerBaseUnit({ pack_price: packPrice, pack_size: packSize, pack_unit: form.pack_unit, wastage_percentage: form.wastage_percentage });
    const baseUnit = getBaseUnit(form.pack_unit);

    const payload = {
      business_id: BUSINESS_ID, supplier_id: form.supplier_id || null,
      name: form.name.trim(), category: form.category,
      supplier_product_code: form.supplier_product_code || null,
      pack_size: packSize, pack_unit: form.pack_unit, pack_price: packPrice,
      vat_status: form.vat_status, wastage_percentage: form.wastage_percentage,
      price_per_base_unit: ppbu, base_unit: baseUnit,
      last_updated: new Date().toISOString(), notes: form.notes || null,
      status: form.status, updated_at: new Date().toISOString(),
    };

    if (editing) {
      if (editing.pack_price !== packPrice) {
        await supabase.from('ingredient_price_history').insert({
          ingredient_id: editing.id, old_pack_price: editing.pack_price,
          new_pack_price: packPrice, old_price_per_base_unit: editing.price_per_base_unit,
          new_price_per_base_unit: ppbu,
        });
      }
      const { error } = await supabase.from('ingredients').update(payload).eq('id', editing.id);
      if (error) { toast.error('Failed to save', error.message); setSaving(false); return; }
      toast.success('Ingredient updated', editing.name);
    } else {
      const { data, error } = await supabase.from('ingredients').insert(payload).select().maybeSingle();
      if (error || !data) { toast.error('Failed to save', error?.message); setSaving(false); return; }
      await supabase.from('ingredient_price_history').insert({
        ingredient_id: data.id, old_pack_price: null, new_pack_price: packPrice,
        old_price_per_base_unit: null, new_price_per_base_unit: ppbu,
      });
      toast.success('Ingredient added', form.name);
    }

    setSaving(false);
    setModalOpen(false);
    load();
  }

  async function toggleArchive(i: Ingredient) {
    const newStatus = i.status === 'archived' ? 'active' : 'archived';
    await supabase.from('ingredients').update({ status: newStatus, updated_at: new Date().toISOString() }).eq('id', i.id);
    toast.success(newStatus === 'archived' ? 'Ingredient archived' : 'Ingredient restored', i.name);
    load();
  }

  async function deleteIngredient() {
    if (!deleteConfirm) return;
    const { error } = await supabase.from('ingredients').delete().eq('id', deleteConfirm.id);
    if (error) { toast.error('Cannot delete ingredient', 'It may be used in one or more recipes.'); }
    else { toast.success('Ingredient deleted', deleteConfirm.name); }
    setDeleteConfirm(null);
    load();
  }

  // Bulk actions
  async function bulkArchive() {
    const ids = [...selected];
    await Promise.all(ids.map(id =>
      supabase.from('ingredients').update({ status: 'archived', updated_at: new Date().toISOString() }).eq('id', id)
    ));
    toast.success(`${ids.length} ingredient${ids.length !== 1 ? 's' : ''} archived`);
    setSelected(new Set());
    load();
  }

  async function bulkDelete() {
    const ids = [...selected];
    let failed = 0;
    await Promise.all(ids.map(async id => {
      const { error } = await supabase.from('ingredients').delete().eq('id', id);
      if (error) failed++;
    }));
    if (failed > 0) toast.error(`${failed} ingredient${failed !== 1 ? 's' : ''} could not be deleted`, 'They may be used in recipes');
    else toast.success(`${ids.length - failed} ingredient${ids.length - failed !== 1 ? 's' : ''} deleted`);
    setBulkDeleteConfirm(false);
    setSelected(new Set());
    load();
  }

  async function bulkEdit() {
    if (!bulkValue.trim() && bulkField !== 'wastage_percentage') return;
    const ids = [...selected];
    const update: Record<string, string | number | null> = { updated_at: new Date().toISOString() };
    if (bulkField === 'wastage_percentage') update.wastage_percentage = Number(bulkValue) || 0;
    else if (bulkField === 'supplier_id') update.supplier_id = bulkValue || null;
    else update[bulkField] = bulkValue;
    await Promise.all(ids.map(id => supabase.from('ingredients').update(update).eq('id', id)));
    toast.success(`${ids.length} ingredient${ids.length !== 1 ? 's' : ''} updated`);
    setBulkEditOpen(false);
    setBulkValue('');
    setSelected(new Set());
    load();
  }

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selected.size === filtered.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(filtered.map(i => i.id)));
    }
  }

  function handleCsvImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const text = evt.target?.result as string;
      const lines = text.split('\n').filter(Boolean);
      if (lines.length < 2) { toast.error('Import failed', 'CSV file appears empty'); return; }
      const headers = lines[0].split(',').map(h => h.trim().toLowerCase().replace(/"/g, ''));
      let imported = 0;
      for (const line of lines.slice(1)) {
        const values = line.split(',').map(v => v.trim().replace(/"/g, ''));
        const row: Record<string, string> = {};
        headers.forEach((h, i) => { row[h] = values[i] ?? ''; });
        if (!row.name) continue;
        const pu = (UNITS.includes(row.pack_unit as PackUnit) ? row.pack_unit : 'g') as PackUnit;
        const ps = parseFloat(row.pack_size) || 1;
        const pp = parseFloat(row.pack_price) || 0;
        const w = parseFloat(row.wastage_percentage) || 0;
        const ppbu = calcPricePerBaseUnit({ pack_price: pp, pack_size: ps, pack_unit: pu, wastage_percentage: w });
        await supabase.from('ingredients').insert({
          business_id: BUSINESS_ID, name: row.name, category: row.category || 'General',
          supplier_product_code: row.supplier_product_code || null, pack_size: ps,
          pack_unit: pu, pack_price: pp, vat_status: (row.vat_status as VatStatus) || 'zero',
          wastage_percentage: w, price_per_base_unit: ppbu, base_unit: getBaseUnit(pu),
          last_updated: new Date().toISOString(), notes: row.notes || null, status: 'active',
        });
        imported++;
      }
      toast.success(`${imported} ingredient${imported !== 1 ? 's' : ''} imported`);
      load();
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function exportCsv() {
    const headers = ['name', 'category', 'supplier_product_code', 'pack_size', 'pack_unit', 'pack_price', 'vat_status', 'wastage_percentage', 'price_per_base_unit', 'base_unit', 'notes', 'status'];
    const rows = ingredients.map(i => [i.name, i.category || '', i.supplier_product_code ?? '', i.pack_size, i.pack_unit, i.pack_price, i.vat_status, i.wastage_percentage, i.price_per_base_unit, i.base_unit, i.notes ?? '', i.status]);
    const csv = [headers, ...rows].map(r => r.map(v => `"${v}"`).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = 'ingredients.csv';
    a.click();
  }

  const filtered = ingredients.filter(i => {
    if (statusFilter !== 'all' && i.status !== statusFilter) return false;
    if (categoryFilter !== 'all' && (i.category || 'General') !== categoryFilter) return false;
    if (supplierFilter !== 'all') {
      if (supplierFilter === '__none__') { if (i.supplier_id) return false; }
      else if (i.supplier_id !== supplierFilter) return false;
    }
    return true;
  });

  const preview = calcPricePerBaseUnit({
    pack_price: Number(form.pack_price) || 0, pack_size: Number(form.pack_size) || 1,
    pack_unit: form.pack_unit, wastage_percentage: form.wastage_percentage,
  });

  const uniqueCategories = ['all', ...Array.from(new Set(ingredients.map(i => i.category || 'General'))).sort()];
  const allSelected = filtered.length > 0 && selected.size === filtered.length;
  const someSelected = selected.size > 0;

  const columns: Column<Ingredient>[] = [
    {
      key: 'select', header: '', className: 'w-10',
      render: (i) => (
        <button onClick={e => { e.stopPropagation(); toggleSelect(i.id); }} className="p-1 text-slate-400 hover:text-rose-500 transition-colors">
          {selected.has(i.id) ? <CheckSquare size={15} className="text-rose-500" /> : <Square size={15} />}
        </button>
      ),
    },
    { key: 'name', header: 'Ingredient', sortable: true, render: (i) => {
      const dot = freshnessDot(i.last_updated, i.status);
      return (
        <div>
          <div className="font-semibold text-slate-900 flex items-center gap-2">
            {dot && (
              <span title={dot.label} className={`inline-block w-2 h-2 rounded-full shrink-0 ${dot.color}`} />
            )}
            {i.name}
          </div>
          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-xs text-slate-400">{i.category || 'General'}</span>
            {i.supplier_product_code && <span className="text-xs text-slate-400">· {i.supplier_product_code}</span>}
          </div>
          {dot?.color === 'bg-rose-400' && i.status === 'active' && (
            <div className="mt-1"><WarningTag message="Price stale 30+ days" /></div>
          )}
        </div>
      );
    }},
    { key: 'supplier', header: 'Supplier', render: (i) => {
      const sup = (i as any).supplier;
      if (sup?.name) {
        return <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-700">{sup.name}</span>;
      }
      return (
        <span className="inline-flex items-center gap-1 text-xs text-amber-600">
          <AlertCircle size={11} /> No supplier
        </span>
      );
    }},
    { key: 'pack_size', header: 'Pack', sortable: true, render: (i) => {
      const suspiciousUnit = i.pack_unit === 'ml' && /chocolate|cocoa|butter/i.test(i.name);
      return (
        <span className="font-mono text-sm">
          {i.pack_size}{i.pack_unit}
          {suspiciousUnit && (
            <span title="Priced per ml — check this unit is correct" className="ml-1 text-amber-500"><AlertCircle size={11} className="inline" /></span>
          )}
        </span>
      );
    }},
    { key: 'pack_price', header: 'Pack Price', sortable: true, render: (i) => (
      <span className="font-mono text-sm">£{Number(i.pack_price).toFixed(4)}</span>
    )},
    { key: 'price_per_base_unit', header: 'Per Base Unit', sortable: true, render: (i) => (
      <div>
        <span className="font-mono text-sm font-semibold">£{Number(i.price_per_base_unit).toFixed(6)}</span>
        <span className="text-slate-400 text-xs ml-1">/{i.base_unit}</span>
      </div>
    )},
    { key: 'wastage_percentage', header: 'Waste', render: (i) => i.wastage_percentage > 0
      ? <span className="text-xs text-amber-600 font-medium">{i.wastage_percentage}%</span>
      : <span className="text-slate-400 text-xs">0%</span>
    },
    { key: 'vat_status', header: 'VAT', render: (i) => (
      <span className={`text-xs px-2 py-0.5 rounded-md font-semibold ${i.vat_status === 'zero' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
        {i.vat_status === 'zero' ? '0%' : i.vat_status === 'standard' ? '20%' : 'Exempt'}
      </span>
    )},
    { key: 'last_updated', header: 'Updated', sortable: true, render: (i) => {
      const dot = freshnessDot(i.last_updated, i.status);
      return (
        <span className={`text-xs font-medium ${dot?.color === 'bg-rose-400' ? 'text-rose-500' : dot?.color === 'bg-amber-400' ? 'text-amber-500' : 'text-slate-400'}`}>
          {new Date(i.last_updated).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' })}
        </span>
      );
    }},
    { key: 'status', header: 'Status', render: (i) => <StatusBadge status={i.status} /> },
    { key: 'actions', header: '', className: 'w-28', render: (i) => (
      <div className="flex items-center gap-0.5 justify-end" onClick={e => e.stopPropagation()}>
        <button onClick={() => openHistory(i)} title="Price history" className="btn-icon"><TrendingUp size={13} /></button>
        <button onClick={() => openEdit(i)} title="Edit" className="btn-icon"><Pencil size={13} /></button>
        <button onClick={() => toggleArchive(i)} title={i.status === 'archived' ? 'Restore' : 'Archive'} className="btn-icon">
          {i.status === 'archived' ? <RotateCcw size={13} /> : <Archive size={13} />}
        </button>
        <button onClick={() => setDeleteConfirm(i)} title="Delete" className="btn-icon hover:text-rose-600 hover:bg-rose-50"><Trash2 size={13} /></button>
      </div>
    )},
  ];

  return (
    <div className="p-8">
      {/* Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">Master Ingredients</h1>
          <p className="page-subtitle">All prices feed into recipe costings in real time — {ingredients.filter(i => i.status === 'active').length} active</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-secondary" onClick={exportCsv}><Download size={14} />Export</button>
          <button className="btn-secondary" onClick={() => fileRef.current?.click()}><Upload size={14} />Import CSV</button>
          <input type="file" accept=".csv" ref={fileRef} className="hidden" onChange={handleCsvImport} />
          <button className="btn-primary" onClick={openNew}><Plus size={15} />Add Ingredient</button>
        </div>
      </div>

      {/* CSV hint */}
      <div className="mb-4 flex items-center gap-2 text-xs text-slate-400">
        <Tag size={12} />
        CSV headers: name, category, pack_size, pack_unit, pack_price, vat_status, wastage_percentage, supplier_product_code, notes
      </div>

      {/* Bulk action bar */}
      {someSelected && (
        <div className="mb-4 flex items-center gap-3 px-4 py-2.5 bg-rose-50 border border-rose-200 rounded-xl">
          <button onClick={() => setSelected(new Set())} className="text-slate-400 hover:text-slate-600"><X size={14} /></button>
          <span className="text-sm font-semibold text-rose-700">{selected.size} ingredient{selected.size !== 1 ? 's' : ''} selected</span>
          <div className="flex items-center gap-2 ml-auto">
            <button className="btn-secondary h-8 px-3 text-xs" onClick={() => { setBulkField('category'); setBulkValue(''); setBulkEditOpen(true); }}>
              <ChevronDown size={12} />Bulk edit
            </button>
            <button className="btn-secondary h-8 px-3 text-xs" onClick={bulkArchive}>
              <Archive size={12} />Archive {selected.size}
            </button>
            <button className="btn-danger h-8 px-3 text-xs" onClick={() => setBulkDeleteConfirm(true)}>
              <Trash2 size={12} />Delete {selected.size}
            </button>
          </div>
        </div>
      )}

      <div className="card p-6">
        {/* Select all row */}
        {!loading && filtered.length > 0 && (
          <div className="flex items-center gap-2 mb-3 pb-3 border-b border-slate-100">
            <button onClick={toggleSelectAll} className="flex items-center gap-2 text-xs text-slate-500 hover:text-slate-700 transition-colors">
              {allSelected ? <CheckSquare size={14} className="text-rose-500" /> : <Square size={14} />}
              {allSelected ? 'Deselect all' : `Select all ${filtered.length}`}
            </button>
          </div>
        )}

        {loading ? <LoadingRows /> : (
          <DataTable
            data={filtered}
            columns={columns}
            searchKeys={['name', 'supplier_product_code', 'category']}
            searchPlaceholder="Search ingredients..."
            emptyMessage={statusFilter === 'active' ? "No active ingredients. Add your first ingredient to get started." : "No ingredients match your filters."}
            filters={
              <div className="flex items-center gap-2">
                <select className="select w-40" value={statusFilter} onChange={e => setStatusFilter(e.target.value as 'all' | StatusType)}>
                  <option value="all">All status</option>
                  <option value="active">Active</option>
                  <option value="archived">Archived</option>
                </select>
                <select className="select w-44" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}>
                  {uniqueCategories.map(c => <option key={c} value={c}>{c === 'all' ? 'All categories' : c}</option>)}
                </select>
                <select className="select w-44" value={supplierFilter} onChange={e => setSupplierFilter(e.target.value)}>
                  <option value="all">All suppliers</option>
                  <option value="__none__">No supplier</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
            }
          />
        )}
      </div>

      {/* Freshness legend */}
      <div className="mt-3 flex items-center gap-4 text-xs text-slate-400">
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />Updated &lt;7 days</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-amber-400 inline-block" />7–30 days</span>
        <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-rose-400 inline-block" />30+ days — stale</span>
      </div>

      {/* Add/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `Edit — ${editing.name}` : 'Add Ingredient'}
        size="lg"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setModalOpen(false)}>Cancel</button>
            <button className="btn-primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : editing ? 'Save Changes' : 'Add Ingredient'}</button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-4">
          <div className="col-span-2">
            <label className="label">Ingredient name *</label>
            <input className={`input ${formErrors.name ? 'ring-2 ring-rose-400 border-transparent' : ''}`} value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Unsalted Butter" autoFocus />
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
            <label className="label">Supplier product code</label>
            <input className="input" value={form.supplier_product_code} onChange={e => setForm(f => ({ ...f, supplier_product_code: e.target.value }))} placeholder="e.g. BRK-0042" />
          </div>
          <div>
            <label className="label">VAT status</label>
            <select className="select" value={form.vat_status} onChange={e => setForm(f => ({ ...f, vat_status: e.target.value as VatStatus }))}>
              <option value="zero">Zero rated (0%)</option>
              <option value="standard">Standard (20%)</option>
              <option value="exempt">Exempt</option>
            </select>
          </div>

          <div className="col-span-2 bg-slate-50 rounded-xl p-4 border border-slate-100 grid grid-cols-3 gap-3">
            <div>
              <label className="label">Pack size *</label>
              <input className={`input ${formErrors.pack_size ? 'ring-2 ring-rose-400 border-transparent' : ''}`} type="number" min="0" step="any" value={form.pack_size} onChange={e => setForm(f => ({ ...f, pack_size: e.target.value as unknown as number }))} placeholder="e.g. 25" />
              {formErrors.pack_size && <p className="field-error">{formErrors.pack_size}</p>}
            </div>
            <div>
              <label className="label">Unit</label>
              <select className="select" value={form.pack_unit} onChange={e => setForm(f => ({ ...f, pack_unit: e.target.value as PackUnit }))}>
                {UNITS.map(u => <option key={u} value={u}>{u}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Pack price (£) *</label>
              <input className={`input ${formErrors.pack_price ? 'ring-2 ring-rose-400 border-transparent' : ''}`} type="number" min="0" step="0.0001" value={form.pack_price} onChange={e => setForm(f => ({ ...f, pack_price: e.target.value as unknown as number }))} placeholder="e.g. 8.50" />
              {formErrors.pack_price && <p className="field-error">{formErrors.pack_price}</p>}
            </div>
          </div>

          <div>
            <label className="label">Wastage %</label>
            <input className="input" type="number" min="0" max="100" step="0.1" value={form.wastage_percentage} onChange={e => setForm(f => ({ ...f, wastage_percentage: Number(e.target.value) }))} placeholder="0" />
            <p className="field-hint">Extra amount bought to account for trimming / loss</p>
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
            <textarea className="input resize-none" rows={2} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Storage notes, quality specs, etc." />
          </div>

          {/* Live calc preview */}
          <div className="col-span-2 bg-gradient-to-r from-rose-50 to-rose-50/50 rounded-xl p-4 border border-rose-100">
            <p className="section-label text-rose-500 mb-2">Calculated price per base unit</p>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-slate-900">£{preview.toFixed(6)}</span>
              <span className="text-sm text-slate-500">per {getBaseUnit(form.pack_unit)}</span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              {Number(form.pack_size) || 0}{form.pack_unit} @ £{Number(form.pack_price) || 0} with {form.wastage_percentage}% wastage
            </p>
          </div>
        </div>
      </Modal>

      {/* Price History Modal */}
      <Modal open={!!historyModal} onClose={() => setHistoryModal(null)} title={`Price History — ${historyModal?.name}`} size="md">
        {history.length === 0 ? (
          <div className="py-8 text-center text-slate-400 text-sm">No price changes recorded yet.</div>
        ) : (
          <div className="space-y-2">
            {history.map((h, idx) => {
              const pct = h.old_pack_price > 0 ? ((h.new_pack_price - h.old_pack_price) / h.old_pack_price) * 100 : null;
              return (
                <div key={h.id} className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-100">
                  <div>
                    {idx === 0 && <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider block mb-1">Current</span>}
                    <div className="text-xs text-slate-500">{new Date(h.changed_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
                  </div>
                  <div className="text-right">
                    {h.old_pack_price != null && <div className="text-xs text-slate-400 line-through">£{Number(h.old_pack_price).toFixed(4)}</div>}
                    <div className="text-base font-bold text-slate-900">£{Number(h.new_pack_price).toFixed(4)}</div>
                    {pct != null && (
                      <div className={`text-xs font-semibold ${pct > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {pct > 0 ? '+' : ''}{pct.toFixed(1)}%
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Modal>

      {/* Delete single */}
      <ConfirmModal
        open={!!deleteConfirm}
        onClose={() => setDeleteConfirm(null)}
        onConfirm={deleteIngredient}
        title="Delete ingredient?"
        message={`"${deleteConfirm?.name}" will be permanently deleted. Ingredients used in recipes cannot be deleted.`}
        confirmLabel="Delete"
        destructive
      />

      {/* Bulk delete */}
      <ConfirmModal
        open={bulkDeleteConfirm}
        onClose={() => setBulkDeleteConfirm(false)}
        onConfirm={bulkDelete}
        title={`Delete ${selected.size} ingredient${selected.size !== 1 ? 's' : ''}?`}
        message="Ingredients used in recipes cannot be deleted and will be skipped. This action cannot be undone."
        confirmLabel={`Delete ${selected.size}`}
        destructive
      />

      {/* Bulk edit modal */}
      <Modal
        open={bulkEditOpen}
        onClose={() => setBulkEditOpen(false)}
        title={`Bulk edit ${selected.size} ingredient${selected.size !== 1 ? 's' : ''}`}
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setBulkEditOpen(false)}>Cancel</button>
            <button className="btn-primary" onClick={bulkEdit}>Apply to {selected.size}</button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="label">Field to update</label>
            <select className="select" value={bulkField} onChange={e => { setBulkField(e.target.value as typeof bulkField); setBulkValue(''); }}>
              <option value="category">Category</option>
              <option value="supplier_id">Supplier</option>
              <option value="vat_status">VAT status</option>
              <option value="wastage_percentage">Wastage %</option>
            </select>
          </div>
          <div>
            <label className="label">New value</label>
            {bulkField === 'category' && (
              <select className="select" value={bulkValue} onChange={e => setBulkValue(e.target.value)}>
                <option value="">— Select category —</option>
                {categories.map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            )}
            {bulkField === 'supplier_id' && (
              <select className="select" value={bulkValue} onChange={e => setBulkValue(e.target.value)}>
                <option value="">— None —</option>
                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            )}
            {bulkField === 'vat_status' && (
              <select className="select" value={bulkValue} onChange={e => setBulkValue(e.target.value)}>
                <option value="">— Select —</option>
                <option value="zero">Zero rated (0%)</option>
                <option value="standard">Standard (20%)</option>
                <option value="exempt">Exempt</option>
              </select>
            )}
            {bulkField === 'wastage_percentage' && (
              <input className="input" type="number" min="0" max="100" step="0.1" value={bulkValue} onChange={e => setBulkValue(e.target.value)} placeholder="e.g. 5" />
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}

function LoadingRows() {
  return (
    <div className="space-y-2">
      {[...Array(6)].map((_, i) => (
        <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
      ))}
    </div>
  );
}
