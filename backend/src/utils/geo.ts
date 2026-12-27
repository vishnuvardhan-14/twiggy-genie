export interface GeoPoint {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;
const AVG_DELIVERY_SPEED_KMH = 22;
const HANDOFF_BUFFER_MINUTES = 5;
const DEFAULT_TRAVEL_MINUTES = 15;

export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);

  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface EtaEstimate {
  prepMinutes: number;
  travelMinutes: number;
  etaMinutes: number;
  distanceKm: number | null;
  travelEstimated: boolean;
}

/**
 * Computes delivery ETA = max(dish prep_minutes) + travel time between restaurant and address.
 */
export function estimateDeliveryEta(
  prepMinutesList: number[],
  restaurantPoint: GeoPoint,
  addressPoint: GeoPoint | null
): EtaEstimate {
  const prepMinutes =
    prepMinutesList.length > 0 ? Math.max(...prepMinutesList) : 0;

  if (
    !addressPoint ||
    !Number.isFinite(addressPoint.lat) ||
    !Number.isFinite(addressPoint.lng)
  ) {
    return {
      prepMinutes,
      travelMinutes: DEFAULT_TRAVEL_MINUTES,
      etaMinutes: prepMinutes + DEFAULT_TRAVEL_MINUTES,
      distanceKm: null,
      travelEstimated: true,
    };
  }

  const distanceKm = haversineDistanceKm(restaurantPoint, addressPoint);
  const rawTravel = (distanceKm / AVG_DELIVERY_SPEED_KMH) * 60 + HANDOFF_BUFFER_MINUTES;
  const travelMinutes = Math.max(5, Math.ceil(rawTravel));

  return {
    prepMinutes,
    travelMinutes,
    etaMinutes: prepMinutes + travelMinutes,
    distanceKm: Math.round(distanceKm * 100) / 100,
    travelEstimated: false,
  };
}
