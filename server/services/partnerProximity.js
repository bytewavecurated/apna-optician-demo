/**
 * Which delivery partner may take a job.
 *
 * Two distances, and they are not the same distance. A partner must be close to
 * the PICKUP - 2 km - because that is the wait the customer feels and the dead
 * mileage the platform pays for. The DROP may be up to 10 km from the pickup,
 * because a rider who has the parcel is already committed.
 *
 * Checking only one of them is how a rider in the next town gets offered a job,
 * so both are asserted here and the answer says which one failed.
 */
import { haversineKm } from './geo.js';

export const PARTNER_PICKUP_RADIUS_KM = Number(process.env.PARTNER_PICKUP_RADIUS_KM) || 2;
export const MAX_DROP_DISTANCE_KM = Number(process.env.MAX_DROP_DISTANCE_KM) || 10;

/**
 * Is this partner eligible for this job?
 *
 * `partner` and `pickup` are {lat, lng}. `drop` is optional: when it is missing we
 * judge the pickup only, because refusing a job for a distance we cannot measure
 * would strand orders whose drop coordinates were never captured.
 */
export const isPartnerEligible = ({ partner, pickup, drop } = {}) => {
  if (!partner || !pickup) return { ok: false, reason: 'no-coordinates', message: 'Missing a location.' };

  const toPickup = haversineKm(partner, pickup);
  if (toPickup === null) return { ok: false, reason: 'no-coordinates', message: 'Coordinates are not readable.' };

  if (toPickup > PARTNER_PICKUP_RADIUS_KM) {
    return {
      ok: false,
      reason: 'too-far-from-pickup',
      distanceKm: toPickup,
      message: `You are ${toPickup.toFixed(1)} km from the pickup; the limit is ${PARTNER_PICKUP_RADIUS_KM} km.`,
    };
  }

  if (!drop) {
    return { ok: true, toPickupKm: toPickup, toDropKm: null };
  }

  const legDistance = haversineKm(pickup, drop);
  if (legDistance === null) return { ok: true, toPickupKm: toPickup, toDropKm: null };

  if (legDistance > MAX_DROP_DISTANCE_KM) {
    return {
      ok: false,
      reason: 'drop-too-far',
      distanceKm: legDistance,
      message: `This delivery is ${legDistance.toFixed(1)} km; the limit is ${MAX_DROP_DISTANCE_KM} km.`,
    };
  }

  return { ok: true, toPickupKm: toPickup, toDropKm: legDistance };
};

/** The eligible partners, nearest to the pickup first. */
export const rankPartners = ({ partners = [], pickup, drop } = {}) =>
  (partners || [])
    .map((p) => {
      const verdict = isPartnerEligible({
        partner: p.location?.coordinates ? { lat: p.location.coordinates[1], lng: p.location.coordinates[0] } : p,
        pickup,
        drop,
      });
      return { partner: p, ...verdict };
    })
    .filter((r) => r.ok)
    .sort((a, b) => a.toPickupKm - b.toPickupKm);
