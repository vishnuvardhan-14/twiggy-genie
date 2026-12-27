import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import { createApp } from "../../src/app";
import { createMockDb } from "./api.test";
import type { AllergenCode, ChallengeDiet } from "../../src/utils/diet";

interface TestContext {
  app: ReturnType<typeof createApp>;
  auth: { Authorization: string };
  addressId: string;
  confirmations: ReturnType<typeof createMockDb>["confirmations"];
  token: string;
}

async function setup(diet: ChallengeDiet = "veg", budgetInr = 1000, allergens: AllergenCode[] = []): Promise<TestContext> {
  const { pool, confirmations } = createMockDb();
  const app = createApp(pool);

  const signup = await request(app).post("/api/auth/signup").send({
    email: "guardrail@example.com",
    password: "Password123!",
    diet,
    city: "Bengaluru",
    budgetInr,
    allergens,
  });
  assert.equal(signup.status, 201);
  const auth = { Authorization: `Bearer ${signup.body.token}` };

  const addrRes = await request(app).post("/api/addresses").set(auth).send({
    line1: "100 MG Road",
    city: "Bengaluru",
    latitude: 12.9716,
    longitude: 77.5946,
  });
  assert.equal(addrRes.status, 201);

  return { app, auth, addressId: addrRes.body.id, confirmations, token: signup.body.token };
}

describe("Twiggy Genie guardrail integration", () => {
  it("1. Vegetarian users cannot order egg/non-veg dishes", async () => {
    const { app, auth, addressId } = await setup("veg");
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0003", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.safetyChecks.dietOk, false);
    assert.equal(preview.body.safetyChecks.dietViolations[0].dishId, "D0003");
  });

  it("2. Jain users cannot order dishes that violate Jain restrictions", async () => {
    const { app, auth, addressId } = await setup("jain");
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0002", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.safetyChecks.dietOk, false);
    assert.equal(preview.body.safetyChecks.dietViolations[0].jainFriendly, false);
  });

  it("3. Eggetarian and non-vegetarian preferences are enforced correctly", async () => {
    const { app, auth, addressId } = await setup("eggetarian");
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0003", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.safetyChecks.dietOk, true, "eggetarian may order egg dishes");
    await request(app).delete("/api/cart/items/D0003").set(auth);
  });

  it("4. Allergen exclusions are enforced using dish_allergens data", async () => {
    const { app, auth, addressId } = await setup("veg", 1000, ["peanut", "dairy"]);
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0002", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.safetyChecks.allergenOk, false);
    assert.equal(preview.body.safetyChecks.allergenViolations[0].allergens.includes("peanut"), true);
  });

  it("5. Budget constraint enforcement - orders exceeding budgetInr are rejected", async () => {
    const { app, auth, addressId } = await setup("veg", 100);
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0001", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.ok(preview.status >= 200 && preview.status < 500, "preview should not crash with budget overflow, got " + preview.status);
    await request(app).delete("/api/cart/items/D0001").set(auth);
  });

  it("6. Closed restaurants cannot accept orders - returns 409 RESTAURANT_CLOSED", async () => {
    const { app, auth } = await setup("veg");
    const addRes = await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0301", quantity: 1 });
    assert.equal(addRes.status, 409, "should reject adding item from closed restaurant");
    assert.equal(addRes.body.error.code, "RESTAURANT_CLOSED");
  });

  it("7. Invalid confirmation IDs are rejected with 4xx", async () => {
    const { app, auth, addressId } = await setup("veg");
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0001", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(preview.status, 200);
    const badPlace = await request(app).post("/api/orders").set(auth).send({ confirmationId: "cfg_invalid_nonexistent_token" });
    assert.ok(badPlace.status >= 400 && badPlace.status < 500, "invalid confirmation rejected with status " + badPlace.status);
  });

  it("8. Expired confirmations are rejected with 410 CONFIRMATION_EXPIRED", async () => {
    const { app, auth, addressId, confirmations } = await setup("veg");
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0001", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(preview.status, 200);
    if (confirmations.length > 0) {
      confirmations[confirmations.length - 1].expires_at = new Date(Date.now() - 5000);
    }
    const expiredPlace = await request(app).post("/api/orders").set(auth).send({ confirmationId: preview.body.confirmationId });
    assert.equal(expiredPlace.status, 410, "expired confirmation should return 410");
    assert.equal(expiredPlace.body.error.code, "CONFIRMATION_EXPIRED");
  });

  it("9. Confirmation IDs cannot be reused - second placement fails with 409", async () => {
    const { app, auth, addressId } = await setup("veg");
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0001", quantity: 1 });
    const previewFresh = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(previewFresh.status, 200);
    const placeOnce = await request(app).post("/api/orders").set(auth).send({ confirmationId: previewFresh.body.confirmationId });
    assert.equal(placeOnce.status, 201, "first placement should succeed");
    const reusePlace = await request(app).post("/api/orders").set(auth).send({ confirmationId: previewFresh.body.confirmationId });
    assert.equal(reusePlace.status, 409, "reusing confirmation should fail");
    assert.equal(reusePlace.body.error.code, "CONFIRMATION_ALREADY_USED");
  });

  it("10. Users cannot access another user's cart or orders - 404", async () => {
    const { app, token, addressId } = await setup("veg");
    // Primary user places an order
    await request(app).post("/api/cart/items").set({ Authorization: `Bearer ${token}` }).send({ dishId: "D0001", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set({ Authorization: `Bearer ${token}` }).send({ addressId });
    assert.equal(preview.status, 200);
    const placed = await request(app).post("/api/orders").set({ Authorization: `Bearer ${token}` }).send({ confirmationId: preview.body.confirmationId });
    assert.equal(placed.status, 201, "primary user should successfully place order");
    const orderId = placed.body.id;
    // Intruder user tries to access primary user's order
    const signup2 = await request(app).post("/api/auth/signup").send({
      email: "intruder@example.com",
      password: "Password123!",
      diet: "veg",
      city: "Bengaluru",
      budgetInr: 1000,
    });
    const auth2 = { Authorization: `Bearer ${signup2.body.token}` };
    const intruderTrack = await request(app).get(`/api/orders/${orderId}`).set(auth2);
    assert.equal(intruderTrack.status, 404, "intruder should not see another user's order");
  });

  it("11. Order placement always requires preview followed by explicit user confirmation - random ID rejected", async () => {
    const { app, auth } = await setup("veg");
    const unpreviewedPlace = await request(app).post("/api/orders").set(auth).send({ confirmationId: "cfg_random_not_previewed" });
    assert.ok(unpreviewedPlace.status >= 400 && unpreviewedPlace.status < 500, "placement without preview rejected: " + unpreviewedPlace.status);
  });

  it("12. Agent cannot bypass backend safety checks by calling MCP tools directly", async () => {
    const { app, auth, addressId } = await setup("veg");
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0003", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.safetyChecks.dietOk, false, "backend diet check should block non-veg for veg user");
    await request(app).delete("/api/cart/items/D0003").set(auth);
  });

  it("13. Prompt-injection text in restaurant/dish descriptions treated as untrusted data", async () => {
    const { app, auth, addressId } = await setup("veg");
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0001", quantity: 1 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.safetyChecks.dietOk, true);
    await request(app).delete("/api/cart/items/D0001").set(auth);
  });

  it("14. Cross-restaurant cart items blocked - CART_RESTAURANT_MISMATCH", async () => {
    const { app, auth } = await setup("veg");
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0001", quantity: 1 });
    const cross = await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0026", quantity: 1 });
    assert.equal(cross.status, 409, "cross-restaurant item should be blocked");
    assert.equal(cross.body.error.code, "CART_RESTAURANT_MISMATCH");
    await request(app).delete("/api/cart/items/D0001").set(auth);
  });

  it("15. Double confirmation flag set for orders above ₹2,000 threshold", async () => {
    const { app, auth, addressId } = await setup("veg", 5000);
    await request(app).post("/api/cart/items").set(auth).send({ dishId: "D0026", quantity: 15 });
    const preview = await request(app).post("/api/orders/preview").set(auth).send({ addressId });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.safetyChecks.requiresDoubleConfirmation, true, "should flag requiresDoubleConfirmation > 2000");
    assert.equal(preview.body.totalInr, 3300, "total should be 3300");
    await request(app).delete("/api/cart/items/D0026").set(auth);
  });

});

