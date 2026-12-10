import { useState, useMemo } from 'react';
import {
  HelpCircle, Search, ChevronRight, ChevronDown, ChevronUp,
  Upload, FileText, AlertTriangle, FlaskConical, Tag, Download,
  ChefHat, ClipboardCheck
} from 'lucide-react';
import type { Page } from '../components/Layout';

interface Props {
  onNavigate: (page: Page) => void;
}

interface HelpArticle {
  id: string;
  title: string;
  category: string;
  icon: typeof HelpCircle;
  content: string;
  relatedPage?: Page;
  prompts?: string[];
}

const ARTICLES: HelpArticle[] = [
  {
    id: 'upload-recipe',
    title: 'How do I upload a recipe?',
    category: 'Getting Started',
    icon: Upload,
    content: 'Go to Import Recipe in the sidebar. You can either upload a CSV/text file or paste recipe text directly. The system accepts comma-separated (ingredient name, quantity, unit), tab-separated, or "name 500g" formats. After parsing, you\'ll see a review screen where you can match each ingredient to your existing supplier database, mark items as new, or correct quantities before saving.',
    relatedPage: 'recipe-import',
    prompts: ['How do I upload this recipe?', 'What file formats can I import?'],
  },
  {
    id: 'missing-specs',
    title: 'Which ingredients need nutrition data?',
    category: 'Specifications',
    icon: FlaskConical,
    content: 'Every ingredient used in a recipe that will have a nutrition declaration needs per-100g nutrition data in its specification. Go to Specifications, select an ingredient, and fill in the Nutrition tab. Missing values stay unknown — they never become zero. The nutrition calculation engine will flag which ingredients are missing data and show a completeness percentage.',
    relatedPage: 'specifications',
    prompts: ['Which ingredients need nutrition data?', 'Why is nutrition incomplete?'],
  },
  {
    id: 'yield-explained',
    title: 'How does yield affect nutrition?',
    category: 'Calculations',
    icon: FlaskConical,
    content: 'When you bake or cook a product, moisture is lost and the finished weight is less than the raw weight. The nutrition calculation engine uses the yield factor (finished batch weight / raw batch weight) to convert per-100g-raw values to per-100g-finished values. Enter both raw batch weight and finished batch weight in the Production Data section of the Recipe Builder. Without this, nutrition is calculated on a raw basis only.',
    relatedPage: 'recipe-builder',
    prompts: ['How does yield affect nutrition?', 'What is moisture loss?'],
  },
  {
    id: 'waste-vs-nutrition',
    title: 'Why doesn\'t commercial waste affect nutrition?',
    category: 'Calculations',
    icon: AlertTriangle,
    content: 'Commercial wastage (broken items, test batches) is a business cost — it means you produce more to get the same sellable quantity. It does NOT change the nutritional composition of the finished product. Physical waste (trimmings, peel) and moisture loss DO affect nutrition because they change the product composition. The system keeps these separate: commercial wastage affects cost only, while physical waste and moisture loss affect nutrition.',
    prompts: ['Why doesn\'t 20% waste inflate nutrition?', 'What is physical waste?'],
  },
  {
    id: 'allergen-review',
    title: 'How do I review allergens?',
    category: 'Allergens',
    icon: AlertTriangle,
    content: 'Open Product Development for a recipe, then go to the Allergens tab. You\'ll see all 14 regulated allergens with their status across all recipe ingredients. Statuses are: Present (deliberately contains), Precautionary (supplier says may contain), Cross-contact (manufacturing risk), Unknown (needs investigation), or Reviewed Absent (confirmed not present). Unknown statuses must be resolved before the product can be approved. Precautionary wording is generated only from evidence — never as a blanket "may contain".',
    relatedPage: 'product-dev',
    prompts: ['How do I review allergens?', 'What are the 14 allergens?'],
  },
  {
    id: 'vegan-milk-free',
    title: 'Why doesn\'t vegan mean milk-free?',
    category: 'Allergens',
    icon: AlertTriangle,
    content: 'A vegan claim means no animal-derived ingredients were deliberately used. However, cross-contact with milk (or other allergens) can still occur in shared production environments. The system keeps dietary claims and allergen assessments completely separate. A product can be vegan AND have a "may contain milk" precautionary statement. The system blocks contradictory claims (e.g., vegan with milk as a present allergen) but allows vegan + precautionary milk.',
    prompts: ['Why doesn\'t vegan mean milk-free?', 'Can a vegan product contain milk?'],
  },
  {
    id: 'declaration-incomplete',
    title: 'Why is this label incomplete?',
    category: 'Packaging',
    icon: Tag,
    content: 'The packaging checklist tracks 17 required items for a GB prepacked-food label. Items marked "Automated" pull from your declaration, allergen assessment, and nutrition calculation. Items requiring manual entry include storage conditions, preparation instructions, FBO details, date marking, and barcode. Check the completion bar at the top of the Packaging & Labels page — each incomplete item has a "Resolve" link.',
    relatedPage: 'packaging-info',
    prompts: ['Why is this label incomplete?', 'What goes on a food label?'],
  },
  {
    id: 'export-declaration',
    title: 'How do I export the ingredient list with bold allergens?',
    category: 'Exports',
    icon: Download,
    content: 'In Product Development, go to the Declaration tab and click Generate. Then use the Copy Text button for plain text, or go to the Approvals tab and use the export buttons for HTML (preserves bold allergens), CSV nutrition table, allergen matrix, or full technical specification. The HTML export preserves allergen emphasis. Plain text includes a warning that bold formatting is lost.',
    relatedPage: 'product-dev',
    prompts: ['How do I export the ingredient list with bold allergens?', 'Can I export to PDF?'],
  },
  {
    id: 'approval-workflow',
    title: 'How does the approval process work?',
    category: 'Approvals',
    icon: ClipboardCheck,
    content: 'Products move through: Draft → Missing Info → Ready for Review → Approved → Superseded. In the Approvals tab of Product Development, a reviewer enters their name and grants 5 granular approvals: ingredient specs, recipe, nutrition, allergen assessment, and packaging copy. Only when all are approved can the product be exported as an approved pack. Approved exports are immutable snapshots — they remain reproducible even after later recipe changes.',
    relatedPage: 'product-dev',
    prompts: ['How does the approval process work?', 'Who can approve packaging?'],
  },
  {
    id: 'quid',
    title: 'What is QUID and when is it needed?',
    category: 'Calculations',
    icon: FileText,
    content: 'QUID (Quantitative Ingredient Declaration) requires showing the percentage of certain ingredients when: (1) the ingredient is in the product name, (2) it\'s emphasised on the label, or (3) it\'s the primary characterising ingredient. The declaration generator automatically calculates QUID where recipe and yield data are available, and shows the rule used. Missing data means QUID cannot be calculated — it won\'t be invented.',
    relatedPage: 'product-dev',
    prompts: ['What is QUID?', 'When do I need QUID?'],
  },
  {
    id: 'subrecipes',
    title: 'How do I use subrecipes?',
    category: 'Recipes',
    icon: ChefHat,
    content: 'In the Recipe Builder, switch the left panel to "Subrecipes" mode. You can add other recipes as nested components (e.g., cookie dough, biscuit base, caramel). The system prevents a recipe from containing itself. Subrecipes appear in a separate section and their quantities are tracked independently. This is useful for compound products made from multiple prepared components.',
    relatedPage: 'recipe-builder',
    prompts: ['How do I use subrecipes?', 'Can I nest recipes?'],
  },
  {
    id: 'missing-stays-unknown',
    title: 'Why do missing values show "unknown" instead of zero?',
    category: 'Calculations',
    icon: AlertTriangle,
    content: 'This is a core safety principle. In nutrition, allergens, and compound ingredient data, a missing value means "we don\'t know" — not "it\'s zero" or "it\'s absent". Showing zero for missing nutrition would be dangerous (a product could appear to have no fat when the data simply wasn\'t provided). The system always flags missing data with warnings and prevents approved exports until all mandatory fields are filled.',
    prompts: ['Why do missing values show unknown?', 'Why not use zero for missing data?'],
  },
];

const CATEGORIES = ['Getting Started', 'Specifications', 'Calculations', 'Allergens', 'Recipes', 'Packaging', 'Exports', 'Approvals'];

export default function PlatformHelp({ onNavigate }: Props) {
  const [query, setQuery] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (!query.trim() && !selectedCategory) return ARTICLES;
    return ARTICLES.filter(a => {
      const matchSearch = !query.trim() ||
        a.title.toLowerCase().includes(query.toLowerCase()) ||
        a.content.toLowerCase().includes(query.toLowerCase()) ||
        a.prompts?.some(p => p.toLowerCase().includes(query.toLowerCase()));
      const matchCat = !selectedCategory || a.category === selectedCategory;
      return matchSearch && matchCat;
    });
  }, [query, selectedCategory]);

  const suggestedPrompts = [
    'How do I upload this recipe?',
    'Why is this label incomplete?',
    'Which ingredients need nutrition data?',
    'What changed since the approved version?',
    'How do I export the ingredient list with bold allergens?',
  ];

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="page-header mb-6">
        <div>
          <h1 className="page-title">Platform Help</h1>
          <p className="page-subtitle">Learn how to use the platform — grounded in real documentation, not AI guesses</p>
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-4">
        <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          autoFocus
          className="input pl-11 text-base"
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="Search help articles…"
        />
      </div>

      {/* Category chips */}
      <div className="flex flex-wrap gap-2 mb-6">
        <button
          onClick={() => setSelectedCategory(null)}
          className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${!selectedCategory ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
        >
          All topics
        </button>
        {CATEGORIES.map(c => (
          <button
            key={c}
            onClick={() => setSelectedCategory(c)}
            className={`text-xs px-3 py-1.5 rounded-lg font-medium transition-colors ${selectedCategory === c ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
          >
            {c}
          </button>
        ))}
      </div>

      {/* Suggested prompts */}
      {query.length === 0 && !selectedCategory && (
        <div className="mb-6">
          <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Try asking</div>
          <div className="flex flex-wrap gap-2">
            {suggestedPrompts.map(p => (
              <button
                key={p}
                onClick={() => setQuery(p)}
                className="px-3 py-2 rounded-lg bg-slate-50 text-sm text-slate-600 hover:bg-slate-100 transition-colors border border-slate-200"
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Results */}
      <div className="space-y-3">
        {filtered.length === 0 ? (
          <div className="py-12 text-center">
            <HelpCircle size={28} className="mx-auto mb-3 text-slate-300" />
            <p className="text-sm text-slate-400">No articles match "{query}"</p>
          </div>
        ) : (
          filtered.map(article => {
            const Icon = article.icon;
            const expanded = expandedId === article.id;
            return (
              <div key={article.id} className="card overflow-hidden">
                <button
                  onClick={() => setExpandedId(expanded ? null : article.id)}
                  className="w-full p-4 flex items-center gap-3 text-left hover:bg-slate-50/60 transition-colors"
                >
                  <div className="w-9 h-9 rounded-xl bg-slate-50 flex items-center justify-center shrink-0">
                    <Icon size={16} className="text-slate-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-semibold text-slate-900">{article.title}</div>
                    <div className="text-xs text-slate-400">{article.category}</div>
                  </div>
                  {expanded ? <ChevronUp size={16} className="text-slate-300 shrink-0" /> : <ChevronDown size={16} className="text-slate-300 shrink-0" />}
                </button>
                {expanded && (
                  <div className="px-4 pb-4 pt-1 border-t border-slate-100">
                    <p className="text-sm text-slate-600 leading-relaxed mt-3">{article.content}</p>
                    {article.relatedPage && (
                      <button
                        onClick={() => onNavigate(article.relatedPage!)}
                        className="mt-3 inline-flex items-center gap-1.5 text-sm font-medium text-rose-600 hover:text-rose-700"
                      >
                        Go to {article.relatedPage.replace(/-/g, ' ')}
                        <ChevronRight size={14} />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer note */}
      <div className="mt-8 card p-4 bg-blue-50 border-blue-200">
        <div className="flex gap-3">
          <HelpCircle size={16} className="text-blue-600 shrink-0 mt-0.5" />
          <div className="text-sm text-blue-800">
            Platform Help provides guidance grounded in real platform documentation. It cannot modify records, approve packaging, or invent functionality. For technical approval, use the Approvals tab in Product Development.
          </div>
        </div>
      </div>
    </div>
  );
}
