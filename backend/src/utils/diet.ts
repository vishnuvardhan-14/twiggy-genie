export const CHALLENGE_DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type ChallengeDiet = (typeof CHALLENGE_DIETS)[number];

export const DISH_VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type DishVegType = (typeof DISH_VEG_TYPES)[number];

export const ALLERGEN_CODES = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;
export type AllergenCode = (typeof ALLERGEN_CODES)[number];

export const ORDER_STATUSES = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_PROGRESSION: readonly OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export function isAllergenCode(value: string): value is AllergenCode {
  return (ALLERGEN_CODES as readonly string[]).includes(value);
}

export function isDishCompatibleWithDiet(
  diet: ChallengeDiet,
  vegType: DishVegType,
  jainFriendly: boolean
): boolean {
  switch (diet) {
    case "veg":
      return vegType === "veg";
    case "jain":
      return vegType === "veg" && jainFriendly;
    case "eggetarian":
      return vegType === "veg" || vegType === "egg";
    case "nonveg":
      return true;
  }
}

export function getDietSqlPredicate(diet: ChallengeDiet, alias = "d"): string {
  switch (diet) {
    case "veg":
      return `${alias}.veg_type = 'veg'`;
    case "jain":
      return `${alias}.veg_type = 'veg' AND ${alias}.jain_friendly = true`;
    case "eggetarian":
      return `${alias}.veg_type IN ('veg', 'egg')`;
    case "nonveg":
      return "TRUE";
  }
}

export function getAllowedNextStatuses(current: OrderStatus): OrderStatus[] {
  switch (current) {
    case "PLACED":
      return ["ACCEPTED", "CANCELLED"];
    case "ACCEPTED":
      return ["PREPARING", "CANCELLED"];
    case "PREPARING":
      return ["OUT_FOR_DELIVERY", "CANCELLED"];
    case "OUT_FOR_DELIVERY":
      return ["DELIVERED", "CANCELLED"];
    case "DELIVERED":
    case "CANCELLED":
      return [];
  }
}

export function getDefaultNextStatus(current: OrderStatus): OrderStatus | null {
  const idx = ORDER_PROGRESSION.indexOf(current);
  if (idx === -1 || idx >= ORDER_PROGRESSION.length - 1) {
    return null;
  }
  return ORDER_PROGRESSION[idx + 1];
}

export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, "\\$&");
}
