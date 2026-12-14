# DeskScreen 功能与实现说明

[返回 README](./README.md) | [简体中文 README](./README.zh-CN.md)

本文件收纳 README 之外的细节：功能行为、连接审批与密钥直连机制、目录结构、与上游的差异、排查方法。README 只保留上手必需的内容。

## 功能与实机行为

- 主控端从一个窗口里同时完成选源、配对、审批与状态查看：「选择要共享的内容」查源，「等待观看端加入」放二维码与地址，顶部显示「观看端在线 N/M」和总码率。
- 多观看端并行：上限可配（默认 3，当前构建的存储里是 6），每个观看端独立的 peer 与信任状态，互不影响。
- 两栏之间的双向箭头是链路状态指示：上半表示共享源是否已选，下半表示是否有观看端加入；只亮一边说明链路还差哪端，两端都成立时整体变绿，都没有时灰。
- 观看端状态页的圆形图标与扩散光晕随阶段变色：等待审批为红、已连接等主控选源为琥珀、正在播放为绿。「已连接」指主控端已批准，与是否开始推流无关。
- 先连观看端、后选共享源是受支持的顺序：批准后设备进入队列，选源时立即拿到 offer，不需要再批准一次。
- 「连接设备」抽屉只滚动列表本身，标题行与关闭按钮固定；抽屉里每张卡显示设备 IP、设备 ID（deviceUID）、会话 ID（房间号）与实时码率/分辨率。
- 进入待审批状态时，抽屉与设置页会自动关闭，避免遮挡审批框。

## 连接审批与密钥直连

- 每次新设备进入房间都要在主控端人工批准，除非它属于受信设备。
- 受信设备靠**密钥证明**识别，不靠 IP、DeviceID 或 User-Agent：主控端保存设备密钥，每次连接用 HMAC(密钥, nonce) 校验，通过才免审批。判定代码在 `src/main/helpers/ipcMainHandlers.ts` 的 `IsDeviceTrusted`，密钥校验在 `TrustedDevicesService.verifyProof`。
- 观看端的密钥同时存在 `localStorage['deskscreen-direct-link-key']` 和 cookie `deskscreen_dlk`（一年有效），两处互为兜底，读到任意一处就会回写两边。
- 手动「允许」时，如果该设备其实握着一把主控端不认识的密钥，主控端会索取一次并存档（`TRUST_KEY_REQUEST` → `TRUST_KEY_SHARE`），此后它就是受信设备。这是设计行为，不是绕过校验。
- 两个短时窗口会复用上一次的答案：审批后 30 秒内到达的信任请求沿用勾选项，批准后 120 秒内的同设备重连不再弹窗，两者都按 deviceUID 匹配。
- 受信记录保存在 `%APPDATA%\desk-screen\deskscreen-storage.json` 的 `trustedDevices` 字段（macOS 在 `~/Library/Application Support/desk-screen`），密钥用系统密钥库（Windows DPAPI）封装后落盘。记录按密钥哈希存放，键名不是设备 ID。

## 目录结构

```
src/
  main/                 Electron 主进程（窗口、IPC、信令服务器启动）
  renderer/             主控端界面（React，Blueprint.js）
    src/components/     界面组件，含 FlowIndicator（双向箭头状态）、
                        ConnectedDevicesListDrawer（连接设备抽屉）
    src/containers/     DeskScreenStepper 等业务容器
    src/features/       PeerConnection（主控端推流与信任校验）、
                        ConnectedDevicesService、SharingSessionService、
                        TrustedDevicesService
  client-viewer/        观看端页面（独立 Vite 项目，产物由主控端托管）
  server/               信令服务器（socket.io，房间与用户管理）
  common/               两端共用的类型、i18n、密钥工具
build/                  应用图标等打包资源
out/                    构建产物
```

打包配置在 `electron-builder.yml`，构建入口在 `electron.vite.config.ts`。

## 与上游的差异

基于 [Deskreen Community Edition](https://github.com/pavlobu/deskreen) 的定制分支：

- 品牌与包名改为 DeskScreen（`desk-screen`、`com.vinkay.desk_screen`），应用图标与网页 favicon 重做
- 移除分析统计与商业推广代码
- 重做观看端播放器与状态提示 UI
- 新增多观看端（上限可配）、连接审批、密钥直连（受信设备）、连接设备抽屉、主控端双向箭头链路指示
- 修复上游遗留的黑屏竞态、幽灵连接残留，以及 socket.io 4 中 `socket.sockets[id]` 下标取值恒为 `undefined` 的错误（应使用 `.get()`）

## 排查问题

**日志**：`%APPDATA%\desk-screen\trusted-devices-debug.log`，记录连接、审批、密钥校验、推流帧数等关键节点。

- **观看端不出画**：看 `keyframe 10s: conn=... frames=...`。`conn=connected` 但 `frames=0` 说明编码侧空转；主控端内置看门狗会在 6 秒无帧时重启采集，18 秒仍无帧则重建该观看端的 peer。
- **先连观看端再选共享源时黑屏**：已通过采集串行锁（避免两条 `set-source-id` 各自抓屏互相 `replaceTrack`）加帧看门狗兜底。复现时先找日志中的 `capture rebuild` 或 `source switch: track replaced`。
- **审批弹窗看不见**：抽屉或设置页打开时会挡住审批框，进入待审批状态时它们会自动关闭。
- **清数据后仍免审批**：先确认 `trustedDevices` 里是否还有对应记录、观看端 cookie `deskscreen_dlk` 是否还在，多数情况是密钥残留而非校验被绕过。日志中 `is-trusted: key proof ok` 表示密钥校验通过，`no key proof` 表示设备没带密钥、必须走审批。
- **刷新后仍连不上/一直等审批**：查日志里 host 是否进房（`room "..." host socket ... joined`）。helper 的 socket 若在监听注册前就连上，会漏掉 `connect` 事件导致不发 `USER_ENTER`，现已由「已连接立即补发 + 轮询重发」修复。