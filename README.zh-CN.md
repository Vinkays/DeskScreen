# DeskScreen

<div align="center">
  <img src="resources/screenshot.jpg" width="40%" alt="DeskScreen 主控端界面" />
</div>

[English](./README.md) | **简体中文**

![platform](https://img.shields.io/badge/platform-Windows%20%7C%20MacOS%20%7C%20Linux-lightgrey)

DeskScreen 把任何带浏览器的设备变成电脑的副屏：主控端截取整块屏幕或单个应用窗口，通过 WebRTC 推给浏览器观看端，观看设备不需要装任何插件。画面只在局域网内传输，不出内网。

功能细节、连接审批与密钥直连机制、目录结构、与上游差异和排查方法见 [FEATURES.md](./FEATURES.md)。

## 环境要求

- `node >= v23`
- `npm >= 10`
- 主控端与观看端在同一局域网

## 快速开始

```bash
npm i
cd src/client-viewer && npm i && cd ../..

npm run build
npm run start
```

启动后主控端会显示观看地址（例如 `http://192.168.1.123:3131/569646`），在观看设备的浏览器里打开或直接扫码。

开发模式用 `npm run dev`；只改观看端页面时，`npm run buildClientViewer` 加 `npx electron-vite build` 就够，比整包构建快得多。

## 常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm run dev` | 开发模式，主控端与观看端同时热更新 |
| `npm run build` | 类型检查 + 构建观看端 + 构建主控端到 `out/` |
| `npm run start` | 以近似生产模式预览已构建产物 |
| `npm run typecheck` | 三套 tsconfig 全部类型检查 |
| `npm run build:win` / `build:mac` / `build:linux` | 打对应平台安装包 |

## 使用方法

1. 在「选择要共享的内容」里挑「整个屏幕」或某个应用窗口
2. 用观看设备扫码，或在浏览器输入主控端显示的地址
3. 主控端弹出审批框，核对设备信息后点「允许」，画面随即开始推送

新设备需要人工批准；已授权的受信设备再次连接时自动放行。

## 自定义本地 IP

机器有多张网卡时可指定用于二维码与连接地址的 IP：

```powershell
# Windows
Start-Process "DeskScreen" -ArgumentList "--ip", "192.168.1.100"
```

```bash
# macOS
open -a "DeskScreen" --args --ip 192.168.1.100

# Linux
./DeskScreen-*.AppImage --ip 192.168.1.100
```

只影响展示与连接地址，网卡状态检测仍走真实网卡。

## 许可证与致谢

Copyright (C) 2026 VinKay and the DeskScreen contributors.

本项目以 **GNU Affero General Public License v3.0** 发布，见 [LICENSE](./LICENSE) 与 [NOTICE](./NOTICE)。

DeskScreen 基于 [Deskreen Community Edition](https://github.com/pavlobu/deskreen)（© Pavlo (Paul) Buidenkov，同样以 AGPL-3.0 发布）修改而来，上游许可与署名按许可证要求保留，本仓库的修改同样以 AGPL-3.0 发布。

打包使用的第三方组件：Electron-Vite（MIT）、React（MIT）、Vite（MIT）、electron-builder（MIT）、Blueprint.js（Apache 2.0）、simple-peer（MIT）、tweetnacl（ISC）、darkwire.io（MIT），以及更多未逐一列出的开源项目，感谢它们的维护者。