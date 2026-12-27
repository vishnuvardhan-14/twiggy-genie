import React, { useState, useEffect } from 'react';
import { CommerceService } from './services/commerce';
import { ServerChatClient } from './services/agent';
import { AuthScreen } from './components/AuthScreen';
import { Header } from './components/Header';
import { ChatArea } from './components/ChatArea';
import { ChatInput } from './components/ChatInput';
import { CartSidebar } from './components/CartSidebar';
import { AddressManager } from './components/AddressManager';
import { ChatMessage, UserProfile, Cart, User } from './types';

export default function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(!!localStorage.getItem('twiggy_token'));
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [updatingItem, setUpdatingItem] = useState<string | null>(null);
  const [addressesOpen, setAddressesOpen] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(localStorage.getItem('twiggy_address_id'));

  useEffect(() => {
    if (isAuthenticated) {
      CommerceService.getMe()
        .then((res) => {
          setUser(res.user);
          setProfile(res.profile);
        })
        .catch(() => {});
      CommerceService.getCart().then(setCart).catch(() => {});
    }
  }, [isAuthenticated]);

  const sendMessage = async (override?: string) => {
    const content = (override ?? input).trim();
    if (!content || loading) return;

    const history = [...messages.map((m) => ({ role: m.role, content: m.content })), { role: 'user', content }];

    const userMsg: ChatMessage = {
      id: Date.now().toString(),
      role: 'user',
      content,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    const token = localStorage.getItem('twiggy_token')!;
    const chatClient = new ServerChatClient();
    let assistantMsg: ChatMessage = {
      id: (Date.now() + 1).toString(),
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, assistantMsg]);

    try {
      for await (const chunk of chatClient.chatStream(token, history, profile || undefined, selectedAddressId)) {
        if (chunk.type === 'content') {
          assistantMsg.content += chunk.data;
          setMessages((prev) => prev.map((m) => (m.id === assistantMsg.id ? { ...assistantMsg } : m)));
        } else if (chunk.type === 'tool') {
          assistantMsg.toolCalls = assistantMsg.toolCalls || [];
          if (chunk.data.status === 'calling') {
            assistantMsg.toolCalls.push({ name: chunk.data.name, args: chunk.data.args, result: null });
          } else {
            const lastTool = assistantMsg.toolCalls[assistantMsg.toolCalls.length - 1];
            if (lastTool) lastTool.result = chunk.data.result;
          }
          setMessages((prev) => prev.map((m) => (m.id === assistantMsg.id ? { ...assistantMsg } : m)));
        } else if (chunk.type === 'error') {
          assistantMsg.error = chunk.data || 'The assistant hit an unexpected error.';
          setMessages((prev) => prev.map((m) => (m.id === assistantMsg.id ? { ...assistantMsg } : m)));
        }
      }
      CommerceService.getCart().then(setCart).catch(() => {});
    } catch (e: any) {
      assistantMsg.error = e?.message || 'Unable to reach Twiggy Genie right now. Please try again.';
      setMessages((prev) => prev.map((m) => (m.id === assistantMsg.id ? { ...assistantMsg } : m)));
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    await CommerceService.logout();
    setMessages([]);
    setCart(null);
    setProfile(null);
    setUser(null);
    setIsAuthenticated(false);
  };

  const handleUpdateQty = async (dishId: string, quantity: number) => {
    setUpdatingItem(dishId);
    try {
      const updated = await CommerceService.updateCartItem(dishId, quantity);
      setCart(updated);
    } catch {
      try {
        setCart(await CommerceService.getCart());
      } catch {}
    } finally {
      setUpdatingItem(null);
    }
  };

  const handleRemoveItem = async (dishId: string) => {
    setUpdatingItem(dishId);
    try {
      const updated = await CommerceService.removeCartItem(dishId);
      setCart(updated);
    } catch {
      try {
        setCart(await CommerceService.getCart());
      } catch {}
    } finally {
      setUpdatingItem(null);
    }
  };

  if (!isAuthenticated) {
    return <AuthScreen onSuccess={() => setIsAuthenticated(true)} />;
  }

  const itemCount = cart?.itemCount ?? 0;

  return (
    <div className="h-dvh flex flex-col bg-stone-50 text-stone-900 font-sans antialiased">
      <Header
        profile={profile}
        email={user?.email}
        itemCount={itemCount}
        onCartClick={() => setCartOpen(true)}
        onAddressesClick={() => setAddressesOpen(true)}
        onLogout={handleLogout}
      />
      <div className="flex-1 flex overflow-hidden">
        <main className="flex-1 flex flex-col min-w-0">
          <ChatArea messages={messages} loading={loading} onPrompt={(p) => sendMessage(p)} />
          <ChatInput value={input} onChange={setInput} onSubmit={() => sendMessage()} disabled={loading} />
        </main>
        <CartSidebar
          cart={cart}
          open={cartOpen}
          onClose={() => setCartOpen(false)}
          updatingItem={updatingItem}
          onUpdateQty={handleUpdateQty}
          onRemove={handleRemoveItem}
        />
        <AddressManager
          open={addressesOpen}
          onClose={() => setAddressesOpen(false)}
          selectedId={selectedAddressId}
          onSelect={(id) => {
            setSelectedAddressId(id || null);
            if (id) localStorage.setItem('twiggy_address_id', id);
            else localStorage.removeItem('twiggy_address_id');
          }}
        />
      </div>
    </div>
  );
}
