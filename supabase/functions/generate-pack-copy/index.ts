import {
  authorizeRequest,
  verifyRecipeOwnership,
  errorResponse,
} from "../_shared/auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface CopyRequest {
  recipeId: string;
  tone: string;
  length: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const aiApiKey = Deno.env.get("OPENAI_API_KEY");

    if (!aiApiKey) {
      return new Response(
        JSON.stringify({
          error: "AI_NOT_CONFIGURED",
          message: "No AI API key found. Add OPENAI_API_KEY as an edge function secret to enable AI-powered copy generation.",
          secretName: "OPENAI_API_KEY",
        }),
        {
          status: 503,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        }
      );
    }

    // ── AUTHORIZATION: validate user session and workspace membership ──
    const auth = await authorizeRequest(req, corsHeaders);
    if (!auth.authorized || !auth.serviceClient) {
      return errorResponse(auth.error!.status, auth.error!.body, corsHeaders);
    }

    const supabase = auth.serviceClient;
    const businessId = auth.businessId!;

    const { recipeId, tone, length } = await req.json() as CopyRequest;

    if (!recipeId) {
      return new Response(
        JSON.stringify({ error: "recipeId is required" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── RESOURCE OWNERSHIP: verify recipe belongs to caller's workspace ──
    const { owned, recipe } = await verifyRecipeOwnership(supabase, recipeId, businessId);
    if (!owned || !recipe) {
      return new Response(
        JSON.stringify({ error: "Recipe not found or not accessible" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Load packaging info
    const { data: pkgInfo } = await supabase
      .from("packaging_info")
      .select("*")
      .eq("recipe_id", recipeId)
      .maybeSingle();

    // Load recipe ingredients for context
    const { data: ingredients } = await supabase
      .from("recipe_ingredients")
      .select("quantity, unit, ingredient:ingredients(name, label_name)")
      .eq("recipe_id", recipeId);

    const ingredientList = (ingredients ?? [])
      .map((ri: any) => ri.ingredient?.label_name || ri.ingredient?.name || "Unknown")
      .join(", ");

    // Load product declaration if exists
    const { data: declaration } = await supabase
      .from("product_declarations")
      .select("declaration_text")
      .eq("recipe_id", recipeId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // Load product nutrition if exists
    const { data: nutrition } = await supabase
      .from("product_nutrition")
      .select("*")
      .eq("recipe_id", recipeId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // Load allergen assessments
    const { data: allergens } = await supabase
      .from("product_allergen_assessments")
      .select("allergen, status, specific_source")
      .eq("recipe_id", recipeId);

    const presentAllergens = (allergens ?? [])
      .filter((a: any) => a.status === "present")
      .map((a: any) => a.allergen.replace(/_/g, " "))
      .join(", ");

    const toneDescriptions: Record<string, string> = {
      pleese: "Playful and indulgent — confident, fun, without inventing claims. Warm and approachable.",
      premium: "Premium and refined — sophisticated, understated, quality-focused. Elegant.",
      natural: "Natural and honest — straightforward, ingredient-led, transparent. No hype.",
    };

    const lengthGuide: Record<string, string> = {
      short: "Keep it to 1-2 sentences maximum for front-of-pack.",
      medium: "Write 2-4 sentences suitable for front-of-pack.",
      long: "Write a short paragraph (3-6 sentences) for front-of-pack.",
    };

    const productName = recipe.marketing_name || recipe.legal_name || recipe.name;
    const descriptor = recipe.product_descriptor || "";
    const category = recipe.category || "";
    const unitSize = recipe.finished_unit_size || "";

    const systemPrompt = `You are a professional food packaging copywriter for a UK dessert company. You write accurate, compliant marketing copy that NEVER invents claims, nutrition values, or allergen information. You only use data provided to you. If information is missing, you do not mention it. All copy must comply with UK food labelling regulations.`;

    const userPrompt = `Generate pack copy for the following product.

Product name: ${productName}
Category: ${category}
Descriptor: ${descriptor}
Unit size: ${unitSize}
Ingredients: ${ingredientList || "Not available"}
Present allergens: ${presentAllergens || "None confirmed"}
Declaration: ${declaration?.declaration_text || "Not generated yet"}

Nutrition per 100g (if available):
${nutrition ? `Energy: ${nutrition.energy_kcal || "?"} kcal / ${nutrition.energy_kj || "?"} kJ, Fat: ${nutrition.fat || "?"}g, Sugar: ${nutrition.sugars || "?"}g, Salt: ${nutrition.salt || "?"}g` : "Not available"}

Packaging info:
${pkgInfo ? `Legal name: ${pkgInfo.legal_name || ""}, Net quantity: ${pkgInfo.net_quantity || ""}, Storage: ${pkgInfo.storage_conditions || ""}` : "Not available"}

Tone: ${toneDescriptions[tone] || toneDescriptions.pleese}
Length: ${lengthGuide[length] || lengthGuide.medium}

Generate THREE things:
1. Front-of-pack copy (the main marketing text)
2. Back-of-pack copy (supporting text, may reference "see back of pack" for ingredients/allergens)
3. A short product descriptor (5-10 words)

IMPORTANT RULES:
- Do NOT invent nutrition values or allergen claims not listed above
- Do NOT make health claims
- Use only the product data provided
- Keep it compliant with UK food labelling regulations
- If nutrition or allergen data is missing, do not mention it

Return as JSON: { "front": "...", "back": "...", "descriptor": "..." }`;

    const aiResponse = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${aiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.7,
        max_tokens: 500,
      }),
    });

    if (!aiResponse.ok) {
      const errText = await aiResponse.text();
      return new Response(
        JSON.stringify({ error: "AI request failed", details: errText }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const aiData = await aiResponse.json();
    const content = aiData.choices?.[0]?.message?.content || "";

    let parsed: { front: string; back: string; descriptor: string };
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : { front: content, back: "", descriptor: "" };
    } catch {
      parsed = { front: content, back: "", descriptor: descriptor };
    }

    return new Response(
      JSON.stringify({
        front: parsed.front || "",
        back: parsed.back || `Ingredients: see back of pack. ${pkgInfo?.legal_name || recipe.legal_name || productName}.`,
        descriptor: parsed.descriptor || descriptor || `${category} — ${unitSize}`.trim(),
        source: "ai",
      }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
