import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { ChatMessage } from '../types';
import {
  Bot,
  Sparkles,
  Wrench,
  ChevronDown,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Search,
  UtensilsCrossed,
  ShoppingCart,
  ReceiptText,
} from 'lucide-react';

interface ChatAreaProps {
  messages: ChatMessage[];
  loading: boolean;
  onPrompt: (prompt: string) => void;
}

const TOOL_META: Record<string, string> = {
  search_restaurants: 'Searching restaurants',
  get_menu: 'Browsing the menu',
  add_to_cart: 'Adding items to your cart',
  view_cart: 'Checking your cart',
  preview_order: 'Previewing your order',
  place_order: 'Placing your order',
  track_order: 'Tracking your order',
  cancel_order: 'Cancelling your order',
};

const EXAMPLE_PROMPTS = [
  {
    icon: Search,
    text: 'Find a veg restaurant in Bengaluru with dishes under ₹300',
  },
  {
    icon: UtensilsCrossed,
    text: 'I am Jain — show me Jain-friendly restaurants that are open now',
  },
  {
    icon: ShoppingCart,
    text: 'Add 2 Masala Dosas to my cart and show the total',
  },
  {
    icon: ReceiptText,
    text: 'Preview my order and keep it under my budget',
  },
];

const VegDot: React.FC<{ vegType: string }> = ({ vegType }) => {
  const isVeg = vegType === 'veg' || vegType === 'jain' || vegType === 'eggetarian';
  return (
    <span
      className={`inline-flex w-3 h-3 rounded-[3px] border-2 items-center justify-center shrink-0 ${
        isVeg ? 'border-green-600' : 'border-red-600'
      }`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${isVeg ? 'bg-green-600' : 'bg-red-600'}`}></span>
    </span>
  );
};

const WelcomeScreen: React.FC<{ onPrompt: (prompt: string) => void }> = ({ onPrompt }) => (
  <div className="flex flex-col items-center text-center py-10 sm:py-14 animate-in fade-in duration-500">
    <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-orange-500 to-orange-600 text-white shadow-lg shadow-orange-200 flex items-center justify-center mb-5">
      <Sparkles className="w-8 h-8" />
    </div>
    <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-stone-900">
      Hungry? Your wish is my command
    </h2>
    <p className="mt-2 text-sm sm:text-base text-stone-500 max-w-md">
      I find restaurants and dishes that fit your diet, allergies, and budget, then
      build your cart and place the order for you.
    </p>

    <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-2xl">
      {EXAMPLE_PROMPTS.map((p, i) => {
        const Icon = p.icon;
        return (
          <button
            key={i}
            onClick={() => onPrompt(p.text)}
            className="group flex items-start gap-3 text-left rounded-2xl border border-stone-200 bg-white hover:border-orange-300 hover:bg-orange-50/60 px-4 py-3.5 shadow-sm hover:shadow-md transition-all"
          >
            <div className="w-9 h-9 rounded-xl bg-orange-100 text-orange-600 flex items-center justify-center shrink-0 group-hover:bg-orange-200 transition-colors">
              <Icon className="w-4 h-4" />
            </div>
            <span className="text-sm text-stone-700 leading-snug pt-1.5">
              {p.text}
            </span>
          </button>
        );
      })}
    </div>

    <p className="mt-8 text-xs text-stone-400">
      Try one of the prompts above, or type your own below.
    </p>
  </div>
);

const ToolCallChip: React.FC<{ tool: { name: string; args: any; result: any } }> = ({ tool }) => {
  const [open, setOpen] = useState(false);
  const label = TOOL_META[tool.name] || tool.name;
  const isCalling = tool.result === null;

  return (
    <div className="mt-2 rounded-xl border border-stone-200/80 bg-stone-50/70 overflow-hidden">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-stone-100/60 transition-colors"
      >
        <div className="w-6 h-6 rounded-lg bg-orange-100 text-orange-600 flex items-center justify-center shrink-0">
          {isCalling ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-green-600" />
          )}
        </div>
        <span className="text-xs font-medium text-stone-700 flex-1">
          {label}
        </span>
        <span className="text-[10px] font-medium text-stone-400">
          {isCalling ? 'running…' : 'done'}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-stone-400 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div className="px-3 pb-3 pt-1 space-y-2 border-t border-stone-200/60">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
              Input
            </p>
            <pre className="text-[11px] font-mono text-stone-600 bg-white rounded-lg border border-stone-200/70 p-2 overflow-x-auto max-h-36">
              {JSON.stringify(tool.args, null, 2)}
            </pre>
          </div>
          {!isCalling && (
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 mb-1">
                Result
              </p>
              <pre className="text-[11px] font-mono text-stone-600 bg-white rounded-lg border border-stone-200/70 p-2 overflow-x-auto max-h-40">
                {typeof tool.result === 'string'
                  ? tool.result
                  : JSON.stringify(tool.result, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const MessageBubble: React.FC<{ message: ChatMessage }> = ({ message }) => {
  const isUser = message.role === 'user';

  return (
    <div
      className={`flex items-start gap-3 ${isUser ? 'justify-end' : 'justify-start'} animate-in fade-in slide-in-from-bottom-2 duration-300`}
    >
      {!isUser && (
        <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-orange-100 to-amber-100 text-orange-600 ring-1 ring-orange-200/60 flex items-center justify-center shrink-0 mt-0.5">
          <Bot className="w-5 h-5" />
        </div>
      )}

      <div
        className={`max-w-[85%] sm:max-w-[75%] rounded-2xl px-4 py-3 shadow-sm ${
          isUser
            ? 'bg-gradient-to-br from-orange-500 to-orange-600 text-white rounded-br-md'
            : 'bg-white border border-stone-200/80 text-stone-800 rounded-tl-md'
        }`}
      >
        {isUser ? (
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{message.content}</p>
        ) : message.error ? (
          <div className="flex items-start gap-2 text-red-700">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-medium">Something went wrong</p>
              <p className="text-xs text-red-600 mt-0.5">{message.error}</p>
            </div>
          </div>
        ) : (
          <div className="tg-prose text-sm leading-relaxed">
            {message.content ? (
              <ReactMarkdown>{message.content}</ReactMarkdown>
            ) : (
              <span className="inline-flex items-center gap-1 text-stone-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span className="text-xs">Thinking…</span>
              </span>
            )}
          </div>
        )}

        {message.toolCalls && message.toolCalls.length > 0 && (
          <div className="mt-2 -mb-1">
            {message.toolCalls.map((tc, i) => (
              <ToolCallChip key={i} tool={tc} />
            ))}
          </div>
        )}
      </div>

      {isUser && (
        <div className="w-9 h-9 rounded-2xl bg-stone-200 text-stone-600 flex items-center justify-center shrink-0 mt-0.5">
          <span className="text-xs font-bold">You</span>
        </div>
      )}
    </div>
  );
};

const TypingIndicator: React.FC = () => (
  <div className="flex items-start gap-3 animate-in fade-in duration-200">
    <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-orange-100 to-amber-100 text-orange-600 ring-1 ring-orange-200/60 flex items-center justify-center shrink-0">
      <Bot className="w-5 h-5" />
    </div>
    <div className="bg-white border border-stone-200/80 rounded-2xl rounded-tl-md px-4 py-3 shadow-sm">
      <div className="tg-typing-dot flex items-center gap-1.5">
        <span></span>
        <span></span>
        <span></span>
      </div>
    </div>
  </div>
);

export const ChatArea: React.FC<ChatAreaProps> = ({ messages, loading, onPrompt }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    nearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 160;
  };

  useEffect(() => {
    if (nearBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages, loading]);

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      className="flex-1 overflow-y-auto nice-scroll bg-gradient-to-b from-amber-50/60 via-white to-white"
    >
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        {messages.length === 0 && !loading && <WelcomeScreen onPrompt={onPrompt} />}

        {messages.map((m) => (
          <MessageBubble key={m.id} message={m} />
        ))}

        {loading && <TypingIndicator />}

        <div ref={bottomRef} />
      </div>
    </div>
  );
};

