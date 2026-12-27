export const CHALLENGE_DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const DISH_VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export const ALLERGEN_CODES = [
  "dairy",
  "gluten",
  "soy",
  "peanut",
  "tree_nut",
  "egg",
  "shellfish",
] as const;

export type ChallengeDiet = (typeof CHALLENGE_DIETS)[number];
export type DishVegType = (typeof DISH_VEG_TYPES)[number];
export type AllergenCode = (typeof ALLERGEN_CODES)[number];

export interface SearchRestaurantsParams {
  city?: string;
  cuisine?: string;
  q?: string;
  diet?: ChallengeDiet;
  excludeAllergens?: AllergenCode[];
  minRating?: number;
  priceBand?: number;
  minPriceBand?: number;
  maxPriceBand?: number;
  maxPrice?: number;
  isOpen?: boolean;
  sortBy?: "rating" | "name" | "price_band";
  limit?: number;
  offset?: number;
}

export interface GetMenuParams {
  restaurantId: string;
  diet?: ChallengeDiet;
  vegType?: DishVegType;
  jainFriendly?: boolean;
  excludeAllergens?: AllergenCode[];
  minPrice?: number;
  maxPrice?: number;
  maxSpice?: number;
  maxPrepMinutes?: number;
  q?: string;
  sortBy?: "price" | "rating" | "prep_minutes" | "name";
}

export interface AddToCartParams {
  dishId: string;
  quantity?: number;
  replaceCart?: boolean;
}

export interface VerifiedUser {
  id: string;
  email: string | null;
}

export class CommerceApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = "CommerceApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export interface CommerceApiClientOptions {
  baseUrl: string;
  bearerToken: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Thin typed HTTP client delegating all commerce operations and guardrails
 * to the existing Twiggy Genie Commerce API backend using the caller's bearer token.
 */
export class CommerceApiClient {
  private readonly baseUrl: string;
  private readonly bearerToken: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(options: CommerceApiClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.bearerToken = options.bearerToken;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async request<T>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    options: {
      query?: Record<string, string | number | boolean | undefined>;
      body?: unknown;
    } = {}
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined && value !== null && value !== "") {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const response = await this.fetchImpl(url.toString(), {
        method,
        headers: {
          Authorization: `Bearer ${this.bearerToken}`,
          Accept: "application/json",
          ...(options.body !== undefined
            ? { "Content-Type": "application/json" }
            : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type") ?? "";
      const isJson = contentType.includes("application/json");
      const payload = isJson ? await response.json() : await response.text();

      if (!response.ok) {
        if (
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof (payload as { error?: unknown }).error === "object" &&
          (payload as { error?: unknown }).error !== null
        ) {
          const errObj = (payload as {
            error: { code?: string; message?: string; details?: unknown };
          }).error;
          throw new CommerceApiError(
            response.status,
            errObj.code ?? `HTTP_${response.status}`,
            errObj.message ?? `Commerce API request failed with status ${response.status}`,
            errObj.details
          );
        }

        throw new CommerceApiError(
          response.status,
          `HTTP_${response.status}`,
          typeof payload === "string" && payload.length > 0
            ? payload
            : `Commerce API request failed with status ${response.status}`
        );
      }

      return payload as T;
    } catch (err) {
      if (err instanceof CommerceApiError) {
        throw err;
      }
      if (err instanceof Error && err.name === "AbortError") {
        throw new CommerceApiError(
          504,
          "BACKEND_TIMEOUT",
          "Commerce API request timed out"
        );
      }
      throw new CommerceApiError(
        502,
        "BACKEND_UNAVAILABLE",
        err instanceof Error ? err.message : "Failed to reach Commerce API"
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async verifyAuth(): Promise<{ user: VerifiedUser; profile: unknown }> {
    return this.request<{ user: VerifiedUser; profile: unknown }>("GET", "/api/auth/me");
  }

  async searchRestaurants(params: SearchRestaurantsParams): Promise<unknown> {
    return this.request("GET", "/api/restaurants", {
      query: {
        city: params.city,
        cuisine: params.cuisine,
        q: params.q,
        diet: params.diet,
        excludeAllergens:
          params.excludeAllergens && params.excludeAllergens.length > 0
            ? params.excludeAllergens.join(",")
            : undefined,
        minRating: params.minRating,
        priceBand: params.priceBand,
        minPriceBand: params.minPriceBand,
        maxPriceBand: params.maxPriceBand,
        maxPrice: params.maxPrice,
        isOpen: params.isOpen,
        sortBy: params.sortBy,
        limit: params.limit,
        offset: params.offset,
      },
    });
  }

  async getMenu(params: GetMenuParams): Promise<unknown> {
    const encodedId = encodeURIComponent(params.restaurantId);
    return this.request("GET", `/api/restaurants/${encodedId}/menu`, {
      query: {
        diet: params.diet,
        vegType: params.vegType,
        jainFriendly: params.jainFriendly,
        excludeAllergens:
          params.excludeAllergens && params.excludeAllergens.length > 0
            ? params.excludeAllergens.join(",")
            : undefined,
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        maxSpice: params.maxSpice,
        maxPrepMinutes: params.maxPrepMinutes,
        q: params.q,
        sortBy: params.sortBy,
      },
    });
  }

  async addToCart(params: AddToCartParams): Promise<unknown> {
    return this.request("POST", "/api/cart/items", {
      body: {
        dishId: params.dishId,
        quantity: params.quantity ?? 1,
        ...(params.replaceCart !== undefined
          ? { replaceCart: params.replaceCart }
          : {}),
      },
    });
  }

  async updateCartItem(dishId: string, quantity: number): Promise<unknown> {
    const encodedId = encodeURIComponent(dishId);
    return this.request("PATCH", `/api/cart/items/${encodedId}`, {
      body: { quantity },
    });
  }

  async viewCart(): Promise<unknown> {
    return this.request("GET", "/api/cart");
  }

  async previewOrder(addressId: string): Promise<unknown> {
    return this.request("POST", "/api/orders/preview", {
      body: { addressId },
    });
  }

  async placeOrder(confirmationId: string): Promise<unknown> {
    return this.request("POST", "/api/orders", {
      body: { confirmationId },
    });
  }

  async trackOrder(orderId: string): Promise<unknown> {
    const encodedId = encodeURIComponent(orderId);
    return this.request("GET", `/api/orders/${encodedId}`);
  }

  async cancelOrder(orderId: string): Promise<unknown> {
    const encodedId = encodeURIComponent(orderId);
    return this.request("POST", `/api/orders/${encodedId}/cancel`, {});
  }
}
