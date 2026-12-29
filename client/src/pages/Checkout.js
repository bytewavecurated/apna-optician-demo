import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { FiMapPin, FiCreditCard, FiCheck } from 'react-icons/fi';
import { motion } from 'framer-motion';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { orders, payment, coupons, auth } from '../services/api';
import Header from '../components/Header';
import Footer from '../components/Footer';
import toast from 'react-hot-toast';
import { analyticsTrack } from '../services/analytics';

const Checkout = () => {
  const { items, subtotal, deliveryCharges, discount, total, coupon, clearCart, removeCoupon, applyCoupon } = useCart();
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(1);
  const [couponCode, setCouponCode] = useState('');
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [processing, setProcessing] = useState(false);
  /*
   * Age-verification sheet: opened when POST /orders answers 428 (dob_required
   * or guardian_consent_required). It collects exactly what the server's
   * /auth/dob route expects; once saved, the placement the customer already
   * pressed for happens automatically - compliance should interrupt once, with
   * a form, not twice, with explanations.
   */
  const [ageGate, setAgeGate] = useState(null);
  const [ageForm, setAgeForm] = useState({ dob: '', guardianName: '', guardianEmail: '', guardianConsent: false });
  const [ageBusy, setAgeBusy] = useState(false);
  const ageOfIso = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return null;
    const d = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d > new Date()) return null;
    let a = new Date().getUTCFullYear() - d.getUTCFullYear();
    const n = new Date();
    const passed =
      n.getUTCMonth() > d.getUTCMonth() || (n.getUTCMonth() === d.getUTCMonth() && n.getUTCDate() >= d.getUTCDate());
    if (!passed) a -= 1;
    return a >= 0 && a < 130 ? a : null;
  };

  const [address, setAddress] = useState({
    fullName: user?.name || '',
    phone: user?.phone || '',
    addressLine: user?.address?.addressLine || '',
    city: user?.address?.city || '',
    state: user?.address?.state || '',
    pincode: user?.address?.pincode || '',
  });

  const [savedAddresses, setSavedAddresses] = useState([]);
  const [saveThisAddress, setSaveThisAddress] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const loadSaved = async () => {
      try {
        const res = await auth.getAddresses();
        if (!cancelled) setSavedAddresses(res.data.addresses || []);
      } catch (e) {
        if (!cancelled) setSavedAddresses([]);
      }
    };
    if (isAuthenticated) loadSaved();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated]);

  // Same rule as services/prescriptionGate.js, so the shopper is asked for the
  // prescription before hitting a refusal at the last step instead of after.
  /*
   * Declared before anything reads them. The rule and the loader below touch
   * these during the first render, and with the declarations after them the whole
   * page threw "Cannot access before initialization" — every checkout fell into
   * the error boundary, which a green build ships perfectly happily.
   */
  const [prescriptions, setPrescriptions] = useState([]);
  const [prescriptionId, setPrescriptionId] = useState('');

  // Mirrors services/prescriptionGate.js, including powers that reading-glass
  // variants carry as their size ("+1.00").
  const signedNumber = (value) => {
    const raw = String(value ?? '').trim();
    if (!raw) return null;
    if (!/^[+-]?\d*\.?\d+$/.test(raw.replace(/\s/g, ''))) return null;
    const n = Number(raw.replace(/[^0-9.+-]/g, ''));
    return Number.isFinite(n) ? n : null;
  };
  const lineNeedsPrescription = (item) => {
    const v = (item && item.variant) || {};
    const power = signedNumber(v.power);
    const cyl = signedNumber(v.cyl);
    const size = signedNumber(v.size);
    if ((power !== null && power !== 0) || (cyl !== null && cyl !== 0) || (size !== null && size !== 0)) return true;
    return ['single vision', 'bifocal', 'progressive'].includes(String(v.lensType || '').toLowerCase());
  };
  const needsPrescription = items.some(lineNeedsPrescription);
  const approvedPrescriptions = prescriptions.filter((rx) => rx.verificationStatus === 'approved');
  const unapprovedCount = prescriptions.length - approvedPrescriptions.length;

  useEffect(() => {
    if (!needsPrescription) return undefined;
    let alive = true;
    auth
      .getPrescriptions()
      .then((res) => {
        if (!alive) return;
        const list = res.data.prescriptions || [];
        setPrescriptions(list);
        /*
         * The active-prescription prefill (RECOMMENDATIONS #1): one flagged
         * default, or the most recent approved one by date. A returning buyer
         * who verified an Rx no longer re-selects it every order; they can
         * still change it below and it is their choice that ships.
         */
        if (!prescriptionId) {
          const approved = list.filter((rx) => rx.verificationStatus === 'approved');
          const def =
            approved.find((rx) => rx.isDefault) ||
            approved.slice().sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))[0];
          if (def) setPrescriptionId(def._id);
        }
      })
      .catch(() => {
        if (alive) setPrescriptions([]);
      });
    return () => {
      alive = false;
    };
  }, [needsPrescription]);

  const [paymentMethod, setPaymentMethod] = useState('online');
  const [acceptCod, setAcceptCod] = useState(false);
  /*
   * The bill comes from the server.
   *
   * The panel used to add up cart values itself, and it had already fallen
   * behind: the order route charges a 2% platform fee that this screen never
   * showed, and now a cash-on-delivery handling charge on top. A total the
   * browser computes is a promise the browser cannot keep - so checkout asks
   * `/orders/quote`, which prices the order with the same function that will
   * create it. The old arithmetic stays only as what is displayed while that
   * request is in flight or has failed.
   */
  const [quote, setQuote] = useState(null);

  if (!isAuthenticated) {
    navigate('/login');
    return null;
  }

  if (items.length === 0) {
    navigate('/cart');
    return null;
  }

  useEffect(() => {
    let cancelled = false;
    const lines = (items || [])
      .map((item) => ({
        product: item.product?._id || item.product,
        quantity: item.quantity,
        // the cart's configured lens travels as CONFIG only; /orders/quote
        // re-prices it with the server's own lens table (never this object's
        // any price field), and POST /orders snapshots from the cart anyway
        ...(item.lensConfig ? { lens: item.lensConfig } : {}),
      }))
      .filter((l) => l.product && l.quantity > 0);
    if (!lines.length) {
      setQuote(null);
      return undefined;
    }
    const timer = setTimeout(() => {
      orders
        .quote({
          items: lines,
          paymentMethod,
          couponCode: coupon?.code || '',
        })
        .then((res) => {
          if (!cancelled) setQuote(res.data?.quote || null);
        })
        .catch(() => {
          if (!cancelled) setQuote(null);
        });
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [items, paymentMethod, coupon]);

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) return;
    setApplyingCoupon(true);
    try {
      // cart lines go along so a category/brand-scoped voucher is quoted on
      // the matching items only (the server re-reads prices itself; this is
      // an id list, not an amount claim); without them the server refuses
      // to quote and says needsCart.
      const lines = items.map((i) => ({
        product: (i.product?._id || i.productId || i.product || '').toString(),
        quantity: i.quantity,
      }));
      const res = await coupons.validate(couponCode.trim(), subtotal, lines);
      // Server answers { success, message, coupon: { code, discountType, discountValue, discount } }
      const applied = res.data.coupon || res.data.data || res.data;
      applyCoupon(applied);
      toast.success(`Coupon applied! You saved ₹${applied.discount ?? ''}`.trim());
    } catch (err) {
      toast.error(err.response?.data?.message || 'Invalid coupon code');
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleAddressSubmit = async (e) => {
    e.preventDefault();
    if (
      !address.fullName ||
      !address.phone ||
      !address.addressLine ||
      !address.city ||
      !address.state ||
      !address.pincode
    ) {
      toast.error('Please fill all address fields');
      return;
    }
    if (!/^\d{6}$/.test(address.pincode)) {
      toast.error('Enter a valid 6-digit pincode');
      return;
    }
    // Keep the account's address book in sync so the next checkout is faster.
    if (isAuthenticated && saveThisAddress) {
      try {
        const all = [...savedAddresses];
        const dup = all.find((a) => a.pincode === address.pincode && a.street === address.addressLine);
        if (!dup) {
          all.push({
            name: address.fullName,
            phone: address.phone,
            street: address.addressLine,
            city: address.city,
            state: address.state,
            pincode: address.pincode,
            isDefault: all.length === 0,
          });
          await auth.updateProfile({ addresses: all });
          setSavedAddresses(all);
        }
      } catch (saveErr) {
        console.error('Could not save address:', saveErr);
      }
    }

    setStep(2);
  };

  // The API contract: items[].product and shippingAddress.{name,street,...}
  const buildOrderPayload = () => ({
    items: items.map((i) => ({
      product: i.product._id,
      quantity: i.quantity,
      variant: i.variant || undefined,
    })),
    shippingAddress: {
      name: address.fullName,
      phone: address.phone,
      street: address.addressLine,
      city: address.city,
      state: address.state,
      pincode: address.pincode,
      country: address.country || 'India',
    },
    couponCode: coupon?.code,
    prescriptionId: prescriptionId || undefined,
  });

  const handlePlaceOrder = async () => {
    if (needsPrescription && !prescriptionId) {
      // Refused here rather than at the gateway: a shopper who has just entered
      // card details should not learn about a missing prescription on the next
      // screen. The server still decides on its own.
      toast.error('Choose the prescription these lenses will be ground to');
      return;
    }
    setProcessing(true);
    try {
      if (quote?.deferred && !acceptCod) {
        throw new Error('Please tick the cash on delivery agreement to continue.');
      }
      if (paymentMethod === 'online' && !quote?.deferred) {
        // 1. Create the real orders first; a mixed cart splits into one
        //    order per seller.
        const created = await orders.create({ ...buildOrderPayload(), paymentMethod: 'razorpay' });
        const createdOrders = ((created.data && created.data.orders) || []).filter(Boolean);
        const orderIds = createdOrders.map((o) => o._id);
        if (!orderIds.length) throw new Error('We could not create your order. Please try again.');

        // 2. Ask the gateway for a payment order for this checkout.
        const orderRes = await payment.createOrder({ amount: total, receipt: orderIds[0], orderIds });
        const payload = orderRes.data || {};
        const razorpayOrderId = payload.orderId;
        const keyId = payload.key || payload.razorpayKeyId;
        if (!razorpayOrderId || !keyId) {
          throw new Error(
            payload.message || 'Payment gateway is unavailable. Choose cash on delivery or try again shortly.'
          );
        }

        if (!window.Razorpay) {
          throw new Error('Payment gateway did not load. Check your connection, or choose cash on delivery.');
        }

        const rzp = new window.Razorpay({
          key: keyId,
          amount: payload.amount || Math.round(total * 100),
          currency: payload.currency || 'INR',
          name: 'Apna Optician',
          order_id: razorpayOrderId,
          prefill: { name: address.fullName, contact: address.phone },
          theme: { color: '#0586c8' },
          handler: async (response) => {
            try {
              // 3. Settle exactly the orders this payment covered.
              await payment.verify({
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
                orderIds,
              });
              analyticsTrack('order_completed');
              toast.success('Order placed successfully!');
              clearCart();
              navigate('/orders');
            } catch (verifyErr) {
              console.error(verifyErr);
              toast.error(
                'Payment was captured but the order could not be confirmed. Contact support with your payment ID.'
              );
            }
          },
        });
        rzp.on('payment.failed', () => toast.error('Payment failed. Your order is still awaiting payment.'));
        rzp.open();
      } else {
        await orders.create({ ...buildOrderPayload(), paymentMethod: 'cod', acceptCodDefault: acceptCod });
        analyticsTrack('order_completed');
        toast.success('Order placed successfully!');
        clearCart();
        navigate('/orders');
      }
    } catch (err) {
      console.error(err);
      const d = err.response && err.response.data;
      if (
        err.response &&
        err.response.status === 428 &&
        (d.code === 'dob_required' || d.code === 'guardian_consent_required')
      ) {
        setAgeGate({ code: d.code, message: d.message || 'A date of birth is required to place an order.' });
      } else {
        toast.error((d && d.message) || err.message || 'Failed to place order');
      }
    } finally {
      setProcessing(false);
    }
  };

  const saveAgeAndRetry = async () => {
    setAgeBusy(true);
    try {
      await auth.setDob({
        dob: ageForm.dob,
        ...(ageForm.guardianName ? { guardianName: ageForm.guardianName } : {}),
        ...(ageForm.guardianEmail ? { guardianEmail: ageForm.guardianEmail } : {}),
        ...(ageForm.guardianConsent ? { guardianConsent: true } : {}),
      });
      setAgeGate(null);
      setAgeForm({ dob: '', guardianName: '', guardianEmail: '', guardianConsent: false });
      handlePlaceOrder();
    } catch (e2) {
      const d2 = e2.response && e2.response.data;
      toast.error((d2 && d2.message) || 'Could not save the date of birth.');
    } finally {
      setAgeBusy(false);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <Header />
      <main style={{ flex: 1, background: 'var(--bg-primary)' }}>
        <div className="container" style={{ paddingTop: '16px', paddingBottom: '32px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              marginBottom: '24px',
              padding: '16px',
              background: 'var(--bg-white)',
              borderRadius: 'var(--radius-md)',
            }}
          >
            {[
              { num: 1, label: 'Address' },
              { num: 2, label: 'Payment' },
              { num: 3, label: 'Summary' },
            ].map((s, idx) => (
              <React.Fragment key={s.num}>
                {idx > 0 && (
                  <div
                    style={{ flex: 1, height: '2px', background: step >= s.num ? 'var(--primary)' : 'var(--border)' }}
                  />
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <div
                    style={{
                      width: '28px',
                      height: '28px',
                      borderRadius: '50%',
                      background: step >= s.num ? 'var(--primary)' : 'var(--border)',
                      color: step >= s.num ? 'var(--text-white)' : 'var(--text-light)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '12px',
                      fontWeight: 700,
                    }}
                  >
                    {step > s.num ? <FiCheck /> : s.num}
                  </div>
                  <span
                    style={{
                      fontSize: '13px',
                      fontWeight: step === s.num ? 600 : 400,
                      color: step >= s.num ? 'var(--primary)' : 'var(--text-light)',
                    }}
                  >
                    {s.label}
                  </span>
                </div>
              </React.Fragment>
            ))}
          </div>

          <div
            style={{ display: 'grid', gridTemplateColumns: '1fr 350px', gap: '16px', alignItems: 'start' }}
            className="checkout-grid"
          >
            <div>
              {step === 1 && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="card"
                  style={{ padding: 'var(--card-pad)' }}
                >
                  <h2
                    style={{
                      fontSize: '18px',
                      fontWeight: 600,
                      marginBottom: '20px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <FiMapPin /> Delivery Address
                  </h2>
                  {savedAddresses.length > 0 && (
                    <div style={{ marginBottom: 20 }}>
                      <p className="eyebrow" style={{ marginBottom: 8 }}>
                        Saved addresses
                      </p>
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                          gap: 12,
                        }}
                      >
                        {savedAddresses.map((sa, i) => {
                          const selected =
                            address.fullName === sa.name &&
                            address.pincode === sa.pincode &&
                            address.addressLine === sa.street;
                          return (
                            <button
                              type="button"
                              key={sa._id || i}
                              onClick={() =>
                                setAddress({
                                  ...address,
                                  fullName: sa.name || address.fullName,
                                  phone: sa.phone || address.phone,
                                  addressLine: sa.street,
                                  city: sa.city,
                                  state: sa.state,
                                  pincode: sa.pincode,
                                })
                              }
                              className="chip"
                              style={{
                                justifyContent: 'flex-start',
                                alignItems: 'flex-start',
                                flexDirection: 'column',
                                gap: 2,
                                textAlign: 'left',
                                borderColor: selected ? 'var(--brand)' : 'var(--border)',
                                background: selected ? 'var(--brand-tint)' : 'var(--bg-white)',
                                padding: '12px 14px',
                              }}
                            >
                              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                                {sa.name}
                                {sa.isDefault ? ' - Default' : ''}
                              </span>
                              <span
                                style={{
                                  fontSize: 12,
                                  fontWeight: 500,
                                  color: 'var(--text-secondary)',
                                  whiteSpace: 'normal',
                                }}
                              >
                                {sa.street}, {sa.city} {sa.pincode}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <form
                    onSubmit={handleAddressSubmit}
                    style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}
                  >
                    <div className="input-group" style={{ gridColumn: 'span 2' }}>
                      <label>Full Name</label>
                      <input
                        className="input"
                        value={address.fullName}
                        onChange={(e) => setAddress({ ...address, fullName: e.target.value })}
                        placeholder="Enter full name"
                      />
                    </div>
                    <div className="input-group">
                      <label>Phone Number</label>
                      <input
                        className="input"
                        value={address.phone}
                        onChange={(e) => setAddress({ ...address, phone: e.target.value })}
                        placeholder="10-digit number"
                      />
                    </div>
                    <div className="input-group">
                      <label>Pincode</label>
                      <input
                        className="input"
                        value={address.pincode}
                        onChange={(e) => setAddress({ ...address, pincode: e.target.value })}
                        placeholder="6-digit pincode"
                      />
                    </div>
                    <div className="input-group" style={{ gridColumn: 'span 2' }}>
                      <label>Address</label>
                      <textarea
                        className="input"
                        rows={3}
                        value={address.addressLine}
                        onChange={(e) => setAddress({ ...address, addressLine: e.target.value })}
                        placeholder="House no., building, street, area"
                      />
                    </div>
                    <div className="input-group">
                      <label>City</label>
                      <input
                        className="input"
                        value={address.city}
                        onChange={(e) => setAddress({ ...address, city: e.target.value })}
                        placeholder="City"
                      />
                    </div>
                    <div className="input-group">
                      <label>State</label>
                      <input
                        className="input"
                        value={address.state}
                        onChange={(e) => setAddress({ ...address, state: e.target.value })}
                        placeholder="State"
                      />
                    </div>
                    <div style={{ gridColumn: 'span 2' }}>
                      {isAuthenticated && (
                        <label
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            fontSize: 13,
                            color: 'var(--text-secondary)',
                            gridColumn: 'span 2',
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={saveThisAddress}
                            onChange={(e) => setSaveThisAddress(e.target.checked)}
                          />
                          Save this address for future orders
                        </label>
                      )}
                      <button type="submit" className="btn btn-primary btn-lg">
                        Deliver Here
                      </button>
                    </div>
                  </form>
                </motion.div>
              )}

              {step === 2 && needsPrescription && (
                <div className="card" style={{ padding: 18, marginBottom: 4 }}>
                  <h3 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 6px' }}>Prescription for these lenses</h3>
                  <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
                    This basket has lenses ground to your prescription, so our opticians must have checked the numbers
                    before the order can be placed.
                  </p>
                  <select
                    className="input"
                    aria-label="Select prescription"
                    value={prescriptionId}
                    onChange={(e) => setPrescriptionId(e.target.value)}
                    style={{ maxWidth: 480 }}
                  >
                    <option value="">Select a verified prescription</option>
                    {approvedPrescriptions.map((rx) => (
                      <option key={rx._id} value={rx._id}>
                        {(rx.patientName || user?.name || 'Prescription') +
                          (rx.isDefault ? ' · ACTIVE' : '') +
                          (rx.createdAt ? ' · ' + new Date(rx.createdAt).toLocaleDateString('en-IN') : '') +
                          (rx.fileUrl ? ' · document on file' : ' · typed numbers')}
                      </option>
                    ))}
                  </select>
                  {prescriptionId && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await auth.setDefaultPrescription(prescriptionId);
                          setPrescriptions(res.data?.prescriptions || prescriptions);
                          toast.success('This prescription is now your active one.');
                        } catch (err) {
                          toast.error(err?.response?.data?.message || 'Could not set the active prescription.');
                        }
                      }}
                      style={{
                        marginLeft: 10,
                        fontSize: 13,
                        color: 'var(--primary)',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        textDecoration: 'underline',
                      }}
                    >
                      Make this my active prescription
                    </button>
                  )}
                  {approvedPrescriptions.length === 0 && (
                    <p style={{ margin: '10px 0 0', fontSize: 13, color: 'var(--danger)' }}>
                      No approved prescription is on your account yet. Upload one and it is normally reviewed within a
                      few hours.
                    </p>
                  )}
                  {unapprovedCount > 0 && (
                    <p style={{ margin: '10px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
                      {unapprovedCount} prescription{unapprovedCount === 1 ? '' : 's'} on your account{' '}
                      {unapprovedCount === 1 ? 'is' : 'are'} still with our opticians or were not accepted, so{' '}
                      {unapprovedCount === 1 ? 'it cannot' : 'they cannot'} be used for this order.
                    </p>
                  )}
                  <Link
                    to="/prescription"
                    className="btn btn-outline"
                    style={{ alignSelf: 'flex-start', marginTop: 12 }}
                  >
                    Upload a prescription
                  </Link>
                </div>
              )}

              {step === 2 && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="card"
                  style={{ padding: 'var(--card-pad)' }}
                >
                  <h2
                    style={{
                      fontSize: '18px',
                      fontWeight: 600,
                      marginBottom: '20px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                    }}
                  >
                    <FiCreditCard /> Payment Method
                  </h2>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {[
                      { id: 'online', label: 'Online Payment', desc: 'UPI, Cards, Net Banking, Wallets' },
                      {
                        id: 'cod',
                        label: 'Cash on Delivery',
                        desc: 'Pay when your order arrives - adds a flat ₹39 handling charge, not refunded on returns',
                      },
                    ].map((method) => (
                      <label
                        key={method.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '12px',
                          padding: '16px',
                          border: `2px solid ${paymentMethod === method.id ? 'var(--primary)' : 'var(--border)'}`,
                          borderRadius: 'var(--radius-md)',
                          cursor: 'pointer',
                          background: paymentMethod === method.id ? 'var(--primary-light)' : 'var(--bg-white)',
                        }}
                      >
                        <input
                          type="radio"
                          name="payment"
                          value={method.id}
                          checked={paymentMethod === method.id}
                          onChange={() => setPaymentMethod(method.id)}
                          style={{ accentColor: 'var(--primary)' }}
                        />
                        <div>
                          <div style={{ fontSize: '15px', fontWeight: 500 }}>{method.label}</div>
                          <div style={{ fontSize: '13px', color: 'var(--text-light)' }}>{method.desc}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
                    <button onClick={() => setStep(1)} className="btn btn-outline">
                      Back
                    </button>
                    <button onClick={() => setStep(3)} className="btn btn-primary">
                      Continue
                    </button>
                  </div>
                </motion.div>
              )}

              {step === 3 && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="card receipt-card"
                  style={{ padding: 'var(--card-pad)' }}
                >
                  <h2 style={{ fontSize: '18px', fontWeight: 600, marginBottom: '20px' }}>Order Summary</h2>
                  <div
                    style={{
                      marginBottom: '16px',
                      padding: '12px',
                      background: 'var(--bg-primary)',
                      borderRadius: 'var(--radius-md)',
                    }}
                  >
                    <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '4px' }}>Delivering to:</div>
                    <div style={{ fontSize: '14px' }}>
                      {address.fullName}, {address.addressLine}, {address.city}, {address.state} - {address.pincode}
                    </div>
                    <div style={{ fontSize: '13px', color: 'var(--text-light)', marginTop: '4px' }}>
                      Phone: {address.phone}
                    </div>
                  </div>
                  <div style={{ marginBottom: '16px' }}>
                    {items.map((item, idx) => (
                      <div
                        key={idx}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          padding: '8px 0',
                          borderBottom: '1px solid var(--border-light)',
                          fontSize: '14px',
                        }}
                      >
                        <span>
                          {item.product.name} x{item.quantity}
                        </span>
                        <span style={{ fontWeight: 600 }}>₹{item.product.price * item.quantity}</span>
                      </div>
                    ))}
                  </div>
                  <div style={{ display: 'flex', gap: '12px', marginTop: '24px' }}>
                    <button onClick={() => setStep(2)} className="btn btn-outline">
                      Back
                    </button>
                    <button
                      onClick={handlePlaceOrder}
                      disabled={processing}
                      className="btn btn-primary btn-lg"
                      style={{ flex: 1 }}
                    >
                      {processing ? (
                        <div className="spinner" style={{ width: '18px', height: '18px', borderWidth: '2px' }} />
                      ) : (
                        `Pay ₹${total}`
                      )}
                    </button>
                  </div>
                </motion.div>
              )}
            </div>

            <div className="card" style={{ position: 'sticky', top: '80px' }}>
              <div
                style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', background: 'var(--bg-dark)' }}
              >
                <h3
                  style={{ color: 'var(--text-white)', fontSize: '14px', fontWeight: 600, textTransform: 'uppercase' }}
                >
                  Price Details
                </h3>
              </div>
              <div style={{ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {(
                  quote?.breakdown || [
                    { label: `Subtotal (${items.length} item${items.length === 1 ? '' : 's'})`, amount: subtotal },
                    { label: 'Delivery charges', amount: deliveryCharges },
                    ...(discount ? [{ label: 'Coupon discount', amount: -discount }] : []),
                  ]
                ).map((row) => (
                  <div
                    key={row.label}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '14px',
                      color: row.amount < 0 ? 'var(--success)' : 'var(--text-primary)',
                    }}
                  >
                    <span>{row.label}</span>
                    <span>
                      {row.amount < 0 ? '-₹' : '₹'}
                      {Math.abs(row.amount).toLocaleString('en-IN')}
                      {row.key === 'codFee' && (
                        <span
                          style={{ display: 'block', fontSize: 11.5, color: 'var(--text-light)', textAlign: 'right' }}
                        >
                          collected with the cash at the door
                        </span>
                      )}
                    </span>
                  </div>
                ))}
                <div className="divider" />
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '16px', fontWeight: 700 }}>
                  <span>
                    Total
                    {!quote && (
                      <span style={{ display: 'block', fontSize: 11, fontWeight: 500, color: 'var(--text-light)' }}>
                        estimated
                      </span>
                    )}
                  </span>
                  <span>₹{(quote?.total ?? total).toLocaleString('en-IN')}</span>
                </div>
                {quote?.deferred && (
                  <label style={{ display: 'block', marginTop: 10, fontSize: 13, lineHeight: 1.5 }}>
                    <input type="checkbox" checked={acceptCod} onChange={(e) => setAcceptCod(e.target.checked)} /> This
                    price is an estimate. Once a seller is assigned I get the final price and 10 minutes to pay online
                    or cancel. If I do nothing, I agree to pay it as cash on delivery, including the ₹39 handling
                    charge.
                  </label>
                )}
                {paymentMethod === 'cod' && !quote?.deferred && (
                  <p style={{ margin: '6px 0 0', fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                    Paying cash on delivery adds a flat ₹39 handling charge to the order. It covers collecting and
                    reconciling the cash and is not refunded if you return the goods; the price of the items is.
                  </p>
                )}
              </div>
              {!coupon && (
                <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)' }}>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      className="input"
                      placeholder="Coupon code"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value)}
                      style={{ flex: 1, fontSize: '13px' }}
                    />
                    <button onClick={handleApplyCoupon} disabled={applyingCoupon} className="btn btn-primary btn-sm">
                      {applyingCoupon ? '...' : 'Apply'}
                    </button>
                  </div>
                </div>
              )}
              {coupon && (
                <div
                  style={{
                    padding: '12px 20px',
                    borderTop: '1px solid var(--border)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span style={{ fontSize: '13px', color: 'var(--success)' }}>Coupon: {coupon.code} applied</span>
                  <button
                    onClick={() => {
                      removeCoupon();
                      setCouponCode('');
                    }}
                    style={{
                      fontSize: '12px',
                      color: 'var(--primary)',
                      fontWeight: 600,
                      cursor: 'pointer',
                      background: 'none',
                    }}
                  >
                    Remove
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
      {ageGate && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Age verification"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(12,20,19,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 300,
            padding: 16,
          }}
          onClick={(e) => e.target === e.currentTarget && setAgeGate(null)}
        >
          <div className="rx-slip" style={{ width: '100%', maxWidth: 460, padding: '28px 28px 24px' }}>
            <span className="eyebrow">One-time check</span>
            <h3 style={{ margin: '8px 0 4px', fontSize: 18 }}>Who is this pair for?</h3>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', marginTop: 0 }}>{ageGate.message}</p>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 500, margin: '14px 0 6px' }}>
              Your date of birth
            </label>
            <input
              type="date"
              className="input"
              value={ageForm.dob}
              max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setAgeForm({ ...ageForm, dob: e.target.value })}
              autoFocus
            />
            {ageOfIso(ageForm.dob) !== null && ageOfIso(ageForm.dob) < 13 && (
              <p style={{ color: 'var(--danger)', fontSize: 12.5 }}>
                Orders need a shopper aged 13+; a parent or guardian can be the account holder.
              </p>
            )}
            {ageOfIso(ageForm.dob) !== null && ageOfIso(ageForm.dob) >= 13 && ageOfIso(ageForm.dob) < 18 && (
              <>
                <input
                  className="input"
                  placeholder="Parent / guardian name"
                  style={{ marginTop: 10 }}
                  value={ageForm.guardianName}
                  onChange={(e) => setAgeForm({ ...ageForm, guardianName: e.target.value })}
                />
                <input
                  className="input"
                  placeholder="Parent / guardian email"
                  type="email"
                  style={{ marginTop: 10 }}
                  value={ageForm.guardianEmail}
                  onChange={(e) => setAgeForm({ ...ageForm, guardianEmail: e.target.value })}
                />
                <label style={{ display: 'flex', gap: 8, fontSize: 13, marginTop: 10 }}>
                  <input
                    type="checkbox"
                    checked={ageForm.guardianConsent}
                    onChange={(e) => setAgeForm({ ...ageForm, guardianConsent: e.target.checked })}
                  />
                  <span>I am the guardian and consent to this purchase for a minor (DPDP records apply).</span>
                </label>
              </>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 18, justifyContent: 'flex-end' }}>
              <button className="btn btn-outline" onClick={() => setAgeGate(null)}>
                Not now
              </button>
              <button
                className="btn btn-primary"
                disabled={
                  !ageForm.dob ||
                  ageBusy ||
                  (ageOfIso(ageForm.dob) !== null &&
                    ageOfIso(ageForm.dob) < 18 &&
                    !(ageForm.guardianName && ageForm.guardianEmail && ageForm.guardianConsent))
                }
                onClick={saveAgeAndRetry}
              >
                {ageBusy ? 'Saving…' : 'Save & place order'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Footer />
      <style>{`
        @media (max-width: 768px) {
          .checkout-grid { grid-template-columns: 1fr !important; }
          form { grid-template-columns: 1fr !important; }
          form > div { grid-column: span 1 !important; }
        }
      `}</style>
    </div>
  );
};

export default Checkout;
