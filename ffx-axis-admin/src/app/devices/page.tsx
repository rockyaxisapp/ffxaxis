'use client';

import { useCallback, useEffect, useState } from 'react';

import { apiRequest } from '@/lib/api';
import { AdminShell, Notice, PageHeader } from '@/lib/components';
import type { RamCategory } from '@/lib/types';

interface RamForm {
  ramCategory: string;
  ramGb: string;
  label: string;
  dpi: string;
  order: string;
  isActive: boolean;
}

const EMPTY_FORM: RamForm = {
  ramCategory: '',
  ramGb: '',
  label: '',
  dpi: '450',
  order: '0',
  isActive: true,
};

export default function DevicesPage() {
  const [categories, setCategories] = useState<RamCategory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<RamForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiRequest<{ ramCategories: RamCategory[] }>('/api/admin/ram-categories');
      setCategories(data.ramCategories);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load RAM categories');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const reset = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
  };

  const startEdit = (category: RamCategory) => {
    setEditing(category.ramCategory);
    setForm({
      ramCategory: category.ramCategory,
      ramGb: String(category.ramGb),
      label: category.label,
      dpi: String(category.dpi),
      order: String(category.order),
      isActive: category.isActive,
    });
    setNotice(null);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      if (editing) {
        await apiRequest(`/api/admin/ram-categories/${encodeURIComponent(editing)}`, {
          method: 'PATCH',
          body: {
            ramGb: Number(form.ramGb),
            label: form.label,
            dpi: Number(form.dpi),
            order: Number(form.order),
            isActive: form.isActive,
          },
        });
        setNotice(`Updated ${editing}`);
      } else {
        await apiRequest('/api/admin/ram-categories', {
          method: 'POST',
          body: {
            ramCategory: form.ramCategory,
            ramGb: Number(form.ramGb),
            label: form.label || `${form.ramGb} GB`,
            dpi: Number(form.dpi),
            order: Number(form.order),
            isActive: form.isActive,
          },
        });
        setNotice(`Created ${form.ramCategory}`);
      }
      reset();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (category: RamCategory) => {
    if (!window.confirm(`Delete RAM category ${category.ramCategory}?`)) return;
    setError(null);
    try {
      await apiRequest(`/api/admin/ram-categories/${encodeURIComponent(category.ramCategory)}`, {
        method: 'DELETE',
      });
      setNotice(`Deleted ${category.ramCategory}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  return (
    <AdminShell>
      <PageHeader
        title="Device &amp; DPI Management"
        subtitle="RAM categories and their recommended DPI values"
        action={<button className="btn-secondary" onClick={() => { reset(); setNotice(null); }}>+ New category</button>}
      />
      {error ? <Notice kind="error">{error}</Notice> : null}
      {notice ? <Notice kind="success">{notice}</Notice> : null}

      <div className="mt-4 grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs uppercase text-slate-400">
              <tr>
                <th className="pb-2">RAM</th>
                <th className="pb-2">Label</th>
                <th className="pb-2">DPI</th>
                <th className="pb-2">Order</th>
                <th className="pb-2">Status</th>
                <th className="pb-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {categories.map((category) => (
                <tr key={category.id}>
                  <td className="py-2 font-bold text-primaryBright">{category.ramCategory}</td>
                  <td className="py-2">{category.label}</td>
                  <td className="py-2 font-semibold">{category.dpi}</td>
                  <td className="py-2">{category.order}</td>
                  <td className="py-2">
                    <span className={`badge ${category.isActive ? 'bg-success/10 text-success' : 'bg-slate-600/30 text-slate-400'}`}>
                      {category.isActive ? 'Active' : 'Hidden'}
                    </span>
                  </td>
                  <td className="py-2">
                    <div className="flex gap-2">
                      <button className="btn-secondary btn-sm" onClick={() => startEdit(category)}>
                        Edit
                      </button>
                      <button className="btn-danger btn-sm" onClick={() => void remove(category)}>
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {categories.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-4 text-slate-400">
                    No RAM categories yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <form onSubmit={submit} className="card space-y-3">
          <h2 className="text-lg font-bold">{editing ? `Edit ${editing}` : 'Add RAM category'}</h2>
          {!editing ? (
            <div>
              <label className="label">RAM category (e.g. 6GB)</label>
              <input
                className="input"
                value={form.ramCategory}
                onChange={(e) => setForm({ ...form, ramCategory: e.target.value.toUpperCase() })}
                placeholder="6GB"
                required
              />
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">RAM (GB)</label>
              <input
                className="input"
                type="number"
                value={form.ramGb}
                onChange={(e) => setForm({ ...form, ramGb: e.target.value })}
                required
              />
            </div>
            <div>
              <label className="label">DPI</label>
              <input
                className="input"
                type="number"
                value={form.dpi}
                onChange={(e) => setForm({ ...form, dpi: e.target.value })}
                required
              />
            </div>
          </div>
          <div>
            <label className="label">Label</label>
            <input
              className="input"
              value={form.label}
              onChange={(e) => setForm({ ...form, label: e.target.value })}
              placeholder="6 GB"
            />
          </div>
          <div>
            <label className="label">Order</label>
            <input
              className="input"
              type="number"
              value={form.order}
              onChange={(e) => setForm({ ...form, order: e.target.value })}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
            />
            Active (visible in the app)
          </label>
          <div className="flex gap-2">
            <button className="btn-primary flex-1" disabled={saving}>
              {saving ? 'Saving…' : editing ? 'Save changes' : 'Create'}
            </button>
            {editing ? (
              <button type="button" className="btn-secondary" onClick={reset}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      </div>
    </AdminShell>
  );
}
