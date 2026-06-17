export function publicUser(row) {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role
  };
}

export function attachmentDto(row, viewerRole) {
  if (!row?.attachment_id) return null;
  const dto = {
    id: row.attachment_id,
    storageMode: row.storage_mode,
    originalName: row.original_name,
    displayName: row.display_name,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size),
    status: row.status
  };
  if ((viewerRole === 'admin' || viewerRole === 'host') && row.source_path) {
    dto.sourcePath = row.source_path;
  }
  return dto;
}

export function messageDto(row, viewerRole) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    senderId: row.sender_id,
    senderName: row.sender_name,
    messageType: row.message_type,
    content: row.content,
    createdAt: row.created_at,
    attachment: attachmentDto(row, viewerRole)
  };
}

export function conversationDto(row) {
  return {
    id: row.id,
    type: row.type,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastMessageAt: row.last_message_at,
    peer: row.peer_id ? {
      id: row.peer_id,
      username: row.peer_username,
      displayName: row.peer_display_name,
      role: row.peer_role
    } : null
  };
}
