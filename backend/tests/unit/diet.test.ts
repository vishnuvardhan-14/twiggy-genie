import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  escapeLikePattern,
  getAllowedNextStatuses,
  getDefaultNextStatus,
  getDietSqlPredicate,
  isAllergenCode,
  isDishCompatibleWithDiet,
} from "../../src/utils/diet";

describe("diet and order state utilities", () => {
  it("enforces diet compatibility rules", () => {
    assert.equal(isDishCompatibleWithDiet("veg", "veg", false), true);
    assert.equal(isDishCompatibleWithDiet("veg", "egg", false), false);
    assert.equal(isDishCompatibleWithDiet("veg", "nonveg", false), false);

    assert.equal(isDishCompatibleWithDiet("jain", "veg", true), true);
    assert.equal(isDishCompatibleWithDiet("jain", "veg", false), false);
    assert.equal(isDishCompatibleWithDiet("jain", "egg", true), false);

    assert.equal(isDishCompatibleWithDiet("eggetarian", "veg", false), true);
    assert.equal(isDishCompatibleWithDiet("eggetarian", "egg", false), true);
    assert.equal(isDishCompatibleWithDiet("eggetarian", "nonveg", false), false);

    assert.equal(isDishCompatibleWithDiet("nonveg", "nonveg", false), true);
  });

  it("validates allergen codes", () => {
    assert.equal(isAllergenCode("peanut"), true);
    assert.equal(isAllergenCode("shellfish"), true);
    assert.equal(isAllergenCode("tree_nut"), true);
    assert.equal(isAllergenCode("sesame"), false);
  });

  it("generates expected SQL predicates for challenge diets", () => {
    assert.equal(getDietSqlPredicate("veg"), "d.veg_type = 'veg'");
    assert.equal(
      getDietSqlPredicate("jain"),
      "d.veg_type = 'veg' AND d.jain_friendly = true"
    );
    assert.equal(getDietSqlPredicate("eggetarian"), "d.veg_type IN ('veg', 'egg')");
    assert.equal(getDietSqlPredicate("nonveg"), "TRUE");
  });

  it("computes valid order status transitions", () => {
    assert.equal(getDefaultNextStatus("PLACED"), "ACCEPTED");
    assert.equal(getDefaultNextStatus("ACCEPTED"), "PREPARING");
    assert.equal(getDefaultNextStatus("PREPARING"), "OUT_FOR_DELIVERY");
    assert.equal(getDefaultNextStatus("OUT_FOR_DELIVERY"), "DELIVERED");
    assert.equal(getDefaultNextStatus("DELIVERED"), null);
    assert.equal(getDefaultNextStatus("CANCELLED"), null);

    assert.deepEqual(getAllowedNextStatuses("PLACED"), ["ACCEPTED", "CANCELLED"]);
    assert.deepEqual(getAllowedNextStatuses("DELIVERED"), []);
    assert.deepEqual(getAllowedNextStatuses("CANCELLED"), []);
  });

  it("escapes LIKE wildcards safely", () => {
    assert.equal(escapeLikePattern("50%_off\\deal"), "50\\%\\_off\\\\deal");
  });
});
