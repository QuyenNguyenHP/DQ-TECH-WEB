import type { BlogPost } from "../data/blogPosts";
import type { Product } from "../data/products";
import type { Presentation } from "../data/presentations";

const API_BASE = (import.meta.env.VITE_CONTENT_API_BASE || "/api/content").replace(/\/$/, "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (response.status === 401 && window.location.pathname.startsWith("/admin")) {
    // Admin session expired or missing: send the user back to the login page.
    window.location.assign("/admin/login");
    throw new Error("Phiên đăng nhập đã hết hạn");
  }

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(detail || `Request failed: ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export interface ContentBootstrap {
  products: Product[];
  blogs: BlogPost[];
}

export function fetchContentBootstrap() {
  return request<ContentBootstrap>("/bootstrap");
}

export function fetchProducts() {
  return request<Product[]>("/products");
}

export function fetchAdminProducts() {
  return request<Product[]>("/products?includeDrafts=true");
}

export function fetchBlogs() {
  return request<BlogPost[]>("/blogs");
}

export function fetchAdminBlogs() {
  return request<BlogPost[]>("/blogs?includeDrafts=true");
}

export interface UploadedAsset {
  name: string;
  url: string;
  createdAt: number;
}

export function fetchUploadedAssets(target: "products" | "blogs") {
  return request<UploadedAsset[]>(`/assets?target=${encodeURIComponent(target)}`);
}

export function deleteUploadedAsset(target: "products" | "blogs", url: string) {
  return request<{ ok: true }>(
    `/assets?target=${encodeURIComponent(target)}&url=${encodeURIComponent(url)}`,
    {
      method: "DELETE",
    }
  );
}

export function createProduct(product: Product) {
  return request<Product>("/products", {
    method: "POST",
    body: JSON.stringify(product),
  });
}

export function updateProduct(product: Product) {
  return request<Product>(`/products/${encodeURIComponent(product.id)}`, {
    method: "PUT",
    body: JSON.stringify(product),
  });
}

export function deleteProduct(id: string) {
  return request<{ ok: true }>(`/products/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function createBlog(blog: BlogPost) {
  return request<BlogPost>("/blogs", {
    method: "POST",
    body: JSON.stringify(blog),
  });
}

export function updateBlog(blog: BlogPost) {
  return request<BlogPost>(`/blogs/${encodeURIComponent(blog.id)}`, {
    method: "PUT",
    body: JSON.stringify(blog),
  });
}

export function deleteBlog(id: string) {
  return request<{ ok: true }>(`/blogs/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function uploadAsset(file: File, target: "products" | "blogs") {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  return request<{ url: string }>("/upload", {
    method: "POST",
    body: JSON.stringify({
      target,
      filename: file.name,
      dataUrl,
    }),
  });
}

// ---- Presentations (uploaded decks) ----

export function fetchPresentations() {
  return request<Presentation[]>("/presentations");
}

export function fetchAdminPresentations() {
  return request<Presentation[]>("/presentations?includeDrafts=true");
}

export function createPresentation(p: Presentation) {
  return request<Presentation>("/presentations", { method: "POST", body: JSON.stringify(p) });
}

export function updatePresentation(p: Presentation) {
  return request<Presentation>(`/presentations/${encodeURIComponent(p.slug)}`, {
    method: "PUT",
    body: JSON.stringify(p),
  });
}

export function deletePresentation(slug: string) {
  return request<{ ok: true }>(`/presentations/${encodeURIComponent(slug)}`, { method: "DELETE" });
}

export interface DeckFile {
  /** Path inside the deck, e.g. "index.html" or "assets/hero.webp". */
  path: string;
  file: File;
}

/**
 * Uploads a deck's files one by one into a staging folder, then swaps them in
 * place of the live deck. If anything fails, the live deck is left untouched.
 */
export async function uploadDeckFiles(
  slug: string,
  files: DeckFile[],
  onProgress?: (done: number, total: number) => void
) {
  const base = `${API_BASE}/presentations/${encodeURIComponent(slug)}`;
  await request(`/presentations/${encodeURIComponent(slug)}/files`, { method: "DELETE" });

  let done = 0;
  const queue = [...files];
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const response = await fetch(`${base}/files?path=${encodeURIComponent(item.path)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream" },
        body: item.file,
      });
      if (!response.ok) {
        throw new Error(`${item.path}: ${(await response.text()) || response.status}`);
      }
      onProgress?.(++done, files.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, files.length) }, worker));

  return request<{ ok: true; url: string }>(`/presentations/${encodeURIComponent(slug)}/commit`, {
    method: "POST",
  });
}
