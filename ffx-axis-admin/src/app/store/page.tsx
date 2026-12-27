'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest, uploadImage, uploadMedia } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { StoreProduct } from '@/lib/types';

const CATEGORIES = [
  'Free sensitivity',
  'Premium sensitivity',
  'Regedit files',
  'Free Fire tools',
  'Custom HUD',
  'Guides',
];

interface ProductForm {
  title: string;
  description: string;
  category: string;
  tier: 'free' | 'premium';
  price: string;
  currency: string;
  coverImageUrl: string;
  previewVideoUrl: string;
  downloadUrl: string;
  purchaseUrl: string;
  compatibility: string;
  version: string;
  creator: string;
  instructions: string;
  tags: string;
  isPublished: boolean;
}

const EMPTY_FORM: ProductForm = {
  title: '',
  description: '',
  category: 'Free sensitivity',
  tier: 'free',
  price: '0',
  currency: 'INR',
  coverImageUrl: '',
  previewVideoUrl: '',
  downloadUrl: '',
  purchaseUrl: '',
  compatibility: '',
  version: '1.0.0',
  creator: 'FFx Axis',
  instructions: '',
  tags: '',
  isPublished: true,
};

export default function StorePage() {
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState<ProductForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ products: StoreProduct[] }>('/api/admin/products');
      setProducts(data.products);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load products');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
  };

  const startEdit = (product: StoreProduct) => {
    setEditingId(product.id);
    setForm({
      title: product.title,
      description: product.description,
      category: product.category,
      tier: product.tier,
      price: String(product.price),
      currency: product.currency,
      coverImageUrl: product.coverImageUrl,
      previewVideoUrl: product.previewVideoUrl,
      downloadUrl: product.downloadUrl,
      purchaseUrl: product.purchaseUrl,
      compatibility: product.compatibility,
      version: product.version,
      creator: product.creator,
      instructions: product.instructions,
      tags: product.tags.join(', '),
      isPublished: product.isPublished,
    });
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const payload = () => ({
    title: form.title,
    description: form.description,
    category: form.category,
    tier: form.tier,
    price: Number(form.price) || 0,
    currency: form.currency,
    coverImageUrl: form.coverImageUrl,
    previewVideoUrl: form.previewVideoUrl,
    downloadUrl: form.downloadUrl,
    purchaseUrl: form.purchaseUrl,
    compatibility: form.compatibility,
    version: form.version,
    creator: form.creator,
    instructions: form.instructions,
    tags: form.tags
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    isPublished: form.isPublished,
  });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (editingId) {
        await apiRequest(`/api/admin/products/${editingId}`, { method: 'PATCH', body: payload() });
        setNotice('Product updated');
      } else {
        await apiRequest('/api/admin/products', { method: 'POST', body: payload() });
        setNotice('Product created');
      }
      resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const uploadCover = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const result = await uploadImage(file);
      setForm((f) => ({ ...f, coverImageUrl: result.url }));
      setNotice('Cover image uploaded to Cloudinary');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const uploadVideoPreview = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const result = await uploadMedia(file);
      setForm((f) => ({ ...f, previewVideoUrl: result.url }));
      setNotice('Preview video uploaded to Cloudinary');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const togglePublish = async (product: StoreProduct) => {
    setError(null);
    try {
      await apiRequest(`/api/admin/products/${product.id}/${product.isPublished ? 'unpublish' : 'publish'}`, {
        method: 'POST',
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed');
    }
  };

  const remove = async (product: StoreProduct) => {
    if (!window.confirm(`Delete "${product.title}"?`)) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/products/${product.id}`, { method: 'DELETE' });
      setNotice('Product deleted');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Store Management"
        subtitle="Free &amp; premium products, prices, media and links"
        action={<button className="btn-secondary" onClick={resetForm}>+ New product</button>}
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-5 lg:grid-cols-[420px_1fr]">
        <form onSubmit={save} className="card space-y-3">
          <h2 className="text-lg font-bold">{editingId ? 'Edit product' : 'Add product'}</h2>
          <div>
            <label className="label">Title</label>
            <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
          </div>
          <div>
            <label className="label">Description</label>
            <textarea
              className="input min-h-20"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Category</label>
              <select
                className="input"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Tier</label>
              <select
                className="input"
                value={form.tier}
                onChange={(e) => setForm({ ...form, tier: e.target.value as 'free' | 'premium' })}
              >
                <option value="free">Free</option>
                <option value="premium">Premium</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="label">Price</label>
              <input
                className="input"
                type="number"
                min={0}
                value={form.price}
                disabled={form.tier === 'free'}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Currency</label>
              <input className="input" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} />
            </div>
          </div>

          <div>
            <label className="label">Cover image URL</label>
            <input className="input" value={form.coverImageUrl} onChange={(e) => setForm({ ...form, coverImageUrl: e.target.value })} placeholder="https://res.cloudinary.com/…" />
            <div className="mt-2 flex items-center gap-2">
              <input type="file" accept="image/*" className="text-xs text-slate-400" onChange={(e) => void uploadCover(e.target.files?.[0] ?? null)} />
              {uploading ? <span className="text-xs text-slate-400">Uploading…</span> : null}
            </div>
            {form.coverImageUrl ? (
              <img src={form.coverImageUrl} alt="Cover preview" className="mt-2 aspect-video w-full rounded-lg object-cover" />
            ) : null}
          </div>
          <div>
            <label className="label">Preview video URL</label>
            <input className="input" value={form.previewVideoUrl} onChange={(e) => setForm({ ...form, previewVideoUrl: e.target.value })} placeholder="https://res.cloudinary.com/…" />
            <div className="mt-2 flex items-center gap-2">
              <input type="file" accept="video/*" className="text-xs text-slate-400" onChange={(e) => void uploadVideoPreview(e.target.files?.[0] ?? null)} />
              {uploading ? <span className="text-xs text-slate-400">Uploading…</span> : null}
            </div>
            {form.previewVideoUrl ? (
              <video src={form.previewVideoUrl} controls className="mt-2 max-h-40 w-full rounded-lg" />
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Download URL</label>
              <input className="input" value={form.downloadUrl} onChange={(e) => setForm({ ...form, downloadUrl: e.target.value })} />
            </div>
            <div>
              <label className="label">Purchase URL</label>
              <input className="input" value={form.purchaseUrl} onChange={(e) => setForm({ ...form, purchaseUrl: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Compatibility</label>
              <input className="input" value={form.compatibility} onChange={(e) => setForm({ ...form, compatibility: e.target.value })} placeholder="Free Fire · Android 10+" />
            </div>
            <div>
              <label className="label">Version</label>
              <input className="input" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Creator</label>
            <input className="input" value={form.creator} onChange={(e) => setForm({ ...form, creator: e.target.value })} />
          </div>
          <div>
            <label className="label">Instructions</label>
            <textarea className="input min-h-20" value={form.instructions} onChange={(e) => setForm({ ...form, instructions: e.target.value })} />
          </div>
          <div>
            <label className="label">Tags (comma separated)</label>
            <input className="input" value={form.tags} onChange={(e) => setForm({ ...form, tags: e.target.value })} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.isPublished} onChange={(e) => setForm({ ...form, isPublished: e.target.checked })} />
            Published (visible in the app)
          </label>
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={saving || uploading}>
              {saving ? 'Saving…' : editingId ? 'Save changes' : 'Create product'}
            </button>
            {editingId ? (
              <button type="button" className="btn-secondary" onClick={resetForm}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>

        <div className="space-y-3">
          {products.map((product) => (
            <div key={product.id} className="card flex gap-4">
              {product.coverImageUrl ? (
                <img src={product.coverImageUrl} alt="" className="aspect-video w-36 rounded-lg object-cover" />
              ) : (
                <div className="flex aspect-video w-36 shrink-0 items-center justify-center rounded-lg bg-raised text-2xl">
                  {product.tier === 'premium' ? '💎' : '🎮'}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <div className="truncate font-bold">{product.title}</div>
                  <span className={`badge ${product.tier === 'premium' ? 'bg-accent/10 text-accent' : 'bg-success/10 text-success'}`}>
                    {product.tier === 'premium' ? `Rs. ${product.price}` : 'FREE'}
                  </span>
                  <span className={`badge ${product.isPublished ? 'bg-success/10 text-success' : 'bg-slate-600/30 text-slate-400'}`}>
                    {product.isPublished ? 'Published' : 'Hidden'}
                  </span>
                </div>
                <div className="text-xs text-slate-400">
                  {product.category} · v{product.version} · {product.creator}
                </div>
                <div className="mt-1 line-clamp-2 text-xs text-slate-500">{product.description}</div>
                <div className="mt-2 flex gap-2">
                  <button className="btn-secondary btn-sm" onClick={() => startEdit(product)}>
                    Edit
                  </button>
                  <button className="btn-secondary btn-sm" onClick={() => void togglePublish(product)}>
                    {product.isPublished ? 'Unpublish' : 'Publish'}
                  </button>
                  <button className="btn-danger btn-sm" onClick={() => void remove(product)}>
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
          {products.length === 0 ? <div className="text-slate-400">No products yet.</div> : null}
        </div>
      </div>
    </AdminShell>
  );
}
