# 局域网多平台文件传输 App：Codex Goal 模式实现说明

## 0. 目标一句话

实现一个运行在 Windows 主机上的局域网 Web/PWA 文件传输平台。不同用户登录后，可以像微信一样看到联系人和独立对话框，并在对话框内发送、接收、下载文件。整体采用“Windows 主服务端集中转发/存储”的方式；但当 Windows 主服务端用户发送本机已有文件时，严禁再次复制文件，必须以 `local_ref` 方式仅引用服务端本地文件路径。

---

## 1. 项目定位

这是一个局域网内部使用的轻量级文件传输工具，不是互联网网盘，不是 P2P 文件传输系统，也不是完整 IM。第一版优先实现“能稳定在同一局域网内多端传文件”。

### 1.1 使用场景

- 一台 Windows 电脑作为主服务端，负责运行后端、前端、数据库和文件存储。
- 同一局域网内的手机、平板、Windows、Mac、Linux 设备通过浏览器访问服务端 IP。
- 用户登录后可以看到联系人列表。
- 用户 A 可以给用户 B 单独发文件。
- 用户 B 的界面里会出现 A-B 的独立对话框，并可以下载文件。
- Windows 主服务端本机上的文件，如果由服务端管理员/主机用户发送，不要上传或复制到存储目录，只在数据库中保存受控本地路径引用。

### 1.2 第一版不做的事情

- 不做公网访问。
- 不做复杂组织架构。
- 不做端到端加密。
- 不做 P2P/WebRTC 直连传输。
- 不做多人群聊，除非实现成本很低。
- 不做移动端原生 App，优先 Web/PWA。
- 不做云端同步。

---

## 2. 推荐技术栈

优先使用以下技术栈实现：

```text
后端：ASP.NET Core / .NET 8 或更新稳定版本
实时通信：SignalR
数据库：SQLite
ORM：Entity Framework Core
前端：React + Vite + TypeScript
UI：普通 CSS / Tailwind 均可，但不要引入过重 UI 框架
文件存储：Windows 本地磁盘
运行方式：开发阶段 dotnet run；后续可扩展为 Windows Service 或托盘程序
```

如果当前仓库已有其他技术栈，则优先保持现有技术栈，但必须满足本文件中的功能、接口和验收标准。

---

## 3. 总体架构

```text
浏览器 / PWA 客户端
    ↓ HTTP + WebSocket/SignalR
Windows 主服务端
    ├─ ASP.NET Core API
    ├─ SignalR Hub
    ├─ SQLite 数据库
    ├─ managed_copy 文件存储目录
    ├─ local_ref 本地路径引用能力
    └─ React 前端静态资源
```

### 3.1 访问方式

服务启动后，局域网用户通过以下地址访问：

```text
http://<Windows主机局域网IP>:8080
```

示例：

```text
http://192.168.1.100:8080
```

---

## 4. 最重要的硬性约束：服务端本机文件不要重复存一次

这是本项目的关键要求，必须严格实现。

### 4.1 两种文件消息模式

系统必须支持两种文件消息模式：

#### A. managed_copy：普通客户端上传文件

适用对象：手机、其他电脑、非服务端本机浏览器用户。

流程：

```text
客户端选择文件 → 上传到 Windows 服务端 → 服务端保存到 data/files → 创建文件消息 → 接收方下载
```

这种模式会在服务端存储目录中产生一份文件副本。

#### B. local_ref：Windows 主服务端引用本机已有文件

适用对象：Windows 主服务端管理员/主机用户。

流程：

```text
主机用户输入/选择 Windows 本机文件路径 → 服务端校验路径 → 数据库保存路径引用 → 创建文件消息 → 接收方下载时由服务端从原路径流式读取
```

这种模式禁止复制文件。只保存元数据和受控路径引用。

### 4.2 local_ref 必须满足的规则

实现 `local_ref` 时必须遵守：

1. 不得把文件复制到 `data/files`。
2. 不得通过浏览器 `<input type="file">` 来伪装成本地引用，因为浏览器不会可靠暴露真实本机路径，而且选择文件后默认语义是上传。
3. 必须通过服务端 API 创建本地路径引用，例如：

```http
POST /api/conversations/{conversationId}/messages/local-ref
```

请求体示例：

```json
{
  "sourcePath": "D:\\SharedFiles\\report.docx",
  "displayName": "report.docx"
}
```

4. 只有 `admin` 或 `host` 角色可以创建 `local_ref` 消息。
5. `sourcePath` 必须经过服务端规范化处理：
   - 使用 `Path.GetFullPath`。
   - 拒绝相对路径。
   - 拒绝不存在的文件。
   - 拒绝目录。
   - 默认拒绝 UNC 网络路径，例如 `\\server\\share\\file.zip`，除非配置明确允许。
   - 必须位于配置白名单目录下。
6. 配置文件中必须提供本地引用白名单，例如：

```json
{
  "Storage": {
    "ManagedRoot": "data/files",
    "TempRoot": "data/temp",
    "LocalReferenceRoots": [
      "D:\\LanTransferShared",
      "C:\\Users\\Public\\Documents"
    ]
  }
}
```

7. 数据库中可以保存真实本地路径，但 API 返回给普通接收用户时不得暴露完整路径。
8. 普通用户界面只展示：文件名、大小、发送人、发送时间、下载按钮、可用/不可用状态。
9. 下载时必须重新检查：
   - 当前用户是否属于该会话。
   - 附件是否属于该会话。
   - 本地源文件是否仍然存在。
   - 当前服务进程是否有读取权限。
10. 如果本地源文件被移动或删除，下载接口返回友好错误，并将附件状态显示为 `missing` 或 `unavailable`。
11. 对于 `local_ref`，不要默认计算大文件 hash，因为这会读取整个文件，影响大文件发送速度。可以只保存大小、修改时间、文件名；hash 可作为后续后台任务。
12. 对于 `local_ref`，验收时必须验证：发送一个 1GB 以上本地文件后，`data/files` 目录大小不明显增加。

### 4.3 为什么不能只给接收方发 `file://D:/xxx`

不能把本地路径直接发给其他设备。原因：

- 其他设备访问不了 Windows 主机的 `D:\...` 本地路径。
- 暴露服务端绝对路径有安全风险。
- 浏览器通常也不会允许随意打开远程机器的 `file://`。

正确做法是：

```text
数据库保存 sourcePath
接收方点击下载
服务端校验权限
服务端从 sourcePath 读取文件流
通过 HTTP response 返回给接收方
```

---

## 5. 核心功能需求

### 5.1 用户系统

第一版可以使用简单账号密码登录。

必须支持：

- 登录
- 退出登录
- 当前用户信息
- 用户列表
- 默认管理员账号初始化
- 用户角色：`admin`、`host`、`user`

默认初始化账号建议：

```text
admin / admin123
```

首次启动后可以提示用户修改密码，但第一版可以先不强制。

### 5.2 联系人与单聊会话

必须支持：

- 左侧显示用户列表。
- 点击某个用户后，打开与该用户的一对一对话。
- 每一对用户只有一个 direct conversation。
- 对话框中按时间显示历史消息。
- 文件消息应有独立卡片样式。

### 5.3 文件发送

必须支持两种入口：

#### 普通上传入口

面向所有用户：

- 拖拽文件到对话框。
- 点击按钮选择文件。
- 上传到服务端 managed storage。
- 显示上传进度。
- 上传完成后生成文件消息。

#### 服务端本地引用入口

仅 `admin` / `host` 用户可见：

- 在对话框底部提供“发送服务端本机文件路径”入口。
- 用户输入 Windows 本地路径，例如：

```text
D:\LanTransferShared\large-video.mp4
```

- 点击发送后调用 local_ref API。
- 不上传文件，不复制文件。
- 成功后在对话框中生成文件消息。

可选增强：后续如果实现 Windows 托盘程序或桌面端壳，可以用原生文件选择器选择本地文件路径，然后调用同一个 local_ref API。

### 5.4 文件接收与下载

接收方必须可以：

- 看到发送人的文件消息。
- 看到文件名、大小、发送时间。
- 点击下载。
- 浏览器开始下载文件。

对于 `managed_copy`：

- 从 `data/files` 中读取文件。

对于 `local_ref`：

- 从服务端本地原始路径读取文件。
- 如果原文件不存在，显示“源文件已不存在或不可访问”。

### 5.5 实时通知

必须使用 SignalR 或 WebSocket 实现：

- 新消息实时出现在对话框。
- 最近会话列表实时更新。
- 未读数实时更新。
- 当前用户在线状态可选。

第一版允许在实时失败时通过手动刷新恢复，但正常情况下应实时更新。

### 5.6 PWA 支持

第一版应加入基础 PWA：

- `manifest.webmanifest`
- 应用名称
- 应用图标，可以先用简单占位图标
- 移动端响应式布局
- 支持添加到桌面

注意：PWA 的高级 Service Worker 缓存可以后续再做。第一版不要缓存下载文件，避免造成权限和存储问题。

---

## 6. 数据库设计

使用 SQLite。建议表结构如下，可根据 ORM 习惯调整，但字段语义必须保留。

### 6.1 users

```text
id                string / guid
username          string unique
display_name      string
password_hash     string
role              string: admin / host / user
created_at        datetime
updated_at        datetime
is_disabled       bool
```

### 6.2 conversations

```text
id                string / guid
type              string: direct
created_at        datetime
updated_at        datetime
last_message_at   datetime nullable
```

### 6.3 conversation_members

```text
id                string / guid
conversation_id   string / guid
user_id           string / guid
created_at        datetime
```

### 6.4 messages

```text
id                string / guid
conversation_id   string / guid
sender_id         string / guid
message_type      string: text / file / system
content           string nullable
created_at        datetime
```

### 6.5 attachments

```text
id                  string / guid
message_id          string / guid
storage_mode        string: managed_copy / local_ref
original_name       string
display_name        string
mime_type           string nullable
file_size           long
sha256              string nullable
managed_path        string nullable
source_path         string nullable
source_last_write   datetime nullable
status              string: available / missing / unavailable / deleted
created_at          datetime
```

字段说明：

- `storage_mode = managed_copy` 时：`managed_path` 有值，`source_path` 为空。
- `storage_mode = local_ref` 时：`source_path` 有值，`managed_path` 为空。
- 对普通用户返回附件信息时，不返回 `source_path`。

### 6.6 message_receipts

```text
id                string / guid
message_id        string / guid
user_id           string / guid
read_at           datetime nullable
downloaded_at     datetime nullable
```

---

## 7. API 设计

### 7.1 Auth

```http
POST /api/auth/login
POST /api/auth/logout
GET  /api/auth/me
```

### 7.2 Users

```http
GET /api/users
GET /api/users/online
```

管理员可选：

```http
POST /api/admin/users
PATCH /api/admin/users/{userId}
```

### 7.3 Conversations

```http
GET  /api/conversations
POST /api/conversations/direct/{targetUserId}
GET  /api/conversations/{conversationId}/messages
```

`POST /api/conversations/direct/{targetUserId}` 必须满足：

- 如果当前用户和目标用户已有 direct conversation，直接返回已有会话。
- 如果没有，则创建会话并添加两个成员。

### 7.4 普通文件上传 managed_copy

建议流程：

```http
POST /api/conversations/{conversationId}/messages/upload
Content-Type: multipart/form-data
```

表单字段：

```text
file: binary
```

服务端逻辑：

1. 校验当前用户属于该 conversation。
2. 保存文件到 `Storage.ManagedRoot/yyyy/MM/dd/{uuid}{ext}`。
3. 创建 `messages` 记录，`message_type = file`。
4. 创建 `attachments` 记录，`storage_mode = managed_copy`。
5. 通过 SignalR 通知会话成员。
6. 返回文件消息 DTO。

### 7.5 服务端本地路径引用 local_ref

```http
POST /api/conversations/{conversationId}/messages/local-ref
Content-Type: application/json
```

请求体：

```json
{
  "sourcePath": "D:\\LanTransferShared\\demo.zip",
  "displayName": "demo.zip"
}
```

服务端逻辑：

1. 校验当前用户属于该 conversation。
2. 校验当前用户角色是 `admin` 或 `host`。
3. 标准化 `sourcePath`。
4. 校验路径在 `Storage.LocalReferenceRoots` 白名单下。
5. 校验文件存在且不是目录。
6. 读取文件名、大小、修改时间。
7. 创建 `messages` 记录，`message_type = file`。
8. 创建 `attachments` 记录：

```text
storage_mode = local_ref
source_path = normalized source path
managed_path = null
file_size = actual file length
status = available
```

9. 严禁复制文件到 `Storage.ManagedRoot`。
10. 通过 SignalR 通知会话成员。
11. 返回文件消息 DTO，但不向普通接收方暴露 `source_path`。

### 7.6 文件下载

```http
GET /api/attachments/{attachmentId}/download
```

服务端逻辑：

1. 根据 attachment 查 message 和 conversation。
2. 校验当前用户属于 conversation。
3. 如果 `storage_mode = managed_copy`，从 `managed_path` 读取。
4. 如果 `storage_mode = local_ref`，从 `source_path` 读取。
5. 如果文件不存在，返回 404 + 友好错误。
6. 设置合理的 `Content-Disposition`，让浏览器下载原始文件名。
7. 大文件必须流式返回，不要一次性读入内存。

---

## 8. 前端界面要求

### 8.1 页面结构

```text
/login
/app
```

`/app` 主界面：

```text
┌────────────────────────────────────────────┐
│ 顶部：当前用户 / 服务端地址 / 退出          │
├──────────────┬─────────────────────────────┤
│ 左侧联系人   │ 当前对话框                   │
│ 最近会话     │ 消息列表                     │
│ 未读数       │ 文件消息卡片                 │
│              │ 底部：上传文件 / 本地引用     │
└──────────────┴─────────────────────────────┘
```

### 8.2 文件消息卡片

文件消息至少展示：

```text
文件图标
文件名
文件大小
发送人
发送时间
存储模式标识：普通上传 / 服务端本地引用
下载按钮
状态：可下载 / 源文件缺失 / 无权限
```

对于普通用户，不显示服务端真实路径。

对于 `admin` / `host` 用户，可以在详情中显示服务端真实路径，便于排查。

### 8.3 发送文件区域

所有用户都看到：

```text
[选择文件上传] [拖拽上传区域]
```

只有 `admin` / `host` 看到：

```text
[发送服务端本机文件路径]
输入框：D:\LanTransferShared\example.zip
按钮：发送本地引用
提示：该模式不会复制文件，仅引用 Windows 服务端本机路径；移动或删除源文件后接收方将无法下载。
```

---

## 9. 后端关键实现细节

### 9.1 路径安全工具

必须实现一个路径校验工具，例如：

```csharp
bool IsPathUnderAllowedRoots(string fullPath, IReadOnlyList<string> allowedRoots)
```

要求：

- 对 `fullPath` 和 `allowedRoots` 都调用 `Path.GetFullPath`。
- 比较时注意 Windows 大小写不敏感。
- 避免 `D:\LanTransferShared2` 被误判为 `D:\LanTransferShared` 的子目录。
- 可以通过追加目录分隔符后再比较。

### 9.2 下载必须流式处理

不要这样做：

```csharp
var bytes = File.ReadAllBytes(path);
return File(bytes, mimeType);
```

应该使用流式返回：

```csharp
var stream = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
return File(stream, mimeType, downloadName);
```

### 9.3 local_ref 文件状态

每次展示消息列表时，可以不立即检查所有 `local_ref` 文件是否存在，避免慢。

推荐策略：

- 消息列表展示数据库里的 `status`。
- 用户点击下载时实时检查文件是否存在。
- 如果不存在，则更新 `status = missing`。
- 下一次消息列表显示“源文件缺失”。

### 9.4 managed_copy 存储路径

普通上传文件保存路径建议：

```text
data/files/yyyy/MM/dd/{attachmentId}{originalExtension}
```

数据库只保存相对路径，例如：

```text
2026/06/17/attachment-guid.zip
```

不要保存用户提交的原始路径作为 managed path。

---

## 10. SignalR 事件设计

Hub 名称建议：

```text
/chatHub
```

服务端推送事件：

```text
NewMessage
ConversationUpdated
AttachmentStatusChanged
UserOnlineChanged
```

`NewMessage` payload 示例：

```json
{
  "conversationId": "...",
  "message": {
    "id": "...",
    "senderId": "...",
    "senderName": "Alice",
    "messageType": "file",
    "createdAt": "2026-06-17T12:00:00Z",
    "attachment": {
      "id": "...",
      "displayName": "demo.zip",
      "fileSize": 123456789,
      "storageMode": "local_ref",
      "status": "available"
    }
  }
}
```

注意：普通用户 payload 中不得包含 `sourcePath`。

---

## 11. 配置文件要求

在后端配置中加入：

```json
{
  "Server": {
    "Port": 8080
  },
  "Storage": {
    "ManagedRoot": "data/files",
    "TempRoot": "data/temp",
    "LocalReferenceRoots": [
      "D:\\LanTransferShared",
      "C:\\Users\\Public\\Documents"
    ],
    "AllowUncLocalReferences": false,
    "MaxUploadSizeMb": 2048
  },
  "Auth": {
    "DefaultAdminUsername": "admin",
    "DefaultAdminPassword": "admin123"
  }
}
```

如果配置目录不存在，启动时自动创建 `ManagedRoot` 和 `TempRoot`。

`LocalReferenceRoots` 不要自动创建，因为它们代表用户明确允许引用的本机目录。如果不存在，应在管理页或日志中提示。

---

## 12. 验收标准

实现完成后必须满足以下验收项。

### 12.1 启动与访问

- 在 Windows 上可以启动服务。
- 局域网其他设备可以通过 `http://<主机IP>:8080` 访问。
- 登录页可用。
- 默认管理员账号可登录。

### 12.2 用户与会话

- 可以看到用户列表。
- 点击用户可以打开独立对话框。
- A-B 的消息不会出现在 A-C 的对话框里。
- 刷新页面后历史消息仍然存在。

### 12.3 普通上传文件

- 普通用户可以选择文件上传。
- 上传后接收方实时看到文件消息。
- 接收方可以下载。
- 文件实际存在于 `data/files`。

### 12.4 服务端 local_ref 文件

必须通过以下测试：

1. 在 Windows 主机创建测试文件：

```text
D:\LanTransferShared\big-test-file.zip
```

2. 确保 `D:\LanTransferShared` 已在 `LocalReferenceRoots` 中。
3. 使用 `admin` 或 `host` 账号在对话框中发送该路径。
4. 发送完成后检查：

```text
data/files 目录没有新增该文件副本
数据库 attachments.storage_mode = local_ref
数据库 attachments.source_path = D:\LanTransferShared\big-test-file.zip
数据库 attachments.managed_path = null
```

5. 接收方可以点击下载，并得到正确文件。
6. 将源文件移动或删除后，接收方再次下载应显示“源文件已不存在或不可访问”。
7. 普通用户不能调用 local_ref API 成功。
8. 不在白名单目录下的路径不能发送成功。

### 12.5 大文件

- 上传或下载大文件时，服务端内存不应明显暴涨。
- 下载应采用流式读取。
- local_ref 发送 1GB 文件时不应复制文件，不应计算完整 hash 阻塞发送。

### 12.6 安全

- 未登录不能访问 API。
- 非会话成员不能读取消息。
- 非会话成员不能下载附件。
- 普通用户 API 返回内容中不得包含服务端绝对路径。
- local_ref 只能由 `admin` / `host` 创建。

---

## 13. 推荐开发任务清单

请 Codex 按以下顺序实现。

### Task 1：初始化项目结构

目标：建立后端、前端和基础运行脚本。

建议结构：

```text
lan-file-transfer/
  backend/
    LanFileTransfer.Api/
  frontend/
  README.md
  docs/
```

要求：

- 后端能启动 API。
- 前端能启动开发服务器。
- 提供 README 启动命令。

### Task 2：实现数据库和实体模型

目标：实现 users、conversations、conversation_members、messages、attachments、message_receipts。

要求：

- 使用 SQLite。
- 启动时自动迁移或创建数据库。
- 首次启动自动创建默认 admin。

### Task 3：实现认证

目标：实现登录、退出、当前用户。

要求：

- 密码必须 hash 存储。
- API 需要认证。
- 前端能保存登录状态。

### Task 4：实现用户列表和一对一会话

目标：用户能打开独立对话框。

要求：

- 获取用户列表。
- 创建或获取 direct conversation。
- 获取消息历史。

### Task 5：实现普通文件上传 managed_copy

目标：所有用户都能上传文件到对话框。

要求：

- multipart 上传。
- 保存到 managed storage。
- 创建 file message 和 attachment。
- 可下载。

### Task 6：实现服务端本地路径引用 local_ref

目标：admin/host 可以发送 Windows 主机本地文件路径，且不复制文件。

要求：

- 新增 local_ref API。
- 新增路径白名单配置。
- 新增路径安全校验。
- 新增 local_ref 下载逻辑。
- UI 中 admin/host 可输入本地路径发送。
- 普通用户不可见或不可用。

这是本项目最重要任务，必须优先保证正确。

### Task 7：实现实时消息

目标：发送后接收方实时看到消息。

要求：

- 使用 SignalR。
- 登录后建立连接。
- 发送消息后推送到会话成员。

### Task 8：完善前端体验

目标：做成类似微信的文件传输界面。

要求：

- 左侧联系人/会话列表。
- 中间消息列表。
- 底部发送区。
- 文件卡片。
- 上传进度。
- 未读数。
- 移动端响应式。

### Task 9：加入基础 PWA

目标：允许用户将网页添加到桌面。

要求：

- manifest。
- 图标。
- 基础 responsive。
- 不缓存下载文件。

### Task 10：测试与文档

目标：保证可运行、可验收。

要求：

- README 写明启动方式。
- README 写明如何配置 Windows 防火墙和局域网 IP。
- README 写明 local_ref 的使用限制和白名单配置。
- 增加关键单元测试：路径白名单校验、非成员下载拒绝、普通用户 local_ref 拒绝。

---

## 14. README 必须包含的运行说明

最终 README 至少包含：

```text
1. 环境要求
2. 后端启动
3. 前端启动
4. 生产构建
5. Windows 局域网访问方式
6. Windows 防火墙放行端口
7. 默认账号
8. managed_copy 与 local_ref 区别
9. local_ref 白名单目录配置
10. 常见问题
```

### 14.1 local_ref 常见问题必须说明

README 中必须明确说明：

```text
Q：为什么我在网页里选择文件不能直接变成 local_ref？
A：浏览器出于安全原因不会可靠暴露真实本地路径，选择文件的语义是上传。local_ref 是 Windows 服务端受控能力，只能由 admin/host 输入或由未来的 Windows 桌面壳调用。
```

```text
Q：local_ref 会不会让接收方看到我的 D:\ 路径？
A：普通接收方不会看到服务端绝对路径，只能通过服务端授权下载接口下载。
```

```text
Q：源文件删除后还能下载吗？
A：不能。local_ref 不复制文件，只引用源文件；源文件移动或删除后会显示不可用。
```

---

## 15. Codex 执行要求

请按本文件作为唯一目标说明执行。实现时注意：

1. 优先完成可运行 MVP，不要过度设计。
2. 不要实现 P2P。
3. 不要把 local_ref 实现成二次复制。
4. 不要暴露服务端本地绝对路径给普通用户。
5. 大文件下载必须流式处理。
6. 每完成一个主要任务，更新 README 或 docs 中的进度说明。
7. 如果现有仓库为空，从零创建完整项目。
8. 如果现有仓库已有代码，在不破坏现有结构的前提下实现上述能力。
9. 对所有关键接口提供必要错误处理和前端提示。
10. 最终确保可以在 Windows 局域网环境中启动并完成一次真实文件发送/下载流程。

---

## 16. 最小可用演示流程

最终交付必须支持下面这个演示：

1. Windows 主机启动服务。
2. 手机浏览器打开 `http://<主机IP>:8080`。
3. 手机用户登录为 `user1`。
4. Windows 主机浏览器登录为 `admin`。
5. `admin` 打开与 `user1` 的对话框。
6. `admin` 使用 local_ref 发送：

```text
D:\LanTransferShared\demo.mp4
```

7. `user1` 手机端实时看到文件消息。
8. `user1` 点击下载，成功下载该文件。
9. 检查服务端 `data/files` 中没有 demo.mp4 的副本。
10. 另一个普通用户尝试调用 local_ref，被拒绝。

完成以上演示即视为第一版成功。
