import React, { useEffect, useState } from 'react';
import { Address } from '../types';
import { CommerceService } from '../services/commerce';

interface Props {
  open: boolean;
  onClose: () => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export const AddressManager: React.FC<Props> = ({ open, onClose, selectedId, onSelect }) => {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<Partial<Address>>({ line1: '', city: '' });
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      setAddresses(await CommerceService.getAddresses());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) load();
  }, [open]);

  if (!open) return null;

  const submit = async () => {
    if (!form.line1 || !form.city) return;
    if (editingId) {
      const updated = await CommerceService.updateAddress(editingId, form);
      setAddresses((prev) => prev.map((a) => (a.id === editingId ? updated : a)));
    } else {
      const created = await CommerceService.addAddress(form as any);
      setAddresses((prev) => [...prev, created]);
    }
    setForm({ line1: '', city: '' });
    setEditingId(null);
  };

  const remove = async (id: string) => {
    await CommerceService.deleteAddress(id);
    setAddresses((prev) => prev.filter((a) => a.id !== id));
    if (selectedId === id) onSelect('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40">
      <div className="bg-white rounded-lg w-full max-w-md p-4 space-y-3">
        <div className="flex justify-between items-center">
          <h2 className="font-semibold">Delivery Addresses</h2>
          <button onClick={onClose} className="text-stone-500">✕</button>
        </div>
        {loading ? <p>Loading...</p> : (
          <ul className="space-y-2 max-h-48 overflow-auto">
            {addresses.map((a) => (
              <li key={a.id} className={`border rounded p-2 ${selectedId === a.id ? 'border-orange-500' : ''}`}>
                <div className="flex justify-between">
                  <div>
                    <div className="font-medium">{a.label || a.line1}</div>
                    <div className="text-sm text-stone-500">{a.line1}, {a.city}</div>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => onSelect(a.id)} className="text-xs text-orange-600">Select</button>
                    <button onClick={() => { setEditingId(a.id); setForm(a); }} className="text-xs">Edit</button>
                    <button onClick={() => remove(a.id)} className="text-xs text-red-600">Delete</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="space-y-2 border-t pt-2">
          <input placeholder="Label" value={form.label || ''} onChange={(e) => setForm({ ...form, label: e.target.value })} className="w-full border rounded px-2 py-1" />
          <input placeholder="Line 1" value={form.line1 || ''} onChange={(e) => setForm({ ...form, line1: e.target.value })} className="w-full border rounded px-2 py-1" />
          <input placeholder="City" value={form.city || ''} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full border rounded px-2 py-1" />
          <button onClick={submit} className="w-full bg-orange-500 text-white rounded py-1">{editingId ? 'Update' : 'Add'}</button>
        </div>
      </div>
    </div>
  );
};
