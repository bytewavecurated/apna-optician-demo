/**
 * Proximity-based order routing.
 *
 * The owner's rule: an order is offered only to sellers who hold that exact
 * configuration and sit within 3 km of the customer - not the 10 km this used to
 * use. Ten km in a city is a different delivery entirely: a longer leg, a larger
 * partner payout and a slower promise. The radius is a variable now, so the
 * number lives in one place and an operator can move it without a code change.
 */

import Seller from '../models/Seller.js';
import Order from '../models/Order.js';
import { announceOffer } from './orderOffers.js';
import { haversineKm, SELLER_RADIUS_KM, ORDER_ACCEPTANCE_TIMEOUT_MINUTES, MAX_CANDIDATE_SELLERS } from './geo.js';

const DEFAULT_RADIUS_KM = SELLER_RADIUS_KM;

/**
 * Find sellers within radius of customer location
 */
export const findNearbySellers = async (customerLat, customerLon, radiusKm = DEFAULT_RADIUS_KM) => {
  try {
    // Use MongoDB geospatial query
    const sellers = await Seller.find({
      location: {
        $near: {
          $geometry: {
            type: 'Point',
            coordinates: [customerLon, customerLat],
          },
          $maxDistance: radiusKm * 1000, // Convert km to meters
        },
      },
      isActive: true,
      isBanned: false,
      isOnline: true,
    }).limit(MAX_CANDIDATE_SELLERS); // nearest first

    // Calculate actual distances
    const sellersWithDistance = sellers.map((seller) => {
      /* GeoJSON stores [lng, lat]; haversineKm wants named points, which is the
         order that is easy to get backwards and silently routes to the wrong
         shop - so it is named here rather than positional. */
      const distance = haversineKm(
        { lat: customerLat, lng: customerLon },
        { lat: seller.location.coordinates[1], lng: seller.location.coordinates[0] }
      );
      return {
        ...seller.toObject(),
        distance: distance === null ? null : Math.round(distance * 100) / 100,
      };
    });

    return {
      success: true,
      sellers: sellersWithDistance,
      count: sellersWithDistance.length,
    };
  } catch (error) {
    console.error('Error finding nearby sellers:', error);
    return {
      success: false,
      error: error.message,
    };
  }
};

/**
 * Assign order to nearest available seller with 30-min timeout
 */
export const assignOrderToNearestSeller = async (orderId, customerLat, customerLon) => {
  try {
    const order = await Order.findById(orderId);
    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    // Find nearby sellers
    const nearbyResult = await findNearbySellers(customerLat, customerLon);

    if (!nearbyResult.success || nearbyResult.count === 0) {
      // No sellers found - mark as admin assignment required
      order.assignmentStatus = 'admin_required';
      order.assignmentNotes = `No sellers found within ${radiusKm}km radius`;
      await order.save();

      return {
        success: false,
        message: 'No sellers found nearby. Admin assignment required.',
        requiresAdminAssignment: true,
      };
    }

    // Assign to first seller with 30-min timeout
    const selectedSeller = nearbyResult.sellers[0];
    const acceptanceDeadline = new Date(Date.now() + ORDER_ACCEPTANCE_TIMEOUT_MINUTES * 60 * 1000);

    order.seller = selectedSeller._id;
    order.assignmentStatus = 'pending_acceptance';
    order.assignmentDeadline = acceptanceDeadline;
    order.assignedAt = new Date();
    order.assignmentDistance = selectedSeller.distance;

    await order.save();

    /* Every channel, not just email: the bell rings in the console, the mail
       reaches a shop with the tab closed, and the text reaches a phone on the
       counter. One failing must not cost the seller the offer. */
    await announceOffer({
      order,
      seller: selectedSeller,
      minutes: ORDER_ACCEPTANCE_TIMEOUT_MINUTES,
      io: null,
    });

    // Set timeout to move to next seller if not accepted
    setTimeout(
      async () => {
        await checkOrderAcceptance(orderId);
      },
      ORDER_ACCEPTANCE_TIMEOUT_MINUTES * 60 * 1000
    );

    return {
      success: true,
      message: 'Order assigned to nearest seller',
      seller: selectedSeller,
      deadline: acceptanceDeadline,
    };
  } catch (error) {
    console.error('Error assigning order:', error);
    return {
      success: false,
      error: error.message,
    };
  }
};

/**
 * Check if order was accepted, if not move to next seller
 */
const checkOrderAcceptance = async (orderId) => {
  try {
    const order = await Order.findById(orderId);

    if (!order || order.assignmentStatus !== 'pending_acceptance') {
      return;
    }

    // Order not accepted - move to next seller
    const customerLat = order.shippingAddress?.coordinates?.[1];
    const customerLon = order.shippingAddress?.coordinates?.[0];

    if (!customerLat || !customerLon) {
      order.assignmentStatus = 'admin_required';
      await order.save();
      return;
    }

    const nearbyResult = await findNearbySellers(customerLat, customerLon);

    if (!nearbyResult.success || nearbyResult.count === 0) {
      order.assignmentStatus = 'admin_required';
      order.assignmentNotes = 'No sellers available after timeout';
      await order.save();
      return;
    }

    // Find next seller (exclude current one)
    const currentSellerId = order.seller.toString();
    const nextSeller = nearbyResult.sellers.find((s) => s._id.toString() !== currentSellerId);

    if (!nextSeller) {
      order.assignmentStatus = 'admin_required';
      order.assignmentNotes = 'All nearby sellers declined or timed out';
      await order.save();
      return;
    }

    // Assign to next seller
    const acceptanceDeadline = new Date(Date.now() + ORDER_ACCEPTANCE_TIMEOUT_MINUTES * 60 * 1000);
    order.seller = nextSeller._id;
    order.assignmentDeadline = acceptanceDeadline;
    order.assignedAt = new Date();
    order.assignmentDistance = nextSeller.distance;

    await order.save();

    // Notify next seller
    await announceOffer({
      order,
      seller: nextSeller,
      minutes: ORDER_ACCEPTANCE_TIMEOUT_MINUTES,
      io: null,
    });

    // Set timeout again
    setTimeout(
      async () => {
        await checkOrderAcceptance(orderId);
      },
      ORDER_ACCEPTANCE_TIMEOUT_MINUTES * 60 * 1000
    );
  } catch (error) {
    console.error('Error checking order acceptance:', error);
  }
};

/**
 * Accept order by seller
 */
export const acceptOrder = async (orderId, sellerId) => {
  try {
    const order = await Order.findById(orderId);

    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    if (order.seller.toString() !== sellerId) {
      return { success: false, error: 'Order not assigned to this seller' };
    }

    if (order.assignmentStatus !== 'pending_acceptance') {
      return { success: false, error: 'Order not in pending acceptance state' };
    }

    order.assignmentStatus = 'accepted';
    order.acceptedAt = new Date();
    order.orderStatus = 'confirmed';

    await order.save();

    return {
      success: true,
      message: 'Order accepted successfully',
      order,
    };
  } catch (error) {
    console.error('Error accepting order:', error);
    return {
      success: false,
      error: error.message,
    };
  }
};

/**
 * Reject order by seller
 */
export const rejectOrder = async (orderId, sellerId, reason) => {
  try {
    const order = await Order.findById(orderId);

    if (!order) {
      return { success: false, error: 'Order not found' };
    }

    if (order.seller.toString() !== sellerId) {
      return { success: false, error: 'Order not assigned to this seller' };
    }

    // Move to next seller
    const customerLat = order.shippingAddress?.coordinates?.[1];
    const customerLon = order.shippingAddress?.coordinates?.[0];

    if (!customerLat || !customerLon) {
      order.assignmentStatus = 'admin_required';
      await order.save();
      return { success: true, message: 'Order marked for admin assignment' };
    }

    const nearbyResult = await findNearbySellers(customerLat, customerLon);

    if (!nearbyResult.success || nearbyResult.count === 0) {
      order.assignmentStatus = 'admin_required';
      order.assignmentNotes = 'No sellers available after rejection';
      await order.save();
      return { success: true, message: 'Order marked for admin assignment' };
    }

    // Find next seller
    const currentSellerId = order.seller.toString();
    const nextSeller = nearbyResult.sellers.find((s) => s._id.toString() !== currentSellerId);

    if (!nextSeller) {
      order.assignmentStatus = 'admin_required';
      order.assignmentNotes = 'All nearby sellers declined';
      await order.save();
      return { success: true, message: 'Order marked for admin assignment' };
    }

    // Assign to next seller
    const acceptanceDeadline = new Date(Date.now() + ORDER_ACCEPTANCE_TIMEOUT_MINUTES * 60 * 1000);
    order.seller = nextSeller._id;
    order.assignmentStatus = 'pending_acceptance';
    order.assignmentDeadline = acceptanceDeadline;
    order.assignedAt = new Date();
    order.assignmentDistance = nextSeller.distance;

    await order.save();

    // Notify next seller
    await announceOffer({
      order,
      seller: nextSeller,
      minutes: ORDER_ACCEPTANCE_TIMEOUT_MINUTES,
      io: null,
    });

    return {
      success: true,
      message: 'Order rejected and moved to next seller',
      nextSeller,
    };
  } catch (error) {
    console.error('Error rejecting order:', error);
    return {
      success: false,
      error: error.message,
    };
  }
};

export default {
  findNearbySellers,
  assignOrderToNearestSeller,
  acceptOrder,
  rejectOrder,
};

/**
 * Sweep assignments whose acceptance window has lapsed.
 *
 * The per-order `setTimeout` above only fires while this process stays up and
 * keeps the same order in memory: a restart, a deploy or a second instance loses
 * it, and the order then sits in `pending_acceptance` forever - offered to a
 * seller who never answered and invisible to everyone else. That is precisely the
 * "no order must go un-noticed" failure the owner asked to avoid.
 *
 * This reads the database instead of trusting a timer, so it is correct after a
 * restart and safe to run from more than one place. It is called on boot, on an
 * interval, and by the ops sweep endpoint.
 */
export const sweepExpiredAssignments = async ({ now = new Date() } = {}) => {
  const overdue = await Order.find({
    assignmentStatus: 'pending_acceptance',
    assignmentDeadline: { $lt: now },
  })
    .select('_id')
    .limit(200)
    .lean();

  let returned = 0;
  for (const row of overdue) {
    try {
      await checkOrderAcceptance(row._id);
      returned += 1;
    } catch (error) {
      console.error(
        JSON.stringify({
          event: 'routing_sweep_item_failed',
          order: String(row._id),
          message: String(error?.message).slice(0, 140),
        })
      );
    }
  }
  if (returned) console.log(JSON.stringify({ event: 'routing_sweep', returned }));
  return { returned };
};

/** Start the interval, once per process. */
export const startAssignmentSweeper = ({ everyMs = 60_000 } = {}) => {
  const timer = setInterval(() => {
    sweepExpiredAssignments().catch(() => {});
  }, everyMs);
  timer.unref?.();
  return timer;
};
