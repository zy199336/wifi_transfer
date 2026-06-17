import cookie from 'cookie';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import multer from 'multer';
import mime from 'mime-types';
import { randomId, randomToken } from './security.js';
import { assertManagedPathSafe, normalizeLocalReferencePath } from './pathGuard.js';
import { conversationDto, messageDto, publicUser } from './dto.js';
import { normalizeUploadedFileName } from './fileNames.js';

const ONE_WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function createLanTransferServer({ db, config, staticRoot }) {
  fs.mkdirSync(config.Storage.ManagedRoot, { recursive: true });
  fs.mkdirSync(config.Storage.TempRoot, { recursive: true });

  const app = express();
  const server = createServer(app);
  const clients = new Map();

  if (config.Server.TrustProxyHeaders) {
    app.set('trust proxy', true);
  }

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  function runTransaction(work) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const upload = multer({
    dest: config.Storage.TempRoot,
    limits: {
      fileSize: Number(config.Storage.MaxUploadSizeMb ?? 2048) * 1024 * 1024
    }
  });

  function getLanAddresses() {
    const addresses = Object.values(os.networkInterfaces())
      .flat()
      .filter((address) => address && address.family === 'IPv4' && !address.internal)
      .map((address) => address.address);
    const usable = addresses.filter((address) => !address.startsWith('169.254.'));
    const privateLan = usable.filter((address) => (
      address.startsWith('10.')
      || address.startsWith('192.168.')
      || /^172\.(1[6-9]|2\d|3[0-1])\./.test(address)
    ));
    return [...privateLan, ...usable.filter((address) => !privateLan.includes(address)), ...addresses.filter((address) => address.startsWith('169.254.'))];
  }

  function normalizeIp(ip) {
    if (!ip) return '';
    if (ip.startsWith('::ffff:')) return ip.slice('::ffff:'.length);
    if (ip === '::1') return '127.0.0.1';
    return ip;
  }

  function getClientIp(req) {
    return normalizeIp(req.ip || req.socket?.remoteAddress || '');
  }

  function isHostRequest(req) {
    const clientIp = getClientIp(req);
    if (clientIp === '127.0.0.1' || clientIp === 'localhost') return true;
    return getLanAddresses().includes(clientIp);
  }

  function ensureStorageRoots() {
    fs.mkdirSync(config.Storage.ManagedRoot, { recursive: true });
    fs.mkdirSync(config.Storage.TempRoot, { recursive: true });
  }

  function getSessionUser(req) {
    const cookies = cookie.parse(req.headers.cookie ?? '');
    const token = cookies.lan_session;
    if (!token) return null;
    const row = db.prepare(`
      SELECT u.*
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token = ? AND s.expires_at > ? AND u.is_disabled = 0
    `).get(token, new Date().toISOString());
    if (!row) return null;
    return row;
  }

  function createSessionForUser(user, res) {
    const token = randomToken();
    const now = new Date();
    const expires = new Date(now.getTime() + ONE_WEEK_MS);
    db.prepare(`
      INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)
    `).run(token, user.id, now.toISOString(), expires.toISOString());

    res.setHeader('Set-Cookie', cookie.serialize('lan_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      expires
    }));
  }

  function requireAuth(req, res, next) {
    const user = getSessionUser(req);
    if (!user) return res.status(401).json({ error: 'Authentication required' });
    req.user = user;
    next();
  }

  function isMember(conversationId, userId) {
    return Boolean(db.prepare(`
      SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?
    `).get(conversationId, userId));
  }

  function requireMember(req, res, next) {
    if (!isMember(req.params.conversationId, req.user.id)) {
      return res.status(403).json({ error: 'You are not a member of this conversation' });
    }
    next();
  }

  function selectMessage(messageId, viewerRole) {
    const row = db.prepare(`
      SELECT
        m.*,
        u.display_name AS sender_name,
        a.id AS attachment_id,
        a.storage_mode,
        a.original_name,
        a.display_name,
        a.mime_type,
        a.file_size,
        a.managed_path,
        a.source_path,
        a.status
      FROM messages m
      JOIN users u ON u.id = m.sender_id
      LEFT JOIN attachments a ON a.message_id = m.id
      WHERE m.id = ?
    `).get(messageId);
    return row ? messageDto(row, viewerRole) : null;
  }

  function getConversationMemberIds(conversationId) {
    return db.prepare(`
      SELECT user_id FROM conversation_members WHERE conversation_id = ?
    `).all(conversationId).map((row) => row.user_id);
  }

  function notifyUsers(userIds, event, payload) {
    const body = JSON.stringify({ event, payload });
    for (const [socket, meta] of clients) {
      if (userIds.includes(meta.userId) && socket.readyState === socket.OPEN) {
        socket.send(body);
      }
    }
  }

  function notifyConversation(conversationId, event, payload) {
    notifyUsers(getConversationMemberIds(conversationId), event, payload);
  }

  function createFileMessage({ conversationId, senderId, attachment }) {
    const now = new Date().toISOString();
    const messageId = randomId();
    const attachmentId = attachment.id ?? randomId();
    runTransaction(() => {
      db.prepare(`
        INSERT INTO messages (id, conversation_id, sender_id, message_type, content, created_at)
        VALUES (?, ?, ?, 'file', NULL, ?)
      `).run(messageId, conversationId, senderId, now);

      db.prepare(`
        INSERT INTO attachments (
          id, message_id, storage_mode, original_name, display_name, mime_type, file_size, sha256,
          managed_path, source_path, source_last_write, status, created_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', ?)
      `).run(
        attachmentId,
        messageId,
        attachment.storageMode,
        attachment.originalName,
        attachment.displayName,
        attachment.mimeType ?? null,
        attachment.fileSize,
        attachment.sha256 ?? null,
        attachment.managedPath ?? null,
        attachment.sourcePath ?? null,
        attachment.sourceLastWrite ?? null,
        now
      );

      db.prepare(`
        UPDATE conversations SET updated_at = ?, last_message_at = ? WHERE id = ?
      `).run(now, now, conversationId);
    });
    const message = selectMessage(messageId, 'user');
    notifyConversation(conversationId, 'NewMessage', { conversationId, message });
    notifyConversation(conversationId, 'ConversationUpdated', { conversationId, lastMessageAt: now });
    return selectMessage(messageId, db.prepare('SELECT role FROM users WHERE id = ?').get(senderId).role);
  }

  app.post('/api/auth/enter', (req, res) => {
    const displayName = String(req.body.displayName ?? '').trim().slice(0, 40);
    const role = isHostRequest(req) ? 'host' : 'user';
    if (!displayName) {
      return res.status(400).json({ error: 'Display name is required' });
    }

    const now = new Date().toISOString();
    const user = {
      id: randomId(),
      username: `${role}-${displayName.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/gi, '-').replace(/^-|-$/g, '') || 'device'}-${randomToken().slice(0, 6)}`,
      display_name: displayName,
      password_hash: 'role-entry',
      role,
      created_at: now,
      updated_at: now,
      is_disabled: 0
    };
    db.prepare(`
      INSERT INTO users (id, username, display_name, password_hash, role, created_at, updated_at, is_disabled)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      user.id,
      user.username,
      user.display_name,
      user.password_hash,
      user.role,
      user.created_at,
      user.updated_at
    );

    createSessionForUser(user, res);
    res.json({ user: publicUser(user) });
  });

  app.post('/api/auth/logout', requireAuth, (req, res) => {
    const cookies = cookie.parse(req.headers.cookie ?? '');
    if (cookies.lan_session) {
      db.prepare('DELETE FROM sessions WHERE token = ?').run(cookies.lan_session);
    }
    res.setHeader('Set-Cookie', cookie.serialize('lan_session', '', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      expires: new Date(0)
    }));
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({ user: publicUser(req.user) });
  });

  app.get('/api/server/info', requireAuth, (req, res) => {
    const lanAddresses = getLanAddresses();
    const port = config.Server.Port;
    res.json({
      port,
      lanAddresses,
      lanUrls: lanAddresses.map((address) => `http://${address}:${port}`),
      managedRoot: config.Storage.ManagedRoot
    });
  });

  app.get('/api/users', requireAuth, (req, res) => {
    const users = db.prepare(`
      SELECT id, username, display_name, role
      FROM users
      WHERE is_disabled = 0 AND id <> ? AND username NOT IN ('admin', 'user1', 'user2')
      ORDER BY display_name COLLATE NOCASE
    `).all(req.user.id).map(publicUser);
    res.json({ users });
  });

  app.get('/api/users/online', requireAuth, (_req, res) => {
    const onlineIds = [...clients.values()].map((meta) => meta.userId);
    res.json({ onlineUserIds: [...new Set(onlineIds)] });
  });

  app.get('/api/conversations', requireAuth, (req, res) => {
    const rows = db.prepare(`
      SELECT
        c.*,
        peer.id AS peer_id,
        peer.username AS peer_username,
        peer.display_name AS peer_display_name,
        peer.role AS peer_role
      FROM conversations c
      JOIN conversation_members me ON me.conversation_id = c.id AND me.user_id = ?
      LEFT JOIN conversation_members other ON other.conversation_id = c.id AND other.user_id <> ?
      LEFT JOIN users peer ON peer.id = other.user_id
      ORDER BY COALESCE(c.last_message_at, c.created_at) DESC
    `).all(req.user.id, req.user.id);
    res.json({ conversations: rows.map(conversationDto) });
  });

  app.post('/api/conversations/direct/:targetUserId', requireAuth, (req, res) => {
    const target = db.prepare('SELECT * FROM users WHERE id = ? AND is_disabled = 0').get(req.params.targetUserId);
    if (!target || target.id === req.user.id) {
      return res.status(404).json({ error: 'Target user not found' });
    }

    const existing = db.prepare(`
      SELECT c.id
      FROM conversations c
      JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
      JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
      WHERE c.type = 'direct'
      LIMIT 1
    `).get(req.user.id, target.id);

    let conversationId = existing?.id;
    if (!conversationId) {
      const now = new Date().toISOString();
      conversationId = randomId();
      runTransaction(() => {
        db.prepare(`
          INSERT INTO conversations (id, type, created_at, updated_at, last_message_at)
          VALUES (?, 'direct', ?, ?, NULL)
        `).run(conversationId, now, now);
        db.prepare(`
          INSERT INTO conversation_members (id, conversation_id, user_id, created_at) VALUES (?, ?, ?, ?)
        `).run(randomId(), conversationId, req.user.id, now);
        db.prepare(`
          INSERT INTO conversation_members (id, conversation_id, user_id, created_at) VALUES (?, ?, ?, ?)
        `).run(randomId(), conversationId, target.id, now);
      });
    }

    const row = db.prepare(`
      SELECT
        c.*,
        peer.id AS peer_id,
        peer.username AS peer_username,
        peer.display_name AS peer_display_name,
        peer.role AS peer_role
      FROM conversations c
      LEFT JOIN conversation_members other ON other.conversation_id = c.id AND other.user_id <> ?
      LEFT JOIN users peer ON peer.id = other.user_id
      WHERE c.id = ?
    `).get(req.user.id, conversationId);
    res.json({ conversation: conversationDto(row) });
  });

  app.get('/api/conversations/:conversationId/messages', requireAuth, requireMember, (req, res) => {
    const rows = db.prepare(`
      SELECT
        m.*,
        u.display_name AS sender_name,
        a.id AS attachment_id,
        a.storage_mode,
        a.original_name,
        a.display_name,
        a.mime_type,
        a.file_size,
        a.managed_path,
        a.source_path,
        a.status
      FROM messages m
      JOIN users u ON u.id = m.sender_id
      LEFT JOIN attachments a ON a.message_id = m.id
      WHERE m.conversation_id = ?
      ORDER BY m.created_at ASC
    `).all(req.params.conversationId);
    res.json({ messages: rows.map((row) => messageDto(row, req.user.role)) });
  });

  app.post('/api/conversations/:conversationId/messages/upload', requireAuth, requireMember, (req, _res, next) => {
    ensureStorageRoots();
    next();
  }, upload.single('file'), (req, res, next) => {
    if (!req.file) return res.status(400).json({ error: 'file field is required' });

    try {
      const attachmentId = randomId();
      const originalName = normalizeUploadedFileName(req.file.originalname, 'download.bin');
      const ext = path.extname(originalName);
      const now = new Date();
      const relativeParts = [
        String(now.getFullYear()),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0')
      ];
      const relativeDir = path.join(...relativeParts);
      const managedPath = path.join(relativeDir, `${attachmentId}${ext}`);
      const fullPath = assertManagedPathSafe(config.Storage.ManagedRoot, managedPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.renameSync(req.file.path, fullPath);

      const message = createFileMessage({
        conversationId: req.params.conversationId,
        senderId: req.user.id,
        attachment: {
          id: attachmentId,
          storageMode: 'managed_copy',
          originalName,
          displayName: originalName,
          mimeType: req.file.mimetype || mime.lookup(originalName) || 'application/octet-stream',
          fileSize: req.file.size,
          managedPath
        }
      });
      res.json({ message });
    } catch (error) {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.rmSync(req.file.path, { force: true });
      next(error);
    }
  });

  app.post('/api/conversations/:conversationId/messages/local-ref', requireAuth, requireMember, (req, res, next) => {
    if (!['admin', 'host'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Only admin or host users can create local_ref messages' });
    }

    try {
      const { fullPath, stat } = normalizeLocalReferencePath(req.body.sourcePath, config.Storage);
      const originalName = path.basename(fullPath);
      const displayName = String(req.body.displayName ?? originalName).trim() || originalName;
      const message = createFileMessage({
        conversationId: req.params.conversationId,
        senderId: req.user.id,
        attachment: {
          storageMode: 'local_ref',
          originalName,
          displayName: path.basename(displayName),
          mimeType: mime.lookup(originalName) || 'application/octet-stream',
          fileSize: stat.size,
          sourcePath: fullPath,
          sourceLastWrite: stat.mtime.toISOString()
        }
      });
      res.json({ message });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/attachments/:attachmentId/download', requireAuth, (req, res, next) => {
    try {
      const row = db.prepare(`
        SELECT
          a.*,
          m.conversation_id
        FROM attachments a
        JOIN messages m ON m.id = a.message_id
        WHERE a.id = ?
      `).get(req.params.attachmentId);

      if (!row) return res.status(404).json({ error: 'Attachment not found' });
      if (!isMember(row.conversation_id, req.user.id)) {
        return res.status(403).json({ error: 'You are not allowed to download this attachment' });
      }

      const filePath = row.storage_mode === 'managed_copy'
        ? assertManagedPathSafe(config.Storage.ManagedRoot, row.managed_path)
        : row.source_path;

      if (!filePath || !fs.existsSync(filePath)) {
        db.prepare('UPDATE attachments SET status = ? WHERE id = ?').run('missing', row.id);
        notifyConversation(row.conversation_id, 'AttachmentStatusChanged', {
          attachmentId: row.id,
          status: 'missing'
        });
        return res.status(404).json({ error: '源文件已不存在或不可访问' });
      }

      const stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        db.prepare('UPDATE attachments SET status = ? WHERE id = ?').run('unavailable', row.id);
        return res.status(404).json({ error: '源文件已不存在或不可访问' });
      }

      const downloadName = row.display_name || row.original_name || 'download.bin';
      res.setHeader('Content-Type', row.mime_type || mime.lookup(downloadName) || 'application/octet-stream');
      res.setHeader('Content-Length', String(stat.size));
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`);
      fs.createReadStream(filePath).on('error', next).pipe(res);
    } catch (error) {
      next(error);
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (staticRoot && fs.existsSync(staticRoot)) {
    app.use(express.static(staticRoot));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(staticRoot, 'index.html'));
    });
  }

  app.use((error, _req, res, _next) => {
    const status = error.status || error.statusCode || 500;
    if (status >= 500) console.error(error);
    res.status(status).json({ error: error.message || 'Internal server error' });
  });

  const wss = new WebSocketServer({ server, path: '/ws' });
  wss.on('connection', (socket, req) => {
    const user = getSessionUser(req);
    if (!user) {
      socket.close(1008, 'Authentication required');
      return;
    }

    clients.set(socket, { userId: user.id });
    socket.send(JSON.stringify({ event: 'Connected', payload: { userId: user.id } }));
    notifyUsers([...new Set([...clients.values()].map((meta) => meta.userId))], 'UserOnlineChanged', {
      userId: user.id,
      online: true
    });
    socket.on('close', () => {
      clients.delete(socket);
      notifyUsers([...new Set([...clients.values()].map((meta) => meta.userId))], 'UserOnlineChanged', {
        userId: user.id,
        online: false
      });
    });
  });

  return { app, server, clients };
}
