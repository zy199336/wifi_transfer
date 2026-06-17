import type { Conversation, Message, User } from './types';

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options.headers ?? {})
    }
  });

  if (!response.ok) {
    let message = response.statusText;
    try {
      const data = await response.json();
      message = data.error ?? message;
    } catch {
      // Keep the HTTP status text.
    }
    throw new Error(message);
  }

  return response.json() as Promise<T>;
}

export const api = {
  enter(displayName: string) {
    return request<{ user: User }>('/api/auth/enter', {
      method: 'POST',
      body: JSON.stringify({ displayName })
    });
  },
  logout() {
    return request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
  },
  me() {
    return request<{ user: User }>('/api/auth/me');
  },
  serverInfo() {
    return request<{
      port: number;
      lanAddresses: string[];
      lanUrls: string[];
      managedRoot: string;
    }>('/api/server/info');
  },
  users() {
    return request<{ users: User[] }>('/api/users');
  },
  conversations() {
    return request<{ conversations: Conversation[] }>('/api/conversations');
  },
  directConversation(targetUserId: string) {
    return request<{ conversation: Conversation }>(`/api/conversations/direct/${targetUserId}`, {
      method: 'POST'
    });
  },
  messages(conversationId: string) {
    return request<{ messages: Message[] }>(`/api/conversations/${conversationId}/messages`);
  },
  localRef(conversationId: string, sourcePath: string, displayName?: string) {
    return request<{ message: Message }>(`/api/conversations/${conversationId}/messages/local-ref`, {
      method: 'POST',
      body: JSON.stringify({ sourcePath, displayName })
    });
  },
  upload(conversationId: string, file: File, onProgress: (percent: number) => void) {
    return new Promise<{ message: Message }>((resolve, reject) => {
      const form = new FormData();
      form.append('file', file);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/conversations/${conversationId}/messages/upload`);
      xhr.withCredentials = true;
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(JSON.parse(xhr.responseText));
        } else {
          try {
            reject(new Error(JSON.parse(xhr.responseText).error ?? xhr.statusText));
          } catch {
            reject(new Error(xhr.statusText));
          }
        }
      };
      xhr.onerror = () => reject(new Error('Upload failed'));
      xhr.send(form);
    });
  }
};
