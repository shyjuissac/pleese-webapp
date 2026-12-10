/**
 * Edge function authorization helper.
 * Validates the caller's user session, checks workspace membership,
 * and verifies that a requested resource belongs to that workspace.
 */
import { createClient } from "npm:@supabase/supabase-js@2.57.4";

export interface AuthResult {
  authorized: boolean;
  userId: string | null;
  businessId: string | null;
  role: string | null;
  error: { status: number; body: Record<string, string> } | null;
  serviceClient: ReturnType<typeof createClient> | null;
}

/**
 * Extract and validate the user's JWT from the Authorization header,
 * then check workspace membership server-side.
 *
 * Returns a service-role Supabase client for downstream data operations.
 * The caller must still verify resource ownership against the businessId
 * before retrieving any data.
 */
export async function authorizeRequest(
  req: Request,
  corsHeaders: Record<string, string>
): Promise<AuthResult> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const serviceClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Extract JWT from Authorization header
  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return {
      authorized: false,
      userId: null,
      businessId: null,
      role: null,
      serviceClient: null,
      error: {
        status: 401,
        body: { error: "UNAUTHORIZED", message: "Missing or invalid Authorization header. A valid Bearer token is required." },
      },
    };
  }

  const token = authHeader.replace("Bearer ", "");

  // Validate the JWT and get the user
  const { data: userData, error: userError } = await serviceClient.auth.getUser(token);

  if (userError || !userData?.user) {
    return {
      authorized: false,
      userId: null,
      businessId: null,
      role: null,
      serviceClient: null,
      error: {
        status: 401,
        body: { error: "INVALID_SESSION", message: "Could not validate user session. The token may be expired or invalid." },
      },
    };
  }

  const userId = userData.user.id;

  // Check workspace membership server-side using the service role client
  // (service_role bypasses RLS, so we can query workspace_members directly)
  const { data: membership, error: memberError } = await serviceClient
    .from("workspace_members")
    .select("business_id, role")
    .eq("user_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (memberError || !membership) {
    return {
      authorized: false,
      userId,
      businessId: null,
      role: null,
      serviceClient: null,
      error: {
        status: 403,
        body: { error: "NOT_A_MEMBER", message: "User is not a member of any workspace." },
      },
    };
  }

  return {
    authorized: true,
    userId,
    businessId: membership.business_id,
    role: membership.role,
    serviceClient,
    error: null,
  };
}

/**
 * Verify that a document belongs to the caller's workspace.
 * Must be called after authorizeRequest.
 */
export async function verifyDocumentOwnership(
  serviceClient: ReturnType<typeof createClient>,
  documentId: string,
  businessId: string
): Promise<{ owned: boolean; doc: Record<string, unknown> | null }> {
  const { data, error } = await serviceClient
    .from("ingredient_spec_documents")
    .select("id, business_id, spec_id, storage_path, file_name, mime_type, document_type, source_type")
    .eq("id", documentId)
    .maybeSingle();

  if (error || !data) return { owned: false, doc: null };
  if (data.business_id !== businessId) return { owned: false, doc: null };
  return { owned: true, doc: data };
}

/**
 * Verify that a recipe belongs to the caller's workspace.
 */
export async function verifyRecipeOwnership(
  serviceClient: ReturnType<typeof createClient>,
  recipeId: string,
  businessId: string
): Promise<{ owned: boolean; recipe: Record<string, unknown> | null }> {
  const { data, error } = await serviceClient
    .from("recipes")
    .select("id, business_id, name, marketing_name, legal_name, category, finished_unit_size, product_descriptor")
    .eq("id", recipeId)
    .maybeSingle();

  if (error || !data) return { owned: false, recipe: null };
  if (data.business_id !== businessId) return { owned: false, recipe: null };
  return { owned: true, recipe: data };
}

/**
 * Build a JSON error response with CORS headers.
 */
export function errorResponse(
  status: number,
  body: Record<string, string>,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
