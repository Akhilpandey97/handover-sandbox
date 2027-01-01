import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { tenantScope } from "@/lib/tenant-scope";

export type ProfileEntry = { id: string; name: string; avatar_url?: string | null };
const EMPTY_PROFILES: ProfileEntry[] = [];

/** Cached id -> name/avatar profile lookup for the current workspace (shared across all components). */
export const useProfilesLookup = () => {
  const { currentUser } = useAuth();
  const tenantId = tenantScope(currentUser?.tenantId);
  const { data, isLoading } = useQuery({
    queryKey: ["profiles", "lookup", tenantId],
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("id, name, avatar_url")
        .eq("tenant_id", tenantId);
      if (error) throw error;
      return (data || []) as unknown as ProfileEntry[];
    },
  });
  return { profiles: data ?? EMPTY_PROFILES, isLoading };
};

const EMPTY_TITLES: Record<string, string> = {};

export interface TemplateTitleEntry {
  id: string;
  title: string;
  checklist_set_id: string;
  setName: string;
}

/** Cached checklist template title -> id map for the current workspace. */
export const useChecklistTemplateTitles = () => {
  const { currentUser } = useAuth();
  const tenantId = tenantScope(currentUser?.tenantId);
  const { data, isLoading } = useQuery({
    queryKey: ["checklist_templates", "titles_with_sets", tenantId],
    staleTime: 10 * 60_000,
    gcTime: 30 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const [tplRes, setsRes] = await Promise.all([
        supabase
          .from("checklist_templates")
          .select("id, title, checklist_set_id")
          .eq("tenant_id", tenantId)
          .not("checklist_set_id", "is", null),
        supabase
          .from("checklist_sets")
          .select("id, name")
          .eq("tenant_id", tenantId),
      ]);
      if (tplRes.error) throw tplRes.error;
      const setNames: Record<string, string> = {};
      (setsRes.data || []).forEach((s: any) => { setNames[s.id] = s.name; });
      const map: Record<string, string> = {};
      const entries: TemplateTitleEntry[] = [];
      (tplRes.data || []).forEach((t: any) => {
        map[t.title] = t.id;
        entries.push({
          id: t.id,
          title: t.title,
          checklist_set_id: t.checklist_set_id,
          setName: setNames[t.checklist_set_id] || "Unknown",
        });
      });
      return { map, entries, setNames };
    },
  });
  return {
    titlesToId: data?.map ?? EMPTY_TITLES,
    entries: data?.entries ?? [],
    setNames: data?.setNames ?? {},
    isLoading,
  };
};
