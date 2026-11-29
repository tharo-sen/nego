import { createLocalStore } from "./local";
import { createSupabaseStore } from "./supabase";
import type { ShopStore } from "./types";

let singleton: ShopStore | null = null;

export function getStore(): ShopStore {
  if (singleton) return singleton;
  const url = process.env.SUPABASE_URL?.trim() ?? "";
  const anonKey = process.env.SUPABASE_ANON_KEY?.trim() ?? "";
  if (url || anonKey) {
    if (!url || !anonKey) {
      throw new Error("Set both SUPABASE_URL and SUPABASE_ANON_KEY, or leave both empty for this server's shared store.");
    }
    singleton = createSupabaseStore({ url, anonKey });
  } else {
    singleton = createLocalStore();
  }
  return singleton;
}

export type { ShopStore };
