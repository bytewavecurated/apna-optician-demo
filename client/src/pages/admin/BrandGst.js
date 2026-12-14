import React, { useCallback, useEffect, useState } from 'react';
import { FiPlus, FiTrash2, FiRefreshCw } from 'react-icons/fi';
import toast from 'react-hot-toast';
import { admin as adminApi, brandGst as gstApi } from '../../services/api';
import { toastError } from '../../services/errors.js';

/*
 * GST by brand.
 *
 * Three cascading dropdowns - group, then type, then brand - because that is how
 * the catalogue is browsed, and one rate per rule. The resolution order lives on
 * the server; this page only writes the rules it resolves.
 */
const BrandGst = () => {
  const [topCategories, setTopCategories] = useState([]);
  const [subcategories, setSubcategories] = useState([]);
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({ topCategory: '', subCategory: '', brand: '', gstPercent: '18' });
  const [filter, setFilter] = useState({ topCategory: '', brand: '' });

  const loadRules = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (filter.topCategory) params.topCategory = filter.topCategory;
      if (filter.brand) params.brand = filter.brand;
      const res = await adminApi.getBrandGst({ ...params, limit: 100 });
      setRules(res.data?.rules || []);
    } catch (error) {
      toastError(error, 'Could not load the GST rules.');
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    gstApi
      .taxonomy()
      .then((r) => setTopCategories(r.data?.topCategories || []))
      .catch(() => setTopCategories([]));
  }, []);

  useEffect(() => {
    loadRules();
  }, [loadRules]);

  /* The second dropdown is fetched when the first changes - the taxonomy lives on
     the server so both sides agree on what exists. */
  useEffect(() => {
    if (!form.topCategory) {
      setSubcategories([]);
      return;
    }
    gstApi
      .subcategories(form.topCategory)
      .then((r) => setSubcategories(r.data?.subcategories || []))
      .catch(() => setSubcategories([]));
  }, [form.topCategory]);

  const save = async () => {
    const gstPercent = Number(form.gstPercent);
    if (!Number.isFinite(gstPercent) || gstPercent < 0 || gstPercent > 28) {
      toast.error('GST must be between 0 and 28 percent.');
      return;
    }
    if (!form.topCategory && !form.brand.trim()) {
      toast.error('Pick a category, or name a brand.');
      return;
    }
    setSaving(true);
    try {
      await adminApi.saveBrandGst({
        topCategory: form.topCategory,
        subCategory: form.subCategory,
        brand: form.brand.trim(),
        gstPercent,
      });
      toast.success('Rule saved');
      setForm((f) => ({ ...f, brand: '' }));
      loadRules();
    } catch (error) {
      toastError(error, 'Could not save the rule.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="container page-wrapper">
      <div
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}
      >
        <div>
          <span className="eyebrow">Tax</span>
          <h1 style={{ fontSize: 22, fontWeight: 800, margin: '4px 0 2px' }}>GST by brand</h1>
          <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', margin: 0 }}>
            Set the rate once against a brand or a category. Sellers no longer type it, and every listing resolves here.
          </p>
        </div>
        <button className="btn btn-outline" onClick={loadRules} disabled={loading}>
          <FiRefreshCw size={15} style={{ marginRight: 6 }} /> Refresh
        </button>
      </div>

      <div className="card" style={{ margin: '16px 0' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          <label>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>Category</span>
            <select
              className="input"
              style={{ marginTop: 4 }}
              value={form.topCategory}
              onChange={(e) => setForm((f) => ({ ...f, topCategory: e.target.value, subCategory: '' }))}
            >
              <option value="">Any category</option>
              {topCategories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>Type</span>
            <select
              className="input"
              style={{ marginTop: 4 }}
              value={form.subCategory}
              disabled={!form.topCategory}
              onChange={(e) => setForm((f) => ({ ...f, subCategory: e.target.value }))}
            >
              <option value="">All types</option>
              {subcategories.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>Brand</span>
            <input
              className="input"
              style={{ marginTop: 4 }}
              placeholder="Any brand"
              value={form.brand}
              onChange={(e) => setForm((f) => ({ ...f, brand: e.target.value }))}
            />
          </label>

          <label>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>GST %</span>
            <input
              className="input"
              type="number"
              min="0"
              max="28"
              step="0.5"
              style={{ marginTop: 4 }}
              value={form.gstPercent}
              onChange={(e) => setForm((f) => ({ ...f, gstPercent: e.target.value }))}
            />
          </label>

          <div style={{ display: 'flex', alignItems: 'flex-end' }}>
            <button className="btn btn-primary btn-block" onClick={save} disabled={saving}>
              <FiPlus size={14} style={{ marginRight: 6 }} /> {saving ? 'Saving…' : 'Save rule'}
            </button>
          </div>
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 12.5, color: 'var(--text-light)' }}>
          Leave Type empty to cover every type in the category; leave Brand empty to cover every brand. A more specific
          rule always wins.
        </p>
      </div>

      <div
        className="card"
        style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}
      >
        <select
          className="input"
          style={{ flex: '0 1 200px' }}
          value={filter.topCategory}
          onChange={(e) => setFilter({ ...filter, topCategory: e.target.value })}
        >
          <option value="">All categories</option>
          {topCategories.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
        <input
          className="input"
          style={{ flex: '1 1 200px' }}
          placeholder="Filter by brand…"
          value={filter.brand}
          onChange={(e) => setFilter({ ...filter, brand: e.target.value })}
        />
      </div>

      <div className="card card-flush" style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}>
          <thead>
            <tr style={{ textAlign: 'left', color: 'var(--text-light)', fontSize: 11.5, letterSpacing: '.05em' }}>
              {['Category', 'Type', 'Brand', 'GST', ''].map((h) => (
                <th key={h} style={{ padding: '12px 14px', borderBottom: '1px solid var(--border)' }}>
                  {h.toUpperCase()}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} style={{ padding: 26, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  Reading the rules…
                </td>
              </tr>
            ) : rules.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: 26, textAlign: 'center', color: 'var(--text-secondary)' }}>
                  No rules yet — everything falls back to the 18% default.
                </td>
              </tr>
            ) : (
              rules.map((r) => (
                <tr key={r._id} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td style={{ padding: '11px 14px' }}>{r.topCategory || 'any'}</td>
                  <td style={{ padding: '11px 14px' }}>{r.subCategory || 'all types'}</td>
                  <td style={{ padding: '11px 14px' }}>{r.brand || 'all brands'}</td>
                  <td style={{ padding: '11px 14px', fontWeight: 700 }}>{r.gstPercent}%</td>
                  <td style={{ padding: '11px 14px' }}>
                    <button
                      className="btn btn-outline btn-sm"
                      onClick={async () => {
                        try {
                          await adminApi.deleteBrandGst(r._id);
                          toast.success('Rule removed');
                          loadRules();
                        } catch (error) {
                          toastError(error, 'Could not remove the rule.');
                        }
                      }}
                    >
                      <FiTrash2 size={13} /> Remove
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default BrandGst;
