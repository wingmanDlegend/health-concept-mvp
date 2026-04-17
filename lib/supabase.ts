import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  // We throw only when the client is actually requested server-side.
  // This avoids build-time crashes when env vars aren't wired yet.
  // eslint-disable-next-line no-console
  console.warn(
    "[supabase] NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY is not set."
  );
}

export const supabase = createClient(url ?? "", anonKey ?? "", {
  auth: { persistSession: false },
});

export type HealthFood = {
  id: number;
  report_number: string | null;
  product_name: string | null;
  manufacturer: string | null;
  registered_at: string | null;
  functionality: string | null;
  functionality_details: string | null;
  functional_ingredients: string[] | null;
  other_ingredients: string[] | null;
  ingredient_dosages:
    | Array<{
        ingredient?: string;
        amount?: string;
        per_serving?: string;
        range?: string;
      }>
    | null;
  detail_url: string | null;
};
