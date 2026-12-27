import React from 'react';
import { UserProfile } from '../types';
import { Leaf, MapPin, Wallet, LogOut, ChefHat, ShoppingCart } from 'lucide-react';

interface HeaderProps {
  profile: UserProfile | null;
  email?: string;
  itemCount: number;
  onCartClick: () => void;
  onAddressesClick: () => void;
  onLogout: () => void;
}

const dietStyle: Record<string, { icon: string; text: string }> = {
  veg: { icon: 'text-green-600', text: 'text-green-700' },
  jain: { icon: 'text-green-600', text: 'text-green-700' },
  eggetarian: { icon: 'text-amber-500', text: 'text-amber-700' },
  nonveg: { icon: 'text-red-600', text: 'text-red-700' },
};

const dietLabel: Record<string, string> = {
  veg: 'Veg',
  jain: 'Jain',
  eggetarian: 'Egg',
  nonveg: 'Non-veg',
};

export const Header: React.FC<HeaderProps> = ({
  profile,
  email,
  itemCount,
  onCartClick,
  onAddressesClick,
  onLogout,
}) => {
  const diet = dietStyle[profile?.diet || 'veg'] || dietStyle.veg;

  return (
    <header className="h-16 shrink-0 flex items-center justify-between gap-4 border-b border-stone-200/80 bg-white px-4 sm:px-6 z-30">
      {/* Left: brand */}
      <div className="flex items-center gap-2.5 min-w-0">
        <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-orange-500 to-orange-600 text-white shadow-md shadow-orange-200 flex items-center justify-center shrink-0">
          <ChefHat className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-lg font-bold tracking-tight text-stone-900 leading-tight">
            Twiggy Genie
          </h1>
          <p className="text-[11px] font-medium text-stone-400 leading-tight hidden sm:block">
            AI food assistant
          </p>
        </div>
      </div>

      {/* Right: profile + actions */}
      <div className="flex items-center gap-2 sm:gap-3">
        {profile && (
          <div className="hidden lg:flex items-center gap-2 rounded-full border border-stone-200 bg-stone-50/80 pl-3 pr-3.5 py-1.5">
            <Leaf className={`w-3.5 h-3.5 ${diet.icon}`} />
            <span className={`text-xs font-semibold ${diet.text}`}>
              {dietLabel[profile.diet] || profile.diet}
            </span>
            <span className="w-px h-3.5 bg-stone-300"></span>
            <MapPin className="w-3.5 h-3.5 text-stone-400" />
            <span className="text-xs font-medium text-stone-600 capitalize">
              {profile.city}
            </span>
            <span className="w-px h-3.5 bg-stone-300"></span>
            <Wallet className="w-3.5 h-3.5 text-stone-400" />
            <span className="text-xs font-medium text-stone-600">
              ₹{profile.budgetInr}
            </span>
          </div>
        )}

        {/* Mobile cart toggle (desktop has a persistent sidebar) */}
        <button
          onClick={onCartClick}
          className="lg:hidden relative flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white hover:bg-orange-50 hover:border-orange-200 px-3 py-2 text-sm font-medium text-stone-700 transition-colors"
          aria-label={`View cart (${itemCount} items)`}
        >
          <ShoppingCart className="w-4 h-4" />
          <span className="hidden sm:inline">Cart</span>
          {itemCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-orange-600 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
              {itemCount}
            </span>
          )}
        </button>

        <button
          onClick={onAddressesClick}
          className="flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white hover:bg-orange-50 hover:border-orange-200 px-3 py-2 text-sm font-medium text-stone-600 hover:text-orange-600 transition-colors"
          aria-label="Manage addresses"
        >
          <MapPin className="w-4 h-4" />
          <span className="hidden sm:inline">Addresses</span>
        </button>

        <button
          onClick={onLogout}
          className="flex items-center gap-1.5 rounded-xl border border-stone-200 bg-white hover:bg-orange-50 hover:border-orange-200 px-3 py-2 text-sm font-medium text-stone-600 hover:text-orange-600 transition-colors"
          aria-label="Log out"
        >
          <LogOut className="w-4 h-4" />
          <span className="hidden sm:inline">Log out</span>
        </button>
      </div>
    </header>
  );
};
