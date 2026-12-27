import axios from 'axios';
import { User, UserProfile, Address, Cart, OrderPreview } from '../types';

const API_BASE = 'http://localhost:4000/api';

export class CommerceService {
  private static getToken(): string | null {
    return localStorage.getItem('twiggy_token');
  }

  public static setToken(token: string) {
    localStorage.setItem('twiggy_token', token);
  }

  public static clearToken() {
    localStorage.removeItem('twiggy_token');
  }

  private static headers() {
    const token = this.getToken();
    return {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    };
  }

  public static async signup(data: { email: string; password: string; diet?: string; city?: string; budgetInr?: number; allergens?: string[] }) {
    const res = await axios.post(`${API_BASE}/auth/signup`, data);
    if (res.data.token) {
      this.setToken(res.data.token);
    }
    return res.data;
  }

  public static async login(data: { email: string; password: string }) {
    const res = await axios.post(`${API_BASE}/auth/login`, data);
    if (res.data.token) {
      this.setToken(res.data.token);
    }
    return res.data;
  }

  public static async logout() {
    try {
      await axios.post(`${API_BASE}/auth/logout`, {}, this.headers());
    } finally {
      this.clearToken();
    }
  }

  public static async getMe(): Promise<{ user: User; profile: UserProfile }> {
    const res = await axios.get(`${API_BASE}/auth/me`, this.headers());
    return res.data;
  }

  public static async updateProfile(profile: Partial<UserProfile>): Promise<UserProfile> {
    const res = await axios.put(`${API_BASE}/profile`, profile, this.headers());
    return res.data;
  }

  public static async getAddresses(): Promise<Address[]> {
    const res = await axios.get(`${API_BASE}/addresses`, this.headers());
    return res.data?.addresses || [];
  }

  public static async addAddress(address: Omit<Address, 'id'>): Promise<Address> {
    const res = await axios.post(`${API_BASE}/addresses`, address, this.headers());
    return res.data;
  }

  public static async updateAddress(addressId: string, address: Partial<Omit<Address, 'id'>>): Promise<Address> {
    const res = await axios.patch(`${API_BASE}/addresses/${addressId}`, address, this.headers());
    return res.data;
  }

  public static async deleteAddress(addressId: string): Promise<void> {
    await axios.delete(`${API_BASE}/addresses/${addressId}`, this.headers());
  }

  public static async getCart(): Promise<Cart> {
    const res = await axios.get(`${API_BASE}/cart`, this.headers());
    return res.data;
  }


  public static async updateCartItem(dishId: string, quantity: number): Promise<Cart> {
    const res = await axios.patch(
      `${API_BASE}/cart/items/${encodeURIComponent(dishId)}`,
      { quantity },
      this.headers()
    );
    return res.data;
  }

  public static async removeCartItem(dishId: string): Promise<Cart> {
    const res = await axios.delete(
      `${API_BASE}/cart/items/${encodeURIComponent(dishId)}`,
      this.headers()
    );
    return res.data;
  }

  public static async getOrders(): Promise<any[]> {
    const res = await axios.get(`${API_BASE}/orders`, this.headers());
    return res.data.orders || [];
  }

  public static async previewOrder(addressId: string): Promise<OrderPreview> {
    const res = await axios.post(`${API_BASE}/orders/preview`, { addressId }, this.headers());
    return res.data;
  }

  public static async placeOrder(confirmationId: string): Promise<any> {
    const res = await axios.post(`${API_BASE}/orders`, { confirmationId }, this.headers());
    return res.data;
  }

  public static async simulateOrder(orderId: string, status?: string): Promise<any> {
    const res = await axios.post(`${API_BASE}/orders/${orderId}/simulate`, { status }, this.headers());
    return res.data;
  }

  public static async cancelOrder(orderId: string): Promise<any> {
    const res = await axios.post(`${API_BASE}/orders/${orderId}/cancel`, {}, this.headers());
    return res.data;
  }
}
