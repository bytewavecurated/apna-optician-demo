import mongoose from 'mongoose';
import { mintCode, orderCode } from '../services/entityIds.js';

/*
 * Lens snapshot: an OPTIONAL subdocument. `default: undefined` is load-bearing:
 * a first draft inlined the nested paths with kind:null, which made mongoose
 * stamp an invalid enum onto EVERY plain order line and the harness caught it
 * in seconds, which is precisely why the harness exists.
 */
const orderLensSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['spectacle', 'contact-lens'] },
    powerType: { type: String },
    withPower: { type: Boolean },
    lensType: { type: String },
    lensPackage: { type: String },
    coating: { type: String },
    spheres: { left: String, right: String },
    cyls: { left: String, right: String },
    axes: { left: String, right: String },
    adds: { left: String, right: String },
    power: { type: mongoose.Schema.Types.Mixed, default: null },
    lensesPerBox: { type: Number },
    prescriptionMethod: { type: String },
    unitPrice: { type: Number, default: 0 },
  },
  { _id: false }
);

const orderItemSchema = new mongoose.Schema({
  product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
  variant: {
    color: String,
    size: String,
    lensType: String,
    power: Number,
    cyl: Number,
    axis: Number,
  },
  quantity: { type: Number, required: true, min: 1, max: 10 },
  price: { type: Number, required: true },
  /*
   * Lens snapshot (GO-LIVE brief §1): what the seller must actually grind.
   *
   * The order row used to carry lensType inside `variant` and lensPreference
   * at the top — enough to name the promise, not enough to FULFIL it: power,
   * package, coating and the per-eye values that decide everything lived only
   * in the buyer's cart line (which empties at checkout) and in the gateway
   * bill (which is arithmetic with no optics). A lost cart meant a lost
   * prescription attached to a paid order — which is why this is a copy ON the
   * order: immutable fulfilment data, priced at order time by
   * services/lensPricing.js (never a live reference into mutable data).
   */
  lens: { type: orderLensSchema, default: undefined },
});

const shippingAddressSchema = new mongoose.Schema({
  name: { type: String, required: true },
  street: { type: String, required: true },
  city: { type: String, required: true },
  state: { type: String, required: true },
  pincode: { type: String, required: true },
  phone: { type: String, required: true },
  email: { type: String },
  /* Proximity routing needs a point; without these the distance to every seller
     is unknown and no order can ever be routed by location. */
  coordinates: {
    type: [Number], // [longitude, latitude]
    default: undefined,
  },
  lat: { type: Number },
  lng: { type: Number },
});

const prescriptionSchema = new mongoose.Schema({
  /*
   * The verifying prescription this order was ground to. Everything else here is
   * a convenience copy for the seller; the id is what makes the "was this
   * actually checked" question answerable at all, and orders created before it
   * existed simply have none.
   */
  prescription: { type: mongoose.Schema.Types.ObjectId, ref: 'Prescription' },
  verificationStatus: { type: String, default: '' },
  fileUrl: { type: String },
  type: { type: String },
  lensPreference: { type: String },
});

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      unique: true,
      required: true,
    },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    seller: { type: mongoose.Schema.Types.ObjectId, ref: 'Seller', required: true },
    items: [orderItemSchema],
    shippingAddress: { type: shippingAddressSchema, required: true },
    subtotal: { type: Number, required: true },
    deliveryCharge: { type: Number, default: 0 },
    shiprocketDeliveryCharge: { type: Number, default: 0 },
    platformFee: { type: Number, default: 0 },
    /*
     * Cash-on-delivery handling, ₹39 per customer order, stored rather than
     * derived. Three separate things need to point at the same number: the cash
     * leg reconciled against a partner's collection, a refund that must not hand
     * back a charge already spent, and a customer reading their bill. Inferring it
     * by subtracting the other lines makes all three circular the moment any other
     * charge changes.
     *
     * Only the split that carries the cash leg records it, so the order-level sum
     * is the ₹39 once and not once per shop.
     */
    codFee: { type: Number, default: 0 },

    /*
     * What changed hands at the door.
     *
     * Completion used to record only `paymentStatus: 'completed'` for a cash
     * order. That is enough to release a seller's payout and not enough for
     * anything else: when a partner's cash does not add up at the end of a shift
     * there is no figure per order to compare against, only a flag saying some
     * amount was collected somewhere. `cashCollected` is the number the partner
     * took, recorded when they say they took it, so reconciliation is arithmetic
     * rather than memory - and it is the order total, ₹39 cash-handling charge
     * included, because that is what the customer actually handed over.
     */
    cashCollected: { type: Number, default: 0 },
    cashCollectedAt: { type: Date, default: null },
    cashCollectedBy: { type: String, default: '' },
    totalAmount: { type: Number, required: true },
    paymentMethod: {
      type: String,
      enum: ['razorpay', 'cod', 'card', 'upi', 'netbanking', 'wallet'],
      default: 'razorpay',
    },
    paymentStatus: {
      type: String,
      enum: ['pending', 'completed', 'failed', 'refunded'],
      default: 'pending',
    },
    paymentId: { type: String },
    /* Razorpay's order id for this checkout — set by /payment/create-order the
       moment the gateway order exists. The webhook only carries the gateway's
       own ids back, so this binding is how "captured" finds which of our
       documents to settle without the browser ever coming home. */
    gatewayOrderId: { type: String, index: true },
    refundNote: { type: String },
    orderStatus: {
      type: String,
      enum: [
        'pending',
        'confirmed',
        'packed',
        /* The seller has packed it and asked for a rider. This is the handoff:
           before it the order is the shop's, after it the order is ours to move. */
        'ready_for_pickup',
        /* A partner has been named and is on their way. */
        'partner_assigned',
        'picked_up',
        'in_transit',
        'delivered',
        'cancelled',
        'return_requested',
        'returned',
      ],
      default: 'pending',
    },
    shiprocketOrderId: { type: String },
    shiprocketTrackingId: { type: String },
    shiprocketTrackingUrl: { type: String },
    pickupDate: { type: Date },
    deliveryDate: { type: Date },
    cancellationReason: { type: String },
    returnReason: { type: String },
    prescription: prescriptionSchema,
    couponApplied: { type: String },
    couponDiscount: { type: Number, default: 0 },
    // Commission tracking
    commissionPercentage: { type: Number, default: 3 },
    commissionAmount: { type: Number, default: 0 },

    /*
     * Cash on delivery: the customer's proof of receipt, and what the partner
     * owes once they have the money.
     *
     * A COD ride cannot be closed without this code - that is the rule, and it is
     * enforced in services/codReconciliation.js rather than in whichever screen
     * happens to run it.
     */
    /*
     * Manufacturer and configured products are priced AFTER a seller is matched.
     *
     * The customer sees "we are finding a seller - confirmed within 5 minutes"
     * rather than a number nobody can stand behind, and `quotedAt` is what turns
     * that promise into a bill.
     */
    pricingStatus: {
      type: String,
      enum: ['priced', 'pending_quote', 'quoted'],
      default: 'priced',
      index: true,
    },
    quotedAt: { type: Date },
    quoteExpiresAt: { type: Date },
    readyForPickupAt: { type: Date },
    partnerAssignedAt: { type: Date },

    deliveryCode: { type: String, select: false },
    deliveryCodeIssuedAt: { type: Date },
    deliveryCodeAttempts: { type: Number, default: 0 },
    cashCollected: { type: Number, default: 0 },
    cashRemitted: { type: Number, default: 0 },
    cashRemittedAt: { type: Date },
    cashRemittanceRef: { type: String, default: '' },
    codQrIds: { type: [String], default: [] },
    codQrImage: { type: String, default: '' },
    reorderRemindedAt: { type: Date, default: null },
    payChoice: {
      status: { type: String, default: '' },
      deadline: { type: Date },
      gatewayOrderId: { type: String, default: '' },
    },
    codQrExpiresAt: { type: Date },
    sellerPayoutAmount: { type: Number, default: 0 },
    netAmountToSeller: { type: Number, default: 0 },
    commissionPaid: { type: Boolean, default: false },
    commissionPaidAt: { type: Date },
    commissionRecorded: { type: Boolean, default: false },
    commissionRecordedAt: { type: Date },
    // Order assignment tracking
    assignmentStatus: {
      type: String,
      enum: ['pending', 'pending_acceptance', 'accepted', 'rejected', 'admin_required', 'assigned'],
      default: 'pending',
    },
    assignmentDeadline: { type: Date },
    assignedAt: { type: Date },
    acceptedAt: { type: Date },
    assignmentDistance: { type: Number }, // in km
    assignmentNotes: { type: String, default: '' },
    // Delivery execution tracking
    assignedExecutive: { type: mongoose.Schema.Types.ObjectId, ref: 'Executive', default: null },
    assignedDeliveryPartner: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner', default: null },
    deliveryAssignmentMode: { type: String, enum: ['shiprocket', 'self', 'none'], default: 'none' },
    /*
     * The recommendation cascade keeps its own state on the order, so "who was
     * asked, who answered, who is next" survives a restart and can be read by the
     * partner and the admin from the same record.
     */
    partnerQueue: [
      {
        partner: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner' },
        distanceKm: { type: Number },
        offeredAt: { type: Date, default: null },
        respondedAt: { type: Date, default: null },
        response: { type: String, enum: ['pending', 'accepted', 'rejected', 'expired'], default: 'pending' },
      },
    ],
    partnerCurrentIndex: { type: Number, default: 0 },
    partnerDecision: { type: String, enum: ['', 'offering', 'accepted', 'admin_required'], default: '' },
    partnerQueueDeadline: { type: Date, default: null },
    pickupLocation: {
      name: { type: String, default: '' },
      address: { type: String, default: '' },
      lat: { type: Number },
      lng: { type: Number },
    },
    deliveryLocation: {
      address: { type: String, default: '' },
      lat: { type: Number },
      lng: { type: Number },
    },
    /*
     * What the partner found at the door. A courier who cannot hand over a parcel
     * needs somewhere to record it that the operations desk already reads; without
     * it the run simply sits "in progress" and nobody learns why.
     */
    deliveryIssue: {
      // The allowed reasons are checked where the report is written
      // (routes/delivery-partner). Listing them as a schema enum here would put an
      // invalid value on every order created before a partner ever reports
      // anything, because the subdocument defaults to an empty type.
      type: { type: String, trim: true, maxlength: 40 },
      note: { type: String, default: '', maxlength: 400 },
      reportedAt: { type: Date },
      reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'DeliveryPartner' },
      resolvedAt: { type: Date },
      resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    },
    deliveryJourney: [
      {
        status: { type: String },
        note: { type: String, default: '' },
        at: { type: Date, default: Date.now },
      },
    ],
    deliveryDistanceKm: { type: Number, default: 0 },
    /* Rs. 59 per product line when the platform delivers the order itself, added
     on top of miscellaneous charges. Shiprocket-fulfilled orders are instead
     billed to the seller at the carrier's own rate. */
    deliveryFee: { type: Number, default: 0 },
    selfDeliveryCharge: { type: Number, default: 0 },
    // Payout tracking
    payoutProcessed: { type: Boolean, default: false },
    deliveredAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

/*
 * Kept as an export because other modules build references outside the schema
 * (invoices, tests, support tooling), but it no longer owns an alphabet: it
 * delegates to services/entityIds.js so a code generated here and a code minted
 * by the hook cannot drift into two different formats. The old body used
 * Math.random and a second character set, which is exactly the drift the shared
 * module exists to stop.
 */
const generateOrderNumber = () => orderCode();

/*
 * The reference is minted before validation (so `required` can never trip on it)
 * but no longer by a single unverified guess at randomness. The old version
 * produced `OK` + date + 5 characters and simply hoped - the comment said the
 * random suffix "keeps it unique", while nothing checked the database and nothing
 * retried: a collision (2 characters over from the same alphabet, same day) was a
 * failed order at the checkout, since `orderNumber` carries a unique index.
 * mintCode() checks existence, retries, and reports when it cannot.
 */
orderSchema.pre('validate', async function () {
  if (!this.orderNumber) {
    try {
      await mintCode(Order, this, 'order');
    } catch (error) {
      throw error;
    }
  }
});

export { generateOrderNumber };

// owner rule 2026-11: demo rows (fixtures) vs live rows (real signups/uploads). Bulk tools may
// only touch demo; live data disappears only through the per-row admin delete paths.
// dataOrigin: 'demo' rows come only from fixtures; 'live' rows are real business. Bulk purge tooling may
// only remove demo data - a live row leaves the database only through services/accountDelete.js (admin click +
// open-business guard). Owner rule 2026-11: real data is never collateral damage.
orderSchema.add({ dataOrigin: { type: String, enum: ['demo', 'live'], default: 'live', index: true } });
const Order = mongoose.model('Order', orderSchema);

export default Order;
