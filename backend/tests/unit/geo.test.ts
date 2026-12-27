import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { estimateDeliveryEta, haversineDistanceKm } from "../../src/utils/geo";

describe("geo and ETA utilities", () => {
  it("computes haversine distance accurately", () => {
    const dZero = haversineDistanceKm(
      { lat: 12.9716, lng: 77.5946 },
      { lat: 12.9716, lng: 77.5946 }
    );
    assert.equal(dZero, 0);

    const dApprox = haversineDistanceKm(
      { lat: 12.9716, lng: 77.5946 },
      { lat: 13.0422, lng: 77.6135 }
    );
    assert.ok(dApprox > 7 && dApprox < 9, `Expected ~8km, got ${dApprox}`);
  });

  it("estimates delivery ETA with coordinates and fallback without coordinates", () => {
    const withCoords = estimateDeliveryEta(
      [15, 25],
      { lat: 12.9716, lng: 77.5946 },
      { lat: 12.9816, lng: 77.6046 }
    );
    assert.equal(withCoords.prepMinutes, 25);
    assert.equal(withCoords.travelEstimated, false);
    assert.ok(withCoords.travelMinutes >= 5);
    assert.equal(withCoords.etaMinutes, withCoords.prepMinutes + withCoords.travelMinutes);

    const fallback = estimateDeliveryEta(
      [20],
      { lat: 12.9716, lng: 77.5946 },
      null
    );
    assert.equal(fallback.travelEstimated, true);
    assert.equal(fallback.distanceKm, null);
    assert.equal(fallback.etaMinutes, 35);
  });
});
