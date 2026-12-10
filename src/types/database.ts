export type PackUnit = 'g' | 'kg' | 'ml' | 'L' | 'each';
export type StatusType = 'active' | 'draft' | 'archived';
export type VatStatus = 'zero' | 'standard' | 'exempt';
export type VerificationStatus = 'unverified' | 'in_review' | 'verified';
export type AllergenStatus = 'present' | 'precautionary' | 'unknown' | 'reviewed_absent';
export type AllergenAiStatus = 'proposed_present' | 'proposed_precautionary' | 'explicitly_absent' | 'unknown';
export type NutritionBasis = 'as_sold' | 'as_prepared';
export type NutritionSource = 'recipe_calculated' | 'laboratory' | 'supplier_declared';
export type ProductFormat = 'as_sold' | 'as_prepared' | 'bake_at_home';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export const ALLERGENS = [
  'cereals_gluten', 'crustaceans', 'eggs', 'fish', 'peanuts',
  'soya', 'milk', 'nuts', 'celery', 'mustard', 'sesame',
  'sulphites', 'lupin', 'molluscs',
] as const;
export type Allergen = typeof ALLERGENS[number];

export const ALLERGEN_LABELS: Record<string, string> = {
  cereals_gluten: 'Cereals containing gluten',
  crustaceans: 'Crustaceans',
  eggs: 'Eggs',
  fish: 'Fish',
  peanuts: 'Peanuts',
  soya: 'Soya',
  milk: 'Milk',
  nuts: 'Tree nuts',
  celery: 'Celery',
  mustard: 'Mustard',
  sesame: 'Sesame',
  sulphites: 'Sulphur dioxide / sulphites',
  lupin: 'Lupin',
  molluscs: 'Molluscs',
};

export const DIETARY_CLAIMS = [
  'vegan', 'vegetarian', 'gluten_free', 'dairy_free',
  'nut_free', 'halal', 'kosher', 'organic',
] as const;
export type DietaryClaim = typeof DIETARY_CLAIMS[number];

export const DIETARY_LABELS: Record<string, string> = {
  vegan: 'Vegan',
  vegetarian: 'Vegetarian',
  gluten_free: 'Gluten-free',
  dairy_free: 'Dairy-free',
  nut_free: 'Nut-free',
  halal: 'Halal',
  kosher: 'Kosher',
  organic: 'Organic',
};

export interface Business {
  id: string;
  name: string;
  slug: string;
  currency: string;
  created_at: string;
  updated_at: string;
}

export interface Supplier {
  id: string;
  business_id: string;
  name: string;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  website: string | null;
  min_order_value: number | null;
  delivery_cost: number | null;
  lead_time_days: number | null;
  notes: string | null;
  status: StatusType;
  created_at: string;
  updated_at: string;
}

export interface Ingredient {
  id: string;
  business_id: string;
  supplier_id: string | null;
  name: string;
  category: string;
  supplier_product_code: string | null;
  pack_size: number;
  pack_unit: PackUnit;
  pack_price: number;
  vat_status: VatStatus;
  wastage_percentage: number;
  price_per_base_unit: number;
  base_unit: string;
  label_name: string | null;
  supplier_product_name: string | null;
  sku: string | null;
  spec_version: string | null;
  density: number | null;
  unit_weight: number | null;
  last_updated: string;
  notes: string | null;
  status: StatusType;
  created_at: string;
  updated_at: string;
  supplier?: Supplier;
}

export interface IngredientSpec {
  id: string;
  ingredient_id: string;
  spec_version: string;
  supplier_product_name: string | null;
  sku: string | null;
  label_name: string | null;
  supplier_declaration: string | null;
  effective_date: string | null;
  verification_status: VerificationStatus;
  reviewer: string | null;
  review_date: string | null;
  review_notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface IngredientAllergen {
  id: string;
  spec_id: string;
  allergen: string;
  status: AllergenStatus;
  ai_status: AllergenAiStatus | null;
  specific_source: string | null;
  notes: string | null;
  ppm_limit: number | null;
  source_page: string | null;
  source_wording: string | null;
  is_cross_contact: boolean;
  created_at: string;
}

export interface IngredientNutrition {
  id: string;
  spec_id: string;
  basis: NutritionBasis;
  energy_kj: number | null;
  energy_kcal: number | null;
  fat: number | null;
  saturates: number | null;
  carbohydrate: number | null;
  sugars: number | null;
  fibre: number | null;
  protein: number | null;
  salt: number | null;
  sodium: number | null;
  density: number | null;
  source: NutritionSource | null;
  lab_reference: string | null;
  source_evidence: Record<string, { page: string; wording: string; context: string }> | null;
  created_at: string;
  updated_at: string;
}

export interface IngredientCompoundItem {
  id: string;
  spec_id: string;
  sub_ingredient_name: string;
  percentage: number | null;
  additive_class: string | null;
  additive_e_number: string | null;
  display_order: number;
  is_allergen: boolean;
  allergen_type: string | null;
  created_at: string;
}

export interface IngredientDietary {
  id: string;
  spec_id: string;
  claim: string;
  evidence_required: string | null;
  evidence_supplied: string | null;
  reviewer: string | null;
  approval_status: ApprovalStatus;
  created_at: string;
  updated_at: string;
}

export type ExtractionStatus =
  | 'not_started' | 'processing' | 'extracted' | 'partial'
  | 'unreadable' | 'reviewed' | 'failed';

export type SourceType = 'supplier_spec' | 'packaging_photo' | 'manual_entry';

export interface ExtractionResult {
  source_type: 'supplier_spec' | 'packaging_photo' | null;
  brand: string | null;
  supplier_name: string | null;
  product_name: string | null;
  supplier_product_code: string | null;
  barcode: string | null;
  net_quantity: string | null;
  declaration: string | null;
  declaration_source_wording: string | null;
  compound_ingredients: Array<{
    name: string;
    percentage: number | null;
    additive_class: string | null;
    e_number: string | null;
  }>;
  allergens: Array<{
    allergen: string;
    status: 'proposed_present' | 'proposed_precautionary' | 'explicitly_absent' | 'unknown';
    specific_source: string | null;
    source_wording: string | null;
    source_page: string | null;
    ppm_limit: number | null;
    is_cross_contact: boolean;
    notes: string | null;
  }>;
  precautionary_statements: string | null;
  nutrition: {
    basis: 'as_sold' | 'as_prepared' | null;
    basis_label: string | null;
    energy_kj: number | null;
    energy_kcal: number | null;
    fat: number | null;
    saturates: number | null;
    carbohydrate: number | null;
    sugars: number | null;
    fibre: number | null;
    protein: number | null;
    salt: number | null;
    sodium: number | null;
    per_portion_size: number | null;
    portion_unit: string | null;
    source_evidence: Record<string, { page: string; wording: string; context: string }> | null;
  } | null;
  storage_instructions: string | null;
  preparation_instructions: string | null;
  dietary_claims: Array<{ claim: string; exact_wording: string | null }>;
  source_references: Array<{ field: string; page: string; note: string }>;
  uncertain_fields: string[];
  missing_fields: string[];
  extraction_notes: string | null;
}

export interface IngredientSpecDocument {
  id: string;
  spec_id: string;
  business_id: string | null;
  supplier_id: string | null;
  file_name: string;
  storage_path: string;
  document_type: string;
  file_size: number | null;
  mime_type: string | null;
  version_number: number;
  replaces_document_id: string | null;
  upload_status: string;
  extraction_notes: string | null;
  uploaded_by: string | null;
  source_page_references: string | null;
  extraction_status: ExtractionStatus;
  extraction_result: ExtractionResult | null;
  extraction_error: string | null;
  extracted_at: string | null;
  reviewed_at: string | null;
  source_type: SourceType;
  capture_session_id: string | null;
  page_count: number | null;
  processed_page_count: number | null;
  reviewer: string | null;
  review_decision: Record<string, boolean> | null;
  previous_values: Record<string, unknown> | null;
  invalidated: boolean;
  invalidated_reason: string | null;
  invalidated_at: string | null;
  uploaded_at: string;
  created_at: string;
}

export interface CaptureSession {
  id: string;
  business_id: string;
  ingredient_id: string | null;
  spec_id: string | null;
  supplier_id: string | null;
  session_label: string | null;
  photo_count: number;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface ExtractionAudit {
  id: string;
  document_id: string;
  extraction_version: number;
  status: string;
  extracted_fields: string[];
  missing_fields: string[];
  reviewer: string | null;
  review_notes: string | null;
  previous_values: Record<string, unknown> | null;
  applied_values: Record<string, unknown> | null;
  created_at: string;
}

export interface IngredientPriceHistory {
  id: string;
  ingredient_id: string;
  old_pack_price: number | null;
  new_pack_price: number;
  old_price_per_base_unit: number | null;
  new_price_per_base_unit: number;
  changed_at: string;
  notes: string | null;
  ingredient?: Ingredient;
}

export interface Packaging {
  id: string;
  business_id: string;
  supplier_id: string | null;
  name: string;
  category: string;
  pack_quantity: number;
  pack_price: number;
  cost_per_item: number;
  vat_status: VatStatus;
  notes: string | null;
  status: StatusType;
  created_at: string;
  updated_at: string;
  supplier?: Supplier;
}

export interface Recipe {
  id: string;
  business_id: string;
  name: string;
  category: string;
  batch_yield: number;
  finished_unit_size: string | null;
  labour_time_minutes: number;
  labour_rate: number;
  overhead_percentage: number;
  wastage_percentage: number;
  target_margin: number;
  selling_price: number | null;
  wholesale_price: number | null;
  raw_batch_weight: number | null;
  finished_batch_weight: number | null;
  moisture_loss_pct: number | null;
  physical_waste_pct: number | null;
  finished_unit_weight: number | null;
  portion_count: number | null;
  product_format: ProductFormat | null;
  legal_name: string | null;
  marketing_name: string | null;
  product_descriptor: string | null;
  notes: string | null;
  status: StatusType;
  created_at: string;
  updated_at: string;
}

export interface RecipeSubrecipe {
  id: string;
  recipe_id: string;
  subrecipe_id: string;
  quantity: number;
  unit: PackUnit;
  created_at: string;
  subrecipe?: Recipe;
}

export interface RecipeIngredient {
  id: string;
  recipe_id: string;
  ingredient_id: string;
  quantity: number;
  unit: PackUnit;
  wastage_percentage: number;
  notes: string | null;
  created_at: string;
  ingredient?: Ingredient;
}

export interface RecipePackaging {
  id: string;
  recipe_id: string;
  packaging_id: string;
  quantity: number;
  notes: string | null;
  created_at: string;
  packaging?: Packaging;
}

export interface RecipeVersion {
  id: string;
  recipe_id: string;
  version_number: number;
  snapshot: Record<string, unknown>;
  created_at: string;
}

export interface Setting {
  id: string;
  business_id: string;
  key: string;
  value: string;
  created_at: string;
  updated_at: string;
}

export interface RecipeWithCosts extends Recipe {
  recipe_ingredients: (RecipeIngredient & { ingredient: Ingredient })[];
  recipe_packaging: (RecipePackaging & { packaging: Packaging })[];
  recipe_subrecipes?: (RecipeSubrecipe & { subrecipe: Recipe })[];
}

export type ProductStatus = 'draft' | 'missing_info' | 'ready_for_review' | 'approved' | 'superseded';

export interface IngredientWithSpec extends Ingredient {
  specs?: IngredientSpec[];
}

// ── Phase 2-3 types ──

export interface ProductDeclaration {
  id: string;
  business_id: string;
  recipe_id: string;
  declaration_text: string | null;
  declaration_html: string | null;
  quid_data: Array<{ name: string; percentage: number | null; rule: string }>;
  generation_status: 'pending' | 'generated' | 'approved';
  warnings: string[];
  generated_at: string | null;
  approved_at: string | null;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductAllergenAssessment {
  id: string;
  business_id: string;
  recipe_id: string;
  allergen: string;
  status: AllergenStatus | 'cross_contact';
  specific_source: string | null;
  evidence: string | null;
  cross_contact_source: string | null;
  cross_contact_controls: string | null;
  precautionary_wording: string | null;
  reviewer: string | null;
  review_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProductNutrition {
  id: string;
  business_id: string;
  recipe_id: string;
  basis: NutritionBasis;
  energy_kj: number | null;
  energy_kcal: number | null;
  fat: number | null;
  saturates: number | null;
  carbohydrate: number | null;
  sugars: number | null;
  fibre: number | null;
  protein: number | null;
  salt: number | null;
  sodium: number | null;
  source: NutritionSource;
  lab_reference: string | null;
  per_portion_value: number | null;
  per_portion_size: number | null;
  per_pack_value: number | null;
  yield_factor: number | null;
  calculation_notes: string | null;
  completeness_pct: number | null;
  calculated_at: string;
  approved_at: string | null;
  approved_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PackagingInfo {
  id: string;
  business_id: string;
  recipe_id: string;
  legal_name: string | null;
  marketing_name: string | null;
  descriptor: string | null;
  net_quantity: string | null;
  pack_count: number | null;
  portion_info: string | null;
  storage_conditions: string | null;
  after_opening: string | null;
  preparation_instructions: string | null;
  date_marking_type: string | null;
  date_marking_wording: string | null;
  batch_coding: string | null;
  fbo_name: string | null;
  fbo_address: string | null;
  origin: string | null;
  conditional_warnings: string[];
  barcode: string | null;
  recycling_info: string | null;
  marketing_copy: string | null;
  market_profile: 'gb' | 'ni_eu' | 'ppds';
  checklist_data: Record<string, { done: boolean; source?: string; automated: boolean }>;
  completion_pct: number;
  created_at: string;
  updated_at: string;
}

export interface ProductApproval {
  id: string;
  business_id: string;
  recipe_id: string;
  approval_type: 'spec' | 'recipe' | 'nutrition' | 'allergen' | 'packaging_copy';
  status: ApprovalStatus;
  approver: string | null;
  approved_at: string | null;
  notes: string | null;
  snapshot: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface ProductExport {
  id: string;
  business_id: string;
  recipe_id: string;
  export_type: 'pdf' | 'word' | 'html' | 'csv' | 'allergen_matrix' | 'technical_spec' | 'designer_pack';
  snapshot: Record<string, unknown>;
  status: 'draft' | 'approved';
  exported_by: string | null;
  exported_at: string;
  created_at: string;
}
