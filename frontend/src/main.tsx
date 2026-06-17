import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Download, FileUp, FolderInput, LogOut, RefreshCw, Send, Server, UploadCloud } from 'lucide-react';
import { api } from './api';
import type { Conversation, Message, User } from './types';
import './styles.css';

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes)) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`;
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value));
}

function roleLabel(role: User['role']) {
  if (role === 'host') return '服务端主机';
  if (role === 'admin') return '服务端主机';
  return '普通设备';
}

function Entry({ onEnter }: { onEnter: (user: User) => void }) {
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api.enter(displayName);
      onEnter(result.user);
      history.replaceState(null, '', '/app');
    } catch (err) {
      setError(err instanceof Error ? err.message : '进入失败');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-shell">
      <form className="login-panel" onSubmit={submit}>
        <div className="brand-row">
          <Server size={28} />
          <div>
            <h1>LAN File Transfer</h1>
            <p>填写名称后进入文件传输服务</p>
          </div>
        </div>
        <label>
          显示名称
          <input
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            placeholder="例如：客厅电脑 / 张三手机"
            autoComplete="name"
            maxLength={40}
          />
        </label>
        {error && <div className="error">{error}</div>}
        <button className="primary-button" disabled={busy || !displayName.trim()}>
          <Send size={18} />
          {busy ? '进入中' : '进入服务'}
        </button>
        <p className="hint">每台设备进入时填写一个清楚的名称，联系人列表就能看出谁是谁。</p>
      </form>
    </main>
  );
}

function FileCard({ message, currentUser }: { message: Message; currentUser: User }) {
  const attachment = message.attachment;
  if (!attachment) return null;
  const canDownload = attachment.status === 'available';
  const sourceVisible = Boolean(attachment.sourcePath && ['admin', 'host'].includes(currentUser.role));

  return (
    <article className={`file-card ${message.senderId === currentUser.id ? 'own' : ''}`}>
      <div className="file-icon">
        <FileUp size={24} />
      </div>
      <div className="file-info">
        <div className="file-title">{attachment.displayName}</div>
        <div className="file-meta">
          <span>{formatBytes(attachment.fileSize)}</span>
          <span>{message.senderName}</span>
          <span>{formatTime(message.createdAt)}</span>
        </div>
        <div className="status-row">
          <span className={`mode-chip ${attachment.storageMode}`}>
            {attachment.storageMode === 'local_ref' ? '服务端本地引用' : '普通上传'}
          </span>
          <span className={`status-chip ${attachment.status}`}>
            {attachment.status === 'available' ? '可下载' : '源文件不可用'}
          </span>
        </div>
        {sourceVisible && <div className="source-path">{attachment.sourcePath}</div>}
      </div>
      <a
        className={`icon-button ${canDownload ? '' : 'disabled'}`}
        href={canDownload ? `/api/attachments/${attachment.id}/download` : undefined}
        title="下载文件"
      >
        <Download size={20} />
      </a>
    </article>
  );
}

function Composer({
  currentUser,
  conversation,
  onMessage,
  onError
}: {
  currentUser: User;
  conversation: Conversation | null;
  onMessage: (message: Message) => void;
  onError: (message: string) => void;
}) {
  const [progress, setProgress] = useState<number | null>(null);
  const [localPath, setLocalPath] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canUseLocalRef = ['admin', 'host'].includes(currentUser.role);

  async function uploadFile(file: File) {
    if (!conversation) return;
    setProgress(0);
    try {
      const result = await api.upload(conversation.id, file, setProgress);
      onMessage(result.message);
      setProgress(null);
    } catch (err) {
      setProgress(null);
      onError(err instanceof Error ? err.message : '上传失败');
    }
  }

  async function sendLocalRef() {
    if (!conversation || !localPath.trim()) return;
    try {
      const result = await api.localRef(conversation.id, localPath.trim());
      onMessage(result.message);
      setLocalPath('');
    } catch (err) {
      onError(err instanceof Error ? err.message : '发送本地引用失败');
    }
  }

  return (
    <footer
      className="composer"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        const file = event.dataTransfer.files.item(0);
        if (file) void uploadFile(file);
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.item(0);
          event.currentTarget.value = '';
          if (file) void uploadFile(file);
        }}
      />
      <div className="upload-row">
        <button className="secondary-button" disabled={!conversation} onClick={() => fileInputRef.current?.click()}>
          <UploadCloud size={18} />
          上传文件
        </button>
        <div className="drop-zone">拖拽文件到此处上传为 managed_copy</div>
        {progress !== null && <div className="progress"><span style={{ width: `${progress}%` }} /></div>}
      </div>
      {canUseLocalRef && (
        <div className="local-ref-row">
          <FolderInput size={18} />
          <input
            value={localPath}
            onChange={(event) => setLocalPath(event.target.value)}
            placeholder="D:\\LanTransferShared\\example.zip"
            disabled={!conversation}
          />
          <button className="secondary-button" disabled={!conversation || !localPath.trim()} onClick={sendLocalRef}>
            <Send size={18} />
            本地引用
          </button>
        </div>
      )}
    </footer>
  );
}

function AppShell({ currentUser, onLogout }: { currentUser: User; onLogout: () => void }) {
  const [users, setUsers] = useState<User[]>([]);
  const [active, setActive] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState('');
  const [serverInfo, setServerInfo] = useState<{ lanUrls: string[]; managedRoot: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const serverAddress = serverInfo?.lanUrls[0] ?? window.location.origin;
  const serverAddressTitle = serverInfo
    ? `LAN: ${serverInfo.lanUrls.join(', ')}\nStorage: ${serverInfo.managedRoot}`
    : serverAddress;

  async function refreshLists() {
    const userResult = await api.users();
    setUsers(userResult.users);
  }

  async function openConversation(user: User) {
    setError('');
    const result = await api.directConversation(user.id);
    setActive(result.conversation);
    const messagesResult = await api.messages(result.conversation.id);
    setMessages(messagesResult.messages);
    await refreshLists();
  }

  async function refreshMessages(conversation = active) {
    if (!conversation) return;
    const result = await api.messages(conversation.id);
    setMessages(result.messages);
  }

  function addMessage(message: Message) {
    setMessages((existing) => {
      if (existing.some((item) => item.id === message.id)) return existing;
      return [...existing, message];
    });
  }

  useEffect(() => {
    refreshLists().catch((err) => setError(err instanceof Error ? err.message : '加载失败'));
    api.serverInfo().then(setServerInfo).catch(() => undefined);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
    socket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.event === 'NewMessage') {
        const message = data.payload.message as Message;
        setActive((conversation) => {
          if (conversation?.id === message.conversationId) addMessage(message);
          return conversation;
        });
        refreshLists().catch(() => undefined);
      }
      if (data.event === 'AttachmentStatusChanged') {
        setMessages((existing) => existing.map((message) => (
          message.attachment?.id === data.payload.attachmentId
            ? { ...message, attachment: { ...message.attachment, status: data.payload.status } }
            : message
        )));
      }
    };
    return () => socket.close();
  }, []);

  const activePeer = active?.peer;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <strong>{currentUser.displayName}</strong>
          <span>{roleLabel(currentUser.role)}</span>
        </div>
        <div className="server-address" title={serverAddressTitle}>
          <span>局域网访问</span>
          <strong>{serverAddress}</strong>
        </div>
        <button className="icon-button" title="刷新" onClick={() => refreshMessages()}>
          <RefreshCw size={20} />
        </button>
        <button className="icon-button" title="重新进入" onClick={onLogout}>
          <LogOut size={20} />
        </button>
      </header>

      <section className="workspace">
        <aside className="sidebar">
          <div className="side-title">联系人</div>
          <div className="contact-list">
            {users.map((user) => (
              <button key={user.id} className="contact" onClick={() => void openConversation(user)}>
                <span>{user.displayName}</span>
                <small>{roleLabel(user.role)}</small>
              </button>
            ))}
            {users.length === 0 && <div className="side-empty">等待其他设备进入</div>}
          </div>
        </aside>

        <section className="chat">
          <div className="chat-header">
            <div>
              <strong>{activePeer ? activePeer.displayName : '选择联系人开始传输'}</strong>
              <span>{activePeer ? roleLabel(activePeer.role) : '文件不会经公网或 P2P 传输'}</span>
            </div>
          </div>
          {error && <div className="inline-error">{error}</div>}
          <div className="message-list">
            {active && messages.length === 0 && <div className="empty-state">当前会话还没有文件消息</div>}
            {!active && <div className="empty-state">从左侧联系人列表打开一个一对一会话</div>}
            {messages.map((message) => (
              <FileCard key={message.id} message={message} currentUser={currentUser} />
            ))}
            <div ref={bottomRef} />
          </div>
          <Composer
            currentUser={currentUser}
            conversation={active}
            onMessage={addMessage}
            onError={setError}
          />
        </section>
      </section>
    </main>
  );
}

function Root() {
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    api.me()
      .then((result) => setUser(result.user))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  async function logout() {
    await api.logout().catch(() => undefined);
    setUser(null);
    history.replaceState(null, '', '/');
  }

  if (checking) return <div className="loading">Loading</div>;
  return user ? <AppShell currentUser={user} onLogout={logout} /> : <Entry onEnter={setUser} />;
}

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
