import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CommerceService } from '../services/commerce';
import { Cart, CartItem } from '../types';
import {
  ShoppingCart,
  Store,
  ArrowDown,
  ArrowUp,
  Trash2,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
} from 'lucide-react';

const formatPrice = (inr: number) => `₹${inr}`;

const CartItemRow: React.FC<{
  item: CartItem;
  onUpdateQty: (dishId: string, quantity: number) => void;
  onRemove: (dishId: string) => void;
}> = ({ item, onUpdateQty, onRemove }) => {
  const [decrementing, setDecrementing] = useState(false);
  const [incrementing, setIncrementing] = useState(false);
  const [removing, setRemoving] = useState(false);

  const isVeg = item.vegType === 'veg' || item.vegType === 'jain' || item.vegType === 'eggetarian';
  const lineTotal = item.lineTotalInr ?? item.unitPriceInr * item.quantity;

  const handleQtyChange = async (delta: number) => {
    const nextQty = item.quantity + delta;
    if (nextQty < 1) {
      handleRemove();
      return;
    }
    setDecrementing(delta < 0);
    setIncrementing(delta > 0);
    try {
      await onUpdateQty(item.dishId, nextQty);
    } catch {
      // Parent refetch restores UI on error
    } finally {
      setDecrementing(false);
      setIncrementing(false);
    }
  };

  const handleRemove = async () => {
    setRemoving(true);
    try {
      await onRemove(item.dishId);
    } catch {
      // Parent refetch restores UI on error
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="flex gap-3 py-3 shrink-0">
      <div className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 ${isVeg ? 'border-green-600 bg-green-50' : 'border-red-600 bg-red-50'}`}>
        <span
          className={`w-2.5 h-2.5 rounded-full ${isVeg ? 'bg-green-600' : 'bg-red-600'}`}
          title={item.vegType === 'veg' ? 'Vegetarian' : item.vegType === 'jain' ? 'Jain' : item.vegType === 'eggetarian' ? 'Eggetarian' : 'Non-vegetarian'}
        />
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-stone-800 truncate leading-snug">
          {item.name}
        </p>
        <p className="text-xs text-stone-500 leading-tight">
          {formatPrice(item.unitPriceInr)} each
        </p>
      </div>

      <div className="flex items-end gap-2">
        <div className="flex items-center gap-1">
          <button
            onClick={() => handleQtyChange(-1)}
            disabled={decrementing || item.quantity <= 1}
            className="w-7 h-7 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-40 flex items-center justify-center text-stone-600 transition-colors"
          >
            <ArrowDown className="w-2.5 h-2.5" />
          </button>
          <span className="w-8 text-center font-semibold text-stone-700 text-xs">
            {item.quantity}
          </span>
          <button
            onClick={() => handleQtyChange(+1)}
            disabled={incrementing}
            className="w-7 h-7 rounded-lg border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-40 flex items-center justify-center text-stone-600 transition-colors"
          >
            <ArrowUp className="w-2.5 h-2.5" />
          </button>
        </div>

        <span className="ml-2 min-w-[48px] text-right font-semibold text-stone-800 text-sm">
          {formatPrice(lineTotal)}
        </span>

        <button
          onClick={handleRemove}
          disabled={removing}
          className="ml-2 shrink-0 w-7 h-7 rounded-lg border border-stone-200 bg-stone-50 hover:bg-red-50 text-stone-500 hover:text-red-600 hover:border-red-200 disabled:opacity-40 flex items-center justify-center text-xs transition-colors"
          aria-label="Remove item"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};


const CartEmpty: React.FC<{ onClose?: () => void }> = ({ onClose }) => (
  <div className="flex flex-col items-center gap-3 py-12 text-center">
    <div className="w-20 h-20 rounded-full bg-amber-50 flex items-center justify-center mb-1">
      <ShoppingCart className="w-9 h-9 text-amber-500" />
    </div>
    <h3 className="text-sm font-semibold text-stone-900">Your cart is empty</h3>
    <p className="text-xs text-stone-500 max-w-[180px]">
      Ask Twiggy Genie to find dishes and add them to your cart.{" "}
      {onClose ? (
        <span className="ml-1 text-xs font-medium text-orange-600 underline underline-offset-2 hover:text-orange-700 cursor-pointer" onClick={onClose}>
          Browse restaurants
        </span>
      ) : (
        <span className="ml-1 text-xs font-medium text-orange-600 underline underline-offset-2">
          Browse restaurants in chat
        </span>
      )}
    </p>
  </div>
);

const CartPanelHeader: React.FC<{ itemCount: number; onClose?: () => void }> = ({
  itemCount,
  onClose,
}) => (
  <div className="flex items-center justify-between gap-3 pb-3 border-b border-stone-200/60">
    <div className="flex items-center gap-2">
      <Store className="w-5 h-5 text-orange-600" />
      <div className="min-w-0">
        <p className="text-sm font-bold text-stone-900 leading-tight">
          {itemCount > 0 ? `Your cart • ${itemCount} item${itemCount === 1 ? '' : 's'}` : 'Your cart'}
        </p>
        <p className="text-[11px] text-stone-500 leading-tight">
          One active restaurant order at a time
        </p>
      </div>
    </div>
    {onClose && (
      <button
        onClick={onClose}
        className="w-8 h-8 rounded-xl border border-stone-200 bg-stone-50 flex items-center justify-center text-stone-500 hover:bg-stone-100 hover:text-stone-900 transition-colors"
        aria-label="Close cart"
      >
        <ArrowDown className="w-3.5 h-3.5" />
      </button>
    )}
  </div>
);

const CartFooter: React.FC<{ subtotal: number; empty: boolean }> = ({
  subtotal,
  empty,
}) => (
  <div className="border-t border-stone-200/60 pt-4 space-y-2">
    <div className="flex items-center justify-between text-sm">
      <span className="text-stone-600">Subtotal</span>
      <span className="font-bold text-stone-900">{formatPrice(subtotal)}</span>
    </div>
    <p className="text-[11px] text-stone-500 leading-tight">
      Taxes and delivery fees are confirmed at order preview — Twiggy Genie will show
      the final total before you commit.
    </p>
    {empty && (
      <p className="text-[11px] text-orange-600 font-medium leading-tight">
        No delivery minimum — order anything you crave.
      </p>
    )}
  </div>
);

export interface CartSidebarProps {
  cart: Cart | null;
  open: boolean;
  onClose: () => void;
  updatingItem: string | null;
  onUpdateQty: (dishId: string, quantity: number) => Promise<void>;
  onRemove: (dishId: string) => Promise<void>;
}

export const CartSidebar: React.FC<CartSidebarProps> = ({
  cart,
  open,
  onClose,
  updatingItem,
  onUpdateQty,
  onRemove,
}) => {
  const itemCount = cart?.itemCount ?? 0;
  const subtotal = cart?.subtotalInr ?? 0;
  const empty = itemCount === 0;
  const isLoading = updatingItem !== null;

  return (
    <>
      {/* Desktop: fixed-width sidebar next to chat */}
      <aside className="hidden lg:flex w-96 shrink-0 flex-col border-l border-stone-200/80 bg-white z-20">
        <CartPanelInner cart={cart} itemCount={itemCount} subtotal={subtotal} empty={empty} isLoading={isLoading} onUpdateQty={onUpdateQty} onRemove={onRemove} />
      </aside>

      {/* Mobile: slide-over drawer with backdrop */}
      <AnimatePresence mode="wait">
        {open ? (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/45 backdrop-blur-sm z-40 lg:hidden"
              onClick={onClose}
            />
            <motion.aside
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 320, damping: 30 }}
              className="fixed inset-y-0 right-0 w-[92vw] max-w-sm bg-white z-50 shadow-2xl lg:hidden flex flex-col"
            >
              <CartPanelHeader itemCount={itemCount} onClose={onClose} />
              <div className="flex-1 overflow-y-auto nice-scroll px-4 py-4 space-y-3">
                {empty ? (
                  <CartEmpty onClose={() => setTimeout(() => onClose(), 200)} />
                ) : (
                  cart?.items.map((item) => (
                    <CartItemRow
                      key={item.dishId}
                      item={item}
                      onUpdateQty={onUpdateQty}
                      onRemove={onRemove}
                    />
                  ))
                )}
              </div>
              <div className="border-t border-stone-200/80 px-4 py-5 shadow-sm">
                <CartFooter subtotal={subtotal} empty={empty} />
                <button
                  onClick={onClose}
                  disabled={isLoading}
                  className="mt-4 w-full py-3 rounded-xl border border-transparent bg-gradient-to-br from-orange-500 to-orange-600 text-white font-semibold shadow-lg shadow-orange-200 hover:shadow-orange-300 disabled:opacity-45 disabled:cursor-not-allowed transition-all"
                >
                  Go to chat &amp; place order
                </button>
              </div>
            </motion.aside>
          </>
        ) : null}
      </AnimatePresence>
    </>
  );
};

const CartPanelInner: React.FC<{
  cart: Cart | null;
  itemCount: number;
  subtotal: number;
  empty: boolean;
  isLoading: boolean;
  onUpdateQty: (dishId: string, quantity: number) => Promise<void>;
  onRemove: (dishId: string) => Promise<void>;
}> = ({ cart, itemCount, subtotal, empty, isLoading, onUpdateQty, onRemove }) => (
  <div className="flex flex-col h-full border-l border-stone-200/80 bg-white">
    <CartPanelHeader itemCount={itemCount} />
    <div className="flex-1 overflow-y-auto nice-scroll px-4 py-4 space-y-3">
      {empty ? (
        <CartEmpty />
      ) : (
        cart?.items.map((item) => (
          <CartItemRow
            key={item.dishId}
            item={item}
            onUpdateQty={onUpdateQty}
            onRemove={onRemove}
          />
        ))
      )}
    </div>
    <div className="border-t border-stone-200/80 px-4 py-4 shadow-sm bg-white/95 backdrop-blur">
      <CartFooter subtotal={subtotal} empty={empty} />
    </div>
  </div>
);

