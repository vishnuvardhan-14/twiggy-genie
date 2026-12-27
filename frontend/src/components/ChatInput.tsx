import React from 'react';
import { Send, Loader2 } from 'lucide-react';

interface ChatInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  disabled?: boolean;
}

export const ChatInput: React.FC<ChatInputProps> = ({ value, onChange, onSubmit, disabled }) => {
  return (
    <div className="border-t border-stone-200/80 bg-white/95 backdrop-blur shrink-0 px-4 sm:px-6 py-4 z-10">
      <div className="max-w-3xl mx-auto">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmit();
          }}
          className="flex items-end gap-2 rounded-2xl border border-stone-300 bg-white shadow-sm focus-within:border-orange-400 focus-within:ring-2 focus-within:ring-orange-100 transition-all duration-200 p-2"
        >
          <input
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && onSubmit()}
            disabled={disabled}
            className="flex-1 min-w-0 bg-transparent p-3 text-stone-800 placeholder:text-stone-400 focus:ring-0 outline-none disabled:opacity-60 disabled:cursor-not-allowed"
            placeholder="Craving something? Ask Twiggy Genie…"
            autoComplete="off"
          />
          <button
            type="button"
            onClick={onSubmit}
            disabled={disabled}
            className={[
              'flex items-center justify-center rounded-xl px-2 transition-all duration-200',
              disabled
                ? 'opacity-45 cursor-not-allowed border border-transparent'
                : 'bg-gradient-to-br from-orange-500 to-orange-600 text-white shadow-lg shadow-orange-200 hover:from-orange-600 hover:to-orange-700 hover:shadow-md',
            ].join(' ')}
            aria-label="Send message"
          >
            <span className="sr-only">Send</span>
            {disabled ? (
              <Loader2 className="w-4 h-4 text-white animate-spin" />
            ) : (
              <Send className="w-4 h-4 text-white" />
            )}
          </button>
        </form>
      </div>
    </div>
  );
};
