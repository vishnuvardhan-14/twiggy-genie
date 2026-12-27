export interface UserProfile {
  diet: string;
  city: string;
  budgetInr: number;
  allergens: string[];
}

export interface User {
  id: string;
  email: string;
}

export interface Address {
  id: string;
  label?: string;
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  postalCode?: string;
}

export interface CartItem {
  dishId: string;
  name: string;
  unitPriceInr: number;
  lineTotalInr?: number;
  quantity: number;
  vegType: string;
  imageUrl?: string;
}

export interface Cart {
  restaurantId?: string;
  restaurantName?: string;
  items: CartItem[];
  subtotalInr: number;
  itemCount: number;
  version: number;
}

export interface OrderPreview {
  confirmationId: string;
  expiresAt: string;
  subtotalInr: number;
  deliveryFeeInr: number;
  taxesInr: number;
  totalInr: number;
  estimatedDeliveryMinutes: number;
  safetyChecks: {
    dietOk: boolean;
    dietViolations: string[];
    allergenOk: boolean;
    allergenViolations: string[];
    budgetExceeded: boolean;
    requiresDoubleConfirmation: boolean;
  };
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | 'tool';
  content: string;
  error?: string;
  toolCalls?: Array<{
    name: string;
    args: any;
    result: any;
  }>;
  createdAt: string;
}
