import { useState, useRef, useCallback, useEffect } from 'react';
import {
  Upload, ArrowRight, ArrowLeft, Search, Check, X, AlertCircle,
  Plus, FileText, RefreshCw, CheckCircle2, AlertTriangle,
  Layers, GitBranch, Table2, ChevronDown, ChevronUp,
  Trash2, Package, Cookie, FlaskConical, ListTree,
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { useToast } from '../components/Toast';
import type { PackUnit, Ingredient } from '../types/database';
import type { Page } from '../components/Layout';
import {
  parseWorkbook, parseCSVPages, analyzeSheet, buildRecipeNodes,
  matchNodeIngredients, validateImportGraph, detectCycles, checkDoubleCounting,
  cellRefStr,
  type RawWorkbook, type SheetAnalysis, type RecipeNode, type RecipeNodeLine,
  type ValidationIssue, type ImportDraft,
} from '../lib/spreadsheetImport';
import {
  normalizeUnit, parseStrictNumber, normalize,
} from '../lib/recipeImport';

type Step = 'upload' | 'sheets' | 'review' | 'saving' | 'done';

export default function RecipeImport({ onNavigate }: { onNavigate: (page: Page) => void }) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>('upload');
  const [workbook, setWorkbook] = useState<RawWorkbook | null>(null);
  const [analyses, setAnalyses] = useState<SheetAnalysis[]>([]);
  const [nodes, setNodes] = useState<RecipeNode[]>([]);
  const [selectedSheetIndices, setSelectedSheetIndices] = useState<Set<number>>(new Set());
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const [savedRecipeIds, setSavedRecipeIds] = useState<string[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const [expandedNode, setExpandedNode] = useState<string | null>(null);
  const [validationIssues, setValidationIssues] = useState<ValidationIssue[]>([]);
  const [hasDraft, setHasDraft] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const DRAFT_KEY = 'pleese_recipe_import_draft_v2';

  // Load ingredients on mount
  const loadIngredients = useCallback(async () => {
    const { data } = await supabase
      .from('ingredients')
      .select('*')
      .eq('business_id', BUSINESS_ID)
      .eq('status', 'active')
      .order('name');
    setIngredients(data ?? []);
  }, []);

  useEffect(() => { loadIngredients(); }, [loadIngredients]);

  // Restore draft from localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_KEY);
      if (saved) {
        const draft = JSON.parse(saved) as ImportDraft & { step: Step };
        if (draft.nodes?.length > 0 && draft.step === 'review') {
          setNodes(draft.nodes);
          setStep('review');
          setHasDraft(true);
          toast.info('Draft restored', 'A previously saved import draft was found. Review it below or start over.');
        }
      }
    } catch { /* corrupt */ }
  }, []);

  // Persist draft
  useEffect(() => {
    if (!hasDraft || step === 'done' || step === 'saving') return;
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ nodes, step, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), fileName: workbook?.fileName ?? '' }));
    } catch { /* full */ }
  }, [nodes, hasDraft, step, workbook]);

  function clearDraft() {
    localStorage.removeItem(DRAFT_KEY);
  }

  // Warn before unloading with unsaved draft
  useEffect(() => {
    if (!hasDraft || step === 'done') return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasDraft, step]);

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const isExcel = file.name.endsWith('.xlsx') || file.name.endsWith('.xls');
    if (isExcel) {
      file.arrayBuffer().then(buf => {
        const wb = parseWorkbook(buf, file.name);
        processWorkbook(wb);
      });
    } else {
      file.text().then(text => {
        const wb = parseCSVPages(text, file.name);
        processWorkbook(wb);
      });
    }
  }

  function handlePaste() {
    if (!pasteText.trim()) { toast.error('No text', 'Paste some recipe data first'); return; }
    const wb = parseCSVPages(pasteText, 'pasted-recipe.csv');
    processWorkbook(wb);
  }

  function processWorkbook(wb: RawWorkbook) {
    setWorkbook(wb);
    const sheetAnalyses = wb.sheets.map(s => analyzeSheet(s));
    setAnalyses(sheetAnalyses);
    // Auto-select all sheets for review, but none for import yet
    setSelectedSheetIndices(new Set(sheetAnalyses.map((_, i) => i)));
    setStep('sheets');
    const totalSections = sheetAnalyses.reduce((sum, a) => sum + a.sections.length, 0);
    toast.success(
      'Workbook parsed',
      `${wb.sheets.length} sheet(s), ${totalSections} section(s) detected. Review and select what to import.`
    );
  }

  function proceedToReview() {
    const selectedAnalyses = analyses.filter((_, i) => selectedSheetIndices.has(i));
    const newNodes = buildRecipeNodes(selectedAnalyses);
    matchNodeIngredients(newNodes, ingredients);
    setNodes(newNodes);
    setHasDraft(true);
    setStep('review');
    setValidationIssues(validateImportGraph(newNodes));
  }

  // ── Node manipulation ──

  function toggleNodeSelection(nodeId: string) {
    setNodes(ns => ns.map(n => n.id === nodeId ? { ...n, selected: !n.selected } : n));
  }

  function updateNodeMeta(nodeId: string, updates: Partial<RecipeNode>) {
    setNodes(ns => ns.map(n => n.id === nodeId ? { ...n, ...updates } : n));
  }

  function updateNodeLine(nodeId: string, lineIdx: number, updates: Partial<RecipeNodeLine>) {
    setNodes(ns => ns.map(n => {
      if (n.id !== nodeId) return n;
      const lines = n.lines.map((l, i) => i === lineIdx ? { ...l, ...updates } : l);
      return { ...n, lines };
    }));
  }

  function matchNodeLine(nodeId: string, lineIdx: number, ingredientId: string) {
    const ing = ingredients.find(i => i.id === ingredientId);
    setNodes(ns => ns.map(n => {
      if (n.id !== nodeId) return n;
      const lines = n.lines.map((l, i) => i === lineIdx ? {
        ...l,
        matchedIngredientId: ingredientId,
        matchedName: ing?.name,
        matchConfidence: 'exact' as const,
        matchConfirmed: true,
        matchScore: 1.0,
        isNew: false,
      } : l);
      return { ...n, lines };
    }));
  }

  function confirmFuzzyLine(nodeId: string, lineIdx: number) {
    setNodes(ns => ns.map(n => {
      if (n.id !== nodeId) return n;
      const lines = n.lines.map((l, i) => i === lineIdx ? { ...l, matchConfirmed: true } : l);
      return { ...n, lines };
    }));
  }

  function markLineAsNew(nodeId: string, lineIdx: number) {
    setNodes(ns => ns.map(n => {
      if (n.id !== nodeId) return n;
      const lines = n.lines.map((l, i) => i === lineIdx ? {
        ...l, isNew: true, matchedIngredientId: null, matchConfirmed: false, matchConfidence: 'none' as const,
      } : l);
      return { ...n, lines };
    }));
  }

  function unmatchLine(nodeId: string, lineIdx: number) {
    setNodes(ns => ns.map(n => {
      if (n.id !== nodeId) return n;
      const lines = n.lines.map((l, i) => i === lineIdx ? {
        ...l, matchedIngredientId: null, matchedName: undefined, matchConfirmed: false,
        matchConfidence: 'none' as const, matchScore: 0, isNew: false,
      } : l);
      return { ...n, lines };
    }));
  }

  function deleteLine(nodeId: string, lineIdx: number) {
    setNodes(ns => ns.map(n => {
      if (n.id !== nodeId) return n;
      return { ...n, lines: n.lines.filter((_, i) => i !== lineIdx) };
    }));
  }

  function confirmRecipeRef(nodeId: string, lineIdx: number) {
    setNodes(ns => ns.map(n => {
      if (n.id !== nodeId) return n;
      const lines = n.lines.map((l, i) => i === lineIdx ? { ...l, recipeRefConfirmed: true } : l);
      // Also update subrecipeRefs
      const subrecipeRefs = n.subrecipeRefs.map(ref => {
        const line = lines.find(l => l.isRecipeRef && normalize(l.name) === normalize(ref.name));
        return line ? { ...ref, recipeRefConfirmed: line.recipeRefConfirmed } : ref;
      });
      return { ...n, lines, subrecipeRefs };
    }));
  }

  function setRecipeRef(nodeId: string, lineIdx: number, refNodeId: string) {
    setNodes(ns => ns.map(n => {
      if (n.id !== nodeId) return n;
      const refNode = ns.find(nn => nn.id === refNodeId);
      const lines = n.lines.map((l, i) => i === lineIdx ? {
        ...l,
        isRecipeRef: true,
        recipeRefId: refNodeId,
        recipeRefName: refNode?.name ?? l.name,
        recipeRefConfirmed: false,
        matchedIngredientId: null,
        matchedName: undefined,
        matchConfirmed: false,
        matchConfidence: 'none' as const,
        matchScore: 0,
        isNew: false,
      } : l);
      // Rebuild subrecipeRefs from all recipe-ref lines
      const subrecipeRefs = lines
        .filter(l => l.isRecipeRef && l.recipeRefId)
        .map(l => ({
          name: l.name,
          quantity: l.quantity,
          unit: l.unit,
          sourceCell: l.sourceCell,
          recipeRefId: l.recipeRefId!,
          recipeRefConfirmed: l.recipeRefConfirmed,
        }));
      return { ...n, lines, subrecipeRefs };
    }));
  }

  function clearRecipeRef(nodeId: string, lineIdx: number) {
    setNodes(ns => ns.map(n => {
      if (n.id !== nodeId) return n;
      const lines = n.lines.map((l, i) => i === lineIdx ? {
        ...l,
        isRecipeRef: false,
        recipeRefId: null,
        recipeRefName: null,
        recipeRefConfirmed: false,
      } : l);
      const subrecipeRefs = lines
        .filter(l => l.isRecipeRef && l.recipeRefId)
        .map(l => ({
          name: l.name,
          quantity: l.quantity,
          unit: l.unit,
          sourceCell: l.sourceCell,
          recipeRefId: l.recipeRefId!,
          recipeRefConfirmed: l.recipeRefConfirmed,
        }));
      return { ...n, lines, subrecipeRefs };
    }));
  }

  // Re-validate whenever nodes change
  useEffect(() => {
    if (step === 'review') {
      setValidationIssues(validateImportGraph(nodes));
    }
  }, [nodes, step]);

  // ── Save (atomic server-side RPC) ──

  async function saveImport() {
    if (savingRef.current) return;
    const selectedNodes = nodes.filter(n => n.selected);
    if (selectedNodes.length === 0) { toast.error('Nothing selected', 'Select at least one recipe to import'); return; }

    const issues = validateImportGraph(selectedNodes);
    const errors = issues.filter(i => i.severity === 'error');
    if (errors.length > 0) {
      toast.error('Cannot save', `${errors.length} error(s) must be resolved first`);
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setImportError(null);
    setStep('saving');

    try {
      // Build payload for the atomic RPC
      // Sort: non-assembly first, assemblies last (so subrecipe refs resolve)
      const sortedNodes = [...selectedNodes].sort((a, b) => {
        if (a.type === 'assembly' && b.type !== 'assembly') return 1;
        if (a.type !== 'assembly' && b.type === 'assembly') return -1;
        return 0;
      });

      // Map original node IDs to array indices in sortedNodes
      const nodeIndexMap = new Map<string, number>();
      sortedNodes.forEach((n, i) => nodeIndexMap.set(n.id, i));

      // Collect new ingredients (deduplicated by name)
      const newIngredientMap = new Map<string, { temp_key: string; name: string; pack_unit: string; category: string }>();
      for (const node of sortedNodes) {
        for (const line of node.lines) {
          if (line.isRecipeRef) continue;
          if (line.isNew && !line.matchedIngredientId && !newIngredientMap.has(line.name)) {
            const pu = (line.unit && ['g','kg','ml','L','each'].includes(line.unit)) ? line.unit : 'g';
            newIngredientMap.set(line.name, {
              temp_key: `new-${newIngredientMap.size}`,
              name: line.name.trim(),
              pack_unit: pu,
              category: 'General',
            });
          }
        }
      }

      const newIngredients = Array.from(newIngredientMap.values());

      // Build recipes array
      const recipes = sortedNodes.map(node => {
        const ingredients = node.lines
          .filter(l => !l.isRecipeRef && l.quantity && l.quantity > 0)
          .map(l => {
            const newIng = newIngredientMap.get(l.name);
            const pu = (l.unit && ['g','kg','ml','L','each'].includes(l.unit)) ? l.unit : 'g';
            return {
              ingredient_id: l.matchedIngredientId ?? null,
              new_ingredient_key: newIng?.temp_key ?? null,
              name: l.name.trim(),
              quantity: l.quantity,
              unit: pu,
            };
          });

        const subrecipeRefs = node.subrecipeRefs
          .filter(r => r.recipeRefId && r.quantity && r.quantity > 0)
          .map(r => {
            const refIdx = nodeIndexMap.get(r.recipeRefId!);
            const pu = (r.unit && ['g','kg','ml','L','each'].includes(r.unit)) ? r.unit : 'g';
            return {
              recipe_index: refIdx ?? -1,
              quantity: r.quantity,
              unit: pu,
            };
          })
          .filter(r => r.recipe_index >= 0);

        const category = node.type === 'assembly' ? 'Event Products' : node.type === 'subrecipe' ? 'Sauces' : 'Cookies';

        return {
          name: node.name.trim(),
          type: node.type,
          category,
          batch_yield: node.batchYield ?? 1,
          finished_unit_weight: node.finishedUnitWeight ?? null,
          notes: node.warnings.join('; ') || null,
          status: 'draft',
          ingredients,
          subrecipe_refs: subrecipeRefs,
        };
      });

      const operationKey = `import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      const payload = {
        business_id: BUSINESS_ID,
        new_ingredients: newIngredients,
        recipes,
      };

      const { data, error } = await supabase
        .rpc('import_recipes_atomic', {
          p_payload: payload,
          p_operation_key: operationKey,
        });

      if (error) {
        const msg = error.message || 'The server could not complete the import. No data was written.';
        setImportError(msg);
        toast.error('Import failed', msg);
        setStep('review');
        savingRef.current = false;
        setIsSaving(false);
        return;
      }

      const recipeIds = (data?.recipe_ids as string[]) ?? [];
      setSavedRecipeIds(recipeIds);
      setHasDraft(false);
      clearDraft();
      savingRef.current = false;
      setIsSaving(false);
      setStep('done');
      const idempotent = data?.idempotent ? ' (idempotent retry)' : '';
      toast.success('Import complete', `${recipeIds.length} recipe(s) created successfully${idempotent}. All writes were atomic.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error. No data was written.';
      setImportError(msg);
      toast.error('Import failed', msg);
      setStep('review');
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  function reset() {
    setStep('upload');
    setWorkbook(null);
    setAnalyses([]);
    setNodes([]);
    setSavedRecipeIds([]);
    setHasDraft(false);
    setPasteText('');
    clearDraft();
  }

  function handleNavigateAway(page: Page) {
    if (hasDraft && step !== 'done') {
      if (!confirm('You have an unsaved import draft. Leave and discard it?')) return;
    }
    setHasDraft(false);
    clearDraft();
    onNavigate(page);
  }

  const selectedNodes = nodes.filter(n => n.selected);
  const errorCount = validationIssues.filter(i => i.severity === 'error').length;
  const warningCount = validationIssues.filter(i => i.severity === 'warning').length;
  const canSave = errorCount === 0 && selectedNodes.length > 0;
  const cycles = detectCycles(selectedNodes);
  const doubleCountWarnings = checkDoubleCounting(selectedNodes);

  // ── Render ──

  return (
    <div className="p-8 max-w-6xl">
      <div className="page-header">
        <div>
          <h1 className="page-title">Import Recipe</h1>
          <p className="page-subtitle">Upload Excel or CSV recipe sheets, review detected sections, and import as linked recipes</p>
        </div>
        {step !== 'upload' && (
          <button className="btn-secondary" onClick={reset}><RefreshCw size={14} /> Start over</button>
        )}
      </div>

      {/* Step indicator */}
      {step !== 'upload' && step !== 'done' && (
        <div className="flex items-center gap-2 mb-6">
          {['Upload', 'Sheets', 'Review & Match', 'Save'].map((s, i) => {
            const activeIdx = step === 'saving' ? 3 : step === 'review' ? 2 : step === 'sheets' ? 1 : 0;
            return (
              <div key={s} className="flex items-center">
                <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold ${i <= activeIdx ? 'text-rose-600' : 'text-slate-400'}`}>
                  <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold ${i < activeIdx ? 'bg-rose-500 text-white' : i === activeIdx ? 'bg-rose-100 text-rose-600 ring-2 ring-rose-400' : 'bg-slate-100 text-slate-400'}`}>
                    {i < activeIdx ? <Check size={11} /> : i + 1}
                  </span>{s}
                </div>
                {i < 3 && <div className="w-6 h-px bg-slate-200 mx-1" />}
              </div>
            );
          })}
        </div>
      )}

      {/* ── Upload step ── */}
      {step === 'upload' && (
        <div className="space-y-5">
          <div className="card p-6">
            <h3 className="text-sm font-bold text-slate-700 mb-4">Upload recipe file</h3>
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
              <p className="text-sm font-semibold text-slate-700">Drop your Excel or CSV file here, or click to browse</p>
              <p className="text-xs text-slate-400 mt-1">Supports .xlsx, .xls, .csv, .txt — NPD multi-block layouts, simple one-column sheets, and CSV exports</p>
            </div>
            <input
              ref={fileRef}
              id="recipe-file-input"
              type="file"
              accept=".xlsx,.xls,.csv,.txt"
              className="sr-only"
              onChange={handleFile}
            />
            <label htmlFor="recipe-file-input" className="btn-primary mt-4 inline-flex items-center gap-2 cursor-pointer">
              <Upload size={15} /> Choose Excel/CSV file
            </label>
          </div>

          <div className="card p-6">
            <button onClick={() => setShowPaste(s => !s)} className="w-full flex items-center justify-between text-sm font-bold text-slate-700">
              <span className="flex items-center gap-2"><FileText size={15} className="text-slate-400" />Or paste recipe text / CSV</span>
              {showPaste ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>
            {showPaste && (
              <div className="mt-4">
                <textarea
                  className="input resize-none font-mono text-sm"
                  rows={8}
                  value={pasteText}
                  onChange={e => setPasteText(e.target.value)}
                  placeholder={`Chocolate Chip Cookies

Plain flour, 225, g
Caster sugar, 150, g
Unsalted butter, 100, g`}
                />
                <button className="btn-primary mt-3" onClick={handlePaste}>
                  <ArrowRight size={15} /> Parse recipe
                </button>
              </div>
            )}
          </div>

          <div className="card p-4 bg-blue-50 border-blue-200">
            <div className="flex gap-3">
              <Layers size={16} className="text-blue-600 shrink-0 mt-0.5" />
              <div className="text-sm text-blue-800">
                <p className="font-semibold mb-1">How it works</p>
                <p className="text-blue-700">Upload your workbook and we'll detect each sheet's layout — base ingredients, subrecipes, and build assemblies. You review the detected sections, confirm recipe references, and select what to import. Nothing is imported automatically.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Sheet selection step ── */}
      {step === 'sheets' && workbook && (
        <div className="space-y-5">
          <div className="card p-4 bg-blue-50 border-blue-200">
            <div className="flex items-center gap-2 text-sm text-blue-800">
              <Table2 size={16} className="text-blue-600" />
              <span className="font-semibold">{workbook.sheets.length} sheet(s) detected in {workbook.fileName}</span>
            </div>
            <p className="text-xs text-blue-700 mt-1 ml-6">Select which sheets to include. Each sheet is analyzed independently — sections are detected, not flattened into one recipe.</p>
          </div>

          {analyses.map((analysis, idx) => (
            <SheetPreview
              key={idx}
              analysis={analysis}
              selected={selectedSheetIndices.has(idx)}
              onToggle={() => {
                setSelectedSheetIndices(prev => {
                  const next = new Set(prev);
                  if (next.has(idx)) next.delete(idx); else next.add(idx);
                  return next;
                });
              }}
            />
          ))}

          <div className="flex items-center justify-between sticky bottom-0 bg-white border-t border-slate-200 -mx-8 px-8 py-3">
            <button className="btn-secondary" onClick={() => setStep('upload')}><ArrowLeft size={14} /> Back</button>
            <div className="flex items-center gap-3">
              <span className="text-xs text-slate-400">{selectedSheetIndices.size} of {analyses.length} sheets selected</span>
              <button className="btn-primary" onClick={proceedToReview} disabled={selectedSheetIndices.size === 0}>
                Review detected recipes <ArrowRight size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Review step ── */}
      {step === 'review' && (
        <div className="space-y-5">
          {/* Summary tiles */}
          <div className="grid grid-cols-5 gap-3">
            <SummaryTile label="Recipes" count={nodes.length} icon={ListTree} color="slate" />
            <SummaryTile label="Selected" count={selectedNodes.length} icon={Check} color="blue" />
            <SummaryTile label="Errors" count={errorCount} icon={AlertCircle} color="rose" />
            <SummaryTile label="Warnings" count={warningCount} icon={AlertTriangle} color="amber" />
            <SummaryTile label="Cycles" count={cycles.length} icon={GitBranch} color="rose" />
          </div>

          {/* Persistent import error banner */}
          {importError && (
            <div className="card p-4 bg-rose-50 border-rose-300">
              <div className="flex items-start gap-3">
                <AlertCircle size={18} className="text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-bold text-rose-800">Import failed — no data was written</p>
                  <p className="text-xs text-rose-700 mt-1 font-mono break-words">{importError}</p>
                  <p className="text-xs text-rose-600 mt-2">Your draft is retained. Fix the issue above or start over. The transaction was rolled back — retrying will not create duplicates.</p>
                  <button className="btn-secondary h-7 px-3 text-xs mt-3" onClick={() => setImportError(null)}>
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Validation issues */}
          {(errorCount > 0 || warningCount > 0) && (
            <div className="card p-4 space-y-2 max-h-48 overflow-y-auto">
              {validationIssues.slice(0, 20).map((issue, i) => (
                <div key={i} className={`flex items-start gap-2 text-xs ${issue.severity === 'error' ? 'text-rose-700' : 'text-amber-700'}`}>
                  {issue.severity === 'error' ? <AlertCircle size={13} className="shrink-0 mt-0.5" /> : <AlertTriangle size={13} className="shrink-0 mt-0.5" />}
                  <div>
                    <span className="font-semibold">{issue.nodeName}:</span> {issue.message}
                    {issue.sourceCell && <span className="text-slate-400 ml-1">({cellRefStr(issue.sourceCell)})</span>}
                  </div>
                </div>
              ))}
              {validationIssues.length > 20 && <div className="text-xs text-slate-400">+{validationIssues.length - 20} more…</div>}
            </div>
          )}

          {/* Double-counting warnings */}
          {doubleCountWarnings.length > 0 && (
            <div className="card p-3 bg-amber-50 border-amber-200">
              <div className="flex items-center gap-2 text-xs text-amber-800 mb-1">
                <AlertTriangle size={14} /> Double-counting warnings
              </div>
              {doubleCountWarnings.map((w, i) => (
                <div key={i} className="text-xs text-amber-700 ml-6">{w}</div>
              ))}
            </div>
          )}

          {/* Dependency tree */}
          <div className="card p-5">
            <h3 className="text-sm font-bold text-slate-700 mb-4 flex items-center gap-2">
              <GitBranch size={16} className="text-slate-400" /> Recipe Hierarchy
            </h3>
            <div className="space-y-2">
              {nodes.map(node => (
                <NodeRow
                  key={node.id}
                  node={node}
                  expanded={expandedNode === node.id}
                  onToggleExpand={() => setExpandedNode(e => e === node.id ? null : node.id)}
                  onToggleSelect={() => toggleNodeSelection(node.id)}
                  onUpdateMeta={updateNodeMeta}
                  ingredients={ingredients}
                  onMatchLine={matchNodeLine}
                  onConfirmFuzzy={confirmFuzzyLine}
                  onMarkNew={markLineAsNew}
                  onUnmatchLine={unmatchLine}
                  onDeleteLine={deleteLine}
                  onUpdateLine={updateNodeLine}
                  onConfirmRecipeRef={confirmRecipeRef}
                  onSetRecipeRef={setRecipeRef}
                  onClearRecipeRef={clearRecipeRef}
                  allNodes={nodes}
                />
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between sticky bottom-0 bg-white border-t border-slate-200 -mx-8 px-8 py-3">
            <button className="btn-secondary" onClick={() => setStep('sheets')}><ArrowLeft size={14} /> Back to sheets</button>
            <div className="flex items-center gap-3">
              {!canSave && (
                <span className="text-xs text-slate-400">
                  {errorCount > 0 ? `${errorCount} error(s)` : 'Select at least one recipe'}
                </span>
              )}
              <button className="btn-primary" onClick={saveImport} disabled={!canSave || isSaving}>
                {isSaving ? 'Saving…' : `Import ${selectedNodes.length} recipe(s)`} {!isSaving && <ArrowRight size={15} />}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Saving ── */}
      {step === 'saving' && (
        <div className="card p-12 text-center">
          <div className="w-16 h-16 rounded-2xl bg-rose-50 flex items-center justify-center mx-auto mb-5">
            <RefreshCw size={28} className="text-rose-500 animate-spin" />
          </div>
          <h2 className="text-lg font-bold text-slate-800 mb-2">Importing recipes…</h2>
          <p className="text-sm text-slate-500">Creating recipes, ingredients, and subrecipe links</p>
        </div>
      )}

      {/* ── Done ── */}
      {step === 'done' && (
        <div className="card p-8 text-center">
          <CheckCircle2 size={40} className="text-emerald-500 mx-auto mb-4" />
          <h2 className="text-xl font-bold text-slate-900 mb-1">Import complete!</h2>
          <p className="text-sm text-slate-500 mb-6">{savedRecipeIds.length} recipe(s) created successfully.</p>
          <div className="flex gap-3 justify-center">
            <button className="btn-primary" onClick={() => handleNavigateAway('recipes')}>View recipes</button>
            {savedRecipeIds.length === 1 && (
              <button className="btn-secondary" onClick={() => {
                setHasDraft(false); clearDraft();
                onNavigate('recipe-builder');
                // Use hash navigation to pass the ID
                window.location.hash = `recipe-builder/${savedRecipeIds[0]}`;
              }}>
                Open in builder
              </button>
            )}
            <button className="btn-secondary" onClick={reset}>Import another</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Sheet preview component ──

function SheetPreview({ analysis, selected, onToggle }: {
  analysis: SheetAnalysis;
  selected: boolean;
  onToggle: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const sectionCount = analysis.sections.length;
  const lineCount = analysis.sections.reduce((sum, s) => sum + s.lines.length, 0);
  const layoutLabel = analysis.layout === 'npd_multi_block' ? 'NPD multi-block' : analysis.layout === 'simple_one_column' ? 'Simple one-column' : 'Unknown';

  return (
    <div className={`card border ${selected ? 'border-rose-300' : 'border-slate-200'}`}>
      <div className="p-4 flex items-center gap-3">
        <button
          onClick={onToggle}
          className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 ${selected ? 'bg-rose-500 border-rose-500' : 'border-slate-300 hover:border-rose-400'}`}
        >
          {selected && <Check size={12} className="text-white" />}
        </button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <Table2 size={15} className="text-slate-400" />
            <span className="text-sm font-bold text-slate-800">{analysis.sheet.name}</span>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-500">{layoutLabel}</span>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">{sectionCount} section(s), {lineCount} line(s)</p>
        </div>
        <button onClick={() => setExpanded(e => !e)} className="btn-icon">
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-slate-100 p-4 space-y-3 max-h-80 overflow-y-auto">
          {analysis.sections.map(section => (
            <div key={section.id} className="text-xs">
              <div className="flex items-center gap-2 mb-1">
                <span className={`px-2 py-0.5 rounded font-semibold ${
                  section.type === 'build_assembly' ? 'bg-purple-100 text-purple-700' :
                  section.type === 'subrecipe' ? 'bg-blue-100 text-blue-700' :
                  section.type === 'base_ingredients' ? 'bg-emerald-100 text-emerald-700' :
                  'bg-slate-100 text-slate-500'
                }`}>
                  {section.type === 'build_assembly' ? 'Assembly' :
                   section.type === 'subrecipe' ? 'Subrecipe' :
                   section.type === 'base_ingredients' ? 'Base' : 'Title'}
                </span>
                <span className="font-semibold text-slate-700">{section.name}</span>
                <span className="text-slate-400">{section.lines.length} lines</span>
              </div>
              {section.lines.slice(0, 5).map((line, i) => (
                <div key={i} className="ml-4 text-slate-500 flex gap-2">
                  <span className="flex-1">{line.name}</span>
                  <span className="font-mono">{line.rawQuantity}{line.rawUnit ? ` ${line.rawUnit}` : ''}</span>
                  {line.quantityError && <span className="text-rose-500">{line.quantityError}</span>}
                </div>
              ))}
              {section.lines.length > 5 && <div className="ml-4 text-slate-400">+{section.lines.length - 5} more…</div>}
              {section.warnings.length > 0 && (
                <div className="ml-4 text-amber-600 mt-1">{section.warnings[0]}</div>
              )}
            </div>
          ))}
          {analysis.warnings.length > 0 && (
            <div className="text-xs text-amber-600 border-t border-slate-100 pt-2">
              {analysis.warnings.map((w, i) => <div key={i}>{w}</div>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Node row component ──

function NodeRow({
  node, expanded, onToggleExpand, onToggleSelect, onUpdateMeta,
  ingredients, onMatchLine, onConfirmFuzzy, onMarkNew, onUnmatchLine,
  onDeleteLine, onUpdateLine, onConfirmRecipeRef, onSetRecipeRef, onClearRecipeRef, allNodes,
}: {
  node: RecipeNode;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleSelect: () => void;
  onUpdateMeta: (nodeId: string, updates: Partial<RecipeNode>) => void;
  ingredients: Ingredient[];
  onMatchLine: (nodeId: string, lineIdx: number, ingredientId: string) => void;
  onConfirmFuzzy: (nodeId: string, lineIdx: number) => void;
  onMarkNew: (nodeId: string, lineIdx: number) => void;
  onUnmatchLine: (nodeId: string, lineIdx: number) => void;
  onDeleteLine: (nodeId: string, lineIdx: number) => void;
  onUpdateLine: (nodeId: string, lineIdx: number, updates: Partial<RecipeNodeLine>) => void;
  onConfirmRecipeRef: (nodeId: string, lineIdx: number) => void;
  onSetRecipeRef: (nodeId: string, lineIdx: number, refNodeId: string) => void;
  onClearRecipeRef: (nodeId: string, lineIdx: number) => void;
  allNodes: RecipeNode[];
}) {
  const typeIcon = node.type === 'assembly' ? Package : node.type === 'subrecipe' ? FlaskConical : Cookie;
  const TypeIcon = typeIcon;

  const recipeRefLines = node.lines.filter(l => l.isRecipeRef && !l.recipeRefConfirmed).length;

  return (
    <div className={`rounded-lg border ${node.selected ? 'border-rose-200 bg-rose-50/20' : 'border-slate-200 bg-white'}`}>
      <div className="flex items-center gap-2 p-3">
        <button
          onClick={onToggleSelect}
          className={`w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 ${node.selected ? 'bg-rose-500 border-rose-500' : 'border-slate-300 hover:border-rose-400'}`}
        >
          {node.selected && <Check size={12} className="text-white" />}
        </button>
        <TypeIcon size={16} className={node.type === 'assembly' ? 'text-purple-500' : node.type === 'subrecipe' ? 'text-blue-500' : 'text-emerald-500'} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-800 truncate">{node.name}</span>
            {node.type === 'assembly' && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-purple-100 text-purple-700">Assembly</span>}
            {node.type === 'subrecipe' && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-blue-100 text-blue-700">Subrecipe</span>}
            {node.isVariant && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-700">Variant</span>}
            {node.nameConflict && <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">Name conflict</span>}
          </div>
          <div className="text-xs text-slate-400">
            {node.sheet} · {node.lines.length} line(s)
            {node.subrecipeRefs.length > 0 && ` · ${node.subrecipeRefs.length} subrecipe ref(s)`}
            {recipeRefLines > 0 && <span className="text-rose-500"> · {recipeRefLines} ref(s) need confirmation</span>}
          </div>
        </div>
        <button onClick={onToggleExpand} className="btn-icon">
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-slate-100 p-4 space-y-4">
          {/* Node metadata */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="label text-xs">Batch yield *</label>
              <input
                className="input text-sm"
                type="number"
                min="1"
                value={node.batchYield ?? ''}
                onChange={e => onUpdateMeta(node.id, { batchYield: e.target.value ? Number(e.target.value) : null })}
                placeholder="Finished units"
              />
            </div>
            <div>
              <label className="label text-xs">Unit weight (g)</label>
              <input
                className="input text-sm"
                type="number"
                min="0"
                step="any"
                value={node.finishedUnitWeight ?? ''}
                onChange={e => onUpdateMeta(node.id, { finishedUnitWeight: e.target.value ? Number(e.target.value) : null })}
                placeholder="Per unit"
              />
            </div>
            <div>
              <label className="label text-xs">Yield basis</label>
              <select
                className="select text-sm"
                value={node.yieldBasis ?? ''}
                onChange={e => onUpdateMeta(node.id, { yieldBasis: (e.target.value || null) as RecipeNode['yieldBasis'] })}
              >
                <option value="">— Confirm —</option>
                <option value="units">Finished units</option>
                <option value="weight">By weight</option>
              </select>
            </div>
          </div>

          {/* Node warnings */}
          {node.warnings.length > 0 && (
            <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 space-y-1">
              {node.warnings.map((w, i) => <div key={i} className="flex items-start gap-1"><AlertTriangle size={11} className="shrink-0 mt-0.5" /> {w}</div>)}
            </div>
          )}

          {/* Lines */}
          <div className="space-y-1">
            {node.lines.map((line, lineIdx) => (
              <NodeLineRow
                key={lineIdx}
                line={line}
                lineIdx={lineIdx}
                nodeId={node.id}
                ingredients={ingredients}
                onMatch={onMatchLine}
                onConfirmFuzzy={onConfirmFuzzy}
                onMarkNew={onMarkNew}
                onUnmatch={onUnmatchLine}
                onDelete={onDeleteLine}
                onUpdate={onUpdateLine}
                onConfirmRecipeRef={onConfirmRecipeRef}
                onSetRecipeRef={onSetRecipeRef}
                onClearRecipeRef={onClearRecipeRef}
                allNodes={allNodes}
              />
            ))}
            {node.lines.length === 0 && <div className="text-xs text-slate-400 italic">No lines detected</div>}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Node line row ──

function NodeLineRow({
  line, lineIdx, nodeId, ingredients, onMatch, onConfirmFuzzy, onMarkNew,
  onUnmatch, onDelete, onUpdate, onConfirmRecipeRef, onSetRecipeRef, onClearRecipeRef, allNodes,
}: {
  line: RecipeNodeLine;
  lineIdx: number;
  nodeId: string;
  ingredients: Ingredient[];
  onMatch: (nodeId: string, lineIdx: number, ingredientId: string) => void;
  onConfirmFuzzy: (nodeId: string, lineIdx: number) => void;
  onMarkNew: (nodeId: string, lineIdx: number) => void;
  onUnmatch: (nodeId: string, lineIdx: number) => void;
  onDelete: (nodeId: string, lineIdx: number) => void;
  onUpdate: (nodeId: string, lineIdx: number, updates: Partial<RecipeNodeLine>) => void;
  onConfirmRecipeRef: (nodeId: string, lineIdx: number) => void;
  onSetRecipeRef: (nodeId: string, lineIdx: number, refNodeId: string) => void;
  onClearRecipeRef: (nodeId: string, lineIdx: number) => void;
  allNodes: RecipeNode[];
}) {
  const [showSearch, setShowSearch] = useState(false);
  const [showRefSelector, setShowRefSelector] = useState(false);
  const [search, setSearch] = useState('');

  // Recipe reference line
  if (line.isRecipeRef) {
    const refNode = allNodes.find(n => n.id === line.recipeRefId);
    return (
      <div className={`flex items-center gap-2 px-3 py-2 rounded text-xs ${line.recipeRefConfirmed ? 'bg-emerald-50/40' : 'bg-blue-50/40'}`}>
        <GitBranch size={12} className="text-blue-500 shrink-0" />
        <span className="font-medium text-slate-700 flex-1">{line.name}</span>
        <span className="font-mono text-slate-500">{line.rawQuantity}{line.rawUnit ? ` ${line.rawUnit}` : ''}</span>
        <span className="text-[10px] text-slate-400">→ {refNode?.name ?? 'Unknown'}</span>
        {line.recipeRefConfirmed ? (
          <span className="text-[10px] text-emerald-600 font-semibold">Confirmed</span>
        ) : (
          <button onClick={() => onConfirmRecipeRef(nodeId, lineIdx)} className="btn-primary h-6 px-2 text-[10px]">
            <Check size={10} /> Confirm ref
          </button>
        )}
        <button onClick={() => onClearRecipeRef(nodeId, lineIdx)} className="btn-icon h-6 text-[10px] hover:text-rose-600" title="Unlink recipe ref">
          <X size={10} />
        </button>
        <span className="text-[10px] text-slate-300">{cellRefStr(line.sourceCell)}</span>
      </div>
    );
  }

  const hasError = line.quantityError || (!line.matchedIngredientId && !line.isNew && line.name && !line.quantityError);
  const isUnresolved = line.matchConfidence === 'fuzzy' && !line.matchConfirmed;

  return (
    <div className={`relative flex items-center gap-2 px-3 py-2 rounded text-xs ${hasError ? 'bg-rose-50/40' : isUnresolved ? 'bg-blue-50/40' : line.isZero ? 'bg-amber-50/40' : ''}`}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1">
          <span className="font-medium text-slate-700 truncate">{line.name}</span>
          {line.matchedName && (
            <span className="text-slate-400">→ {line.matchedName}</span>
          )}
          {line.isZero && <span className="text-amber-600 text-[10px]">zero</span>}
        </div>
        {line.quantityError && <div className="text-rose-500 text-[10px]">{line.quantityError}</div>}
        {line.isFraction && <div className="text-blue-500 text-[10px]">fraction: {line.rawQuantity}</div>}
        {line.isLocaleDecimal && <div className="text-blue-500 text-[10px]">locale decimal: {line.rawQuantity}</div>}
        <span className="text-[10px] text-slate-300">{cellRefStr(line.sourceCell)}</span>
      </div>

      <input
        className="input text-xs w-16"
        type="text"
        value={line.rawQuantity ?? ''}
        onChange={e => {
          const raw = e.target.value;
          const parsed = parseStrictNumber(raw);
          onUpdate(nodeId, lineIdx, {
            rawQuantity: raw,
            quantity: parsed,
            quantityError: parsed === null && raw.trim() !== '' ? `Invalid: "${raw}"` : null,
            isZero: parsed === 0,
          });
        }}
      />

      <input
        className="input text-xs w-16"
        value={line.rawUnit ?? ''}
        onChange={e => {
          const rawUnit = e.target.value;
          const { unit, valid } = normalizeUnit(rawUnit);
          onUpdate(nodeId, lineIdx, {
            rawUnit,
            unit: valid ? unit as PackUnit : null,
            unitValid: valid,
          });
        }}
      />

      {/* Match status / actions */}
      <div className="flex items-center gap-1 shrink-0">
        {line.matchConfidence === 'exact' && line.matchConfirmed && (
          <span className="text-[10px] text-emerald-600 font-semibold">OK</span>
        )}
        {line.matchConfidence === 'fuzzy' && !line.matchConfirmed && (
          <button onClick={() => onConfirmFuzzy(nodeId, lineIdx)} className="btn-primary h-6 px-2 text-[10px]">
            <Check size={10} /> Confirm
          </button>
        )}
        {line.isNew && <span className="text-[10px] text-blue-600 font-semibold">New</span>}
        {!line.matchedIngredientId && !line.isNew && !line.isRecipeRef && (
          <>
            <button onClick={() => { setShowSearch(s => !s); setShowRefSelector(false); setSearch(''); }} className="btn-secondary h-6 px-2 text-[10px]">
              <Search size={10} /> Match
            </button>
            <button onClick={() => { setShowRefSelector(s => !s); setShowSearch(false); }} className="btn-secondary h-6 px-2 text-[10px]">
              <GitBranch size={10} /> Recipe ref
            </button>
          </>
        )}
        {line.matchedIngredientId && (
          <button onClick={() => onUnmatch(nodeId, lineIdx)} className="btn-icon h-6 text-[10px]"><X size={10} /></button>
        )}
        <button onClick={() => onDelete(nodeId, lineIdx)} className="btn-icon h-6 text-[10px] hover:text-rose-600"><Trash2 size={10} /></button>
      </div>

      {/* Inline search */}
      {showSearch && !line.matchedIngredientId && (
        <div className="absolute z-10 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg p-2 max-h-48 overflow-y-auto">
          <input
            className="input text-xs w-48 mb-2"
            autoFocus
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search ingredients…"
          />
          {ingredients
            .filter(i => !search || i.name.toLowerCase().includes(search.toLowerCase()))
            .slice(0, 8)
            .map(ing => (
              <button
                key={ing.id}
                onClick={() => { onMatch(nodeId, lineIdx, ing.id); setShowSearch(false); }}
                className="w-full text-left px-2 py-1.5 rounded hover:bg-slate-50 text-xs"
              >
                <div className="font-medium text-slate-700">{ing.name}</div>
                <div className="text-slate-400 text-[10px]">{ing.category} · {ing.pack_size}{ing.pack_unit}</div>
              </button>
            ))}
          <button
            onClick={() => { onMarkNew(nodeId, lineIdx); setShowSearch(false); }}
            className="w-full text-left px-2 py-1.5 rounded hover:bg-blue-50 text-xs text-blue-600 border-t border-slate-100 mt-1"
          >
            <Plus size={10} className="inline" /> Mark as new ingredient
          </button>
        </div>
      )}

      {/* Recipe reference selector */}
      {showRefSelector && !line.isRecipeRef && (
        <div className="absolute z-10 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg p-2 max-h-56 overflow-y-auto w-64">
          <div className="text-[10px] font-semibold text-slate-500 mb-1 uppercase tracking-wide">Link to imported recipe</div>
          {allNodes.filter(n => n.id !== nodeId).map(n => (
            <button
              key={n.id}
              onClick={() => { onSetRecipeRef(nodeId, lineIdx, n.id); setShowRefSelector(false); }}
              className="w-full text-left px-2 py-1.5 rounded hover:bg-blue-50 text-xs"
            >
              <div className="font-medium text-slate-700">{n.name}</div>
              <div className="text-slate-400 text-[10px]">{n.lines.length} lines · {n.type}</div>
            </button>
          ))}
          {allNodes.filter(n => n.id !== nodeId).length === 0 && (
            <div className="text-[10px] text-slate-400 px-2 py-1">No other imported recipes</div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Summary tile ──

function SummaryTile({ label, count, icon: Icon, color }: { label: string; count: number; icon: typeof Check; color: string }) {
  const colorMap: Record<string, string> = {
    emerald: 'text-emerald-600 bg-emerald-50 border-emerald-200',
    amber: 'text-amber-600 bg-amber-50 border-amber-200',
    rose: 'text-rose-600 bg-rose-50 border-rose-200',
    blue: 'text-blue-600 bg-blue-50 border-blue-200',
    slate: 'text-slate-600 bg-slate-50 border-slate-200',
  };
  return (
    <div className={`card p-3 text-center border ${colorMap[color]} ${count === 0 ? 'opacity-40' : ''}`}>
      <Icon size={16} className="mx-auto mb-1" />
      <div className="text-xl font-bold mb-0.5">{count}</div>
      <div className="text-[11px] font-semibold text-slate-500">{label}</div>
    </div>
  );
}
