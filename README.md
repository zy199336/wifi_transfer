# LAN File Transfer

局域网内多平台 Web/PWA 文件传输 MVP。Windows 主机运行服务端，手机、平板、其他电脑通过浏览器访问同一个服务网页。进入时不使用固定账号密码，只填写显示名称；后端会根据连接 IP 自动识别是服务端主机还是普通设备。

> 当前机器未安装 .NET SDK，只有 .NET Runtime。因此此 MVP 使用 Node 24 + Express + Node 内置 SQLite + WebSocket + React/Vite 实现同一目标接口和验收约束。

## 当前存储目录

普通上传的 `managed_copy` 中转文件固定绑定到当前 Windows 用户桌面的 `file` 文件夹：

```text
%USERPROFILE%\Desktop\file
```

临时上传目录：

```text
%USERPROFILE%\Desktop\file\.temp
```

你可以随时清理桌面 `file` 文件夹中的中转文件；如果目录被删除，服务端会在下次启动或上传前自动重新创建。

## 进入方式

打开网页后只需要填写显示名称，例如“Windows 主机”“张三手机”。

后端会根据连接 IP 自动分配能力：

- 来自 `127.0.0.1`、`::1` 或本机网卡 IP 的连接会识别为 `服务端主机`，可额外发送本机路径引用。
- 来自局域网其他设备的连接会识别为 `普通设备`，可上传文件并下载接收文件。

系统不再创建默认 `admin`、`user1`、`user2`。启动时会清理这些旧演示用户，联系人列表只显示真实进入过的设备/用户。

## 环境要求

- Node.js 24 或更高版本
- npm 11 或更高版本
- Windows 主机作为局域网服务端

## 启动

```powershell
npm install
npm run build --workspace frontend
npm run dev --workspace backend
```

后端默认监听：

```text
http://0.0.0.0:8080
```

局域网设备访问：

```text
http://<Windows主机局域网IP>:8080
```

网页顶部会显示后端检测到的局域网访问地址。

## Windows 防火墙

管理员 PowerShell 执行：

```powershell
New-NetFirewallRule -DisplayName "LAN File Transfer 8080" -Direction Inbound -Protocol TCP -LocalPort 8080 -Action Allow
```

## managed_copy 与 local_ref

`managed_copy`：普通设备选择或拖拽文件上传，服务端保存到桌面 `file/yyyy/MM/dd/`，接收方从该中转副本下载。

本机路径引用：服务端主机连接自动获得该能力。输入 Windows 本机绝对路径后，服务端只验证并保存 `source_path`，不把文件复制进桌面 `file` 文件夹。接收方下载时，服务端从原始路径流式读取并通过 HTTP 返回。

## local_ref 白名单

复制并修改配置：

```powershell
Copy-Item .\backend\config.example.json .\backend\config.json
```

示例：

```json
{
  "Storage": {
    "LocalReferenceRoots": [
      "D:\\LanTransferShared",
      "C:\\Users\\Public\\Documents"
    ],
    "AllowUncLocalReferences": false,
    "MaxUploadSizeMb": 2048
  }
}
```

`LocalReferenceRoots` 不会自动创建，必须是你明确允许引用的本机目录。

## 常见问题

Q：为什么网页里选择文件不能直接变成本机路径引用？  
A：浏览器出于安全原因不会可靠暴露真实本地路径，选择文件的语义是上传。本机路径引用是 Windows 服务端受控能力，后端只会给本机连接自动开放。

Q：本机路径引用会不会让接收方看到我的 D:\ 路径？  
A：普通接收方不会看到服务端绝对路径，只能通过服务端授权下载接口下载。服务端主机连接可看到路径，便于排查。

Q：源文件删除后还能下载吗？  
A：不能。`local_ref` 不复制文件，只引用源文件；源文件移动或删除后会显示不可用。

## 验证

```powershell
npm test --workspace backend
npm run build --workspace frontend
```
