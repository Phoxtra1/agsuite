// src/data/products.ts
import { supabase } from "@/integrations/supabase/client";
import { getSealToken } from "@/lib/sealAuth";
import type { ProductData } from "@/types/product";


export const DEFAULT_ADMIN_PRODUCTS: ProductData[] = [
  // Keep the existing database IDs stable; only the product names and current admin URLs are canonicalised here.
  { id: "agis", name: "DataLens", shortName: "DataLens", description: "Cybersecurity auditing, monitoring and security intelligence for authorised digital systems.", status: "live", url: "https://dl.amineva.com", adminUrl: "https://dl.amineva.com", order: 1, isPublic: true, isExternal: true },
  { id: "agstock", name: "Inventra", shortName: "Inventra", description: "Inventory, commerce, sales and operational management infrastructure.", status: "live", url: "https://stock.amineva.com", adminUrl: "https://stock.amineva.com", order: 2, isPublic: true },
  { id: "aminevaops", name: "Sikasɛm", shortName: "Sikasɛm", description: "Financial operations, monitoring, workflow intelligence and operational oversight.", status: "live", url: "https://ops.amineva.com", adminUrl: "https://ops.amineva.com", order: 3, isPublic: true },
  { id: "agroclimate", name: "AgroClimate", shortName: "AgroClimate", description: "Agricultural climate intelligence and decision support.", status: "live", url: "https://agro.amineva.com", adminUrl: "https://agro.amineva.com", order: 5, isPublic: true },
  { id: "adesua", name: "Adesua", shortName: "Adesua", description: "Career development and professional pathways platform.", status: "live", url: "https://as.amineva.com", adminUrl: "https://as.amineva.com", order: 6, isPublic: true },
  { id: "admin-info", name: "Info Solution", shortName: "INFO", description: "System Manager", status: "live", adminUrl: "https://info.amineva.com/admin", order: 7, isPublic: true },
];

const LOCAL_ADMIN_KEY = "amineva_admin_products_v8";
const deletedKey = "amineva_admin_products_deleted_v2";
const pendingKey = "amineva_admin_products_pending_v2";

function readIds(key: string): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeIds(key: string, ids: string[]) {
  try { localStorage.setItem(key, JSON.stringify(ids)); } catch {}
}

function canonicalizeProductNames(products: ProductData[]): ProductData[] {
  return products.map((product) => {
    switch (product.id.toLowerCase()) {
      case "agis":
      case "datalens":
        return {
          ...product,
          name: "DataLens",
          shortName: "DataLens",
          description: "Cybersecurity auditing, monitoring and security intelligence for authorised digital systems.",
          url: "https://dl.amineva.com",
          adminUrl: "https://dl.amineva.com",
          isExternal: true,
        };
      case "agstock":
      case "inventra":
        return {
          ...product,
          name: "Inventra",
          shortName: "Inventra",
          description: "Inventory, commerce, sales and operational management infrastructure.",
          url: "https://stock.amineva.com",
          adminUrl: "https://stock.amineva.com",
        };
      case "aminevaops":
      case "sikasem":
        return {
          ...product,
          name: "Sikasɛm",
          shortName: "Sikasɛm",
          description: "Financial operations, monitoring, workflow intelligence and operational oversight.",
          url: "https://ops.amineva.com",
          adminUrl: "https://ops.amineva.com",
        };
      default:
        return product;
    }
  });
}

function readLocal(): ProductData[] {
  try {
    const raw = localStorage.getItem(LOCAL_ADMIN_KEY);
    const parsed = raw ? JSON.parse(raw) : DEFAULT_ADMIN_PRODUCTS;
    return canonicalizeProductNames(Array.isArray(parsed) ? parsed : DEFAULT_ADMIN_PRODUCTS);
  } catch {
    return DEFAULT_ADMIN_PRODUCTS;
  }
}

function writeLocal(products: ProductData[]) {
  try { localStorage.setItem(LOCAL_ADMIN_KEY, JSON.stringify(products)); } catch {}
}

function notifyProductsUpdated() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("adminProductsUpdated"));
  window.dispatchEvent(new Event("storage"));
}

function docToProduct(doc: any): ProductData {
  return {
    id: doc.id || doc.$id,
    name: doc.name || "Unnamed Product",
    shortName: doc.short_name || doc.shortName || undefined,
    description: doc.description || undefined,
    status: (doc.status || "live") as ProductData["status"],
    url: doc.url || undefined,
    adminUrl: doc.admin_url || doc.adminUrl || undefined,
    order: doc.sort_order ?? doc.order ?? 0,
    isPublic: doc.is_public ?? doc.isPublic ?? true,
    isExternal: doc.is_external ?? doc.isExternal ?? false,
  };
}

function productToDocPayload(product: ProductData) {
  return {
    id: product.id,
    name: product.name,
    short_name: product.shortName || "",
    description: product.description || "",
    status: product.status || "coming_soon",
    url: product.url || "",
    admin_url: product.adminUrl || "",
    sort_order: product.order ?? 0,
    is_public: product.isPublic ?? true,
    is_external: product.isExternal ?? false,
    product_type: "admin",
  };
}

async function callAdmin(body: Record<string, unknown>): Promise<boolean> {
  const token = getSealToken();
  if (!token) throw new Error("Sign in as an administrator to save changes.");
  const { data, error } = await supabase.functions.invoke("seal-auth", { body: { ...body, token } });
  if (error || !data?.ok) {
    let message = "Could not save to the server.";
    try { const ctx = await (error as any)?.context?.json?.(); if (ctx?.error) message = ctx.error; } catch { /* keep default */ }
    throw new Error(data?.error || message);
  }
  return true;
}

/** Server is the source of truth; the local copy is only a fast first paint. */
export async function fetchAdminProducts(): Promise<ProductData[]> {
  const { data, error } = await supabase.from("products").select("*").eq("product_type", "admin").order("sort_order");
  if (error || !data) return readLocal();
  const result = data.map((doc) => {
    const product = docToProduct(doc);
    // Keep the Data Lens card pointed at its current external application.
    return product.id === "datalens"
      ? { ...product, name: "DataLens", shortName: "DataLens", description: "Cybersecurity auditing, monitoring and security intelligence for authorised digital systems.", url: "https://dl.amineva.com", adminUrl: "https://dl.amineva.com", isExternal: true }
      : product;
  });
  writeLocal(result);
  return result;
}

/** Saves through the Supabase SEAL edge function; throws when the server rejects it. */
export async function upsertProduct(product: ProductData): Promise<boolean> {
  const p = productToDocPayload(product);
  await callAdmin({ action: "product_upsert", product: { ...p, short_name: p.short_name || null, description: p.description || null, url: p.url || null, admin_url: p.admin_url || null, category: null } });
  const list = readLocal().filter((item) => item.id !== product.id);
  writeLocal([...list, product].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)));
  notifyProductsUpdated();
  return true;
}

export async function deleteProduct(id: string): Promise<boolean> {
  await callAdmin({ action: "product_delete", id });
  writeLocal(readLocal().filter((product) => product.id !== id));
  notifyProductsUpdated();
  return true;
}

export function loadAdminProducts(): ProductData[] {
  return readLocal();
}
