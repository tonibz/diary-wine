import { supabase } from "@/integrations/supabase/client";
import { findBestMatch } from "@/lib/wine-match";
import { withTimeout } from "@/lib/with-timeout";

export type LastTasting = { rating: number | null; tasted_on: string; vintage: number | null };

/** From here on saving joins the two wines without asking, so it is safe to say it out loud. */
const SURE = 0.85;

/** The last time this person had the wine they are holding, whatever the year on the label. */
export async function lastTasting(name: string, producer: string | null, uid: string): Promise<LastTasting | null> {
  // By name alone, "Reserva" is everybody's wine.
  if (!name.trim() || !producer?.trim()) return null;
  const match = await findBestMatch(name, producer);
  if (!match || match.score < SURE) return null;
  const search = async () =>
    await supabase
      .from("entries")
      .select("rating, tasted_on, wine_vintages!inner(vintage, wine_id)")
      .eq("user_id", uid)
      .eq("status", "tasted")
      .eq("wine_vintages.wine_id", match.id)
      .order("tasted_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1);
  const { data, error } = await withTimeout(search(), 10_000);
  if (error) throw error;
  const row = (data as unknown as Array<Omit<LastTasting, "vintage"> & { wine_vintages: { vintage: number | null } | null }> | null)?.[0];
  return row ? { rating: row.rating, tasted_on: row.tasted_on, vintage: row.wine_vintages?.vintage ?? null } : null;
}
