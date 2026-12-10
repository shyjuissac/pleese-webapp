import { useState, useCallback, useEffect } from 'react';
import { ToastProvider } from './components/Toast';
import Layout, { type Page } from './components/Layout';
import ErrorBoundary from './components/ErrorBoundary';
import ProductPicker from './components/ProductPicker';
import { AuthProvider, useAuth } from './lib/auth';
import AuthPage from './pages/AuthPage';
import AccessRequired from './pages/AccessRequired';
import Dashboard from './pages/Dashboard';
import Suppliers from './pages/Suppliers';
import Ingredients from './pages/Ingredients';
import Packaging from './pages/Packaging';
import Recipes from './pages/Recipes';
import RecipeBuilder from './pages/RecipeBuilder';
import LabourOverheads from './pages/LabourOverheads';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import DataMigration from './pages/DataMigration';
import Specifications from './pages/Specifications';
import RecipeImport from './pages/RecipeImport';
import ProductDev from './pages/ProductDev';
import PackagingInfo from './pages/PackagingInfo';
import GlobalSearch from './pages/GlobalSearch';
import PlatformHelp from './pages/PlatformHelp';
import PackAssistant from './pages/PackAssistant';
import { ClipboardCheck, Tag, Wand } from 'lucide-react';

interface RouteState {
  page: Page;
  recipeId: string | null;
}

const PRODUCT_PAGES: Page[] = ['recipe-builder', 'product-dev', 'packaging-info', 'pack-assistant'];

function parseHash(): RouteState {
  const hash = window.location.hash.slice(1); // remove #
  if (!hash) return { page: 'dashboard', recipeId: null };
  const [pageStr, idStr] = hash.split('/');
  const page = pageStr as Page;
  const validPages: Page[] = [
    'dashboard', 'suppliers', 'ingredients', 'packaging', 'recipes',
    'recipe-builder', 'labour', 'reports', 'settings', 'data-migration',
    'specifications', 'recipe-import', 'product-dev', 'packaging-info',
    'global-search', 'platform-help', 'pack-assistant',
  ];
  if (!validPages.includes(page)) return { page: 'dashboard', recipeId: null };
  return { page, recipeId: idStr || null };
}

function buildHash(page: Page, recipeId: string | null): string {
  if (recipeId && PRODUCT_PAGES.includes(page)) return `#${page}/${recipeId}`;
  return `#${page}`;
}

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

function AppContent() {
  const { user, loading, businessId, needsOwnerSetup, recoveryStatus, recoveryError } = useAuth();
  const initial = parseHash();
  const [currentPage, setCurrentPage] = useState<Page>(initial.page);
  const [recipeId, setRecipeId] = useState<string | null>(initial.recipeId);

  // Sync state → URL hash
  const updateHash = useCallback((page: Page, id: string | null) => {
    const newHash = buildHash(page, id);
    if (window.location.hash !== newHash) {
      window.location.hash = newHash;
    }
  }, []);

  // Listen for browser back/forward
  useEffect(() => {
    const handler = () => {
      const route = parseHash();
      setCurrentPage(route.page);
      setRecipeId(route.recipeId);
    };
    window.addEventListener('hashchange', handler);
    return () => window.removeEventListener('hashchange', handler);
  }, []);

  const navigate = useCallback((page: Page) => {
    setCurrentPage(page);
    setRecipeId(null);
    updateHash(page, null);
  }, [updateHash]);

  const openRecipeBuilder = useCallback((id?: string) => {
    const rid = id ?? null;
    setRecipeId(rid);
    setCurrentPage('recipe-builder');
    updateHash('recipe-builder', rid);
  }, [updateHash]);

  const openProductDev = useCallback((id: string) => {
    setRecipeId(id);
    setCurrentPage('product-dev');
    updateHash('product-dev', id);
  }, [updateHash]);

  const openPackagingInfo = useCallback((id: string) => {
    setRecipeId(id);
    setCurrentPage('packaging-info');
    updateHash('packaging-info', id);
  }, [updateHash]);

  const openPackAssistant = useCallback((id: string) => {
    setRecipeId(id);
    setCurrentPage('pack-assistant');
    updateHash('pack-assistant', id);
  }, [updateHash]);

  const handleRecipeSaved = useCallback((id: string) => {
    setRecipeId(id);
    updateHash('recipe-builder', id);
  }, [updateHash]);

  if (loading || recoveryStatus === 'processing') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-sm text-slate-400">Loading…</div>
      </div>
    );
  }

  if (recoveryStatus !== 'none') {
    return (
      <ToastProvider>
        <AuthPage recoveryStatus={recoveryStatus} recoveryError={recoveryError} />
      </ToastProvider>
    );
  }

  if (!user) {
    return (
      <ToastProvider>
        <AuthPage />
      </ToastProvider>
    );
  }

  // Authenticated but no workspace membership — deny access to business data.
  // This covers both "business has no owner yet" and "user is not a member".
  if (!businessId) {
    return (
      <ToastProvider>
        <AccessRequired needsOwnerSetup={needsOwnerSetup} />
      </ToastProvider>
    );
  }

  return (
    <ToastProvider>
      <Layout currentPage={currentPage} onNavigate={navigate}>
        <ErrorBoundary label="Dashboard could not load">
          {currentPage === 'dashboard' && <Dashboard onNavigate={navigate} />}
        </ErrorBoundary>
        {currentPage === 'suppliers' && <ErrorBoundary label="Suppliers could not load"><Suppliers /></ErrorBoundary>}
        {currentPage === 'ingredients' && <ErrorBoundary label="Ingredients could not load"><Ingredients /></ErrorBoundary>}
        {currentPage === 'packaging' && <ErrorBoundary label="Packaging could not load"><Packaging /></ErrorBoundary>}
        {currentPage === 'recipes' && (
          <ErrorBoundary label="Products could not load">
            <Recipes
              onNewRecipe={() => openRecipeBuilder()}
              onEditRecipe={(id) => openRecipeBuilder(id)}
              onOpenProductDev={(id) => openProductDev(id)}
              onNavigate={navigate}
            />
          </ErrorBoundary>
        )}
        {currentPage === 'recipe-builder' && (
          <ErrorBoundary label="Recipe builder could not load">
            <RecipeBuilder
              recipeId={recipeId}
              onBack={() => navigate('recipes')}
              onSaved={handleRecipeSaved}
            />
          </ErrorBoundary>
        )}
        {currentPage === 'labour' && <ErrorBoundary label="Labour & Overheads could not load"><LabourOverheads /></ErrorBoundary>}
        {currentPage === 'reports' && <ErrorBoundary label="Reports could not load"><Reports /></ErrorBoundary>}
        {currentPage === 'settings' && <ErrorBoundary label="Settings could not load"><Settings /></ErrorBoundary>}
        {currentPage === 'data-migration' && <ErrorBoundary label="Data Migration could not load"><DataMigration /></ErrorBoundary>}
        {currentPage === 'specifications' && <ErrorBoundary label="Specifications could not load"><Specifications onNavigate={navigate} /></ErrorBoundary>}
        {currentPage === 'recipe-import' && <ErrorBoundary label="Recipe Import could not load"><RecipeImport onNavigate={navigate} /></ErrorBoundary>}

        {/* Product Development — shows picker when no product selected */}
        {currentPage === 'product-dev' && (
          <ErrorBoundary label="Product Development could not load">
            {recipeId ? (
              <ProductDev
                recipeId={recipeId}
                onBack={() => navigate('recipes')}
                onOpenRecipeBuilder={(id) => openRecipeBuilder(id)}
                onOpenPackagingInfo={(id) => openPackagingInfo(id)}
                onOpenPackAssistant={(id) => openPackAssistant(id)}
                onNavigate={navigate}
              />
            ) : (
              <ProductPicker
                title="Product Development"
                subtitle="Select a product to manage specifications, declarations, allergens, nutrition and approvals"
                onSelect={(id) => openProductDev(id)}
                onCreate={() => openRecipeBuilder()}
                icon={ClipboardCheck}
              />
            )}
          </ErrorBoundary>
        )}

        {/* Packaging & Labels — shows picker when no product selected */}
        {currentPage === 'packaging-info' && (
          <ErrorBoundary label="Packaging & Labels could not load">
            {recipeId ? (
              <PackagingInfo
                recipeId={recipeId}
                onBack={() => navigate('recipes')}
                onOpenProductDev={(id) => openProductDev(id)}
                onOpenPackAssistant={(id) => openPackAssistant(id)}
              />
            ) : (
              <ProductPicker
                title="Packaging & Labels"
                subtitle="Select a product to edit packaging information, labelling checklist and market profiles"
                onSelect={(id) => openPackagingInfo(id)}
                onCreate={() => openRecipeBuilder()}
                icon={Tag}
              />
            )}
          </ErrorBoundary>
        )}

        {/* Pack Assistant — shows picker when no product selected */}
        {currentPage === 'pack-assistant' && (
          <ErrorBoundary label="Pack Assistant could not load">
            {recipeId ? (
              <PackAssistant
                recipeId={recipeId}
                onBack={() => navigate('recipes')}
                onOpenProductDev={(id) => openProductDev(id)}
                onOpenPackagingInfo={(id) => openPackagingInfo(id)}
              />
            ) : (
              <ProductPicker
                title="Pack Assistant"
                subtitle="Select a product to draft pack copy and layout suggestions from verified product data"
                onSelect={(id) => openPackAssistant(id)}
                onCreate={() => openRecipeBuilder()}
                icon={Wand}
              />
            )}
          </ErrorBoundary>
        )}

        {currentPage === 'global-search' && <ErrorBoundary label="Global Search could not load"><GlobalSearch onNavigate={navigate} onEditRecipe={(id) => openRecipeBuilder(id)} /></ErrorBoundary>}
        {currentPage === 'platform-help' && <ErrorBoundary label="Platform Help could not load"><PlatformHelp onNavigate={navigate} /></ErrorBoundary>}
      </Layout>
    </ToastProvider>
  );
}

export default App;
