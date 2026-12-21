import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  FiShoppingCart,
  FiHeart,
  FiShare2,
  FiTruck,
  FiShield,
  FiRefreshCw,
  FiCheck,
  FiChevronDown,
  FiChevronUp,
  FiStar,
  FiMinus,
  FiPlus,
  FiUser,
  FiPackage,
  FiCalendar,
  FiFileText,
  FiExternalLink,
} from 'react-icons/fi';
import { Carousel } from 'react-responsive-carousel';
/*
 * The carousel's own stylesheet. Without it the component has no idea that its
 * slides are a horizontal track: each `.slide` is a plain block, so the gallery
 * rendered as a vertical stack of images with the pagination dots above it
 * looking like two stray bullets. Nothing in the component said "I need this
 * CSS", so it was never noticed.
 */
import 'react-responsive-carousel/lib/styles/carousel.min.css';
import ReactStars from 'react-rating-stars-component';
import api, { products, orders, wishlist as wishlistApi } from '../services/api';
import { wishlistItemsOf } from '../services/apiResponse.js';
import { toastError } from '../services/errors.js';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { useUserBehavior } from '../contexts/UserBehaviorContext';
import Header from '../components/Header';
import Footer from '../components/Footer';
import ProductCard from '../components/ProductCard';
import toast from 'react-hot-toast';
import { oneOf, listOf } from '../services/apiResponse.js';
import CardImage from '../components/CardImage.jsx';
import useSeo from '../utils/seo';

const ProductDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [product, setProduct] = useState(null);

  useSeo({
    title: product ? `${product.title}${product.brand ? ' - ' + product.brand : ''}` : 'Loading frame…',
    description: product
      ? String(
          product.description ||
            `${product.brand || 'Apna Optician'} ${product.category || 'eyewear'} - available from verified sellers with prescription lens options.`
        ).slice(0, 158)
      : undefined,
    image: product?.images?.[0] || undefined,
  });
  const [availability, setAvailability] = useState(null);
  const [lowest30, setLowest30] = useState(null);
  const [relatedProducts, setRelatedProducts] = useState([]);
  const [otherBrandProducts, setOtherBrandProducts] = useState([]);
  const [brandCards, setBrandCards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedColor, setSelectedColor] = useState(null);
  const [selectedSize, setSelectedSize] = useState(null);
  const [selectedVariant, setSelectedVariant] = useState(null);
  const [currentImages, setCurrentImages] = useState([]);
  const [activeImage, setActiveImage] = useState(0);
  /*
   * The button used to call toast.success('Added to wishlist!') and nothing else:
   * no request, nothing on the Wishlist page, and the same message every time it
   * was pressed. It now goes through the same endpoint the Wishlist screen reads,
   * and reflects whether this product is already saved.
   */
  const [wishlisted, setWishlisted] = useState(false);
  const [wishlistBusy, setWishlistBusy] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [activeTab, setActiveTab] = useState('description');
  const [showAllReviews, setShowAllReviews] = useState(false);
  const [showReviewForm, setShowReviewForm] = useState(false);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewText, setReviewText] = useState('');
  const [reviewLoading, setReviewLoading] = useState(false);
  const [userOrders, setUserOrders] = useState([]);
  const { addToCart } = useCart();
  const { isAuthenticated, user } = useAuth();
  const { addBrowsingHistory } = useUserBehavior();

  useEffect(() => {
    const fetchProduct = async () => {
      try {
        const res = await products.getById(id);
        const prod = oneOf(res.data, 'product');
        setProduct(prod);
        // Seller reality: who can actually supply which configuration, and at
        // what price. The directory describes the product; this says whether
        // it can be bought. Never assume - fall back to pre-availability
        // behaviour only when the server truly sent none (old bundle race).
        setAvailability(res.data?.availability || null);
        setLowest30(Number(res.data?.lowestPrice30d) || null);
        if (prod) {
          document.title = `${prod.title}${prod.brand ? ' ' + prod.brand : ''} | Apna Optician`;
          const meta = document.querySelector('meta[name="description"]');
          if (meta && prod.description) meta.setAttribute('content', String(prod.description).slice(0, 155));
        }

        // Track browsing history
        if (prod) {
          addBrowsingHistory(prod);
        }

        // Initialize selected variants
        if (prod?.colors?.length > 0) {
          setSelectedColor(prod.colors[0]);
          setCurrentImages(prod.colors[0].images?.length > 0 ? prod.colors[0].images : prod.images || []);
        } else {
          setCurrentImages(prod?.images || []);
        }

        if (prod?.sizes?.length > 0) {
          setSelectedSize(prod.sizes[0]);
        }

        if (prod?.variants?.length > 0) {
          setSelectedVariant(prod.variants[0]);
        }

        try {
          const relatedRes = await api.get(`/products/${id}/related`);
          const data = listOf(relatedRes.data).length ? relatedRes.data : relatedRes.data;
          setRelatedProducts((data.similar || data.related || []).slice(0, 8));
          setOtherBrandProducts((data.otherBrands || []).slice(0, 8));
          setBrandCards(data.brands || []);
        } catch {
          const relatedRes = await products.getAll({ category: prod?.category, limit: 8 });
          setRelatedProducts(
            listOf(relatedRes.data)
              .filter((p) => p._id !== prod?._id)
              .slice(0, 8)
          );
        }
        if (isAuthenticated) {
          try {
            const ordersRes = await orders.getAll({ status: 'delivered', limit: 100 });
            setUserOrders(listOf(ordersRes.data));
          } catch {}
        }
      } catch (err) {
        toast.error('Failed to load product');
      } finally {
        setLoading(false);
      }
    };
    fetchProduct();
    window.scrollTo(0, 0);
  }, [id, isAuthenticated]);

  // Update images when color changes
  useEffect(() => {
    if (selectedColor && product) {
      const colorImages = selectedColor.images?.length > 0 ? selectedColor.images : product.images || [];
      setCurrentImages(colorImages);
      /* A different colour has a different set of photos; holding the old index
         would leave the strip pointing at a picture that is no longer there. */
      setActiveImage(0);
    }
  }, [selectedColor, product]);

  const loadWishlistState = async (id) => {
    if (!isAuthenticated) return;
    try {
      const res = await wishlistApi.get();
      const items = wishlistItemsOf(res.data);
      setWishlisted(items.some((w) => String(w?.product?._id || w?.productId || w?._id) === String(id)));
    } catch {
      setWishlisted(false);
    }
  };

  const toggleWishlist = async () => {
    if (!isAuthenticated) {
      toast('Sign in to save this to your wishlist');
      navigate('/login');
      return;
    }
    setWishlistBusy(true);
    try {
      if (wishlisted) {
        await wishlistApi.remove(product._id);
        setWishlisted(false);
        toast.success('Removed from wishlist');
      } else {
        await wishlistApi.add(product._id);
        setWishlisted(true);
        toast.success('Saved to wishlist');
      }
    } catch (error) {
      toastError(error, 'The wishlist could not be updated');
    } finally {
      setWishlistBusy(false);
    }
  };

  const foldCfg = (v) =>
    String(v || '')
      .trim()
      .toLowerCase();
  const cfgFor = (color, size) =>
    (availability?.configs || []).find((c) => foldCfg(c.color) === foldCfg(color) && foldCfg(c.size) === foldCfg(size));
  const chosenCfg = availability ? cfgFor(selectedColor?.name, selectedSize) : null;
  // A dimension (colour/size) is only offered when some shop lists it; the
  // directory's full palette is not a promise anybody can keep.
  const sellableColorNames = availability ? new Set(availability.configs.map((c) => foldCfg(c.color))) : null;
  const offeredColors = sellableColorNames
    ? (product?.colors || []).filter((c) => sellableColorNames.has(foldCfg(c.name)))
    : product?.colors || [];
  // Sizes are colour-dependent: a shop may sell Black in 52 only.
  const offeredSizes = availability
    ? (product?.sizes || []).filter((s) =>
        availability.configs.some(
          (c) =>
            foldCfg(c.size) === foldCfg(s) && (!selectedColor?.name || foldCfg(c.color) === foldCfg(selectedColor.name))
        )
      )
    : product?.sizes || [];
  const selectionBuyable = availability ? !!(chosenCfg && chosenCfg.buyable && chosenCfg.inStock >= quantity) : true;
  const productUnsold = availability && (availability.configs?.length || 0) === 0;
  const sellPrice =
    chosenCfg?.cheapest ?? (availability && availability.cheapestPrice != null ? availability.cheapestPrice : null);
  const lensTypesOnTable =
    availability && availability.poweredAuthoritative === false
      ? null // the directory menu remains honest for legacy owner listings
      : chosenCfg?.lensTypes?.length
        ? chosenCfg.lensTypes
        : chosenCfg
          ? []
          : availability?.powered || [];

  const handleAddToCart = () => {
    if (!product) return;
    if (availability && !selectionBuyable) {
      toast.error(
        chosenCfg
          ? 'No shop can supply that colour/size right now. Pick another configuration or check back later.'
          : availability.reasonWhenUnsellable || 'This is not on sale right now.'
      );
      return;
    }
    if (!isAuthenticated) {
      toast.error('Please login to add items to cart');
      return;
    }

    const cartItem = {
      ...product,
      selectedColor: selectedColor ? { name: selectedColor.name, hexCode: selectedColor.hexCode } : null,
      selectedSize: selectedSize,
      selectedVariant: selectedVariant,
    };

    addToCart(cartItem, selectedVariant, quantity);
    toast.success('Added to cart!');
  };

  const handleBuyNow = () => {
    if (!product) return;
    if (availability && !selectionBuyable) {
      toast.error(
        chosenCfg
          ? 'No shop can supply that colour/size right now. Pick another configuration or check back later.'
          : availability.reasonWhenUnsellable || 'This is not on sale right now.'
      );
      return;
    }
    if (!isAuthenticated) {
      toast.error('Please login to purchase items');
      return;
    }

    const cartItem = {
      ...product,
      selectedColor: selectedColor ? { name: selectedColor.name, hexCode: selectedColor.hexCode } : null,
      selectedSize: selectedSize,
      selectedVariant: selectedVariant,
    };

    addToCart(cartItem, selectedVariant, quantity);
    toast.success('Added to cart!');
    window.location.href = '/checkout';
  };

  const canReview = useMemo(() => {
    if (!isAuthenticated || !product) return false;
    return userOrders.some((o) =>
      o.items?.some((item) => item.product === product._id || item.productId === product._id)
    );
  }, [isAuthenticated, product, userOrders]);

  const handleSubmitReview = async () => {
    if (reviewRating === 0) {
      toast.error('Please select a rating');
      return;
    }
    if (!reviewText.trim()) {
      toast.error('Please write a review');
      return;
    }
    const eligibleOrder = userOrders.find((o) =>
      o.items?.some((item) => item.product === product._id || item.productId === product._id)
    );
    if (!eligibleOrder) {
      toast.error('You can only review products you have purchased');
      return;
    }
    setReviewLoading(true);
    try {
      await orders.review(eligibleOrder._id, { rating: reviewRating, review: reviewText, productId: product._id });
      toast.success('Review submitted!');
      setShowReviewForm(false);
      setReviewRating(0);
      setReviewText('');
      const res = await products.getById(id);
      setProduct(oneOf(res.data, 'product'));
    } catch (err) {
      toast.error(error.response?.data?.message || 'Failed to submit review');
    } finally {
      setReviewLoading(false);
    }
  };

  const ratings = product?.ratings || [];
  const avgRating = product?.rating || 0;
  const totalRatings = product?.totalRatings || ratings.length;
  const totalReviews = product?.totalReviews || ratings.filter((r) => r.review).length;

  const ratingDistribution = useMemo(() => {
    const dist = [0, 0, 0, 0, 0];
    ratings.forEach((r) => {
      if (r.rating >= 1 && r.rating <= 5) dist[r.rating - 1]++;
    });
    return dist.reverse();
  }, [ratings]);

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <Header />
        <main className="container page-wrapper" aria-busy="true" aria-label="Loading product">
          <div
            style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(420px, 100%), 1fr))', gap: 28 }}
          >
            <div>
              <div className="skeleton" style={{ aspectRatio: '4 / 3', borderRadius: 'var(--radius-lg)' }} />
              <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="skeleton" style={{ width: 64, height: 64 }} />
                ))}
              </div>
            </div>
            <div>
              <div className="skeleton" style={{ width: '38%', height: 16, marginBottom: 14 }} />
              <div className="skeleton" style={{ width: '82%', height: 30, marginBottom: 12 }} />
              <div className="skeleton" style={{ width: '24%', height: 22, marginBottom: 22 }} />
              <div className="skeleton" style={{ width: '100%', height: 84 }} />
            </div>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  /*
   * Older records carry their name only under `title` - the seed path used
   * insertMany, which skips schema validators - so the heading, the breadcrumb
   * and the image descriptions fall back to whichever field this record has
   * rather than printing nothing at all.
   */
  const productTitle = product?.name || product?.title || 'This product';

  /*
   * A variant's distinguishing attribute is stored as `size` (the magnification,
   * e.g. +1.5) on reading glasses and as `power` on powered frames. The chip only
   * looked at `power`, so all ten options printed the identical "Power: N/A" and
   * a buyer could not tell the strengths apart, or which one they had chosen.
   */
  const variantLabel = (variant, idx) => {
    if (variant.label) return variant.label;
    const strength = variant.power ?? variant.size;
    const colour = variant.color || variant.colour;
    if (strength && colour) return `${colour} \u00b7 ${strength}`;
    if (strength) return `Power: ${strength}`;
    if (colour) return colour;
    return `Option ${idx + 1}`;
  };

  if (!product) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <Header />
        <main className="container page-wrapper">
          <div className="empty-state">
            <h3>Product not found</h3>
            <p>The product you're looking for doesn't exist.</p>
            <Link to="/" className="btn btn-primary">
              Go Home
            </Link>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  const discountPercent = product.originalPrice
    ? Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)
    : 0;

  const images =
    currentImages?.length > 0 ? currentImages : product?.images?.length > 0 ? product.images : ['/placeholder.svg'];
  const seller = product.seller;
  const sellerSince = seller?.createdAt ? new Date(seller.createdAt).getFullYear() : null;
  const maskedGST = seller?.gstNumber ? `****${seller.gstNumber.slice(-4)}` : null;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header />
      <main style={{ flex: 1 }}>
        <div className="container" style={{ paddingTop: '16px', paddingBottom: '32px' }}>
          <nav aria-label="Breadcrumb" style={{ fontSize: '13px', color: 'var(--text-secondary)', padding: '14px 0' }}>
            <ol style={{ display: 'flex', gap: 6, listStyle: 'none', margin: 0, padding: 0, flexWrap: 'wrap' }}>
              <li>
                <Link to="/" style={{ color: 'inherit', textDecoration: 'none' }}>
                  Home
                </Link>
              </li>
              <li aria-hidden>/</li>
              <li>
                <Link
                  to={'/category/' + String(product?.category || 'eyeglasses').toLowerCase()}
                  style={{ color: 'inherit', textDecoration: 'none' }}
                >
                  {product?.category ? product.category[0].toUpperCase() + product.category.slice(1) : 'Products'}
                </Link>
              </li>
              <li aria-hidden>/</li>
              <li>
                <Link
                  to={
                    '/brands/' +
                    encodeURIComponent(
                      String(product?.brand || '')
                        .toLowerCase()
                        .replace(/\s+/g, '-')
                    )
                  }
                  style={{ color: 'inherit', textDecoration: 'none' }}
                >
                  {product?.brand}
                </Link>
              </li>
              <li aria-hidden>/</li>
              <li aria-current="page" style={{ color: 'var(--text-primary)' }}>
                {String(product?.title || '').slice(0, 60)}
              </li>
            </ol>
          </nav>

          <div
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px', marginBottom: '32px' }}
            className="product-detail-grid"
          >
            <div className="card pd-gallery" style={{ padding: 'var(--card-pad)' }}>
              {/*
               * One photo at a time, arrows only when there is somewhere to go,
               * and no auto-advance: a product shot that moves on its own while
               * you are looking at the frame is a nuisance, not a feature. The
               * dots are replaced by the thumbnail strip below, which says which
               * photo you are on and lets you jump.
               */}
              <Carousel
                showThumbs={false}
                showStatus={false}
                showIndicators={false}
                showArrows={images.length > 1}
                infiniteLoop={images.length > 1}
                autoPlay={false}
                selectedItem={activeImage}
                onChange={setActiveImage}
                /* Both ways of moving through the photos: drag/swipe on touch and
                   with a mouse (emulateTouch), and the arrows for anyone who
                   does not want to drag. The tolerance stops a vertical page
                   scroll from being read as a sideways swipe. */
                swipeable={images.length > 1}
                emulateTouch
                useKeyboardArrows
                swipeScrollTolerance={40}
                preventMovementUntilSwipeScrollTolerance
                dynamicHeight={false}
                transitionTime={220}
              >
                {images.map((img, idx) => (
                  /*
                   * The height is INLINE on every element in the chain, on
                   * purpose.
                   *
                   * slide > div > img: an image asking for height:100% collapses
                   * to nothing the moment any ancestor in that chain is auto-
                   * height, and the gallery becomes a bordered white box with a
                   * working thumbnail strip underneath. Three separate CSS fixes
                   * failed to hold that chain together, so it is now stated
                   * where no rule, reset or library stylesheet can reach it.
                   */
                  <div
                    key={idx}
                    style={{
                      background: 'var(--bg-page)',
                      borderRadius: 'var(--radius-md)',
                      overflow: 'hidden',
                      height: 'var(--pd-gallery-h, 420px)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <CardImage
                      src={img}
                      alt={`${productTitle} - ${idx + 1}`}
                      loading="eager"
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                      imgStyle={{ width: '100%', height: '100%', objectFit: 'contain' }}
                    />
                  </div>
                ))}
              </Carousel>

              {images.length > 1 && (
                <div className="pd-thumbs" role="tablist" aria-label="Product photos">
                  {images.map((img, idx) => (
                    <button
                      key={idx}
                      type="button"
                      role="tab"
                      aria-selected={idx === activeImage}
                      aria-label={`Photo ${idx + 1} of ${images.length}`}
                      className={`pd-thumb${idx === activeImage ? ' is-active' : ''}`}
                      onClick={() => setActiveImage(idx)}
                    >
                      <CardImage src={img} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    </button>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', gap: '8px', marginTop: '16px' }}>
                <button
                  className="btn btn-outline"
                  style={{
                    flex: 1,
                    color: wishlisted ? 'var(--danger)' : undefined,
                    borderColor: wishlisted ? 'var(--danger)' : undefined,
                  }}
                  onClick={toggleWishlist}
                  disabled={wishlistBusy}
                  aria-pressed={wishlisted}
                >
                  <FiHeart fill={wishlisted ? 'currentColor' : 'none'} /> {wishlisted ? 'Saved' : 'Wishlist'}
                </button>
                <button
                  className="btn btn-outline"
                  style={{ flex: 1 }}
                  onClick={() => {
                    navigator.clipboard.writeText(window.location.href);
                    toast.success('Link copied!');
                  }}
                >
                  <FiShare2 /> Share
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div className="card" style={{ padding: 'var(--card-pad)' }}>
                <span className="badge badge-success" style={{ marginBottom: '8px' }}>
                  {product.brand}
                </span>
                <h1 style={{ fontSize: '20px', fontWeight: 500, color: 'var(--text-primary)', marginBottom: '8px' }}>
                  {productTitle}
                </h1>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
                  {avgRating > 0 && (
                    <>
                      <span className="rating">
                        {avgRating.toFixed(1)} <FiStar size={10} />
                      </span>
                      <span style={{ fontSize: '13px', color: 'var(--text-light)' }}>
                        ({totalRatings} ratings, {totalReviews} reviews)
                      </span>
                    </>
                  )}
                  {product.soldCount > 0 && (
                    <span style={{ fontSize: '13px', color: 'var(--text-light)', marginLeft: '8px' }}>
                      {product.soldCount} sold
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '4px' }}>
                  <span
                    className="pd-price"
                    style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-primary)' }}
                  >
                    ₹{sellPrice != null ? sellPrice : product.price}
                  </span>
                  {product.originalPrice && (
                    <span className="price-original" style={{ fontSize: '16px' }}>
                      ₹{product.originalPrice}
                    </span>
                  )}
                  {discountPercent > 0 && (
                    <span className="price-discount" style={{ fontSize: '15px' }}>
                      {discountPercent}% off
                    </span>
                  )}
                </div>
                <p style={{ fontSize: '13px', color: 'var(--success)', fontWeight: 500 }}>Inclusive of all taxes</p>
                {lowest30 != null && Number(product.discountedPrice) > 0 && (
                  <p
                    className="mono-sub"
                    style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}
                  >
                    Lowest price in the last 30 days: {'₹'}
                    {Number(lowest30).toLocaleString('en-IN')}
                  </p>
                )}
              </div>

              {seller && (
                <div className="card" style={{ padding: 'var(--card-pad)' }}>
                  <h3
                    style={{
                      fontSize: '14px',
                      fontWeight: 600,
                      marginBottom: '14px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <FiPackage size={16} /> Seller Info
                  </h3>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                    <div>
                      <p
                        style={{
                          fontSize: '11px',
                          color: 'var(--text-light)',
                          marginBottom: '2px',
                          textTransform: 'uppercase',
                        }}
                      >
                        Seller ID
                      </p>
                      <p style={{ fontSize: '13px', fontWeight: 500, fontFamily: 'monospace' }}>
                        {seller.sellerId || 'N/A'}
                      </p>
                    </div>
                    <div>
                      <p
                        style={{
                          fontSize: '11px',
                          color: 'var(--text-light)',
                          marginBottom: '2px',
                          textTransform: 'uppercase',
                        }}
                      >
                        Store Name
                      </p>
                      <p style={{ fontSize: '13px', fontWeight: 500 }}>{seller.storeName || 'N/A'}</p>
                    </div>
                    <div>
                      <p
                        style={{
                          fontSize: '11px',
                          color: 'var(--text-light)',
                          marginBottom: '2px',
                          textTransform: 'uppercase',
                        }}
                      >
                        Rating
                      </p>
                      <p
                        style={{ fontSize: '13px', fontWeight: 500, display: 'flex', alignItems: 'center', gap: '4px' }}
                      >
                        <FiStar size={12} style={{ color: 'var(--warning)' }} /> {seller.rating?.toFixed(1) || 'New'}
                      </p>
                    </div>
                    <div>
                      <p
                        style={{
                          fontSize: '11px',
                          color: 'var(--text-light)',
                          marginBottom: '2px',
                          textTransform: 'uppercase',
                        }}
                      >
                        Since
                      </p>
                      <p style={{ fontSize: '13px', fontWeight: 500 }}>{sellerSince || 'N/A'}</p>
                    </div>
                    {maskedGST && (
                      <div>
                        <p
                          style={{
                            fontSize: '11px',
                            color: 'var(--text-light)',
                            marginBottom: '2px',
                            textTransform: 'uppercase',
                          }}
                        >
                          GST Number
                        </p>
                        <p style={{ fontSize: '13px', fontWeight: 500, fontFamily: 'monospace' }}>{maskedGST}</p>
                      </div>
                    )}
                  </div>
                  {seller.sellerId && (
                    <Link
                      to={`/products?sellerCode=${encodeURIComponent(seller.sellerId)}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        fontSize: '13px',
                        color: 'var(--primary)',
                        fontWeight: 500,
                        marginTop: '12px',
                        textDecoration: 'none',
                      }}
                    >
                      View all products <FiExternalLink size={12} />
                    </Link>
                  )}
                </div>
              )}

              {/* Color Selection */}
              {product.colors?.length > 0 && (
                <div className="card" style={{ padding: 'var(--card-pad)' }}>
                  <h3 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '12px' }}>
                    Color:{' '}
                    <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>
                      {selectedColor?.name || 'Select a color'}
                    </span>
                  </h3>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                    {offeredColors.map((color, idx) => (
                      <button
                        key={idx}
                        onClick={() => setSelectedColor(color)}
                        style={{
                          padding: '8px 16px',
                          border: `2px solid ${selectedColor?._id === color._id ? 'var(--primary)' : 'var(--border)'}`,
                          borderRadius: 'var(--radius-xs)',
                          background: selectedColor?._id === color._id ? 'var(--primary-light)' : 'var(--bg-white)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '8px',
                          cursor: 'pointer',
                          transition: 'all 0.2s',
                        }}
                      >
                        <div
                          style={{
                            width: '20px',
                            height: '20px',
                            borderRadius: '50%',
                            background: color.hexCode || 'var(--border-strong)',
                            border: '1px solid var(--border)',
                          }}
                        />
                        <span style={{ fontSize: '13px', fontWeight: 500 }}>{color.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Size Selection */}
              {product.sizes?.length > 0 && (
                <div className="card" style={{ padding: 'var(--card-pad)' }}>
                  <h3 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '12px' }}>
                    Size:{' '}
                    <span style={{ fontWeight: 400, color: 'var(--text-secondary)' }}>
                      {selectedSize || 'Select a size'}
                    </span>
                  </h3>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {offeredSizes.map((size, idx) => (
                      <button
                        key={idx}
                        onClick={() => setSelectedSize(size)}
                        style={{
                          padding: '8px 16px',
                          border: `2px solid ${selectedSize === size ? 'var(--primary)' : 'var(--border)'}`,
                          borderRadius: 'var(--radius-xs)',
                          background: selectedSize === size ? 'var(--primary-light)' : 'var(--bg-white)',
                          color: selectedSize === size ? 'var(--primary)' : 'var(--text-primary)',
                          fontWeight: 500,
                          fontSize: '13px',
                          cursor: 'pointer',
                          transition: 'all 0.2s',
                        }}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Variant Selection (for powered glasses) */}
              {product.variants?.length > 0 && (
                <div className="card" style={{ padding: 'var(--card-pad)' }}>
                  <h3 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '12px' }}>Select Variant</h3>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {product.variants.map((variant, idx) => (
                      <button
                        key={idx}
                        disabled={variant.stock === 0}
                        title={variant.stock === 0 ? 'Out of stock' : undefined}
                        onClick={() => setSelectedVariant(variant)}
                        style={{
                          padding: '8px 16px',
                          border: `2px solid ${selectedVariant === variant ? 'var(--primary)' : 'var(--border)'}`,
                          borderRadius: 'var(--radius-xs)',
                          background: selectedVariant === variant ? 'var(--primary-light)' : 'var(--bg-white)',
                          color: selectedVariant === variant ? 'var(--primary)' : 'var(--text-primary)',
                          fontWeight: 500,
                          fontSize: '13px',
                          cursor: variant.stock === 0 ? 'not-allowed' : 'pointer',
                          opacity: variant.stock === 0 ? 0.45 : 1,
                        }}
                      >
                        {variantLabel(variant, idx)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="card" style={{ padding: 'var(--card-pad)' }}>
                <h3 style={{ fontSize: '14px', fontWeight: 600, marginBottom: '12px' }}>Quantity</h3>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <button
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <FiMinus size={14} />
                  </button>
                  <span style={{ fontSize: '16px', fontWeight: 600, minWidth: '24px', textAlign: 'center' }}>
                    {quantity}
                  </span>
                  <button
                    onClick={() => setQuantity(Math.min(10, quantity + 1))}
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '50%',
                      border: '1px solid var(--border)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <FiPlus size={14} />
                  </button>
                </div>
              </div>

              {productUnsold ? (
                <div className="card" style={{ padding: '24px 20px', textAlign: 'center' }}>
                  <div style={{ fontSize: '15px', fontWeight: 600, marginBottom: '6px' }}>Not on sale right now</div>
                  <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '6px' }}>
                    {availability?.reasonWhenUnsellable ||
                      'This is in the Apna Optician catalogue, but no shop is currently selling it. Keep it on your wishlist and we will show it the moment a seller lists it.'}{' '}
                    {availability?.directoryDirect ? 'Sold directly by the manufacturer with full lab support.' : ''}
                  </p>
                  <button className="btn btn-outline" onClick={toggleWishlist}>
                    {wishlisted ? 'Saved to wishlist' : 'Save to wishlist'}
                  </button>
                </div>
              ) : (
                <div className="card" style={{ padding: 'var(--card-pad)', display: 'flex', gap: '12px' }}>
                  <button
                    className="btn btn-primary btn-lg"
                    style={{
                      flex: selectionBuyable ? 1 : 'none',
                      width: selectionBuyable ? 'auto' : '100%',
                      opacity: selectionBuyable ? 1 : 0.55,
                      cursor: selectionBuyable ? 'pointer' : 'not-allowed',
                    }}
                    onClick={handleAddToCart}
                  >
                    <FiShoppingCart /> {selectionBuyable ? 'Add to Cart' : 'Out of stock here'}
                  </button>
                  {product.category === 'eyeglasses' &&
                  selectionBuyable &&
                  (!availability ||
                    lensTypesOnTable === null ||
                    lensTypesOnTable.length > 0 ||
                    product.poweredOptionsAvailable === false) ? (
                    <button
                      className="btn btn-secondary btn-lg"
                      style={{ flex: 1 }}
                      onClick={() =>
                        navigate(`/product/${id}/lenses`, { state: { availableLensTypes: lensTypesOnTable } })
                      }
                    >
                      Choose Lenses
                    </button>
                  ) : selectionBuyable ? (
                    <button className="btn btn-secondary btn-lg" style={{ flex: 1 }} onClick={handleBuyNow}>
                      Buy Now
                    </button>
                  ) : (
                    <span
                      style={{
                        flex: 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '13px',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      {chosenCfg
                        ? 'This shop-less colour/size combo has no seller holding stock.'
                        : 'Try another colour or size above.'}
                    </span>
                  )}
                </div>
              )}

              <div className="card" style={{ padding: '16px 20px' }}>
                <div
                  style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', textAlign: 'center' }}
                >
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                    <FiTruck size={20} style={{ color: 'var(--primary)' }} />
                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>Free Delivery</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                    <FiShield size={20} style={{ color: 'var(--primary)' }} />
                    <span style={{ fontSize: '11px', color: 'var(--text-secondary)' }}>100% Genuine</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                    <FiRefreshCw
                      size={20}
                      style={{ color: product.isReturnable !== false ? 'var(--primary)' : 'var(--text-light)' }}
                    />
                    <span
                      style={{
                        fontSize: '11px',
                        color: product.isReturnable !== false ? 'var(--text-secondary)' : 'var(--text-light)',
                      }}
                    >
                      {product.isReturnable === false
                        ? 'Final sale'
                        : Number(product.returnWindowDays) > 0
                          ? `${product.returnWindowDays}-Day Return`
                          : '7-Day Return'}
                    </span>
                  </div>
                </div>
                {product.isExchangeable !== false && (
                  <div
                    style={{
                      marginTop: '12px',
                      paddingTop: '12px',
                      borderTop: '1px solid var(--border-light)',
                      textAlign: 'center',
                    }}
                  >
                    <span style={{ fontSize: '12px', color: 'var(--success)', fontWeight: 500 }}>
                      Exchange Available
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="card" style={{ marginBottom: '32px' }}>
            <div style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
              {['description', 'specifications', 'reviews'].map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  style={{
                    padding: '16px 24px',
                    fontSize: '14px',
                    fontWeight: activeTab === tab ? 600 : 400,
                    color: activeTab === tab ? 'var(--primary)' : 'var(--text-secondary)',
                    borderBottom: activeTab === tab ? '3px solid var(--primary)' : '3px solid transparent',
                    textTransform: 'capitalize',
                    cursor: 'pointer',
                    background: 'none',
                  }}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div style={{ padding: '24px' }}>
              {activeTab === 'description' && (
                <div>
                  <p style={{ fontSize: '14px', lineHeight: 1.7, color: 'var(--text-secondary)' }}>
                    {product.description || 'No description available.'}
                  </p>
                  {product.features?.length > 0 && (
                    <ul style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                      {product.features.map((feature, idx) => (
                        <li
                          key={idx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px',
                            fontSize: '14px',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          <FiCheck size={14} style={{ color: 'var(--success)', flexShrink: 0 }} />
                          {feature}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {activeTab === 'specifications' && (
                <div>
                  {product.specifications ? (
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                      <tbody>
                        {Object.entries(product.specifications).map(([key, value]) => (
                          <tr key={key} style={{ borderBottom: '1px solid var(--border-light)' }}>
                            <td
                              style={{
                                padding: '12px 16px',
                                fontSize: '14px',
                                fontWeight: 500,
                                color: 'var(--text-secondary)',
                                width: '30%',
                                background: 'var(--bg-page)',
                              }}
                            >
                              {key}
                            </td>
                            <td style={{ padding: '12px 16px', fontSize: '14px', color: 'var(--text-primary)' }}>
                              {value}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <p style={{ fontSize: '14px', color: 'var(--text-light)' }}>No specifications available.</p>
                  )}
                </div>
              )}

              {activeTab === 'reviews' && (
                <div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '200px 1fr',
                      gap: '32px',
                      marginBottom: '24px',
                      alignItems: 'start',
                    }}
                    className="ratings-summary-grid"
                  >
                    <div
                      style={{
                        textAlign: 'center',
                        padding: '20px',
                        border: '1px solid var(--border-light)',
                        borderRadius: 'var(--radius-md)',
                      }}
                    >
                      <p style={{ fontSize: '40px', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1 }}>
                        {avgRating.toFixed(1)}
                      </p>
                      <div style={{ display: 'flex', justifyContent: 'center', margin: '8px 0' }}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <FiStar
                            key={i}
                            size={16}
                            style={{ color: i < Math.round(avgRating) ? 'var(--warning)' : 'var(--border)' }}
                          />
                        ))}
                      </div>
                      <p style={{ fontSize: '13px', color: 'var(--text-light)' }}>{totalRatings} ratings</p>
                      <p style={{ fontSize: '13px', color: 'var(--text-light)' }}>{totalReviews} reviews</p>
                    </div>
                    <div>
                      {[5, 4, 3, 2, 1].map((star) => {
                        const count = ratingDistribution[5 - star];
                        const pct = totalRatings > 0 ? (count / totalRatings) * 100 : 0;
                        return (
                          <div
                            key={star}
                            style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '6px' }}
                          >
                            <span style={{ fontSize: '13px', fontWeight: 500, width: '16px', textAlign: 'right' }}>
                              {star}
                            </span>
                            <FiStar size={12} style={{ color: 'var(--warning)' }} />
                            <div
                              style={{
                                flex: 1,
                                height: '8px',
                                background: 'var(--bg-subtle)',
                                borderRadius: 'var(--radius-xs)',
                                overflow: 'hidden',
                              }}
                            >
                              <div
                                style={{
                                  width: `${pct}%`,
                                  height: '100%',
                                  background:
                                    star >= 4 ? 'var(--success)' : star === 3 ? 'var(--rating-gold)' : 'var(--danger)',
                                  borderRadius: 'var(--radius-xs)',
                                  transition: 'width 0.3s',
                                }}
                              />
                            </div>
                            <span
                              style={{
                                fontSize: '12px',
                                color: 'var(--text-light)',
                                width: '32px',
                                textAlign: 'right',
                              }}
                            >
                              {count}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {isAuthenticated && canReview && !showReviewForm && (
                    <button
                      onClick={() => setShowReviewForm(true)}
                      className="btn btn-outline"
                      style={{ marginBottom: '20px' }}
                    >
                      <FiStar size={14} /> Rate this Product
                    </button>
                  )}

                  {showReviewForm && (
                    <div
                      style={{
                        background: 'var(--bg-primary)',
                        padding: '20px',
                        borderRadius: 'var(--radius-md)',
                        marginBottom: '20px',
                      }}
                    >
                      <h4 style={{ fontSize: '15px', fontWeight: 600, marginBottom: '12px' }}>Write a Review</h4>
                      <div style={{ marginBottom: '12px' }}>
                        <p style={{ fontSize: '13px', marginBottom: '6px' }}>Your Rating</p>
                        <div style={{ display: 'flex', gap: '4px' }}>
                          {[1, 2, 3, 4, 5].map((star) => (
                            <button
                              key={star}
                              onClick={() => setReviewRating(star)}
                              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '2px' }}
                            >
                              <FiStar
                                size={24}
                                style={{
                                  color: star <= reviewRating ? 'var(--warning)' : 'var(--border)',
                                  fill: star <= reviewRating ? 'var(--warning)' : 'none',
                                }}
                              />
                            </button>
                          ))}
                        </div>
                      </div>
                      <div style={{ marginBottom: '12px' }}>
                        <p style={{ fontSize: '13px', marginBottom: '6px' }}>Your Review</p>
                        <textarea
                          className="input"
                          rows={3}
                          placeholder="Share your experience with this product..."
                          value={reviewText}
                          onChange={(e) => setReviewText(e.target.value)}
                          style={{ width: '100%', resize: 'vertical' }}
                        />
                      </div>
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button onClick={handleSubmitReview} className="btn btn-primary" disabled={reviewLoading}>
                          {reviewLoading ? 'Submitting...' : 'Submit Review'}
                        </button>
                        <button
                          onClick={() => {
                            setShowReviewForm(false);
                            setReviewRating(0);
                            setReviewText('');
                          }}
                          className="btn btn-outline"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {ratings.length > 0 ? (
                    <>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
                        {(showAllReviews ? ratings : ratings.slice(0, 5)).map((review, idx) => (
                          <div
                            key={idx}
                            style={{ borderBottom: '1px solid var(--border-light)', paddingBottom: '16px' }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '8px' }}>
                              <div
                                style={{
                                  width: '32px',
                                  height: '32px',
                                  borderRadius: '50%',
                                  background: 'var(--primary-light)',
                                  color: 'var(--primary)',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: '13px',
                                  fontWeight: 600,
                                }}
                              >
                                {review.user?.name?.charAt(0)?.toUpperCase() || review.user?.avatar || (
                                  <FiUser size={14} />
                                )}
                              </div>
                              <div>
                                <p style={{ fontSize: '14px', fontWeight: 500 }}>
                                  {review.user?.name || 'Verified Buyer'}
                                </p>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                  <div style={{ display: 'flex', gap: '2px' }}>
                                    {Array.from({ length: 5 }).map((_, i) => (
                                      <FiStar
                                        key={i}
                                        size={10}
                                        style={{ color: i < review.rating ? 'var(--warning)' : 'var(--border)' }}
                                      />
                                    ))}
                                  </div>
                                  <span style={{ fontSize: '11px', color: 'var(--text-light)' }}>
                                    {new Date(review.createdAt).toLocaleDateString('en-IN', {
                                      day: 'numeric',
                                      month: 'short',
                                      year: 'numeric',
                                    })}
                                  </span>
                                </div>
                              </div>
                            </div>
                            {review.review && (
                              <p
                                style={{
                                  fontSize: '14px',
                                  color: 'var(--text-secondary)',
                                  lineHeight: 1.6,
                                  marginLeft: '42px',
                                }}
                              >
                                {review.review}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                      {ratings.length > 5 && (
                        <button
                          onClick={() => setShowAllReviews(!showAllReviews)}
                          style={{
                            marginTop: '16px',
                            color: 'var(--primary)',
                            fontSize: '14px',
                            fontWeight: 500,
                            display: 'flex',
                            alignItems: 'center',
                            gap: '4px',
                            cursor: 'pointer',
                            background: 'none',
                          }}
                        >
                          {showAllReviews ? 'Show Less' : `View All ${ratings.length} Reviews`}
                          {showAllReviews ? <FiChevronUp /> : <FiChevronDown />}
                        </button>
                      )}
                    </>
                  ) : (
                    <p style={{ fontSize: '14px', color: 'var(--text-light)' }}>
                      No reviews yet. Be the first to review!
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {relatedProducts.length > 0 && (
            <section style={{ marginBottom: '32px' }}>
              <h2 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '16px' }}>Similar Products</h2>
              <div className="pgrid">
                {relatedProducts
                  .filter((p) => p._id !== product._id)
                  .slice(0, 5)
                  .map((p) => (
                    <ProductCard key={p._id} product={p} />
                  ))}
              </div>
            </section>
          )}

          {otherBrandProducts.length > 0 && (
            <section style={{ marginBottom: '32px' }}>
              <h2 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '16px' }}>Browse from Other Brands</h2>
              <div className="pgrid">
                {otherBrandProducts.slice(0, 5).map((p) => (
                  <ProductCard key={p._id} product={p} />
                ))}
              </div>
            </section>
          )}

          {brandCards.length > 0 && (
            <section style={{ marginBottom: '32px' }}>
              <h2 style={{ fontSize: '20px', fontWeight: 700, marginBottom: '16px' }}>Browse by Brand</h2>
              <div
                style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '12px' }}
              >
                {brandCards.slice(0, 8).map((brand, idx) => (
                  <Link
                    key={idx}
                    to={`/brands/${brand.name || brand}`}
                    className="card"
                    style={{
                      padding: 'var(--card-pad)',
                      textAlign: 'center',
                      textDecoration: 'none',
                      transition: 'box-shadow 0.2s',
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        width: '48px',
                        height: '48px',
                        borderRadius: '50%',
                        background: 'var(--primary-light)',
                        color: 'var(--primary)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: '18px',
                        fontWeight: 700,
                        margin: '0 auto 8px',
                      }}
                    >
                      {(typeof brand === 'string' ? brand : brand.name).charAt(0).toUpperCase()}
                    </div>
                    <p style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-primary)' }}>
                      {typeof brand === 'string' ? brand : brand.name}
                    </p>
                    {brand.count !== undefined && (
                      <p style={{ fontSize: '11px', color: 'var(--text-light)', marginTop: '2px' }}>
                        {brand.count} products
                      </p>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
      <Footer />
      <style>{`
        @media (max-width: 768px) {
          .product-detail-grid {
            grid-template-columns: 1fr !important;
          }
          .ratings-summary-grid {
            grid-template-columns: 1fr !important;
          }
        }
      `}</style>
    </div>
  );
};

export default ProductDetails;
