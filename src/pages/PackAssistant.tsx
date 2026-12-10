import { useState, useEffect, useRef } from 'react';
import {
  Sparkles, AlertCircle, Info, Tag, FileText,
  Wand, Copy, Loader, ClipboardCheck, FileText as FileTextIcon
} from 'lucide-react';
import { supabase, BUSINESS_ID } from '../lib/supabase';
import { useToast } from '../components/Toast';
import ProductWorkflowHeader from '../components/ProductWorkflowHeader';
import type { Recipe, ProductStatus } from '../types/database';

interface Props {
  recipeId: string;
  onBack: () => void;
  onOpenProductDev: (id: string) => void;
  onOpenPackagingInfo: (id: string) => void;
}

const TONE_PRESETS = [
  { id: 'pleese', label: 'Pleese — Playful & Indulgent', desc: 'Confident, indulgent, fun without inventing claims' },
  { id: 'premium', label: 'Premium & Refined', desc: 'Sophisticated, understated, quality-focused' },
  { id: 'natural', label: 'Natural & Honest', desc: 'Straightforward, ingredient-led, transparent' },
];

interface CopyResult {
  front: string;
  back: string;
  descriptor: string;
  source: string;
}

export default function PackAssistant({ recipeId, onBack, onOpenProductDev, onOpenPackagingInfo }: Props) {
  const toast = useToast();
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [selectedTone, setSelectedTone] = useState('pleese');
  const [copyLength, setCopyLength] = useState<'short' | 'medium' | 'long'>('medium');
  const [generated, setGenerated] = useState<CopyResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [missingSpecCount, setMissingSpecCount] = useState(0);
  const [totalIngCount, setTotalIngCount] = useState(0);
  const generatingRef = useRef(false);

  useEffect(() => {
    load();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipeId]);

  async function load() {
    setLoading(true);
    const { data: rec } = await supabase.from('recipes').select('*').eq('id', recipeId).maybeSingle();
    setRecipe(rec as Recipe | null);

    // Count missing specs for verification status
    const { data: riData } = await supabase
      .from('recipe_ingredients')
      .select('ingredient_id')
      .eq('recipe_id', recipeId);
    const ingIds = (riData ?? []).map((r: any) => r.ingredient_id);
    setTotalIngCount(ingIds.length);
    if (ingIds.length > 0) {
      const { data: specs } = await supabase
        .from('ingredient_specs')
        .select('ingredient_id')
        .in('ingredient_id', ingIds);
      const specedIds = new Set((specs ?? []).map((s: any) => s.ingredient_id));
      setMissingSpecCount(ingIds.filter(id => !specedIds.has(id)).length);
    } else {
      setMissingSpecCount(0);
    }

    // Load previously saved copy
    const { data: savedCopy } = await supabase
      .from('product_pack_copy')
      .select('*')
      .eq('business_id', BUSINESS_ID)
      .eq('recipe_id', recipeId)
      .maybeSingle();
    if (savedCopy) {
      setGenerated({
        front: savedCopy.front_copy ?? '',
        back: savedCopy.back_copy ?? '',
        descriptor: savedCopy.descriptor ?? '',
        source: savedCopy.source ?? '',
      });
      setSelectedTone(savedCopy.tone ?? 'pleese');
      setCopyLength((savedCopy.copy_length as any) ?? 'medium');
    }

    setLoading(false);
  }

  async function generateCopy() {
    if (!recipe) return;
    if (generatingRef.current) return;
    generatingRef.current = true;
    setGenerating(true);
    setAiError(null);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const token = session?.access_token;

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/generate-pack-copy`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token ?? import.meta.env.VITE_SUPABASE_ANON_KEY}`,
            'apikey': import.meta.env.VITE_SUPABASE_ANON_KEY,
          },
          body: JSON.stringify({
            recipeId,
            tone: selectedTone,
            length: copyLength,
          }),
        }
      );

      if (response.status === 503) {
        const errData = await response.json();
        setAiError(errData.message || 'AI is not configured. Add OPENAI_API_KEY as an edge function secret.');
        setGenerating(false);
        return;
      }

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        setAiError(`Copy generation failed: ${errData.error || response.statusText}`);
        setGenerating(false);
        return;
      }

      const result: CopyResult = await response.json();
      setGenerated(result);

      // Persist to DB so it survives navigation/refresh
      const payload = {
        business_id: BUSINESS_ID,
        recipe_id: recipeId,
        tone: selectedTone,
        copy_length: copyLength,
        front_copy: result.front,
        back_copy: result.back,
        descriptor: result.descriptor,
        source: result.source,
        generation_status: 'draft',
        generated_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      const { data: existing } = await supabase
        .from('product_pack_copy')
        .select('id')
        .eq('business_id', BUSINESS_ID)
        .eq('recipe_id', recipeId)
        .maybeSingle();
      if (existing?.id) {
        await supabase.from('product_pack_copy').update(payload).eq('id', existing.id);
      } else {
        await supabase.from('product_pack_copy').insert(payload);
      }

      const verifiedLabel = missingSpecCount === 0
        ? 'AI-generated from your verified product data'
        : `AI-generated draft — ${missingSpecCount} of ${totalIngCount} ingredients missing supplier specs (unverified)`;
      toast.success('Copy generated', verifiedLabel);
    } catch (err) {
      setAiError(`Network error: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setGenerating(false);
      generatingRef.current = false;
    }
  }

  function copyText(text: string, label: string) {
    navigator.clipboard.writeText(text).then(() => toast.success('Copied', label)).catch(() => toast.error('Copy failed', 'Clipboard unavailable'));
  }

  if (loading) return <div className="p-8 text-slate-400">Loading…</div>;
  if (!recipe) return <div className="p-8 text-slate-400">Recipe not found</div>;

  const productStatus = ((recipe as any).product_status as ProductStatus) ?? 'draft';

  return (
    <div className="flex flex-col h-full overflow-hidden bg-slate-50">
      <ProductWorkflowHeader
        productName={recipe.name}
        productCategory={recipe.category}
        productStatus={productStatus}
        breadcrumbLabel="Pack Assistant"
        onBack={() => onOpenProductDev(recipeId)}
        steps={[
          { id: 'recipe', label: 'Recipe', icon: ClipboardCheck, onClick: () => onBack() },
          { id: 'specs', label: 'Specs', icon: FileTextIcon, onClick: () => onOpenProductDev(recipeId) },
          { id: 'dev', label: 'Dev', icon: ClipboardCheck, onClick: () => onOpenProductDev(recipeId) },
          { id: 'packaging', label: 'Packaging', icon: Tag, onClick: () => onOpenPackagingInfo(recipeId) },
          { id: 'pack-copy', label: 'Pack Copy', icon: Wand, onClick: () => {}, active: true },
        ]}
      />

      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="max-w-4xl mx-auto p-8">
          {/* AI error banner */}
          {aiError && (
            <div className="card p-4 mb-6 bg-amber-50 border-amber-200">
              <div className="flex gap-3">
                <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="text-sm text-amber-800">
                  <strong>AI copy generation is not available.</strong> {aiError}
                  <div className="mt-2 text-xs text-amber-700">
                    To enable AI-powered pack copy: add a secret named <code className="bg-amber-100 px-1 rounded font-mono">OPENAI_API_KEY</code> in your Supabase project under Edge Functions &gt; Secrets, with your OpenAI API key as the value. The edge function is already deployed — it just needs the key.
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Tone selection */}
          <div className="card p-5 mb-4">
            <div className="flex items-center gap-2 mb-4">
              <Sparkles size={16} className="text-rose-500" />
              <span className="font-semibold text-slate-800">Brand Tone</span>
            </div>
            <div className="space-y-2">
              {TONE_PRESETS.map(t => (
                <button
                  key={t.id}
                  onClick={() => setSelectedTone(t.id)}
                  className={`w-full text-left rounded-xl border p-3 transition-all ${
                    selectedTone === t.id ? 'border-rose-300 bg-rose-50' : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="text-sm font-semibold text-slate-800">{t.label}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{t.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Copy length */}
          <div className="card p-5 mb-4">
            <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Copy Length</div>
            <div className="flex gap-2">
              {(['short', 'medium', 'long'] as const).map(len => (
                <button
                  key={len}
                  onClick={() => setCopyLength(len)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium capitalize transition-colors ${
                    copyLength === len ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                  }`}
                >
                  {len}
                </button>
              ))}
            </div>
          </div>

          {/* Product context */}
          <div className="card p-5 mb-4">
            <div className="flex items-center justify-between mb-3">
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider">Product Context</div>
              {missingSpecCount > 0 ? (
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-amber-100 text-amber-700">
                  {missingSpecCount} of {totalIngCount} specs missing — unverified
                </span>
              ) : (
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-700">
                  All specs present — verified
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <ContextField label="Marketing name" value={recipe.marketing_name ?? '—'} />
              <ContextField label="Legal name" value={recipe.legal_name ?? recipe.name} />
              <ContextField label="Descriptor" value={recipe.product_descriptor ?? '—'} />
              <ContextField label="Category" value={recipe.category} />
              <ContextField label="Unit size" value={recipe.finished_unit_size ?? '—'} />
              <ContextField label="Format" value={recipe.product_format?.replace(/_/g, ' ') ?? '—'} />
            </div>
          </div>

          {/* Generate button */}
          <button className="btn-primary w-full mb-4" onClick={generateCopy} disabled={generating}>
            {generating ? (
              <><Loader size={15} className="animate-spin" /> Generating AI copy…</>
            ) : (
              <><Wand size={15} /> Generate AI Pack Copy</>
            )}
          </button>

          {/* Generated copy */}
          {generated && (
            <div className="space-y-4">
              <div className="card p-5">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Tag size={15} className="text-rose-400" />
                    <span className="font-semibold text-slate-800 text-sm">Front-of-pack copy</span>
                  </div>
                  <button onClick={() => copyText(generated.front, 'Front copy')} className="btn-icon"><Copy size={13} /></button>
                </div>
                <div className="bg-slate-50 rounded-xl p-4 text-sm text-slate-700 whitespace-pre-wrap">{generated.front}</div>
              </div>

              <div className="card p-5">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <FileText size={15} className="text-slate-400" />
                    <span className="font-semibold text-slate-800 text-sm">Back-of-pack copy</span>
                  </div>
                  <button onClick={() => copyText(generated.back, 'Back copy')} className="btn-icon"><Copy size={13} /></button>
                </div>
                <div className="bg-slate-50 rounded-xl p-4 text-sm text-slate-700">{generated.back}</div>
              </div>

              <div className="card p-5">
                <div className="flex items-center justify-between mb-3">
                  <span className="font-semibold text-slate-800 text-sm">Product descriptor</span>
                  <button onClick={() => copyText(generated.descriptor, 'Descriptor')} className="btn-icon"><Copy size={13} /></button>
                </div>
                <div className="bg-slate-50 rounded-xl p-4 text-sm text-slate-700">{generated.descriptor}</div>
              </div>

              <div className="card p-4 bg-blue-50 border-blue-200">
                <div className="flex gap-3">
                  <Info size={16} className="text-blue-600 shrink-0 mt-0.5" />
                  <div className="text-sm text-blue-800">
                    This copy is an AI-generated <strong>draft</strong>. It uses your product data but{' '}
                    {missingSpecCount > 0
                      ? `${missingSpecCount} of ${totalIngCount} ingredients are missing supplier specifications, so inputs are unverified.`
                      : 'all ingredients have specifications, but copy still requires review.'}
                    {' '}It does not invent legal names, claims, nutrition values, or allergen information.
                    All marketing copy must be approved separately from technical content before use on packaging.
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ContextField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">{label}</div>
      <div className="text-sm font-medium text-slate-800">{value}</div>
    </div>
  );
}
