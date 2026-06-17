import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { decodeMaybeMojibake } from './fileNames.js';

export function openDatabase(config) {
  fs.mkdirSync(path.dirname(config.DatabasePath), { recursive: true });
  const db = new DatabaseSync(config.DatabasePath);
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  removeDemoUsers(db);
  repairAttachmentFileNames(db);
  return db;
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'host', 'user')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      is_disabled INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type = 'direct'),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_message_at TEXT
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      UNIQUE (conversation_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES users(id),
      message_type TEXT NOT NULL CHECK (message_type IN ('text', 'file', 'system')),
      content TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      storage_mode TEXT NOT NULL CHECK (storage_mode IN ('managed_copy', 'local_ref')),
      original_name TEXT NOT NULL,
      display_name TEXT NOT NULL,
      mime_type TEXT,
      file_size INTEGER NOT NULL,
      sha256 TEXT,
      managed_path TEXT,
      source_path TEXT,
      source_last_write TEXT,
      status TEXT NOT NULL CHECK (status IN ('available', 'missing', 'unavailable', 'deleted')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS message_receipts (
      id TEXT PRIMARY KEY,
      message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      read_at TEXT,
      downloaded_at TEXT,
      UNIQUE (message_id, user_id)
    );
  `);
}

function removeDemoUsers(db) {
  const demoIds = db.prepare(`
    SELECT id FROM users WHERE username IN ('admin', 'user1', 'user2')
  `).all().map((row) => row.id);
  if (demoIds.length === 0) return;

  const placeholders = demoIds.map(() => '?').join(',');
  db.exec('BEGIN IMMEDIATE');
  try {
    const conversationIds = db.prepare(`
      SELECT DISTINCT conversation_id AS id
      FROM conversation_members
      WHERE user_id IN (${placeholders})
    `).all(...demoIds).map((row) => row.id);

    if (conversationIds.length > 0) {
      const conversationPlaceholders = conversationIds.map(() => '?').join(',');
      db.prepare(`
        DELETE FROM attachments
        WHERE message_id IN (
          SELECT id FROM messages WHERE conversation_id IN (${conversationPlaceholders})
        )
      `).run(...conversationIds);
      db.prepare(`DELETE FROM messages WHERE conversation_id IN (${conversationPlaceholders})`).run(...conversationIds);
      db.prepare(`DELETE FROM conversation_members WHERE conversation_id IN (${conversationPlaceholders})`).run(...conversationIds);
      db.prepare(`DELETE FROM conversations WHERE id IN (${conversationPlaceholders})`).run(...conversationIds);
    }

    db.prepare(`DELETE FROM sessions WHERE user_id IN (${placeholders})`).run(...demoIds);
    db.prepare(`DELETE FROM users WHERE id IN (${placeholders})`).run(...demoIds);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function repairAttachmentFileNames(db) {
  const rows = db.prepare('SELECT id, original_name, display_name FROM attachments').all();
  const update = db.prepare('UPDATE attachments SET original_name = ?, display_name = ? WHERE id = ?');
  for (const row of rows) {
    const originalName = decodeMaybeMojibake(row.original_name);
    const displayName = decodeMaybeMojibake(row.display_name);
    if (originalName !== row.original_name || displayName !== row.display_name) {
      update.run(originalName, displayName, row.id);
    }
  }
}
