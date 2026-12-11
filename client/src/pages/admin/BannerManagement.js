import React, { useState, useEffect } from 'react';
import { admin as adminApi, products as productsApi } from '../../services/api';
import toast from 'react-hot-toast';
import { FiUpload, FiTrash2, FiEdit2, FiImage } from 'react-icons/fi';
import { toastError } from '../../services/errors.js';

const BannerManagement = () => {
  const [banners, setBanners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingBanner, setEditingBanner] = useState(null);
  const [formData, setFormData] = useState({
    title: '',
    subtitle: '',
    link: '',
    discountType: 'percentage',
    discountValue: '',
    minPrice: '',
    maxPrice: '',
    startDate: '',
    endDate: '',
    isActive: true,
    // What the creative is an offer FOR (drives /offer/:slug).
    targetingKind: 'none',
    targetingBrand: '',
    targetingCategory: '',
    targetingProducts: [],
  });
  // Picker data for the two list-shaped targeting choices.
  const [brandOptions, setBrandOptions] = useState([]);
  const [catalogue, setCatalogue] = useState([]);
  const [imageFile, setImageFile] = useState(null);
  /* a pasted https image URL is an alternative to uploading a file */
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [imagePreview, setImagePreview] = useState(null);
  const [q, setQ] = useState({ search: '', status: '', page: 1 });
  const [meta, setMeta] = useState({ total: 0, page: 1, totalPages: 1 });

  useEffect(() => {
    fetchBanners();
  }, []);

  /* Targeting pickers: the brand list comes from the live catalogue (not a
     hardcoded array), and products are only fetched when the admin actually
     chooses "specific products". */
  useEffect(() => {
    productsApi
      .getBrands({})
      .then((res) => setBrandOptions(Array.isArray(res.data?.brands) ? res.data.brands : []))
      .catch(() => setBrandOptions([]));
  }, []);

  useEffect(() => {
    if (formData.targetingKind !== 'product') return;
    productsApi
      .getAll({ limit: 100 })
      .then((res) => {
        const rows = res.data?.products || res.data?.data || [];
        setCatalogue(Array.isArray(rows) ? rows : []);
      })
      .catch(() => setCatalogue([]));
  }, [formData.targetingKind]);

  const fetchBanners = async () => {
    try {
      const res = await adminApi.getBanners({ ...q });
      const d = res.data || {};
      const rows = d.banners || [];
      setBanners(rows);
      setMeta({
        total: d.total ?? rows.length,
        page: d.page ?? q.page,
        totalPages: d.totalPages ?? Math.max(1, Math.ceil((d.total ?? rows.length) / (d.limit || 12))),
      });
    } catch (error) {
      console.error('Error fetching banners:', error);
      toastError(error, 'Failed to load banners');
    } finally {
      setLoading(false);
    }
  };

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (file) {
      setImageFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!imageFile && !imageUrlInput.trim() && !editingBanner) {
      toast.error('Upload an image, or paste an https image URL');
      return;
    }

    try {
      const formDataToSend = new FormData();
      formDataToSend.append('title', formData.title);
      formDataToSend.append('subtitle', formData.subtitle);
      formDataToSend.append('link', formData.link);
      formDataToSend.append('discountType', formData.discountType);
      formDataToSend.append('discountValue', formData.discountValue);
      formDataToSend.append('minPrice', formData.minPrice);
      formDataToSend.append('maxPrice', formData.maxPrice);
      formDataToSend.append('startDate', formData.startDate);
      formDataToSend.append('endDate', formData.endDate);
      formDataToSend.append('isActive', formData.isActive);
      formDataToSend.append('targetingKind', formData.targetingKind);
      formDataToSend.append('targetingBrand', formData.targetingBrand);
      formDataToSend.append('targetingCategory', formData.targetingCategory);
      formDataToSend.append('targetingProducts', (formData.targetingProducts || []).join(','));

      if (imageFile) {
        formDataToSend.append('image', imageFile);
      }
      if (imageUrlInput.trim()) {
        formDataToSend.append('imageUrl', imageUrlInput.trim());
      }

      let res;
      if (editingBanner) {
        res = await adminApi.updateBanner(editingBanner._id, formDataToSend);
        toast.success('Banner updated successfully');
      } else {
        res = await adminApi.createBanner(formDataToSend);
        toast.success('Banner created successfully');
      }

      setShowForm(false);
      setEditingBanner(null);
      setFormData({
        title: '',
        subtitle: '',
        link: '',
        discountType: 'percentage',
        discountValue: '',
        minPrice: '',
        maxPrice: '',
        startDate: '',
        endDate: '',
        isActive: true,
        targetingKind: 'none',
        targetingBrand: '',
        targetingCategory: '',
        targetingProducts: [],
      });
      setImageFile(null);
      setImagePreview(null);
      setImageUrlInput('');
      fetchBanners();
    } catch (error) {
      console.error('Error saving banner:', error);
      toastError(error, 'Failed to save banner');
    }
  };

  const handleEdit = (banner) => {
    setEditingBanner(banner);
    setFormData({
      title: banner.title || '',
      subtitle: banner.subtitle || '',
      link: banner.linkUrl || '',
      discountType: banner.discount?.kind || 'percentage',
      discountValue: banner.discount?.value ?? '',
      minPrice: banner.discount?.minPrice || '',
      maxPrice: banner.discount?.maxPrice || '',
      startDate: banner.discount?.startDate ? new Date(banner.discount.startDate).toISOString().split('T')[0] : '',
      endDate: banner.discount?.endDate ? new Date(banner.discount.endDate).toISOString().split('T')[0] : '',
      isActive: banner.isActive !== false,
      targetingKind: banner.targeting?.kind || 'none',
      targetingBrand: banner.targeting?.brand || '',
      targetingCategory: banner.targeting?.category || '',
      targetingProducts: (banner.targeting?.products || []).map(String),
    });
    setImagePreview(banner.images?.desktop?.url || '');
    setImageUrlInput(/^https?:/i.test(banner.images?.desktop?.url || '') ? banner.images.desktop.url : '');
    setShowForm(true);
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this banner?')) {
      return;
    }

    try {
      await adminApi.deleteBanner(id);
      toast.success('Banner deleted successfully');
      fetchBanners();
    } catch (error) {
      console.error('Error deleting banner:', error);
      toastError(error, 'Failed to delete banner');
    }
  };

  if (loading) {
    return (
      <>
        <div className="container page-wrapper">
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', margin: '2px 0 14px' }}>
            <input
              value={q.search}
              onChange={(e) => setQ((v) => ({ ...v, search: e.target.value, page: 1 }))}
              placeholder="Search campaign title, slug, link…"
              className="input"
              style={{ flex: 1, minWidth: 170, maxWidth: 320 }}
            />
            <select
              value={q.status}
              onChange={(e) => setQ((v) => ({ ...v, status: e.target.value, page: 1 }))}
              className="input"
              style={{ width: 150 }}
            >
              <option value="">All</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
              <option value="demo">Demo</option>
              <option value="live">Live</option>
              <option value="offers">Offers only</option>
              <option value="plain">Plain link only</option>
            </select>
            <span style={{ fontSize: 12.5, color: 'var(--text-light)', marginLeft: 'auto' }}>
              {meta.total} campaign{meta.total === 1 ? '' : 's'}
            </span>
          </div>
          <div style={{ textAlign: 'center', padding: '60px 20px' }}>
            <div className="spinner"></div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="container page-wrapper">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '32px' }}>
          <div>
            <h1 style={{ fontFamily: 'var(--font-heading)', marginBottom: '8px' }}>Banner Management</h1>
            <p style={{ color: 'var(--text-secondary)' }}>Manage homepage banners and promotional content</p>
          </div>
          <button onClick={() => setShowForm(true)} className="btn btn-primary">
            <FiUpload /> Upload New Banner
          </button>
        </div>

        {/* Banner Form */}
        {showForm && (
          <div className="card" style={{ padding: 'var(--card-pad)', marginBottom: '32px' }}>
            <h2 style={{ fontFamily: 'var(--font-heading)', marginBottom: '16px' }}>
              {editingBanner ? 'Edit Banner' : 'Upload New Banner'}
            </h2>
            <form onSubmit={handleSubmit}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
                <div>
                  <div className="input-group">
                    <label>Banner Image</label>
                    <input type="file" accept="image/*" onChange={handleImageChange} className="input" />
                    <input
                      type="url"
                      value={imageUrlInput}
                      onChange={(e) => {
                        setImageUrlInput(e.target.value);
                        if (e.target.value.trim()) setImagePreview(e.target.value.trim());
                      }}
                      className="input"
                      style={{ marginTop: 8 }}
                      placeholder="…or paste an https image URL (e.g. Unsplash)"
                    />
                    <p className="field-hint" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
                      One or the other: an uploaded file wins if both are given. The creative is shown exactly as it is
                      — no overlay text or buttons are added, so any copy belongs in the image.
                    </p>
                    {imagePreview && (
                      <img
                        src={imagePreview}
                        alt="Preview"
                        style={{
                          marginTop: '12px',
                          maxWidth: '100%',
                          maxHeight: '200px',
                          objectFit: 'cover',
                          borderRadius: 'var(--radius-md)',
                        }}
                      />
                    )}
                  </div>

                  <div className="input-group">
                    <label>Title *</label>
                    <input
                      type="text"
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="input"
                      required
                    />
                  </div>

                  <div className="input-group">
                    <label>Subtitle</label>
                    <input
                      type="text"
                      value={formData.subtitle}
                      onChange={(e) => setFormData({ ...formData, subtitle: e.target.value })}
                      className="input"
                    />
                    <p className="field-hint" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
                      The carousel renders the uploaded creative EXACTLY as it is - no overlay text, buttons or gradient
                      are added anymore. Bake the campaign copy into the image itself; Title remains for screen
                      readers/alt text, and Link URL decides where a click on the slide goes.
                    </p>
                  </div>

                  <div className="input-group">
                    <label>Link URL</label>
                    <input
                      type="text"
                      value={formData.link}
                      onChange={(e) => setFormData({ ...formData, link: e.target.value })}
                      className="input"
                      placeholder="/products?category=sunglasses"
                    />
                  </div>

                  <div className="input-group">
                    <label>What this offer covers</label>
                    <select
                      value={formData.targetingKind}
                      onChange={(e) =>
                        setFormData({ ...formData, targetingKind: e.target.value, targetingProducts: [] })
                      }
                      className="input"
                    >
                      <option value="none">Nothing — just the Link URL above</option>
                      <option value="brand">A brand</option>
                      <option value="category">A whole category</option>
                      <option value="product">Hand-picked products</option>
                    </select>
                    <p className="field-hint" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 6 }}>
                      Choosing anything here gives the slide its own offer page at /offer/&lt;slug&gt;, listing exactly
                      these products. Leave it on the first option to keep the plain link.
                    </p>
                  </div>

                  {formData.targetingKind === 'brand' && (
                    <div className="input-group">
                      <label>Brand</label>
                      <input
                        type="text"
                        list="banner-brand-options"
                        value={formData.targetingBrand}
                        onChange={(e) => setFormData({ ...formData, targetingBrand: e.target.value })}
                        className="input"
                        placeholder="Start typing a brand name"
                      />
                      <datalist id="banner-brand-options">
                        {brandOptions.map((b) => (
                          <option key={b} value={b} />
                        ))}
                      </datalist>
                    </div>
                  )}

                  {formData.targetingKind === 'category' && (
                    <div className="input-group">
                      <label>Category</label>
                      <select
                        value={formData.targetingCategory}
                        onChange={(e) => setFormData({ ...formData, targetingCategory: e.target.value })}
                        className="input"
                      >
                        <option value="">Select a category</option>
                        {[
                          ['sunglasses', 'Sunglasses'],
                          ['eyeglasses', 'Eyeglasses'],
                          ['readingglasses', 'Reading glasses'],
                          ['contactlenses', 'Contact lenses'],
                          ['sportseyewear', 'Sports eyewear'],
                          ['kids', 'Kids'],
                          ['solution', 'Lens solution'],
                          ['accessories', 'Accessories'],
                        ].map(([v, l]) => (
                          <option key={v} value={v}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {formData.targetingKind === 'product' && (
                    <div className="input-group">
                      <label>Products ({formData.targetingProducts.length} selected)</label>
                      <div
                        style={{
                          maxHeight: 220,
                          overflowY: 'auto',
                          border: '1px solid var(--border)',
                          borderRadius: 'var(--radius-md)',
                          padding: 8,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6,
                        }}
                      >
                        {catalogue.length === 0 && (
                          <span style={{ fontSize: 12.5, color: 'var(--text-light)' }}>Loading products…</span>
                        )}
                        {catalogue.map((p) => {
                          const id = String(p._id);
                          const checked = formData.targetingProducts.includes(id);
                          return (
                            <label
                              key={id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 8,
                                fontSize: 13,
                                cursor: 'pointer',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    targetingProducts: checked
                                      ? prev.targetingProducts.filter((x) => x !== id)
                                      : [...prev.targetingProducts, id],
                                  }))
                                }
                              />
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {p.title} — {p.brand}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <div className="input-group">
                    <label>Discount Type</label>
                    <select
                      value={formData.discountType}
                      onChange={(e) => setFormData({ ...formData, discountType: e.target.value })}
                      className="input"
                    >
                      <option value="percentage">Percentage (%)</option>
                      <option value="flat">Flat Amount (₹)</option>
                      <option value="none">No Discount</option>
                    </select>
                  </div>

                  {formData.discountType !== 'none' && (
                    <div className="input-group">
                      <label>Discount Value</label>
                      <input
                        type="number"
                        value={formData.discountValue}
                        onChange={(e) => setFormData({ ...formData, discountValue: e.target.value })}
                        className="input"
                        placeholder={formData.discountType === 'percentage' ? 'e.g., 20' : 'e.g., 500'}
                      />
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div className="input-group">
                      <label>Min Price (₹)</label>
                      <input
                        type="number"
                        value={formData.minPrice}
                        onChange={(e) => setFormData({ ...formData, minPrice: e.target.value })}
                        className="input"
                      />
                    </div>
                    <div className="input-group">
                      <label>Max Price (₹)</label>
                      <input
                        type="number"
                        value={formData.maxPrice}
                        onChange={(e) => setFormData({ ...formData, maxPrice: e.target.value })}
                        className="input"
                      />
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div className="input-group">
                      <label>Start Date</label>
                      <input
                        type="date"
                        value={formData.startDate}
                        onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                        className="input"
                      />
                    </div>
                    <div className="input-group">
                      <label>End Date</label>
                      <input
                        type="date"
                        value={formData.endDate}
                        onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                        className="input"
                      />
                    </div>
                  </div>

                  <div className="input-group">
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="checkbox"
                        checked={formData.isActive}
                        onChange={(e) => setFormData({ ...formData, isActive: e.target.checked })}
                      />
                      Active
                    </label>
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
                <button type="submit" className="btn btn-primary">
                  {editingBanner ? 'Update Banner' : 'Upload Banner'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowForm(false);
                    setEditingBanner(null);
                    setFormData({
                      title: '',
                      subtitle: '',
                      link: '',
                      discountType: 'percentage',
                      discountValue: '',
                      minPrice: '',
                      maxPrice: '',
                      startDate: '',
                      endDate: '',
                      isActive: true,
                      targetingKind: 'none',
                      targetingBrand: '',
                      targetingCategory: '',
                      targetingProducts: [],
                    });
                    setImageFile(null);
                    setImagePreview(null);
                    setImageUrlInput('');
                  }}
                  className="btn btn-outline"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Banners List */}
        <div style={{ display: 'grid', gap: '20px' }}>
          {banners.length === 0 ? (
            <div className="card" style={{ padding: '60px', textAlign: 'center' }}>
              <FiImage size={64} style={{ color: 'var(--text-light)', marginBottom: '16px' }} />
              <p style={{ color: 'var(--text-secondary)' }}>No banners uploaded yet</p>
            </div>
          ) : (
            banners.map((banner) => (
              <div key={banner._id} className="card" style={{ padding: 'var(--card-pad)' }}>
                <div style={{ display: 'flex', gap: '20px' }}>
                  <img
                    src={banner.images?.desktop?.url || banner.images?.mobile?.url || banner.image || ''}
                    onError={(e) => {
                      /* a row whose bytes went missing (purged storage, old
                           record) degrades to a label, never a shredded icon */
                      if (e.currentTarget.dataset.fallback) return;
                      e.currentTarget.dataset.fallback = '1';
                      e.currentTarget.style.display = 'none';
                      const note = document.createElement('span');
                      note.textContent = 'no image on file — edit to upload';
                      note.className = 'mono-sub';
                      note.style.cssText =
                        'font-size:11px;color:var(--text-light);display:inline-block;padding:18px 8px';
                      e.currentTarget.parentElement.insertBefore(note, e.currentTarget);
                    }}
                    alt={banner.title}
                    style={{ width: '200px', height: '120px', objectFit: 'cover', borderRadius: 'var(--radius-md)' }}
                  />
                  <div style={{ flex: 1 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'start',
                        marginBottom: '12px',
                      }}
                    >
                      <div>
                        <h3 style={{ fontFamily: 'var(--font-heading)', marginBottom: '4px' }}>{banner.title}</h3>
                        {banner.subtitle && (
                          <p style={{ color: 'var(--text-secondary)', fontSize: '14px' }}>{banner.subtitle}</p>
                        )}
                      </div>
                      <span className={`badge ${banner.isActive ? 'badge-success' : 'badge-default'}`}>
                        {banner.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </div>

                    {banner.discountType !== 'none' && (
                      <div style={{ marginBottom: '12px' }}>
                        <span className="badge badge-warning">
                          {banner.discountType === 'percentage'
                            ? `${banner.discountValue}% OFF`
                            : `₹${banner.discountValue} OFF`}
                        </span>
                        {(banner.minPrice || banner.maxPrice) && (
                          <span style={{ marginLeft: '12px', fontSize: '14px', color: 'var(--text-secondary)' }}>
                            {banner.minPrice && `Min: ₹${banner.minPrice}`}
                            {banner.minPrice && banner.maxPrice && ' - '}
                            {banner.maxPrice && `Max: ₹${banner.maxPrice}`}
                          </span>
                        )}
                      </div>
                    )}

                    {banner.startDate && banner.endDate && (
                      <p style={{ fontSize: '14px', color: 'var(--text-secondary)', marginBottom: '12px' }}>
                        Valid: {new Date(banner.startDate).toLocaleDateString()} -{' '}
                        {new Date(banner.endDate).toLocaleDateString()}
                      </p>
                    )}

                    <div style={{ display: 'flex', gap: '12px' }}>
                      <button onClick={() => handleEdit(banner)} className="btn btn-sm btn-outline">
                        <FiEdit2 /> Edit
                      </button>
                      <button onClick={() => handleDelete(banner._id)} className="btn btn-sm btn-danger">
                        <FiTrash2 /> Delete
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        {meta.totalPages > 1 && (
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', padding: '14px 0' }}>
            <button
              className="btn btn-outline btn-sm"
              disabled={q.page <= 1}
              onClick={() => setQ((v) => ({ ...v, page: v.page - 1 }))}
            >
              ← Prev
            </button>
            <span className="mono-sub" style={{ fontSize: 12.5, alignSelf: 'center', color: 'var(--text-secondary)' }}>
              Page {meta.page} / {meta.totalPages} · {meta.total} total
            </span>
            <button
              className="btn btn-outline btn-sm"
              disabled={q.page >= meta.totalPages}
              onClick={() => setQ((v) => ({ ...v, page: v.page + 1 }))}
            >
              Next →
            </button>
          </div>
        )}
      </div>
    </>
  );
};

export default BannerManagement;
