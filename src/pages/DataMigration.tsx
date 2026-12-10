import { useState, useRef } from 'react';
import {
  Upload, Download, CheckCircle, AlertTriangle, XCircle, ArrowRight,
  RefreshCw, Users, Package, Box, ChefHat, Link, ClipboardList,
  ChevronDown, ChevronUp
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { useToast } from '../components/Toast';
import { calcPricePerBaseUnit, getBaseUnit } from '../lib/calculations';
import type { PackUnit, VatStatus, StatusType } from '../types/database';

// ─── Types ────────────────────────────────────────────────────────────────────

type ImportType = 'suppliers' | 'ingredients' | 'packaging' | 'recipes' | 'recipe_ingredients' | 'recipe_packaging';
type ConflictStrategy = 'update' | 'skip' | 'duplicate';
type RowAction = 'create' | 'update' | 'skip' | 'duplicate' | 'error';
type SupplierStatus = 'matched' | 'will_create' | 'none';

interface PreviewRow {
  index: number;
  raw: Record<string, string>;
  action: RowAction;
  supplierStatus?: SupplierStatus;
  matchedName?: string;
  error?: string;
  warnings: string[];
}

interface ImportSummary {
  created: number;
  updated: number;
  skipped: number;
  duplicated: number;
  failed: number;
  suppliersCreated: number;
  failedRows: PreviewRow[];
}

// ─── Import type configs ──────────────────────────────────────────────────────

interface ImportTypeConfig {
  key: ImportType;
  label: string;
  description: string;
  icon: LucideIcon;
  requiredColumns: string[];
  optionalColumns: string[];
  templateRows: string[][];
}

const IMPORT_TYPES: ImportTypeConfig[] = [
  {
    key: 'suppliers',
    label: 'Suppliers',
    description: 'Import your suppliers — name, contact details, ordering info.',
    icon: Users,
    requiredColumns: ['name'],
    optionalColumns: ['contact_name', 'email', 'phone', 'website', 'min_order_value', 'delivery_cost', 'lead_time_days', 'notes'],
    templateRows: [
      ['Brakes Food Service', 'Sarah Jones', 'orders@brakes.co.uk', '01234 567890', 'https://brakes.co.uk', '150', '8.50', '3', 'Account: 12345'],
      ['Cakecraft Supplies', '', 'info@cakecraft.co.uk', '', 'https://cakecraft.co.uk', '50', '0', '5', ''],
    ],
  },
  {
    key: 'ingredients',
    label: 'Ingredients',
    description: 'Import master ingredient list with pack sizes, prices and VAT status.',
    icon: Package,
    requiredColumns: ['name', 'pack_size', 'pack_unit', 'pack_price'],
    optionalColumns: ['category', 'supplier', 'supplier_product_code', 'vat_status', 'wastage_percentage', 'notes'],
    templateRows: [
      ['Unsalted Butter', '2000', 'g', '4.50', 'Dairy', 'Brakes Food Service', 'BRK-001', 'zero', '2', 'Block butter'],
      ['Cream Cheese', '1', 'kg', '3.20', 'Dairy', 'Brakes Food Service', 'BRK-012', 'zero', '0', ''],
      ['Caster Sugar', '25', 'kg', '18.00', 'Sugars & Sweeteners', 'Cakecraft Supplies', '', 'zero', '0', ''],
    ],
  },
  {
    key: 'packaging',
    label: 'Packaging',
    description: 'Import packaging items — boxes, labels, bags and their costs.',
    icon: Box,
    requiredColumns: ['name', 'pack_quantity', 'pack_price'],
    optionalColumns: ['category', 'supplier', 'vat_status', 'notes'],
    templateRows: [
      ['Kraft Box 6-inch', '50', '22.00', 'Boxes', 'Cakecraft Supplies', 'standard', 'Square kraft boxes'],
      ['6-inch Cake Board', '25', '8.50', 'Boards & Bases', 'Cakecraft Supplies', 'standard', ''],
    ],
  },
  {
    key: 'recipes',
    label: 'Recipes',
    description: 'Import recipe headers — name, yield, labour and pricing info.',
    icon: ChefHat,
    requiredColumns: ['name', 'batch_yield'],
    optionalColumns: ['category', 'labour_time_minutes', 'labour_rate', 'overhead_percentage', 'wastage_percentage', 'target_margin', 'selling_price', 'wholesale_price', 'notes'],
    templateRows: [
      ['Classic Cheesecake', '8', 'Cheesecakes', '45', '12.00', '10', '5', '65', '24.00', '14.40', 'Fan favourite'],
      ['Chocolate Chip Cookies', '24', 'Cookies', '30', '12.00', '10', '0', '65', '2.50', '', ''],
    ],
  },
  {
    key: 'recipe_ingredients',
    label: 'Recipe Ingredients',
    description: 'Link ingredients to recipes using names — no IDs needed. Recipes and ingredients must already exist.',
    icon: Link,
    requiredColumns: ['recipe_name', 'ingredient_name', 'quantity', 'unit'],
    optionalColumns: ['wastage_percentage', 'notes'],
    templateRows: [
      ['Classic Cheesecake', 'Cream Cheese', '600', 'g', '0', ''],
      ['Classic Cheesecake', 'Caster Sugar', '120', 'g', '0', ''],
      ['Chocolate Chip Cookies', 'Unsalted Butter', '225', 'g', '2', 'Softened'],
    ],
  },
  {
    key: 'recipe_packaging',
    label: 'Recipe Packaging',
    description: 'Link packaging to recipes using names — no IDs needed. Recipes and packaging must already exist.',
    icon: ClipboardList,
    requiredColumns: ['recipe_name', 'packaging_name', 'quantity'],
    optionalColumns: ['notes'],
    templateRows: [
      ['Classic Cheesecake', 'Kraft Box 6-inch', '1', ''],
      ['Classic Cheesecake', '6-inch Cake Board', '1', ''],
    ],
  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function normalize(name: string): string {
  return name.toLowerCase().trim().replace(/\s+/g, ' ').replace(/[^\w\s]/g, '').trim();
}

function parseCSV(text: string): string[][] {
  const rows: string[][] = [];
  let i = 0;
  while (i < text.length) {
    const row: string[] = [];
    while (i < text.length && text[i] !== '\n' && text[i] !== '\r') {
      if (text[i] === '"') {
        i++;
        let cell = '';
        while (i < text.length) {
          if (text[i] === '"' && text[i + 1] === '"') { cell += '"'; i += 2; }
          else if (text[i] === '"') { i++; break; }
          else { cell += text[i]; i++; }
        }
        row.push(cell);
        if (text[i] === ',') i++;
      } else {
        let cell = '';
        while (i < text.length && text[i] !== ',' && text[i] !== '\n' && text[i] !== '\r') {
          cell += text[i]; i++;
        }
        row.push(cell.trim());
        if (text[i] === ',') i++;
      }
    }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    if (row.length > 0 && !(row.length === 1 && row[0] === '')) rows.push(row);
  }
  return rows;
}

function downloadCsv(filename: string, headers: string[], rows: string[][]): void {
  const all = [headers, ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([all], { type: 'text/csv' }));
  a.download = filename;
  a.click();
}

function downloadFailedRows(preview: PreviewRow[], headers: string[]): void {
  const rows = preview.filter(r => r.action === 'error').map(r =>
    [...headers.map(h => r.raw[h] ?? ''), r.error ?? '']
  );
  downloadCsv('failed_rows.csv', [...headers, '_error'], rows);
}

// ─── Main Component ───────────────────────────────────────────────────────────

type Step = 'home' | 'upload' | 'preview' | 'importing' | 'complete';

export default function DataMigration() {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('home');
  const [selectedType, setSelectedType] = useState<ImportTypeConfig | null>(null);
  const [conflictStrategy, setConflictStrategy] = useState<ConflictStrategy>('update');
  const [preview, setPreview] = useState<PreviewRow[]>([]);
  const [headers, setHeaders] = useState<string[]>([]);
  const [progress, setProgress] = useState(0);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [expandedRows, setExpandedRows] = useState<Set<number>>(new Set());

  function reset() {
    setStep('home');
    setSelectedType(null);
    setPreview([]);
    setHeaders([]);
    setProgress(0);
    setSummary(null);
    setExpandedRows(new Set());
    if (fileRef.current) fileRef.current.value = '';
  }

  function selectType(config: ImportTypeConfig) {
    setSelectedType(config);
    setStep('upload');
  }

  function downloadTemplate(config: ImportTypeConfig) {
    const hdrs = [...config.requiredColumns, ...config.optionalColumns];
    downloadCsv(`template_${config.key}.csv`, hdrs, config.templateRows);
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !selectedType) return;
    const text = await file.text();
    await buildPreview(text, selectedType);
  }

  async function buildPreview(text: string, config: ImportTypeConfig) {
    const rows = parseCSV(text);
    if (rows.length < 2) { toast.error('Invalid CSV', 'File is empty or has no data rows'); return; }
    const hdrs = rows[0].map(h => h.toLowerCase().trim());
    setHeaders(hdrs);

    const dataRows = rows.slice(1);
    const previewRows: PreviewRow[] = [];

    // Load existing data for conflict detection
    let existingMap: Map<string, string> = new Map();
    let supplierMap: Map<string, { id: string; name: string }> = new Map();
    let recipeMap: Map<string, string> = new Map();
    let ingredientMap: Map<string, string> = new Map();
    let packagingMap: Map<string, string> = new Map();

    if (config.key === 'suppliers') {
      const { data } = await supabase.from('suppliers').select('id, name').eq('business_id', BUSINESS_ID);
      (data ?? []).forEach((s: any) => existingMap.set(normalize(s.name), s.id));
    } else if (config.key === 'ingredients') {
      const [ingRes, supRes] = await Promise.all([
        supabase.from('ingredients').select('id, name').eq('business_id', BUSINESS_ID),
        supabase.from('suppliers').select('id, name').eq('business_id', BUSINESS_ID),
      ]);
      (ingRes.data ?? []).forEach((i: any) => existingMap.set(normalize(i.name), i.id));
      (supRes.data ?? []).forEach((s: any) => supplierMap.set(normalize(s.name), { id: s.id, name: s.name }));
    } else if (config.key === 'packaging') {
      const [pkgRes, supRes] = await Promise.all([
        supabase.from('packaging').select('id, name').eq('business_id', BUSINESS_ID),
        supabase.from('suppliers').select('id, name').eq('business_id', BUSINESS_ID),
      ]);
      (pkgRes.data ?? []).forEach((p: any) => existingMap.set(normalize(p.name), p.id));
      (supRes.data ?? []).forEach((s: any) => supplierMap.set(normalize(s.name), { id: s.id, name: s.name }));
    } else if (config.key === 'recipes') {
      const { data } = await supabase.from('recipes').select('id, name').eq('business_id', BUSINESS_ID);
      (data ?? []).forEach((r: any) => existingMap.set(normalize(r.name), r.id));
    } else if (config.key === 'recipe_ingredients') {
      const [recRes, ingRes] = await Promise.all([
        supabase.from('recipes').select('id, name').eq('business_id', BUSINESS_ID),
        supabase.from('ingredients').select('id, name').eq('business_id', BUSINESS_ID),
      ]);
      (recRes.data ?? []).forEach((r: any) => recipeMap.set(normalize(r.name), r.id));
      (ingRes.data ?? []).forEach((i: any) => ingredientMap.set(normalize(i.name), i.id));
    } else if (config.key === 'recipe_packaging') {
      const [recRes, pkgRes] = await Promise.all([
        supabase.from('recipes').select('id, name').eq('business_id', BUSINESS_ID),
        supabase.from('packaging').select('id, name').eq('business_id', BUSINESS_ID),
      ]);
      (recRes.data ?? []).forEach((r: any) => recipeMap.set(normalize(r.name), r.id));
      (pkgRes.data ?? []).forEach((p: any) => packagingMap.set(normalize(p.name), p.id));
    }

    for (let idx = 0; idx < dataRows.length; idx++) {
      const values = dataRows[idx];
      const raw: Record<string, string> = {};
      hdrs.forEach((h, i) => { raw[h] = values[i] ?? ''; });

      const warnings: string[] = [];
      let action: RowAction = 'create';
      let supplierStatus: SupplierStatus = 'none';
      let error: string | undefined;

      // Check required columns
      for (const col of config.requiredColumns) {
        if (!raw[col]?.trim()) {
          error = `Missing required field: ${col}`;
          break;
        }
      }

      if (!error) {
        const nameKey = config.key === 'recipe_ingredients' ? raw['recipe_name'] : config.key === 'recipe_packaging' ? raw['recipe_name'] : raw['name'];
        const nk = normalize(nameKey ?? '');

        if (config.key === 'suppliers' || config.key === 'ingredients' || config.key === 'packaging' || config.key === 'recipes') {
          if (existingMap.has(nk)) {
            if (conflictStrategy === 'update') action = 'update';
            else if (conflictStrategy === 'skip') action = 'skip';
            else action = 'duplicate';
          }
        }

        // Supplier matching for ingredients/packaging
        if (config.key === 'ingredients' || config.key === 'packaging') {
          const supplierField = raw['supplier']?.trim();
          if (supplierField) {
            const sn = normalize(supplierField);
            if (supplierMap.has(sn)) {
              supplierStatus = 'matched';
            } else {
              supplierStatus = 'will_create';
            }
          }
        }

        // Validate recipe_ingredients
        if (config.key === 'recipe_ingredients') {
          const rn = normalize(raw['recipe_name'] ?? '');
          const ing = normalize(raw['ingredient_name'] ?? '');
          const missing: string[] = [];
          if (!recipeMap.has(rn)) missing.push(`Recipe not found: "${raw['recipe_name']}"`);
          if (!ingredientMap.has(ing)) missing.push(`Ingredient not found: "${raw['ingredient_name']}"`);
          if (missing.length > 0) {
            error = missing.join(' · ');
            action = 'error';
          }
        }

        // Validate recipe_packaging
        if (config.key === 'recipe_packaging') {
          const rn = normalize(raw['recipe_name'] ?? '');
          const pkg = normalize(raw['packaging_name'] ?? '');
          const missing: string[] = [];
          if (!recipeMap.has(rn)) missing.push(`Recipe not found: "${raw['recipe_name']}"`);
          if (!packagingMap.has(pkg)) missing.push(`Packaging not found: "${raw['packaging_name']}"`);
          if (missing.length > 0) {
            error = missing.join(' · ');
            action = 'error';
          }
        }

        // Warnings for ingredients
        if (config.key === 'ingredients') {
          if (!raw['pack_price'] || Number(raw['pack_price']) === 0) warnings.push('Pack price is 0 — check this is correct');
          if (!raw['category']?.trim()) warnings.push('No category — will default to General');
        }

        // Warnings for recipes
        if (config.key === 'recipes') {
          if (!raw['selling_price']?.trim()) warnings.push('No selling price set');
          if (!raw['category']?.trim()) warnings.push('No category — will default to Uncategorised');
        }
      } else {
        action = 'error';
      }

      previewRows.push({ index: idx, raw, action, supplierStatus, error, warnings });
    }

    setPreview(previewRows);
    setStep('preview');
  }

  async function runImport() {
    if (!selectedType) return;
    setStep('importing');
    setProgress(0);

    const config = selectedType;
    const totalRows = preview.filter(r => r.action !== 'error').length;
    let done = 0;
    const result: ImportSummary = { created: 0, updated: 0, skipped: 0, duplicated: 0, failed: 0, suppliersCreated: 0, failedRows: [] };

    // Build live supplier map (for auto-create)
    const { data: supData } = await supabase.from('suppliers').select('id, name').eq('business_id', BUSINESS_ID);
    const supplierMap = new Map<string, string>();
    (supData ?? []).forEach((s: any) => supplierMap.set(normalize(s.name), s.id));

    async function resolveSupplier(rawName: string): Promise<string | null> {
      if (!rawName?.trim()) return null;
      const nk = normalize(rawName);
      if (supplierMap.has(nk)) return supplierMap.get(nk)!;
      // Auto-create
      const { data } = await supabase.from('suppliers').insert({
        business_id: BUSINESS_ID, name: rawName.trim(), status: 'active',
        updated_at: new Date().toISOString(),
      }).select('id').maybeSingle();
      if (data?.id) {
        supplierMap.set(nk, data.id);
        result.suppliersCreated++;
        return data.id;
      }
      return null;
    }

    // Load lookup maps for recipe_ingredients / recipe_packaging
    let recipeMap = new Map<string, string>();
    let ingredientMap = new Map<string, string>();
    let packagingMap = new Map<string, string>();

    if (config.key === 'recipe_ingredients' || config.key === 'recipe_packaging') {
      const [recRes, ingRes, pkgRes] = await Promise.all([
        supabase.from('recipes').select('id, name').eq('business_id', BUSINESS_ID),
        supabase.from('ingredients').select('id, name').eq('business_id', BUSINESS_ID),
        supabase.from('packaging').select('id, name').eq('business_id', BUSINESS_ID),
      ]);
      (recRes.data ?? []).forEach((r: any) => recipeMap.set(normalize(r.name), r.id));
      (ingRes.data ?? []).forEach((i: any) => ingredientMap.set(normalize(i.name), i.id));
      (pkgRes.data ?? []).forEach((p: any) => packagingMap.set(normalize(p.name), p.id));
    }

    // Load existing maps for upsert
    const existingMap = new Map<string, string>();
    if (['suppliers', 'ingredients', 'packaging', 'recipes'].includes(config.key)) {
      const tableMap: Record<string, string> = { suppliers: 'suppliers', ingredients: 'ingredients', packaging: 'packaging', recipes: 'recipes' };
      const { data } = await supabase.from(tableMap[config.key]).select('id, name').eq('business_id', BUSINESS_ID);
      (data ?? []).forEach((r: any) => existingMap.set(normalize(r.name), r.id));
    }

    for (const row of preview) {
      if (row.action === 'error') { result.failed++; result.failedRows.push(row); continue; }
      if (row.action === 'skip') { result.skipped++; done++; setProgress(Math.round((done / totalRows) * 100)); continue; }

      try {
        const r = row.raw;
        const ts = new Date().toISOString();

        if (config.key === 'suppliers') {
          const payload = {
            business_id: BUSINESS_ID, name: r['name'].trim(),
            contact_name: r['contact_name'] || null, email: r['email'] || null,
            phone: r['phone'] || null, website: r['website'] || null,
            min_order_value: r['min_order_value'] ? Number(r['min_order_value']) : null,
            delivery_cost: r['delivery_cost'] ? Number(r['delivery_cost']) : null,
            lead_time_days: r['lead_time_days'] ? Number(r['lead_time_days']) : null,
            notes: r['notes'] || null, status: 'active' as StatusType,
            updated_at: ts,
          };
          const existingId = existingMap.get(normalize(r['name']));
          if (row.action === 'update' && existingId) {
            await supabase.from('suppliers').update(payload).eq('id', existingId);
            result.updated++;
          } else {
            await supabase.from('suppliers').insert(payload);
            if (row.action === 'duplicate') result.duplicated++; else result.created++;
          }

        } else if (config.key === 'ingredients') {
          const pu = (['g', 'kg', 'ml', 'L', 'each'].includes(r['pack_unit']) ? r['pack_unit'] : 'g') as PackUnit;
          const ps = parseFloat(r['pack_size']) || 1;
          const pp = parseFloat(r['pack_price']) || 0;
          const w = parseFloat(r['wastage_percentage']) || 0;
          const ppbu = calcPricePerBaseUnit({ pack_price: pp, pack_size: ps, pack_unit: pu, wastage_percentage: w });
          const supplierId = await resolveSupplier(r['supplier'] ?? '');
          const payload = {
            business_id: BUSINESS_ID, name: r['name'].trim(),
            category: r['category'] || 'General',
            supplier_id: supplierId,
            supplier_product_code: r['supplier_product_code'] || null,
            pack_size: ps, pack_unit: pu, pack_price: pp,
            vat_status: (['zero', 'standard', 'exempt'].includes(r['vat_status']) ? r['vat_status'] : 'zero') as VatStatus,
            wastage_percentage: w, price_per_base_unit: ppbu, base_unit: getBaseUnit(pu),
            last_updated: ts, notes: r['notes'] || null, status: 'active' as StatusType,
            updated_at: ts,
          };
          const existingId = existingMap.get(normalize(r['name']));
          if (row.action === 'update' && existingId) {
            await supabase.from('ingredients').update(payload).eq('id', existingId);
            result.updated++;
          } else {
            const { data: ins } = await supabase.from('ingredients').insert(payload).select('id').maybeSingle();
            if (ins?.id) {
              await supabase.from('ingredient_price_history').insert({
                ingredient_id: ins.id, old_pack_price: null, new_pack_price: pp,
                old_price_per_base_unit: null, new_price_per_base_unit: ppbu,
              });
            }
            if (row.action === 'duplicate') result.duplicated++; else result.created++;
          }

        } else if (config.key === 'packaging') {
          const qty = parseFloat(r['pack_quantity']) || 1;
          const pp = parseFloat(r['pack_price']) || 0;
          const supplierId = await resolveSupplier(r['supplier'] ?? '');
          const payload = {
            business_id: BUSINESS_ID, name: r['name'].trim(),
            category: r['category'] || 'General',
            supplier_id: supplierId,
            pack_quantity: qty, pack_price: pp,
            cost_per_item: qty > 0 ? pp / qty : 0,
            vat_status: (['zero', 'standard', 'exempt'].includes(r['vat_status']) ? r['vat_status'] : 'standard') as VatStatus,
            notes: r['notes'] || null, status: 'active' as StatusType,
            updated_at: ts,
          };
          const existingId = existingMap.get(normalize(r['name']));
          if (row.action === 'update' && existingId) {
            await supabase.from('packaging').update(payload).eq('id', existingId);
            result.updated++;
          } else {
            await supabase.from('packaging').insert(payload);
            if (row.action === 'duplicate') result.duplicated++; else result.created++;
          }

        } else if (config.key === 'recipes') {
          const by = parseFloat(r['batch_yield']) || 1;
          const payload = {
            business_id: BUSINESS_ID, name: r['name'].trim(),
            category: r['category'] || 'Uncategorised',
            batch_yield: by, finished_unit_size: null,
            labour_time_minutes: parseInt(r['labour_time_minutes']) || 0,
            labour_rate: parseFloat(r['labour_rate']) || 12,
            overhead_percentage: parseFloat(r['overhead_percentage']) || 10,
            wastage_percentage: parseFloat(r['wastage_percentage']) || 0,
            target_margin: parseFloat(r['target_margin']) || 65,
            selling_price: r['selling_price'] ? parseFloat(r['selling_price']) : null,
            wholesale_price: r['wholesale_price'] ? parseFloat(r['wholesale_price']) : null,
            notes: r['notes'] || null, status: 'active' as StatusType,
            updated_at: ts,
          };
          const existingId = existingMap.get(normalize(r['name']));
          if (row.action === 'update' && existingId) {
            await supabase.from('recipes').update(payload).eq('id', existingId);
            result.updated++;
          } else {
            await supabase.from('recipes').insert(payload);
            if (row.action === 'duplicate') result.duplicated++; else result.created++;
          }

        } else if (config.key === 'recipe_ingredients') {
          const recipeId = recipeMap.get(normalize(r['recipe_name'] ?? ''));
          const ingredientId = ingredientMap.get(normalize(r['ingredient_name'] ?? ''));
          if (!recipeId || !ingredientId) {
            const missing: string[] = [];
            if (!recipeId) missing.push(`Recipe not found: "${r['recipe_name']}"`);
            if (!ingredientId) missing.push(`Ingredient not found: "${r['ingredient_name']}"`);
            result.failed++;
            result.failedRows.push({ ...row, error: missing.join(' · ') });
            continue;
          }
          const pu = (['g', 'kg', 'ml', 'L', 'each'].includes(r['unit']) ? r['unit'] : 'g') as PackUnit;
          await supabase.from('recipe_ingredients').insert({
            recipe_id: recipeId, ingredient_id: ingredientId,
            quantity: parseFloat(r['quantity']) || 0, unit: pu,
            wastage_percentage: parseFloat(r['wastage_percentage']) || 0,
            notes: r['notes'] || null,
          });
          result.created++;

        } else if (config.key === 'recipe_packaging') {
          const recipeId = recipeMap.get(normalize(r['recipe_name'] ?? ''));
          const packagingId = packagingMap.get(normalize(r['packaging_name'] ?? ''));
          if (!recipeId || !packagingId) {
            const missing: string[] = [];
            if (!recipeId) missing.push(`Recipe not found: "${r['recipe_name']}"`);
            if (!packagingId) missing.push(`Packaging not found: "${r['packaging_name']}"`);
            result.failed++;
            result.failedRows.push({ ...row, error: missing.join(' · ') });
            continue;
          }
          await supabase.from('recipe_packaging').insert({
            recipe_id: recipeId, packaging_id: packagingId,
            quantity: parseFloat(r['quantity']) || 1,
            notes: r['notes'] || null,
          });
          result.created++;
        }

      } catch (err: any) {
        result.failed++;
        result.failedRows.push({ ...row, error: err?.message ?? 'Unknown error' });
      }

      done++;
      setProgress(Math.round((done / totalRows) * 100));
    }

    setSummary(result);
    setStep('complete');
    if (result.failed === 0) {
      toast.success('Import complete', `${result.created + result.updated} rows processed`);
    } else {
      toast.warning('Import finished with errors', `${result.failed} rows failed`);
    }
  }

  const counts = {
    create: preview.filter(r => r.action === 'create').length,
    update: preview.filter(r => r.action === 'update').length,
    skip: preview.filter(r => r.action === 'skip').length,
    duplicate: preview.filter(r => r.action === 'duplicate').length,
    error: preview.filter(r => r.action === 'error').length,
    willCreateSuppliers: preview.filter(r => r.supplierStatus === 'will_create').length,
  };

  return (
    <div className="p-8 max-w-5xl">
      {/* Header */}
      <div className="page-header mb-6">
        <div>
          <h1 className="page-title">Data Migration</h1>
          <p className="page-subtitle">Import your existing data — suppliers, ingredients, packaging and recipes</p>
        </div>
        {step !== 'home' && (
          <button className="btn-secondary" onClick={reset}>
            <RefreshCw size={14} /> Start over
          </button>
        )}
      </div>

      {/* Step indicator */}
      {step !== 'home' && selectedType && (
        <StepIndicator step={step} />
      )}

      {/* ── Home ── */}
      {step === 'home' && (
        <div className="space-y-6">
          <div className="card p-5 bg-amber-50 border-amber-200">
            <div className="flex gap-3">
              <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
              <div className="text-sm text-amber-800">
                <p className="font-semibold mb-1">Before you import</p>
                <ul className="space-y-1 list-disc list-inside text-amber-700">
                  <li>Download the CSV template for each import type and fill it with your data</li>
                  <li>Import <strong>Suppliers first</strong>, then Ingredients/Packaging, then Recipes, then Recipe links</li>
                  <li>Supplier names in Ingredient/Packaging CSVs will be auto-matched or auto-created</li>
                  <li>Recipe and Ingredient/Packaging names must match exactly for link imports</li>
                </ul>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            {IMPORT_TYPES.map((config, i) => (
              <ImportTypeCard
                key={config.key}
                config={config}
                order={i + 1}
                onSelect={() => selectType(config)}
                onTemplate={() => downloadTemplate(config)}
              />
            ))}
          </div>
        </div>
      )}

      {/* ── Upload ── */}
      {step === 'upload' && selectedType && (
        <div className="space-y-5">
          <div className="card p-6">
            <h2 className="text-base font-bold text-slate-800 mb-1">Import: {selectedType.label}</h2>
            <p className="text-sm text-slate-500 mb-5">{selectedType.description}</p>

            <div className="mb-5">
              <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">Required columns</h3>
              <div className="flex flex-wrap gap-1.5">
                {selectedType.requiredColumns.map(c => (
                  <span key={c} className="px-2 py-0.5 bg-rose-50 text-rose-700 border border-rose-200 rounded text-xs font-mono">{c}</span>
                ))}
              </div>
            </div>

            {selectedType.optionalColumns.length > 0 && (
              <div className="mb-5">
                <h3 className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">Optional columns</h3>
                <div className="flex flex-wrap gap-1.5">
                  {selectedType.optionalColumns.map(c => (
                    <span key={c} className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded text-xs font-mono">{c}</span>
                  ))}
                </div>
              </div>
            )}

            <button
              className="btn-secondary mb-6"
              onClick={() => downloadTemplate(selectedType)}
            >
              <Download size={14} /> Download CSV template
            </button>

            <div
              className="border-2 border-dashed border-slate-200 rounded-xl p-10 text-center cursor-pointer hover:border-rose-300 hover:bg-rose-50/30 transition-colors"
              onClick={() => fileRef.current?.click()}
              onDragOver={e => e.preventDefault()}
              onDrop={e => {
                e.preventDefault();
                const file = e.dataTransfer.files[0];
                if (file) {
                  const dt = new DataTransfer();
                  dt.items.add(file);
                  if (fileRef.current) { fileRef.current.files = dt.files; fileRef.current.dispatchEvent(new Event('change', { bubbles: true })); }
                }
              }}
            >
              <Upload size={28} className="mx-auto mb-3 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">Drop your CSV here or click to browse</p>
              <p className="text-xs text-slate-400 mt-1">UTF-8 encoded CSV, comma-separated</p>
            </div>
            <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={handleFile} />
          </div>

          {selectedType.key === 'ingredients' || selectedType.key === 'packaging' ? (
            <div className="card p-4 flex gap-3 items-start">
              <CheckCircle size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <div className="text-sm text-slate-600">
                <span className="font-semibold">Smart supplier matching enabled.</span>{' '}
                The <span className="font-mono text-xs bg-slate-100 px-1 py-0.5 rounded">supplier</span> column will be matched to existing suppliers by name. If no match is found, the supplier will be created automatically.
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* ── Preview ── */}
      {step === 'preview' && selectedType && (
        <div className="space-y-5">
          {/* Conflict strategy */}
          {(selectedType.key === 'suppliers' || selectedType.key === 'ingredients' || selectedType.key === 'packaging' || selectedType.key === 'recipes') && counts.update + counts.duplicate > 0 && (
            <div className="card p-4 flex items-center gap-4">
              <span className="text-sm font-semibold text-slate-700 shrink-0">When a matching record exists:</span>
              <select
                className="select w-56"
                value={conflictStrategy}
                onChange={async e => {
                  setConflictStrategy(e.target.value as ConflictStrategy);
                  // Re-run preview with new strategy
                  const rows = parseCSV(await (fileRef.current?.files?.[0]?.text() ?? Promise.resolve('')));
                  if (rows.length >= 2) await buildPreview(rows.map(r => r.join(',')).join('\n'), selectedType);
                }}
              >
                <option value="update">Update existing record</option>
                <option value="skip">Skip (keep existing)</option>
                <option value="duplicate">Create as duplicate</option>
              </select>
            </div>
          )}

          {/* Summary counts */}
          <div className="grid grid-cols-5 gap-3">
            <SummaryTile label="New" count={counts.create} color="emerald" />
            <SummaryTile label="Update" count={counts.update} color="blue" />
            <SummaryTile label="Skip" count={counts.skip} color="slate" />
            <SummaryTile label="Duplicate" count={counts.duplicate} color="amber" />
            <SummaryTile label="Error" count={counts.error} color="rose" />
          </div>

          {counts.willCreateSuppliers > 0 && (
            <div className="card p-4 flex gap-3 items-start bg-blue-50 border-blue-200">
              <AlertTriangle size={16} className="text-blue-600 shrink-0 mt-0.5" />
              <p className="text-sm text-blue-800">
                <strong>{counts.willCreateSuppliers} new supplier{counts.willCreateSuppliers !== 1 ? 's' : ''}</strong> will be created automatically during import (names not found in your existing supplier list).
              </p>
            </div>
          )}

          {/* Preview table */}
          <div className="card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-800">Preview ({preview.length} rows)</h3>
              <div className="flex items-center gap-2">
                {counts.error > 0 && (
                  <button
                    className="btn-secondary h-8 px-3 text-xs"
                    onClick={() => downloadFailedRows(preview, headers)}
                  >
                    <Download size={12} /> Download errors ({counts.error})
                  </button>
                )}
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50">
                    <th className="text-left text-xs font-semibold text-slate-500 px-4 py-2.5 w-8">#</th>
                    <th className="text-left text-xs font-semibold text-slate-500 px-4 py-2.5">Status</th>
                    {headers.slice(0, 4).map(h => (
                      <th key={h} className="text-left text-xs font-semibold text-slate-500 px-4 py-2.5">{h}</th>
                    ))}
                    {(selectedType.key === 'ingredients' || selectedType.key === 'packaging') && (
                      <th className="text-left text-xs font-semibold text-slate-500 px-4 py-2.5">Supplier</th>
                    )}
                    <th className="px-4 py-2.5 w-8" />
                  </tr>
                </thead>
                <tbody>
                  {preview.map(row => (
                    <PreviewTableRow
                      key={row.index}
                      row={row}
                      headers={headers}
                      showSupplier={selectedType.key === 'ingredients' || selectedType.key === 'packaging'}
                      expanded={expandedRows.has(row.index)}
                      onToggle={() => setExpandedRows(prev => {
                        const next = new Set(prev);
                        if (next.has(row.index)) next.delete(row.index); else next.add(row.index);
                        return next;
                      })}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="flex items-center justify-between">
            <button className="btn-secondary" onClick={() => setStep('upload')}>Back</button>
            <button
              className="btn-primary"
              disabled={preview.filter(r => r.action !== 'error').length === 0}
              onClick={runImport}
            >
              Import {preview.filter(r => r.action !== 'error').length} rows <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}

      {/* ── Importing ── */}
      {step === 'importing' && (
        <div className="card p-12 text-center">
          <div className="w-16 h-16 rounded-2xl bg-rose-50 flex items-center justify-center mx-auto mb-5">
            <RefreshCw size={28} className="text-rose-500 animate-spin" />
          </div>
          <h2 className="text-lg font-bold text-slate-800 mb-2">Importing data…</h2>
          <p className="text-sm text-slate-500 mb-6">Please don't close this tab</p>
          <div className="w-full max-w-xs mx-auto bg-slate-100 rounded-full h-2 overflow-hidden">
            <div
              className="h-2 bg-rose-500 rounded-full transition-all duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="text-xs text-slate-400 mt-2">{progress}%</p>
        </div>
      )}

      {/* ── Complete ── */}
      {step === 'complete' && summary && (
        <div className="space-y-5">
          <div className="card p-8 text-center">
            {summary.failed === 0 ? (
              <CheckCircle size={40} className="text-emerald-500 mx-auto mb-4" />
            ) : (
              <AlertTriangle size={40} className="text-amber-500 mx-auto mb-4" />
            )}
            <h2 className="text-xl font-bold text-slate-900 mb-1">
              {summary.failed === 0 ? 'Import complete!' : 'Import finished with some errors'}
            </h2>
            <p className="text-sm text-slate-500">
              {summary.created + summary.updated} rows processed successfully
            </p>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="card p-5 text-center">
              <div className="text-3xl font-bold text-emerald-600 mb-1">{summary.created}</div>
              <div className="text-sm text-slate-500">Created</div>
            </div>
            <div className="card p-5 text-center">
              <div className="text-3xl font-bold text-blue-600 mb-1">{summary.updated}</div>
              <div className="text-sm text-slate-500">Updated</div>
            </div>
            <div className="card p-5 text-center">
              <div className="text-3xl font-bold text-slate-500 mb-1">{summary.skipped}</div>
              <div className="text-sm text-slate-500">Skipped</div>
            </div>
          </div>

          {summary.suppliersCreated > 0 && (
            <div className="card p-4 flex gap-3 items-start bg-emerald-50 border-emerald-200">
              <CheckCircle size={16} className="text-emerald-600 shrink-0 mt-0.5" />
              <p className="text-sm text-emerald-800">
                <strong>{summary.suppliersCreated} supplier{summary.suppliersCreated !== 1 ? 's' : ''}</strong> were automatically created and linked.
              </p>
            </div>
          )}

          {summary.failed > 0 && (
            <div className="card p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <XCircle size={16} className="text-rose-500" />
                  <h3 className="text-sm font-bold text-slate-800">{summary.failed} failed row{summary.failed !== 1 ? 's' : ''}</h3>
                </div>
                <button
                  className="btn-secondary h-8 px-3 text-xs"
                  onClick={() => downloadFailedRows(summary.failedRows, headers)}
                >
                  <Download size={12} /> Download failed rows
                </button>
              </div>
              <div className="space-y-1.5">
                {summary.failedRows.slice(0, 10).map(row => (
                  <div key={row.index} className="text-xs bg-rose-50 border border-rose-100 rounded-lg px-3 py-2">
                    <span className="font-semibold text-rose-700">Row {row.index + 2}:</span>{' '}
                    <span className="text-rose-600">{row.error ?? row.warnings[0] ?? 'Unknown error'}</span>
                  </div>
                ))}
                {summary.failedRows.length > 10 && (
                  <p className="text-xs text-slate-400 px-1">… and {summary.failedRows.length - 10} more. Download the CSV to see all.</p>
                )}
              </div>
            </div>
          )}

          <div className="flex gap-3">
            <button className="btn-primary" onClick={reset}>Import more data</button>
            <button className="btn-secondary" onClick={() => {
              const typeOrder: ImportType[] = ['suppliers', 'ingredients', 'packaging', 'recipes', 'recipe_ingredients', 'recipe_packaging'];
              const currentIndex = typeOrder.indexOf(selectedType!.key);
              if (currentIndex < typeOrder.length - 1) {
                const next = IMPORT_TYPES.find(t => t.key === typeOrder[currentIndex + 1]);
                if (next) { reset(); setTimeout(() => selectType(next), 50); }
              } else { reset(); }
            }}>
              Next import type <ArrowRight size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function ImportTypeCard({
  config, order, onSelect, onTemplate
}: {
  config: ImportTypeConfig;
  order: number;
  onSelect: () => void;
  onTemplate: () => void;
}) {
  const Icon = config.icon;
  return (
    <div className="card p-5 hover:shadow-md transition-shadow cursor-pointer group" onClick={onSelect}>
      <div className="flex items-start gap-4">
        <div className="w-10 h-10 rounded-xl bg-slate-100 group-hover:bg-rose-50 flex items-center justify-center shrink-0 transition-colors">
          <Icon size={18} className="text-slate-500 group-hover:text-rose-500 transition-colors" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Step {order}</span>
          </div>
          <h3 className="font-bold text-slate-900 text-sm mb-1">{config.label}</h3>
          <p className="text-xs text-slate-500 leading-relaxed">{config.description}</p>
          <div className="mt-3 flex items-center gap-2">
            <button
              className="text-xs text-slate-500 hover:text-rose-600 flex items-center gap-1 transition-colors"
              onClick={e => { e.stopPropagation(); onTemplate(); }}
            >
              <Download size={11} /> CSV template
            </button>
            <span className="text-slate-200">·</span>
            <span className="text-xs font-semibold text-rose-600 group-hover:text-rose-700 flex items-center gap-1">
              Import <ArrowRight size={11} />
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function StepIndicator({ step }: { step: Step }) {
  const steps: { key: Step; label: string }[] = [
    { key: 'upload', label: 'Upload' },
    { key: 'preview', label: 'Preview' },
    { key: 'importing', label: 'Importing' },
    { key: 'complete', label: 'Complete' },
  ];
  const activeIndex = steps.findIndex(s => s.key === step);
  return (
    <div className="flex items-center gap-0 mb-6">
      {steps.map((s, i) => (
        <div key={s.key} className="flex items-center">
          <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${i <= activeIndex ? 'text-rose-600' : 'text-slate-400'}`}>
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${i < activeIndex ? 'bg-rose-500 text-white' : i === activeIndex ? 'bg-rose-100 text-rose-600 ring-2 ring-rose-400' : 'bg-slate-100 text-slate-400'}`}>
              {i < activeIndex ? <CheckCircle size={11} /> : i + 1}
            </span>
            {s.label}
          </div>
          {i < steps.length - 1 && <div className="w-8 h-px bg-slate-200 mx-1" />}
        </div>
      ))}
    </div>
  );
}

function SummaryTile({ label, count, color }: { label: string; count: number; color: string }) {
  const colorMap: Record<string, string> = {
    emerald: 'text-emerald-600 bg-emerald-50 border-emerald-200',
    blue: 'text-blue-600 bg-blue-50 border-blue-200',
    slate: 'text-slate-600 bg-slate-50 border-slate-200',
    amber: 'text-amber-600 bg-amber-50 border-amber-200',
    rose: 'text-rose-600 bg-rose-50 border-rose-200',
  };
  return (
    <div className={`card p-4 text-center border ${colorMap[color] ?? ''} ${count === 0 ? 'opacity-40' : ''}`}>
      <div className={`text-2xl font-bold mb-0.5 ${colorMap[color]?.split(' ')[0] ?? ''}`}>{count}</div>
      <div className="text-xs font-semibold text-slate-500">{label}</div>
    </div>
  );
}

const ACTION_LABELS: Record<RowAction, { label: string; color: string }> = {
  create: { label: 'New', color: 'bg-emerald-100 text-emerald-700' },
  update: { label: 'Update', color: 'bg-blue-100 text-blue-700' },
  skip: { label: 'Skip', color: 'bg-slate-100 text-slate-600' },
  duplicate: { label: 'Duplicate', color: 'bg-amber-100 text-amber-700' },
  error: { label: 'Error', color: 'bg-rose-100 text-rose-700' },
};

const SUPPLIER_STATUS_LABELS: Record<SupplierStatus, { label: string; color: string }> = {
  matched: { label: 'Matched', color: 'bg-emerald-50 text-emerald-700 border border-emerald-200' },
  will_create: { label: 'Will create', color: 'bg-blue-50 text-blue-700 border border-blue-200' },
  none: { label: '—', color: 'text-slate-300' },
};

function PreviewTableRow({
  row, headers, showSupplier, expanded, onToggle
}: {
  row: PreviewRow;
  headers: string[];
  showSupplier: boolean;
  expanded: boolean;
  onToggle: () => void;
}) {
  const a = ACTION_LABELS[row.action];
  const hasDetails = row.error || row.warnings.length > 0;

  return (
    <>
      <tr className={`border-b border-slate-50 hover:bg-slate-50/50 ${row.action === 'error' ? 'bg-rose-50/40' : row.action === 'skip' ? 'opacity-50' : ''}`}>
        <td className="px-4 py-2.5 text-xs text-slate-400">{row.index + 2}</td>
        <td className="px-4 py-2.5">
          <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${a.color}`}>{a.label}</span>
        </td>
        {headers.slice(0, 4).map(h => (
          <td key={h} className="px-4 py-2.5 text-sm text-slate-700 max-w-[160px] truncate">
            {row.raw[h] || <span className="text-slate-300">—</span>}
          </td>
        ))}
        {showSupplier && (() => {
          const ss = row.supplierStatus ?? 'none';
          const sl = SUPPLIER_STATUS_LABELS[ss];
          return (
            <td className="px-4 py-2.5">
              <span className={`inline-block px-2 py-0.5 rounded text-[11px] font-medium ${sl.color}`}>{sl.label}</span>
            </td>
          );
        })()}
        <td className="px-4 py-2.5">
          {hasDetails && (
            <button onClick={onToggle} className="text-slate-400 hover:text-slate-600 transition-colors">
              {expanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>
          )}
        </td>
      </tr>
      {expanded && hasDetails && (
        <tr className="bg-slate-50 border-b border-slate-100">
          <td colSpan={6 + (showSupplier ? 1 : 0)} className="px-6 pb-3 pt-1">
            {row.error && (
              <div className="flex items-center gap-2 text-xs text-rose-700 mb-1">
                <XCircle size={12} /> {row.error}
              </div>
            )}
            {row.warnings.map((w, i) => (
              <div key={i} className="flex items-center gap-2 text-xs text-amber-700">
                <AlertTriangle size={12} /> {w}
              </div>
            ))}
          </td>
        </tr>
      )}
    </>
  );
}
