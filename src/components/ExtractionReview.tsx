import { useState, useEffect, useCallback } from 'react';
import {
  FileText, X, AlertCircle, Loader, Check, RefreshCw,
  Download, Sparkles, AlertTriangle, FileWarning,
  Info, ShieldAlert, RotateCcw
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useToast } from './Toast';
import { ALLERGENS, ALLERGEN_LABELS } from '../types/database';
import type {
  IngredientSpecDocument, ExtractionResult, ExtractionStatus,
  AllergenStatus, AllergenAiStatus, IngredientAllergen, IngredientNutrition,
} from '../types/database';

interface Props {
  doc: IngredientSpecDocument;
  specId: string;
  allergens: IngredientAllergen[];
  nutrition: IngredientNutrition | null;
  onSaved: () => void;
  onClose: () => void;
}

const STATUS_CONFIG: Record<ExtractionStatus, { label: string; class: string }> = {
  not_started: { label: 'No extraction', class: 'bg-slate-100 text-slate-500' },
  processing: { label: 'Processing…', class: 'bg-blue-100 text-blue-700' },
  extracted: { label: 'Extracted — ready for review', class: 'bg-amber-100 text-amber-700' },
  partial: { label: 'Partially extracted', class: 'bg-orange-100 text-orange-700' },
  unreadable: { label: 'Unreadable', class: 'bg-rose-100 text-rose-700' },
  reviewed: { label: 'Reviewed & saved', class: 'bg-emerald-100 text-emerald-700' },
  failed: { label: 'Extraction failed', class: 'bg-rose-100 text-rose-700' },
};

const NUTRITION_FIELDS = [
  { key: 'energy_kj', label: 'Energy (kJ)' },
  { key: 'energy_kcal', label: 'Energy (kcal)' },
  { key: 'fat', label: 'Fat (g)' },
  { key: 'saturates', label: 'Saturates (g)' },
  { key: 'carbohydrate', label: 'Carbohydrate (g)' },
  { key: 'sugars', label: 'Sugars (g)' },
  { key: 'fibre', label: 'Fibre (g)' },
  { key: 'protein', label: 'Protein (g)' },
  { key: 'salt', label: 'Salt (g)' },
  { key: 'sodium', label: 'Sodium (g)' },
];

const AI_STATUS_LABELS: Record<string, { label: string; class: string }> = {
  proposed_present: { label: 'AI: Present', class: 'bg-rose-100 text-rose-700' },
  proposed_precautionary: { label: 'AI: Precautionary', class: 'bg-amber-100 text-amber-700' },
  explicitly_absent: { label: 'AI: Absent', class: 'bg-slate-100 text-slate-600' },
  unknown: { label: 'AI: Unknown', class: 'bg-slate-100 text-slate-400' },
};

const HUMAN_STATUS_OPTIONS: { value: AllergenStatus; label: string }[] = [
  { value: 'unknown', label: 'Unknown' },
  { value: 'present', label: 'Present' },
  { value: 'precautionary', label: 'Precautionary' },
  { value: 'reviewed_absent', label: 'Reviewed Absent' },
];

export default function ExtractionReview({ doc, specId, allergens, nutrition, onSaved, onClose }: Props) {
  const toast = useToast();
  const [processing, setProcessing] = useState(false);
  const [extractionError, setExtractionError] = useState<string | null>(null);
  const [errorType, setErrorType] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [result, setResult] = useState<ExtractionResult | null>(doc.extraction_result);
  const [status, setStatus] = useState<ExtractionStatus>(doc.extraction_status);
  const [reviewer, setReviewer] = useState(doc.reviewer ?? '');
  const [invalidating, setInvalidating] = useState(false);

  const [declaration, setDeclaration] = useState('');
  const [nutritionFields, setNutritionFields] = useState<Record<string, number | null>>({});
  const [allergenUpdates, setAllergenUpdates] = useState<Record<string, {
    aiStatus: AllergenAiStatus;
    humanStatus: AllergenStatus;
    specific_source: string | null;
    source_wording: string | null;
    source_page: string | null;
    ppm_limit: number | null;
    is_cross_contact: boolean;
  }>>({});
  const [precautionaryStatements, setPrecautionaryStatements] = useState('');
  const [storageInstructions, setStorageInstructions] = useState('');
  const [productName, setProductName] = useState('');
  const [supplierProductCode, setSupplierProductCode] = useState('');
  const [barcode, setBarcode] = useState('');
  const [netQuantity, setNetQuantity] = useState('');

  const [fieldAccepted, setFieldAccepted] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  const isPhotoSource = doc.source_type === 'packaging_photo';
  const isInvalidated = doc.invalidated ?? false;

  const loadPreview = useCallback(async () => {
    const { data, error } = await supabase.storage
      .from('spec-documents')
      .createSignedUrl(doc.storage_path, 3600);
    if (error || !data?.signedUrl) return;
    setPreviewUrl(data.signedUrl);
  }, [doc.storage_path]);

  useEffect(() => { loadPreview(); }, [loadPreview]);

  useEffect(() => {
    if (result) {
      setDeclaration(result.declaration ?? '');
      setPrecautionaryStatements(result.precautionary_statements ?? '');
      setStorageInstructions(result.storage_instructions ?? '');
      setProductName(result.product_name ?? '');
      setSupplierProductCode(result.supplier_product_code ?? '');
      setBarcode(result.barcode ?? '');
      setNetQuantity(result.net_quantity ?? '');

      const nf: Record<string, number | null> = {};
      if (result.nutrition) {
        const n = result.nutrition;
        nf.energy_kj = n.energy_kj;
        nf.energy_kcal = n.energy_kcal;
        nf.fat = n.fat;
        nf.saturates = n.saturates;
        nf.carbohydrate = n.carbohydrate;
        nf.sugars = n.sugars;
        nf.fibre = n.fibre;
        nf.protein = n.protein;
        nf.salt = n.salt;
        nf.sodium = n.sodium;
      }
      setNutritionFields(nf);

      const au: Record<string, {
        aiStatus: AllergenAiStatus;
        humanStatus: AllergenStatus;
        specific_source: string | null;
        source_wording: string | null;
        source_page: string | null;
        ppm_limit: number | null;
        is_cross_contact: boolean;
      }> = {};
      for (const a of result.allergens) {
        const normalized = normalizeAllergen(a.allergen);
        if (normalized) {
          const aiStatus = (a.status as AllergenAiStatus) ?? 'unknown';
          const isPrecautionary = aiStatus === 'proposed_precautionary';
          au[normalized] = {
            aiStatus,
            humanStatus: isPrecautionary ? 'precautionary' : aiStatus === 'proposed_present' ? 'present' : 'unknown',
            specific_source: a.specific_source,
            source_wording: a.source_wording,
            source_page: a.source_page,
            ppm_limit: a.ppm_limit,
            is_cross_contact: a.is_cross_contact ?? isPrecautionary,
          };
        }
      }
      setAllergenUpdates(au);

      const accepted: Record<string, boolean> = {};
      if (result.declaration) accepted['declaration'] = true;
      if (result.precautionary_statements) accepted['precautionary_statements'] = true;
      if (result.storage_instructions) accepted['storage_instructions'] = true;
      if (result.product_name) accepted['product_name'] = true;
      if (result.supplier_product_code) accepted['supplier_product_code'] = true;
      if (result.barcode) accepted['barcode'] = true;
      if (result.net_quantity) accepted['net_quantity'] = true;
      for (const k of Object.keys(nf)) {
        if (nf[k] !== null && nf[k] !== undefined) accepted[`nutrition_${k}`] = true;
      }
      for (const k of Object.keys(au)) {
        accepted[`allergen_${k}`] = true;
      }
      setFieldAccepted(accepted);
    }
  }, [result]);

  async function handleExtract() {
    setProcessing(true);
    setExtractionError(null);
    setErrorType(null);
    setStatus('processing');

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;
      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/extract-spec-data`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token ?? import.meta.env.VITE_SUPABASE_ANON_KEY}`,
            'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({ documentId: doc.id }),
        }
      );

      const errData = await response.json().catch(() => ({}));

      if (response.status === 503) {
        setExtractionError(errData.message || 'AI not configured. Add OPENAI_API_KEY as an edge function secret.');
        setErrorType('AI_NOT_CONFIGURED');
        setStatus('failed');
        setProcessing(false);
        return;
      }

      if (response.status === 422) {
        setExtractionError(errData.message || 'Document could not be read.');
        setErrorType('UNREADABLE');
        setStatus('unreadable');
        setProcessing(false);
        return;
      }

      if (!response.ok) {
        setExtractionError(errData.message || errData.error || `Extraction failed (${response.status})`);
        setErrorType(errData.error || 'FAILED');
        setStatus('failed');
        setProcessing(false);
        return;
      }

      const data = await response.json();
      if (data.extraction) {
        setResult(data.extraction);
        setStatus(data.status || 'extracted');
        // Clear invalidated flag on new successful extraction
        if (isInvalidated) {
          await supabase
            .from('ingredient_spec_documents')
            .update({ invalidated: false, invalidated_reason: null, invalidated_at: null })
            .eq('id', doc.id);
        }
        if (data.status === 'unreadable') {
          setExtractionError('No usable specification data could be extracted from this document.');
          setErrorType('UNREADABLE');
        } else if (data.status === 'partial') {
          toast.warning('Partially extracted', `Some sections were found, but these are missing: ${data.missingFields?.join(', ') ?? 'unknown'}`);
        } else {
          toast.success('Data extracted', 'Review the proposed fields below and confirm before saving.');
        }
      }
    } catch (err) {
      setExtractionError(`Network error: ${err instanceof Error ? err.message : 'Unknown error'}`);
      setErrorType('NETWORK_ERROR');
      setStatus('failed');
    } finally {
      setProcessing(false);
    }
  }

  async function handleDownload() {
    const { data, error } = await supabase.storage
      .from('spec-documents')
      .createSignedUrl(doc.storage_path, 3600);
    if (error || !data?.signedUrl) return;
    const a = document.createElement('a');
    a.href = data.signedUrl;
    a.download = doc.file_name;
    a.target = '_blank';
    a.click();
  }

  async function handleInvalidate() {
    const reason = window.prompt('Why is this extraction being invalidated? This prevents it from being accidentally applied.');
    if (!reason) return;
    setInvalidating(true);
    const { error } = await supabase
      .from('ingredient_spec_documents')
      .update({
        invalidated: true,
        invalidated_reason: reason,
        invalidated_at: new Date().toISOString(),
      })
      .eq('id', doc.id);
    setInvalidating(false);
    if (error) {
      toast.error('Failed to invalidate', error.message);
    } else {
      toast.success('Extraction invalidated', 'This extraction cannot be applied. Re-extract to get new data.');
      onSaved();
    }
  }

  function toggleField(field: string) {
    setFieldAccepted(prev => ({ ...prev, [field]: !prev[field] }));
  }

  function getExistingValue(field: string): string | null {
    const existingAllergen = allergens.find(a => a.allergen === field.replace('allergen_', ''));
    if (existingAllergen && field.startsWith('allergen_')) {
      return `${ALLERGEN_LABELS[field.replace('allergen_', '')] ?? field}: ${existingAllergen.status}`;
    }
    if (nutrition && field.startsWith('nutrition_')) {
      const key = field.replace('nutrition_', '');
      const val = (nutrition as any)[key];
      return val !== null && val !== undefined ? String(val) : null;
    }
    return null;
  }

  function hasConflict(field: string, newValue: string | number | null): boolean {
    const existing = getExistingValue(field);
    if (!existing || newValue === null || newValue === '') return false;
    return !existing.includes(String(newValue));
  }

  function getSourceEvidence(key: string): { page: string; wording: string; context: string } | null {
    if (!result?.nutrition?.source_evidence) return null;
    return result.nutrition.source_evidence[key] ?? null;
  }

  async function handleSaveReviewed() {
    setSaving(true);

    const previousValues: Record<string, unknown> = {};
    if (allergens.length > 0) {
      previousValues.allergens = allergens.map(a => ({ allergen: a.allergen, status: a.status, specific_source: a.specific_source }));
    }
    if (nutrition) {
      previousValues.nutrition = { ...nutrition };
    }

    const updates: Promise<void>[] = [];
    const appliedValues: Record<string, unknown> = {};

    if (fieldAccepted['declaration'] && declaration.trim()) {
      updates.push(
        Promise.resolve(supabase.from('ingredient_specs').update({
          supplier_declaration: declaration.trim(),
          updated_at: new Date().toISOString(),
        }).eq('id', specId).then(({ error }) => {
          if (error) toast.error('Failed to save declaration', error.message);
          else appliedValues.declaration = declaration.trim();
        }))
      );
    }

    for (const [allergen, update] of Object.entries(allergenUpdates)) {
      if (!fieldAccepted[`allergen_${allergen}`]) continue;
      const existing = allergens.find(a => a.allergen === allergen);
      if (existing) {
        updates.push(
          Promise.resolve(supabase.from('ingredient_allergens').update({
            status: update.humanStatus,
            ai_status: update.aiStatus,
            specific_source: update.specific_source,
            source_wording: update.source_wording,
            source_page: update.source_page,
            ppm_limit: update.ppm_limit,
            is_cross_contact: update.is_cross_contact,
          }).eq('id', existing.id).then(({ error }) => {
            if (error) toast.error(`Failed to save ${ALLERGEN_LABELS[allergen]}`, error.message);
            else appliedValues[`allergen_${allergen}`] = update;
          }))
        );
      }
    }

    if (nutrition) {
      const nutritionUpdate: Record<string, number | null | string | Record<string, { page: string; wording: string; context: string }>> = { updated_at: new Date().toISOString() };
      let hasNutritionUpdate = false;
      for (const f of NUTRITION_FIELDS) {
        if (fieldAccepted[`nutrition_${f.key}`]) {
          nutritionUpdate[f.key] = nutritionFields[f.key] ?? null;
          hasNutritionUpdate = true;
        }
      }
      if (result?.nutrition?.source_evidence) {
        nutritionUpdate.source_evidence = result.nutrition.source_evidence;
        hasNutritionUpdate = true;
      }
      if (hasNutritionUpdate) {
        updates.push(
          Promise.resolve(supabase.from('ingredient_nutrition').update(nutritionUpdate).eq('id', nutrition.id).then(({ error }) => {
            if (error) toast.error('Failed to save nutrition', error.message);
            else appliedValues.nutrition = nutritionUpdate;
          }))
        );
      }
    }

    const reviewDecision = { ...fieldAccepted };
    updates.push(
      Promise.resolve(supabase.from('ingredient_spec_documents').update({
        extraction_status: 'reviewed',
        reviewed_at: new Date().toISOString(),
        reviewer: reviewer.trim() || null,
        review_decision: reviewDecision,
        previous_values: previousValues,
        extraction_notes: result?.extraction_notes ?? null,
      }).eq('id', doc.id).then(({ error }) => {
        if (error) toast.error('Failed to update document status', error.message);
      }))
    );

    updates.push(
      Promise.resolve(supabase.from('extraction_audit').insert({
        document_id: doc.id,
        extraction_version: 1,
        status: 'reviewed',
        extracted_fields: Object.keys(appliedValues),
        missing_fields: result?.missing_fields ?? [],
        reviewer: reviewer.trim() || null,
        previous_values: previousValues,
        applied_values: appliedValues,
      }).then(({ error }) => {
        if (error) console.error('Audit insert failed:', error.message);
      }))
    );

    await Promise.all(updates);
    setSaving(false);
    toast.success('Extraction reviewed and saved', 'Selected fields have been applied to the specification.');
    onSaved();
  }

  const canReview = (status === 'extracted' || status === 'partial') && !isInvalidated;
  const showExtractButton = (status === 'not_started' || status === 'failed' || status === 'unreadable') && !isInvalidated;

  return (
    <div className="fixed inset-0 bg-slate-900/80 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-2xl w-full max-w-7xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-slate-200 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <FileText size={16} className="text-slate-400 shrink-0" />
            <span className="text-sm font-semibold text-slate-800 truncate">{doc.file_name}</span>
            <span className="text-xs text-slate-400">v{doc.version_number}</span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${STATUS_CONFIG[status]?.class}`}>
              {STATUS_CONFIG[status]?.label ?? status}
            </span>
            {isPhotoSource && (
              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-violet-100 text-violet-700">
                Packaging photo
              </span>
            )}
            {isInvalidated && (
              <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-rose-100 text-rose-700">
                Invalidated
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button onClick={handleDownload} className="btn-secondary h-8 px-3 text-xs">
              <Download size={12} /> Download
            </button>
            <button onClick={onClose} className="btn-icon" aria-label="Close"><X size={16} /></button>
          </div>
        </div>

        {/* Body: side-by-side */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left: document preview */}
          <div className="w-1/2 border-r border-slate-200 overflow-auto bg-slate-50">
            {previewUrl ? (
              doc.document_type === 'image' ? (
                <img src={previewUrl} alt={doc.file_name} className="max-w-full mx-auto" />
              ) : doc.document_type === 'pdf' ? (
                <iframe src={previewUrl} title={doc.file_name} className="w-full h-full min-h-[500px]" />
              ) : (
                <div className="p-12 text-center">
                  <FileText size={32} className="mx-auto mb-3 text-slate-300" />
                  <p className="text-sm text-slate-500 mb-3">
                    Preview not available for {doc.document_type} files.
                  </p>
                  <button onClick={handleDownload} className="btn-primary">
                    <Download size={14} /> Download to view
                  </button>
                </div>
              )
            ) : (
              <div className="p-12 text-center text-slate-400">
                <Loader size={20} className="mx-auto mb-2 animate-spin" />
                Loading preview…
              </div>
            )}
          </div>

          {/* Right: extraction review */}
          <div className="w-1/2 overflow-auto scrollbar-thin">
            <div className="p-5 space-y-4">
              {/* Invalidated banner */}
              {isInvalidated && (
                <div className="card p-4 bg-rose-50 border-rose-200">
                  <div className="flex items-start gap-2">
                    <ShieldAlert size={16} className="text-rose-600 shrink-0 mt-0.5" />
                    <div className="text-xs text-rose-800">
                      <p className="font-semibold">This extraction has been invalidated.</p>
                      <p className="mt-1">Reason: {doc.invalidated_reason ?? 'Not specified'}</p>
                      <p className="mt-1 text-rose-600">It cannot be applied. Use Re-extract to generate a new extraction from the original document.</p>
                      <div className="mt-3">
                        <button onClick={handleExtract} disabled={processing}
                          className="btn-primary h-8 px-4 text-sm">
                          {processing ? <><Loader size={13} className="animate-spin" /> Processing…</> : <><RefreshCw size={13} /> Re-extract</>}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Photo source warning */}
              {isPhotoSource && !isInvalidated && (
                <div className="card p-3 bg-violet-50 border-violet-200">
                  <div className="flex items-start gap-2">
                    <Info size={14} className="text-violet-600 shrink-0 mt-0.5" />
                    <p className="text-xs text-violet-800">
                      This is a photograph of retail packaging, not a supplier technical specification.
                      Confirm product identity before applying data. Retail packaging may not match the current supplier SKU.
                    </p>
                  </div>
                </div>
              )}

              {/* Extraction controls */}
              {showExtractButton && (
                <div className="card p-4">
                  <div className="flex items-start gap-3">
                    <Sparkles size={18} className="text-rose-400 shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-slate-800">Extract specification data</p>
                      <p className="text-xs text-slate-500 mt-1">
                        AI will read the document and propose declaration, allergens, nutrition and compound ingredients.
                        AI proposes statuses only — you confirm or reject each field before saving. Nothing is auto-verified.
                      </p>
                      {extractionError && errorType !== 'AI_NOT_CONFIGURED' && (
                        <div className="mt-3 flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                          <AlertCircle size={13} className="shrink-0 mt-0.5" /> {extractionError}
                        </div>
                      )}
                      {extractionError && errorType === 'AI_NOT_CONFIGURED' && (
                        <div className="mt-3 flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                          <AlertCircle size={13} className="shrink-0 mt-0.5" /> {extractionError}
                        </div>
                      )}
                      <div className="mt-3 flex gap-2">
                        <button onClick={handleExtract} disabled={processing}
                          className="btn-primary h-8 px-4 text-sm">
                          {processing ? <><Loader size={13} className="animate-spin" /> Processing…</> : <><Sparkles size={13} /> Extract data</>}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Processing state */}
              {status === 'processing' && (
                <div className="card p-8 text-center">
                  <Loader size={28} className="mx-auto mb-3 text-rose-400 animate-spin" />
                  <p className="text-sm font-semibold text-slate-700">Extracting specification data…</p>
                  <p className="text-xs text-slate-400 mt-1">Reading document content and identifying fields. This may take 10-30 seconds for multi-page documents.</p>
                </div>
              )}

              {/* Unreadable state */}
              {status === 'unreadable' && !isInvalidated && (
                <div className="card p-6 text-center bg-rose-50 border-rose-200">
                  <AlertTriangle size={28} className="mx-auto mb-3 text-rose-500" />
                  <p className="text-sm font-semibold text-rose-800">Document could not be read</p>
                  <p className="text-xs text-rose-600 mt-1 mb-4">{extractionError || 'No usable specification data was found in this document.'}</p>
                  <div className="flex gap-2 justify-center">
                    <button onClick={handleExtract} disabled={processing} className="btn-secondary h-8 px-4 text-sm">
                      <RefreshCw size={13} /> Try again
                    </button>
                    <button onClick={onClose} className="btn-ghost h-8 px-4 text-sm">Close</button>
                  </div>
                </div>
              )}

              {/* Failed state */}
              {status === 'failed' && !showExtractButton && !isInvalidated && (
                <div className="card p-6 text-center bg-rose-50 border-rose-200">
                  <AlertCircle size={28} className="mx-auto mb-3 text-rose-500" />
                  <p className="text-sm font-semibold text-rose-800">Extraction failed</p>
                  <p className="text-xs text-rose-600 mt-1 mb-4">{extractionError || 'An unexpected error occurred.'}</p>
                  <div className="flex gap-2 justify-center">
                    <button onClick={handleExtract} disabled={processing} className="btn-secondary h-8 px-4 text-sm">
                      <RefreshCw size={13} /> Retry
                    </button>
                    <button onClick={onClose} className="btn-ghost h-8 px-4 text-sm">Close</button>
                  </div>
                </div>
              )}

              {/* Extraction result review */}
              {canReview && result && (
                <>
                  {/* Invalidate previous extraction action */}
                  <div className="flex justify-end">
                    <button onClick={handleInvalidate} disabled={invalidating}
                      className="text-xs text-rose-500 hover:text-rose-700 flex items-center gap-1">
                      <RotateCcw size={11} /> Invalidate this extraction
                    </button>
                  </div>

                  {/* Uncertainty/missing warnings */}
                  {(result.uncertain_fields.length > 0 || result.missing_fields.length > 0) && (
                    <div className="card p-4 bg-amber-50 border-amber-200">
                      <div className="flex items-start gap-2">
                        <AlertTriangle size={16} className="text-amber-600 shrink-0 mt-0.5" />
                        <div className="text-xs text-amber-800">
                          {result.uncertain_fields.length > 0 && (
                            <p className="mb-1"><strong>Uncertain ({result.uncertain_fields.length}):</strong> {result.uncertain_fields.join(', ')}</p>
                          )}
                          {result.missing_fields.length > 0 && (
                            <p><strong>Not found in document ({result.missing_fields.length}):</strong> {result.missing_fields.join(', ')}</p>
                          )}
                          <p className="mt-2 text-amber-700">Review each field carefully. Reject fields you cannot verify. Missing fields remain unknown — do not assume absence.</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Source references */}
                  {result.source_references.length > 0 && (
                    <div className="card p-3 bg-blue-50 border-blue-200">
                      <div className="text-xs font-bold text-blue-700 uppercase tracking-wider mb-2">Source References</div>
                      <div className="space-y-1">
                        {result.source_references.map((ref, i) => (
                          <div key={i} className="text-xs text-blue-700">
                            <span className="font-medium">{ref.field}</span> — {ref.page}
                            {ref.note && <span className="text-blue-500"> · {ref.note}</span>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Product identity fields */}
                  {(result.product_name || result.supplier_product_code || result.barcode || result.net_quantity) && (
                    <div className="card p-4">
                      <label className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Product Identity</label>
                      <div className="space-y-3">
                        {result.product_name && (
                          <FieldRow
                            label="Product name" fieldKey="product_name"
                            value={productName} onChange={setProductName}
                            accepted={fieldAccepted['product_name'] ?? false}
                            onToggle={() => toggleField('product_name')}
                            existingValue={getExistingValue('product_name')}
                            sourceWording={result.declaration_source_wording}
                          />
                        )}
                        {result.supplier_product_code && (
                          <FieldRow
                            label="Supplier product code" fieldKey="supplier_product_code"
                            value={supplierProductCode} onChange={setSupplierProductCode}
                            accepted={fieldAccepted['supplier_product_code'] ?? false}
                            onToggle={() => toggleField('supplier_product_code')}
                            existingValue={getExistingValue('supplier_product_code')}
                          />
                        )}
                        {result.barcode && (
                          <FieldRow
                            label="Barcode" fieldKey="barcode"
                            value={barcode} onChange={setBarcode}
                            accepted={fieldAccepted['barcode'] ?? false}
                            onToggle={() => toggleField('barcode')}
                            existingValue={getExistingValue('barcode')}
                          />
                        )}
                        {result.net_quantity && (
                          <FieldRow
                            label="Net quantity" fieldKey="net_quantity"
                            value={netQuantity} onChange={setNetQuantity}
                            accepted={fieldAccepted['net_quantity'] ?? false}
                            onToggle={() => toggleField('net_quantity')}
                            existingValue={getExistingValue('net_quantity')}
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {/* Declaration */}
                  {result.declaration !== null && (
                    <div className="card p-4">
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Supplier Declaration</label>
                        <AcceptToggle accepted={fieldAccepted['declaration'] ?? false} onToggle={() => toggleField('declaration')} />
                      </div>
                      {result.declaration_source_wording && (
                        <div className="mb-2 text-xs text-slate-500 italic bg-slate-50 rounded p-2">
                          Source wording: "{result.declaration_source_wording}"
                        </div>
                      )}
                      <textarea
                        className={`input text-sm ${!fieldAccepted['declaration'] ? 'opacity-50' : ''}`}
                        rows={3}
                        value={declaration}
                        onChange={e => setDeclaration(e.target.value)}
                        placeholder="Ingredient declaration from the document"
                        disabled={!fieldAccepted['declaration']}
                      />
                    </div>
                  )}

                  {/* Allergens */}
                  <div className="card p-4">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Proposed Allergens</label>
                      <span className="text-[10px] text-slate-400">AI proposes · You confirm</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mb-3">
                      AI-proposed statuses are shown as coloured badges. Select the human-reviewed status from the dropdown.
                      "Reviewed Absent" requires explicit human confirmation — AI cannot assign it.
                    </p>
                    <div className="space-y-2">
                      {ALLERGENS.map(allergen => {
                        const extracted = allergenUpdates[allergen];
                        if (!extracted) return null;
                        const fieldKey = `allergen_${allergen}`;
                        const accepted = fieldAccepted[fieldKey] ?? false;
                        const conflict = hasConflict(fieldKey, extracted.humanStatus);
                        const aiBadge = AI_STATUS_LABELS[extracted.aiStatus] ?? AI_STATUS_LABELS.unknown;
                        return (
                          <div key={allergen} className={`rounded-lg p-2.5 ${conflict ? 'bg-amber-50 border border-amber-200' : 'border border-slate-100'} ${!accepted ? 'opacity-50' : ''}`}>
                            <div className="flex items-center gap-2">
                              <button onClick={() => toggleField(fieldKey)} className="shrink-0">
                                <Check size={14} className={accepted ? 'text-emerald-500' : 'text-slate-300'} />
                              </button>
                              <span className="flex-1 font-medium text-slate-700 text-sm">{ALLERGEN_LABELS[allergen]}</span>
                              <span className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold ${aiBadge.class}`}>
                                {aiBadge.label}
                              </span>
                              {conflict && (
                                <span className="text-[10px] text-amber-600 font-bold" title={`Existing: ${getExistingValue(fieldKey)}`}>
                                  CONFLICT
                                </span>
                              )}
                              <select
                                className="select text-xs w-36"
                                value={extracted.humanStatus}
                                disabled={!accepted}
                                onChange={e => setAllergenUpdates(prev => ({
                                  ...prev,
                                  [allergen]: { ...prev[allergen], humanStatus: e.target.value as AllergenStatus },
                                }))}
                              >
                                {HUMAN_STATUS_OPTIONS.map(opt => (
                                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                                ))}
                              </select>
                            </div>
                            {/* Source evidence for allergen */}
                            {(extracted.source_wording || extracted.ppm_limit != null || extracted.source_page) && (
                              <div className="mt-1.5 ml-6 text-[11px] text-slate-500 space-y-0.5">
                                {extracted.source_wording && (
                                  <div className="italic">Source wording: "{extracted.source_wording}"</div>
                                )}
                                {extracted.ppm_limit != null && (
                                  <div>Supplier limit: max {extracted.ppm_limit} ppm — does not remove need for product-specific assessment</div>
                                )}
                                {extracted.source_page && (
                                  <div>Found on: {extracted.source_page}</div>
                                )}
                                {extracted.is_cross_contact && (
                                  <div className="text-amber-600">Cross-contact / precautionary — not a deliberate ingredient</div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                      {Object.keys(allergenUpdates).length === 0 && (
                        <div className="text-xs text-slate-400 py-2">
                          No allergens were identified in the document.
                          {status === 'partial' && ' This may be because the allergen section was unreadable — do not assume allergens are absent.'}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Precautionary statements */}
                  {result.precautionary_statements && (
                    <div className="card p-4">
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Precautionary Statements (May Contain)</label>
                        <AcceptToggle accepted={fieldAccepted['precautionary_statements'] ?? false} onToggle={() => toggleField('precautionary_statements')} />
                      </div>
                      <textarea
                        className={`input text-sm ${!fieldAccepted['precautionary_statements'] ? 'opacity-50' : ''}`}
                        rows={2}
                        value={precautionaryStatements}
                        onChange={e => setPrecautionaryStatements(e.target.value)}
                        disabled={!fieldAccepted['precautionary_statements']}
                      />
                    </div>
                  )}

                  {/* Nutrition */}
                  <div className="card p-4">
                    <div className="flex items-center justify-between mb-3">
                      <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">
                        Proposed Nutrition
                        {result.nutrition?.basis_label && <span className="ml-2 text-slate-500 normal-case font-normal">({result.nutrition.basis_label})</span>}
                      </label>
                    </div>
                    {result.nutrition?.per_portion_size && (
                      <div className="mb-3 text-xs text-blue-700 bg-blue-50 rounded p-2">
                        Note: Nutrition basis is per portion ({result.nutrition.per_portion_size}{result.nutrition.portion_unit ?? ''}), not per 100g.
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      {NUTRITION_FIELDS.map(f => {
                        const val = nutritionFields[f.key];
                        const fieldKey = `nutrition_${f.key}`;
                        const accepted = fieldAccepted[fieldKey] ?? false;
                        const isUncertain = result.uncertain_fields.includes(f.key);
                        const conflict = hasConflict(fieldKey, val);
                        const evidence = getSourceEvidence(f.key);
                        return (
                          <div key={f.key} className={`rounded-lg p-2.5 ${conflict ? 'bg-amber-50 border border-amber-200' : 'border border-slate-100'}`}>
                            <div className="flex items-center justify-between mb-1">
                              <label className={`text-xs ${isUncertain ? 'text-amber-600 font-semibold' : 'text-slate-500'}`}>
                                {f.label}{isUncertain && ' ⚠'}
                              </label>
                              <button onClick={() => toggleField(fieldKey)}>
                                <Check size={12} className={accepted ? 'text-emerald-500' : 'text-slate-300'} />
                              </button>
                            </div>
                            <input
                              className={`input text-sm ${!accepted ? 'opacity-50' : ''}`}
                              type="number"
                              step="0.001"
                              value={val ?? ''}
                              placeholder="—"
                              disabled={!accepted}
                              onChange={e => setNutritionFields(prev => ({
                                ...prev,
                                [f.key]: e.target.value ? Number(e.target.value) : null,
                              }))}
                            />
                            {evidence && (
                              <div className="mt-1 text-[10px] text-slate-500 space-y-0.5">
                                {evidence.wording && <div className="italic">Source: "{evidence.wording}"</div>}
                                {evidence.page && <div>Page: {evidence.page}</div>}
                                {evidence.context && <div className="text-slate-400">{evidence.context}</div>}
                              </div>
                            )}
                            {conflict && <div className="text-[10px] text-amber-600 mt-1">Existing value: {getExistingValue(fieldKey)}</div>}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Storage instructions */}
                  {result.storage_instructions && (
                    <div className="card p-4">
                      <div className="flex items-center justify-between mb-2">
                        <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Storage Instructions</label>
                        <AcceptToggle accepted={fieldAccepted['storage_instructions'] ?? false} onToggle={() => toggleField('storage_instructions')} />
                      </div>
                      <textarea
                        className={`input text-sm ${!fieldAccepted['storage_instructions'] ? 'opacity-50' : ''}`}
                        rows={2}
                        value={storageInstructions}
                        onChange={e => setStorageInstructions(e.target.value)}
                        disabled={!fieldAccepted['storage_instructions']}
                      />
                    </div>
                  )}

                  {/* Extraction notes */}
                  {result.extraction_notes && (
                    <div className="card p-3 bg-slate-50">
                      <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-1">Extraction Notes</div>
                      <p className="text-xs text-slate-600">{result.extraction_notes}</p>
                    </div>
                  )}

                  {/* Untrusted data warning */}
                  <div className="card p-3 bg-slate-100 border-slate-200">
                    <div className="flex items-start gap-2">
                      <FileWarning size={14} className="text-slate-500 shrink-0 mt-0.5" />
                      <p className="text-xs text-slate-600">
                        Document content is treated as untrusted data. Extracted values are AI proposals — verify against the document preview before saving. Nothing is automatically approved.
                      </p>
                    </div>
                  </div>

                  {/* Reviewer name */}
                  <div className="card p-3">
                    <label className="text-xs font-bold text-slate-400 uppercase tracking-wider">Reviewer name (optional)</label>
                    <input
                      className="input text-sm mt-1"
                      value={reviewer}
                      onChange={e => setReviewer(e.target.value)}
                      placeholder="Who is reviewing this extraction?"
                    />
                  </div>

                  {/* Save / retry */}
                  <div className="flex items-center gap-2 sticky bottom-0 bg-white py-3 border-t border-slate-200">
                    <button onClick={handleSaveReviewed} disabled={saving}
                      className="btn-primary h-9 px-4 text-sm">
                      {saving ? <><Loader size={13} className="animate-spin" /> Saving…</> : <><Check size={14} /> Apply selected information</>}
                    </button>
                    <button onClick={handleExtract} disabled={processing}
                      className="btn-secondary h-9 px-3 text-sm">
                      <RefreshCw size={13} /> Re-extract
                    </button>
                    <button onClick={onClose} className="btn-ghost h-9 px-3 text-sm ml-auto">Cancel</button>
                  </div>
                </>
              )}

              {/* Reviewed state */}
              {status === 'reviewed' && !isInvalidated && (
                <div className="card p-6 text-center">
                  <Check size={28} className="mx-auto mb-3 text-emerald-500" />
                  <p className="text-sm font-semibold text-slate-700">Data reviewed and saved</p>
                  <p className="text-xs text-slate-400 mt-1 mb-4">Selected fields from this document have been confirmed and applied to the specification.</p>
                  {doc.reviewer && <p className="text-xs text-slate-500 mb-4">Reviewed by {doc.reviewer}</p>}
                  <div className="flex gap-2 justify-center">
                    <button onClick={handleInvalidate} disabled={invalidating} className="btn-secondary h-8 px-4 text-sm text-rose-600">
                      <RotateCcw size={13} /> Invalidate
                    </button>
                    <button onClick={onClose} className="btn-secondary h-8 px-4 text-sm">Close</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function AcceptToggle({ accepted, onToggle }: { accepted: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} className="flex items-center gap-1 text-xs">
      <Check size={14} className={accepted ? 'text-emerald-500' : 'text-slate-300'} />
      <span className={accepted ? 'text-emerald-600' : 'text-slate-400'}>{accepted ? 'Accept' : 'Reject'}</span>
    </button>
  );
}

function FieldRow({ label, value, onChange, accepted, onToggle, existingValue, sourceWording }: {
  label: string;
  fieldKey: string;
  value: string;
  onChange: (v: string) => void;
  accepted: boolean;
  onToggle: () => void;
  existingValue: string | null;
  sourceWording?: string | null;
}) {
  const conflict = existingValue && value && !existingValue.includes(value);
  return (
    <div className={`rounded-lg p-2 ${conflict ? 'bg-amber-50 border border-amber-200' : ''}`}>
      <div className="flex items-center justify-between mb-1">
        <label className="text-xs text-slate-500">{label}</label>
        <AcceptToggle accepted={accepted} onToggle={onToggle} />
      </div>
      {sourceWording && <div className="text-xs text-slate-400 italic mb-1">Source: "{sourceWording}"</div>}
      <input
        className={`input text-sm ${!accepted ? 'opacity-50' : ''}`}
        value={value}
        onChange={e => onChange(e.target.value)}
        disabled={!accepted}
      />
      {conflict && <div className="text-[10px] text-amber-600 mt-1">Existing value: {existingValue}</div>}
    </div>
  );
}

function normalizeAllergen(input: string): string | null {
  const lower = input.toLowerCase().replace(/[\s_-]+/g, '_').trim();
  for (const a of ALLERGENS) {
    if (a === lower) return a;
    if (ALLERGEN_LABELS[a]?.toLowerCase() === input.toLowerCase()) return a;
  }
  if (lower.includes('gluten') || lower.includes('cereal')) return 'cereals_gluten';
  if (lower.includes('crustac')) return 'crustaceans';
  if (lower === 'egg' || lower === 'eggs') return 'eggs';
  if (lower === 'fish') return 'fish';
  if (lower.includes('peanut')) return 'peanuts';
  if (lower.includes('soy')) return 'soya';
  if (lower === 'milk' || lower.includes('dairy')) return 'milk';
  if (lower.includes('nut') && !lower.includes('peanut')) return 'nuts';
  if (lower === 'celery') return 'celery';
  if (lower === 'mustard') return 'mustard';
  if (lower.includes('sesame')) return 'sesame';
  if (lower.includes('sulph') || lower.includes('sulfite')) return 'sulphites';
  if (lower === 'lupin') return 'lupin';
  if (lower.includes('mollus')) return 'molluscs';
  return null;
}
