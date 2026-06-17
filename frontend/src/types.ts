export type User = {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'host' | 'user';
};

export type Conversation = {
  id: string;
  type: 'direct';
  createdAt: string;
  updatedAt: string;
  lastMessageAt?: string | null;
  peer: User | null;
};

export type Attachment = {
  id: string;
  storageMode: 'managed_copy' | 'local_ref';
  originalName: string;
  displayName: string;
  mimeType?: string | null;
  fileSize: number;
  status: 'available' | 'missing' | 'unavailable' | 'deleted';
  sourcePath?: string;
};

export type Message = {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  messageType: 'text' | 'file' | 'system';
  content?: string | null;
  createdAt: string;
  attachment?: Attachment | null;
};
