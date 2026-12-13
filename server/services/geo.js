/**
 * Distance, and the radii built on it - with no database in the way.
 *
 * These lived inside the routing service, which imports the models, which import
 * mongoose: any test of the rules therefore needed a database driver installed
 * and could not run as a plain script. The maths and the constants are pure, so
 * they live here and the routing service imports them.
 */
export const EARTH_RADIUS_KM = 6371;

/** Great-circle distance between two points, in kilometres. */
export const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

/* An order is offered only to sellers holding the exact configuration within
   this distance of the customer. Ten km in a city is a different delivery. */
export const SELLER_RADIUS_KM = Number(process.env.SELLER_ASSIGNMENT_RADIUS_KM) || 3;
/* How long a seller has to accept before the order returns to the admin queue. */
export const ORDER_ACCEPTANCE_TIMEOUT_MINUTES = Number(process.env.ORDER_ACCEPT_TIMEOUT_MINUTES) || 30;
/* How many sellers are considered for one order. */
export const MAX_CANDIDATE_SELLERS = 5;
