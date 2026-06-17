# MVP 验收说明

## 自动识别进入

1. 打开 `http://<主机IP>:8080`。
2. Windows 主机浏览器填写清晰名称，例如“Windows 主机”，后端应自动识别为 `host`。
3. 手机或其他局域网设备填写清晰名称，例如“张三手机”，后端应自动识别为 `user`。
4. 联系人列表中不应出现默认 `admin`、`user1`、`user2`。

## local_ref 验收重点

1. 在 `backend/config.json` 的 `Storage.LocalReferenceRoots` 中加入 `D:\\LanTransferShared`。
2. 创建 `D:\\LanTransferShared\\demo.mp4`。
3. 用 Windows 主机本机浏览器打开与普通设备的会话。
4. 在“本地引用”输入框填入 `D:\\LanTransferShared\\demo.mp4` 并发送。
5. 检查桌面 `file` 文件夹中没有 `demo.mp4` 副本。
6. 数据库 `attachments` 记录应满足：
   - `storage_mode = local_ref`
   - `source_path = D:\\LanTransferShared\\demo.mp4`
   - `managed_path = null`
7. 普通设备点击下载，应由服务端从原路径流式返回。

## managed_copy 验收重点

普通设备点击上传或拖拽文件后，文件应保存到桌面 `file/yyyy/MM/dd/`，并创建 `storage_mode = managed_copy` 的附件记录。
