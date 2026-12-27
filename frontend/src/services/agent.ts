import { UserProfile } from '../types';

/**
 * Server-side chat client for frontend to securely communicate with backend /api/chat.
 */
export class ServerChatClient {
  private apiUrl: string;

  constructor(apiUrl?: string) {
    this.apiUrl = apiUrl || import.meta.env.VITE_API_URL || 'http://localhost:4000';
  }

  async *chatStream(
    token: string,
    messages: Array<{ role: string; content: string }>,
    userProfile?: UserProfile,
    selectedAddressId?: string | null
  ): AsyncGenerator<{ type: 'content' | 'tool' | 'done' | 'error'; data: any }> {
    const response = await fetch(`${this.apiUrl}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
      },
      body: JSON.stringify({ messages, userProfile, selectedAddressId }),
    });

    if (!response.ok) {
      const err = await response.json().catch(() => ({}));
      throw new Error(err?.error?.message || `Server responded with ${response.status}`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('Response body reader unresolvable');

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const jsonStr = line.slice(6).trim();
          if (!jsonStr) continue;
          try {
            const chunk = JSON.parse(jsonStr);
            yield chunk;
          } catch (e) {
            console.error('Failed to parse SSE JSON chunk:', e);
          }
        }
      }
    }
  }
}
