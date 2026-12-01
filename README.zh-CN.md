# Sotto Quick AI · 中文指南

[English](./README.md) · [发布说明](./RELEASE-NOTES.md)

Sotto 是一个开源 Mac 工作台。单击桌面悬浮球就能问 AI，随时收起，或打开工作台做语音听写、写作、文件分析和图表。可以配置自己使用的模型服务，也可以通过 Ollama 连接本地模型。

[下载 Apple 芯片版](https://github.com/ericlr1937-cloud/sotto/releases/latest)

## 双端界面

| 桌面工作台 | 手机浏览器预览 |
| --- | --- |
| <img src="./docs/images/desktop.png" width="700" alt="Sotto 桌面首页，有设备、团队对话和最近工作"> | <img src="./docs/images/mobile.png" width="235" alt="手机尺寸的 Sotto 首页，有设备控制和底部导航"> |
| 从首页查看设备、打开草稿或回到团队对话。 | 在运行 Sotto 的 Mac 浏览器里体验手机尺寸的布局。 |

**第一次可以这样试**

1. 配置一个模型后，按 **Option–Shift–Space** 调出桌面悬浮球，问一个简短问题。
2. 按 **Control–Shift–D** 开始录音，再按一次用已经配置的本地语音模型转写，查看文字。
3. 回到工作台整理一份笔记，或给 Sotto AI 附上一份小 CSV，让它总结数据，再到「数据分析」看对应的 AI 请求记录。

项目来自共享工位里的私密语音面罩概念。公开版用演示面罩展示交互，可在 3D 查看器里旋转、拆解部件，团队区也内置了演示内容。

![Sotto 设备查看器中的演示面罩拆解](./docs/images/mask-viewer.png)

## 安装并打开

1. 使用搭载 Apple 芯片、运行 macOS 13 或更新版本的 Mac。先安装 Python 3.11 或更新版本。App 依次在 `/opt/homebrew/bin`、`/usr/local/bin`、`/usr/bin` 查找 Python。使用 Pi 对话和文件工具需要 Node.js 22.19 或更新版本。
2. 从 [发布页](https://github.com/ericlr1937-cloud/sotto/releases/latest)下载 Apple 芯片版 ZIP。解压，再把 `Sotto Quick AI.app` 拖到「应用程序」。
3. 打开应用。Mac 上会打开工作台，菜单栏里也可以调出 Quick AI。此版本采用临时签名（ad hoc），未经过 Apple 公证。macOS 可能会要求确认是否打开。

验证下载时，把 `.zip.sha256` 文件与 ZIP 放在同一目录，然后运行 `shasum -a 256 -c Sotto-Quick-AI-1.1-macOS-arm64.zip.sha256`。

工作台打不开时，在「终端」运行 `python3 --version` 检查 Python，退出 Sotto 后重新打开。Pi 启动有问题时，运行 `node --version` 检查 Node.js。工作台服务地址是 `http://127.0.0.1:8799`。在运行 Sotto 的 Mac 上，用浏览器打开[手机尺寸的设置预览](http://127.0.0.1:8799/mobile.html?lang=zh#settings)。安装版服务监听这台 Mac 的本机回环地址。

公开版内置演示设备 3D 模型和团队内容。手机界面可以在 Mac 浏览器里按手机尺寸预览。

## 配置 AI

1. 进入「通用设置 → AI 配置 → 添加模型」，选服务商并填写连接信息。可以同步模型列表，也可以手动输入模型 ID。点「确定保存」应用修改。
2. 配置 OpenAI 时，填自己的 API 密钥，再点「确定并验证」。启用需要的模型。手动添加模型时，点「确定并启用」。在「Sotto AI → 工具 → 生图」提交提示词，会通过这条连接将提示词发给 OpenAI。
3. 使用本地 Pi 前，请确认已安装 Node.js，并配置一条模型连接。需要用 Claude Code 时，在 Sotto 之外安装 Claude Code CLI 并登录自己的账号，再到 Sotto AI 选择 Claude Code 模型。这条连接用于 Mac 本机的文字对话。

## 使用悬浮球、语音输入和查看记录

- 单击桌面悬浮球、按 **Option–Shift–Space**，或用菜单栏打开 Quick AI。点关闭按钮或按 **Esc** 收起。双击悬浮球回到 Sotto 首页。手机尺寸的预览使用触控入口。
- 在 Sotto Mac 应用中，默认按一次 **Control–Shift–D** 开始录音，再按一次转写。进入「通用设置 → 快捷操作」，在「Sotto 语音输入」一行点「更改」，选好按键后点「确定」。在「通用设置 → 语音转录」可以选用 Handy 已安装的本地语音模型。Handy 仍用自己的快捷键。
- 想让悬浮球随声音变化，从 Sotto 的菜单栏菜单打开「Handy 语音动效」。系统提示时允许麦克风权限。Handy 录音时，Sotto 按声音强弱带动悬浮球动画。
- Handy 语音动效需要 macOS 14.2 或更新版本。要在 Sotto 使用 Handy 的 Whisper 模型做转写，请在 Handy 里下载模型，再安装 `ffmpeg` 和 `whisper-cli`，可运行 `brew install ffmpeg whisper-cpp`。
- 进入「数据分析 → AI 请求记录」，可以查看最近七天的请求，最多显示 100 条。记录包含请求时间、服务商、模型、结果、耗时，以及服务商返回的 token 用量。设置和本机记录保存在 `~/Library/Application Support/Sotto`。

文件分析支持文本、CSV、TSV、JSON、XLSX 的第一张可见工作表，以及带文字层的 PDF。Mac 安装包已包含 PDF 解析库。选用云端模型时，服务商会收到你发送的提示词和上下文。提交问题反馈时，请去掉密钥和个人请求记录。

## 从源码构建

安装 macOS 命令行开发工具、带 pip 的 Python 3.11+、Bun 和 Node.js 22.19+，在仓库根目录运行：

```sh
npm --prefix pi-assistant ci
bash mac-quick-ai/build.sh
```

构建产物在 `dist/Sotto Quick AI.app`。单独调试网页时，可用 `python3 server.py` 在本机启动 8799 端口。若 Mac App 已占用该端口，先退出 App。

## 系统怎么运行

```mermaid
flowchart LR
    Mac["Mac 菜单栏与悬浮球"] --> Server["Mac 本机 Python 服务"]
    Desktop["桌面浏览器工作台"] --> Server
    Mobile["手机浏览器预览"] --> Server
    Server --> Speech["本地语音模型"]
    Server --> Models["已配置的模型服务"]
    Server --> Pi["可选的 Pi 助手运行时"]
    Pi --> Models
    Server --> Records["本机设置与请求元数据"]
```

| 模块 | 源码入口 | 负责什么 |
| --- | --- | --- |
| Mac 应用 | [`mac-quick-ai/`](./mac-quick-ai) | 菜单栏、悬浮球、全局快捷键与内嵌工作台。 |
| 网页界面 | [`web/`](./web) | 双端布局、模型设置、笔记、图表和演示面罩查看器。 |
| Python 服务 | [`server.py`](./server.py) | 提供网页并处理转写、助手、分析、设置等请求。 |
| 语音与助手 | [`local_dictation.py`](./local_dictation.py)、[`pi-assistant/`](./pi-assistant) | 本地语音转写，以及可选的 Pi 模型调用与文件工具。 |

**常用接口**

| 接口 | 用途 |
| --- | --- |
| `GET /api/health` | 检查本机服务是否运行。 |
| `POST /api/transcribe` | 把录音交给已选的本地语音模型转写。 |
| `POST /api/assistant/attachment` | 在 Mac 上提取 PDF 或 XLSX 附件里的文字。 |
| `POST /api/assistant` | 发起助手请求并流式返回回复。 |
| `GET /api/ai/requests` | 读取「数据分析」中最近的请求元数据。 |

**从界面跟踪一次请求**

1. 在 Sotto AI 附上一份 CSV，请它总结。浏览器会读取 CSV 文本。若附件为 PDF 或 XLSX，Mac 本机服务通过 `/api/assistant/attachment` 提取文字。
2. 点击发送后，界面把提取的文字作为上下文一并发给 `/api/assistant`。服务调用选定的模型，再逐行返回 JSON 事件，界面随之更新回复。
3. 打开「数据分析 → AI 请求记录」，可以看到这次调用的模型、结果状态和耗时。

语音转写在 Mac 上执行。若主动选择云端模型处理文字或文件，模型服务商会收到本次发送的提示词和上下文。

Sotto 源码采用 [MIT 许可证](./LICENSE)。随应用分发的第三方代码保留各自的许可证，包括 [3D 查看器](./web/vendor/mask-viewer/README.md)、[悬浮球样式](./web/vendor/voiceorbs/README.md)和 [Pi 依赖](./third-party/pi/README.md)。

已验证的功能和当前限制见[发布说明](./RELEASE-NOTES.md)。
