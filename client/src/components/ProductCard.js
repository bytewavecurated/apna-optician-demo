import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FiHeart, FiShoppingCart, FiStar, FiColumns } from 'react-icons/fi';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import toast from 'react-hot-toast';
import CardImage from './CardImage.jsx';
import { COMPARE_KEY } from '../services/storageKeys';

const styles = {
  card: {
    background: 'var(--bg-white)',
    borderRadius: 'var(--radius-xs)',
    border: '1px solid var(--border)',
    overflow: 'hidden',
    transition: 'box-shadow 0.2s, transform 0.2s',
    cursor: 'pointer',
    position: 'relative',
    fontFamily: 'var(--font-body)',
    display: 'flex',
    flexDirection: 'column',
    height: '100%',
  },
  cardHover: {
    boxShadow: 'var(--shadow-lg)',
    transform: 'translateY(-2px)',
  },
  imageWrap: {
    position: 'relative',
    height: '200px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '16px',
    background: 'var(--bg-page)',
    overflow: 'hidden',
  },
  image: {
    maxWidth: '100%',
    maxHeight: '100%',
    objectFit: 'contain',
  },
  wishlistBtn: {
    position: 'absolute',
    top: '8px',
    right: '8px',
    background: 'var(--bg-white)',
    border: '1px solid var(--border)',
    borderRadius: '50%',
    width: '32px',
    height: '32px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transition: 'all 0.2s',
    zIndex: 2,
  },
  body: {
    padding: '12px 16px 16px',
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
  },
  brand: {
    fontSize: '14px',
    fontWeight: 700,
    color: 'var(--text-primary)',
    marginBottom: '4px',
    textTransform: 'uppercase',
    letterSpacing: '0.3px',
  },
  title: {
    fontSize: '14px',
    color: 'var(--text-secondary)',
    lineHeight: '1.4',
    marginBottom: '8px',
    display: '-webkit-box',
    WebkitLineClamp: 2,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    minHeight: '39px',
  },
  ratingWrap: {
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    marginBottom: '8px',
  },
  ratingBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '3px',
    background: 'var(--success)',
    color: 'var(--text-white)',
    padding: '2px 6px',
    borderRadius: 'var(--radius-xs)',
    fontSize: '12px',
    fontWeight: 600,
  },
  ratingCount: {
    fontSize: '12px',
    color: 'var(--text-light)',
  },
  priceWrap: {
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    flexWrap: 'wrap',
    marginTop: 'auto',
  },
  price: {
    fontSize: '18px',
    fontWeight: 700,
    color: 'var(--text-primary)',
  },
  originalPrice: {
    fontSize: '14px',
    color: 'var(--text-light)',
    textDecoration: 'line-through',
  },
  discount: {
    fontSize: '13px',
    color: 'var(--success)',
    fontWeight: 600,
  },
  addToCart: {
    position: 'absolute',
    bottom: '0',
    left: '0',
    right: '0',
    background: 'var(--warning)',
    color: 'var(--text-white)',
    border: 'none',
    padding: '10px',
    fontSize: '14px',
    fontWeight: 600,
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: '8px',
    transition: 'transform 0.3s, opacity 0.3s',
    transform: 'translateY(100%)',
    opacity: 0,
  },
  addToCartVisible: {
    transform: 'translateY(0)',
    opacity: 1,
  },
  compareBtn: {
    position: 'absolute',
    top: '8px',
    left: '8px',
    background: 'var(--bg-white)',
    border: '1px solid var(--border)',
    borderRadius: '50%',
    width: '32px',
    height: '32px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transition: 'all 0.2s',
    zIndex: 2,
  },
};

export default function ProductCard({ product }) {
  const [hovered, setHovered] = useState(false);
  const [wishlisted, setWishlisted] = useState(false);
  const { isAuthenticated } = useAuth();
  const { addToCart } = useCart();
  const navigate = useNavigate();

  if (!product) return null;

  const {
    _id,
    id = _id,
    brand = 'Unknown Brand',
    title = 'Eyewear Product',
    image = product.images?.[0] || '/assets/face-1.svg',
    price = 999,
    originalPrice = 1999,
    rating = 4.2,
    ratingCount = 124,
    stock,
    discountedPrice,
  } = product;

  // The API sends `discountedPrice`; `originalPrice` is only a fallback.
  const selling = discountedPrice || price;
  const list = Math.max(originalPrice || 0, selling);
  const discount = list > selling ? Math.round(((list - selling) / list) * 100) : 0;
  // Low-stock urgency is only shown when the number is real.
  const lowStock = typeof stock === 'number' && stock > 0 && stock <= 5;
  const soldOut = stock === 0;

  const handleWishlistClick = (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isAuthenticated) {
      toast.error('Please login to add items to wishlist');
      navigate('/login');
      return;
    }

    setWishlisted(!wishlisted);
    toast.success(wishlisted ? 'Removed from wishlist' : 'Added to wishlist');
  };

  const handleAddToCart = (e) => {
    e.preventDefault();
    e.stopPropagation();

    if (!isAuthenticated) {
      toast.error('Please login to add items to cart');
      navigate('/login');
      return;
    }

    addToCart(product);
  };

  const handleCompare = (e) => {
    e.preventDefault();
    e.stopPropagation();

    // Get current compare list from localStorage
    const compareList = JSON.parse(localStorage.getItem(COMPARE_KEY) || '[]');

    // Check if product already in compare list
    if (compareList.find((p) => p._id === (id || _id))) {
      toast.error('Product already in comparison');
      return;
    }

    // Check if compare list is full
    if (compareList.length >= 4) {
      toast.error('Maximum 4 products can be compared');
      return;
    }

    // Add product to compare list
    compareList.push({ _id: id || _id, name: title, brand, image, price });
    localStorage.setItem(COMPARE_KEY, JSON.stringify(compareList));

    toast.success('Added to comparison');
  };

  return (
    <Link
      className="p-card"
      to={`/product/${id || _id}`}
      style={{
        ...styles.card,
        ...(hovered ? styles.cardHover : {}),
        textDecoration: 'none',
        color: 'inherit',
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="p-imgwrap" style={styles.imageWrap}>
        <CardImage src={image} alt={title} style={styles.image} imgStyle={styles.image} />
        <button
          style={styles.compareBtn}
          onClick={handleCompare}
          aria-label="Compare product"
          title="Add to comparison"
        >
          <FiColumns size={16} color="var(--text-secondary)" />
        </button>
        <button
          style={{
            ...styles.wishlistBtn,
            color: wishlisted ? 'var(--danger)' : 'var(--text-light)',
          }}
          onClick={handleWishlistClick}
          aria-label="Add to wishlist"
        >
          <FiHeart size={16} fill={wishlisted ? '#ff4747' : 'none'} />
        </button>
      </div>

      <div data-pc-body="1" style={styles.body}>
        <div style={styles.brand}>{brand}</div>
        <div style={styles.title}>{title}</div>

        <div style={styles.ratingWrap}>
          <span style={styles.ratingBadge}>
            {rating.toFixed(1)} <FiStar size={10} fill="#fff" />
          </span>
          <span style={styles.ratingCount}>({ratingCount.toLocaleString()})</span>
        </div>

        <div style={styles.priceWrap}>
          <span className="price-mono" style={styles.price}>
            ₹{selling.toLocaleString()}
          </span>
          {discount > 0 && (
            <>
              <span className="price-mono" style={styles.originalPrice}>
                ₹{list.toLocaleString()}
              </span>
              <span style={styles.discount}>{discount}% off</span>
            </>
          )}
        </div>
        {soldOut ? (
          <p style={{ margin: '6px 0 0', fontSize: 12, fontWeight: 700, color: 'var(--danger)' }}>
            Currently unavailable
          </p>
        ) : lowStock ? (
          <p style={{ margin: '6px 0 0', fontSize: 12, fontWeight: 600, color: 'var(--warning)' }}>Only {stock} left</p>
        ) : null}
      </div>

      <button
        style={{
          ...styles.addToCart,
          ...(hovered ? styles.addToCartVisible : {}),
        }}
        onClick={handleAddToCart}
      >
        <FiShoppingCart /> Add to Cart
      </button>
    </Link>
  );
}
