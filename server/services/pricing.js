/**
 * Every rupee in the marketplace, computed in one place.
 *
 * The charges were described in conversation and they are easy to get subtly
 * wrong: a seller pays a pickup charge and a distance-based delivery charge, the
 * customer pays their own delivery charge, the delivery partner is paid out of
 * the seller's delivery charge, and the difference is ours. Six screens touch
 * these numbers - listing, checkout, order confirmation, seller earnings, partner
 * earnings, the admin margin report - and if any one of them does its own
 * arithmetic they drift, and the drift is money.
 *
 * So nothing else calculates money. Everything reads from here, and the rules
 * are in RATES rather than scattered as literals.
 */

export const RATES = Object.freeze({
  /* charged to the seller, per order */
  sellerPlatformFee: 30,
  sellerPickupFlat: 50,
  sellerDeliveryPerBlock: 60,
  sellerMisc: 50,
  /* charged to the customer */
  customerPlatform: 10,
  customerDelivery: 50,
  customerMisc: 7,
  /* paid to a self-delivery partner, per block */
  partnerPerBlock: 50,
  /* one block is 3 km; a partial block is charged as a whole one */
  blockKm: 3,
});

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/**
 * How many 3 km blocks a leg is charged for.
 *
 * A 7 km leg is two blocks, not three: the customer's own example was "7 km =
 * ₹100", which is floor. Anything above zero is at least one block - a 500 m
 * delivery still costs a pickup - and a zero or missing distance is one block
 * for the same reason.
 */
export const deliveryBlocks = (distanceKm) => {
  const km = Number(distanceKm);
  if (!Number.isFinite(km) || km <= 0) return 1;
  return Math.max(1, Math.floor(km / RATES.blockKm));
};

/** What the seller is charged for one order, itemised. */
export const sellerCharges = ({ distanceKm = 0, blocks } = {}) => {
  const count = Number.isFinite(blocks) ? Math.max(1, Math.floor(blocks)) : deliveryBlocks(distanceKm);
  const pickup = RATES.sellerPickupFlat;
  const delivery = RATES.sellerDeliveryPerBlock * count;
  return {
    blocks: count,
    platformFee: RATES.sellerPlatformFee,
    pickup: round2(pickup),
    delivery: round2(delivery),
    misc: RATES.sellerMisc,
    total: round2(RATES.sellerPlatformFee + pickup + delivery + RATES.sellerMisc),
  };
};

/** What the customer is charged on top of the product price. */
export const customerCharges = ({ quantity = 1 } = {}) => {
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  return {
    platform: round2(RATES.customerPlatform * qty),
    delivery: round2(RATES.customerDelivery),
    misc: round2(RATES.customerMisc),
    total: round2(RATES.customerPlatform * qty + RATES.customerDelivery + RATES.customerMisc),
  };
};

/**
 * The price the seller lists and the customer sees.
 *
 * The seller's own charges are part of the selling price - that was the point of
 * "the seller's selling price should be the total after calculating all those
 * charges" - and GST sits on top of the whole taxable amount, because the seller
 * enters it against the price they are asking.
 */
export const listingPrice = ({ basePrice, gstPercent = 0, distanceKm = 0, blocks } = {}) => {
  const base = Number(basePrice);
  if (!Number.isFinite(base) || base < 0) throw new Error('listingPrice needs a non-negative basePrice');
  const charges = sellerCharges({ distanceKm, blocks });
  const taxable = round2(base + charges.pickup + charges.delivery);
  const gstRate = Math.max(0, Number(gstPercent) || 0);
  const gst = round2((taxable * gstRate) / 100);
  return {
    basePrice: round2(base),
    sellerCharges: charges,
    taxable,
    gstPercent: gstRate,
    gst,
    /* what the customer pays for the product itself, before customer-side fees */
    sellingPrice: round2(taxable + gst),
  };
};

/** The full customer bill for one product line. */
export const orderTotal = ({ basePrice, gstPercent = 0, distanceKm = 0, quantity = 1, blocks } = {}) => {
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  const listing = listingPrice({ basePrice, gstPercent, distanceKm, blocks });
  const charges = customerCharges({ quantity: qty });
  const itemsTotal = round2(listing.sellingPrice * qty);
  return {
    listing,
    quantity: qty,
    itemsTotal,
    customerCharges: charges,
    grandTotal: round2(itemsTotal + charges.total),
  };
};

/** What a self-delivery partner is paid for the leg. */
export const partnerPay = ({ distanceKm = 0, blocks } = {}) => {
  const count = Number.isFinite(blocks) ? Math.max(1, Math.floor(blocks)) : deliveryBlocks(distanceKm);
  return { blocks: count, amount: round2(RATES.partnerPerBlock * count) };
};

/**
 * What the platform keeps on one order.
 *
 * Everything we collect that is not the seller's or the partner's: the seller's
 * platform fee and misc, the customer's platform and misc and delivery, and the
 * margin between what the seller is charged for delivery and what the partner is
 * paid for it. The customer's delivery charge is collected once and the partner
 * is paid out of it, so the two are netted rather than added twice.
 */
export const platformMargin = ({ distanceKm = 0, quantity = 1, blocks } = {}) => {
  const seller = sellerCharges({ distanceKm, blocks });
  const customer = customerCharges({ quantity });
  const partner = partnerPay({ distanceKm, blocks });

  /*
   * Where every rupee of ours comes from, and nothing else.
   *
   * The seller's pickup charge has no matching cost - we do not perform a pickup
   * for it - so it is revenue in full. The delivery charge is the only one with a
   * cost against it, and the partner is paid out of it, which is why only the
   * difference counts here. The customer's delivery charge is a separate payment
   * from a separate payer and is revenue in full: the partner's pay has already
   * been netted against the seller's side, so subtracting it again here was
   * counting the same cost twice and made a 9 km order look like a loss.
   */
  const blockMargin = round2(seller.delivery - partner.amount);
  const total = round2(
    seller.platformFee +
      seller.misc +
      seller.pickup +
      blockMargin +
      customer.platform +
      customer.misc +
      customer.delivery
  );

  return {
    blocks: seller.blocks,
    sellerPlatformFee: seller.platformFee,
    sellerMisc: seller.misc,
    sellerPickup: seller.pickup,
    sellerDelivery: seller.delivery,
    customerPlatform: customer.platform,
    customerMisc: customer.misc,
    customerDelivery: customer.delivery,
    partnerPaid: partner.amount,
    blockMargin,
    total,
  };
};
