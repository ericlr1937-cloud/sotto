# Sotto Quick AI 1.1

[English setup guide](https://github.com/ericlr1937-cloud/sotto/blob/v1.1/README.md) · [简体中文安装指南](https://github.com/ericlr1937-cloud/sotto/blob/v1.1/README.zh-CN.md)

## English

This is the first public release of Sotto. It includes the MIT-licensed source, a ZIP for Apple silicon Macs running macOS 13 or later, and a SHA‑256 checksum. The application is ad hoc signed and unnotarized.

- Single-click the desktop orb to open Quick AI. Double-click it to open the home page. Close Quick AI with its close button or Esc. The workspace includes a mobile browser layout and demo device geometry.
- Press **Control–Shift–D** once to record in Sotto, then again to transcribe. Change this default shortcut in **Settings → Shortcuts**. Sotto can use a local speech model installed by Handy while each app keeps its own key combination.
- Confirm changes to AI model and provider settings in the app. Use your own OpenAI key for image generation. Claude Code is an optional text-chat connection that uses your local CLI sign-in. Pi requires Node.js 22.19 or later.
- Review AI request metadata in Analytics, including latency and provider-reported tokens. Handy’s opt-in voice animation requires macOS 14.2 or later.

The native Quick AI test covered opening, typing, closing, reopening, dragging the orb and double-clicking to return home on the development Mac. Local Pi chat was exercised there. Image generation and Claude Code request handling were exercised with simulated provider responses. Clean installation on another Mac, live OpenAI image generation, live Claude Code chat and Handy speech animation with a live microphone remain unverified.

## 简体中文

这是 Sotto 的首个公开版本，包含采用 MIT 许可证的源码、Apple 芯片版 Mac ZIP 和 SHA‑256 校验文件。最低系统版本为 macOS 13，App 采用临时签名（ad hoc），未经过 Apple 公证。

- 单击桌面悬浮球打开快捷问答，双击返回首页，点关闭按钮或按 Esc 即可收起。工作台带手机浏览器布局与 3D 演示设备。
- Sotto 默认按 **Control–Shift–D** 开始录音，再按一次转写。可在「通用设置 → 快捷操作」更改。Sotto 可以使用 Handy 已安装的本地语音模型，两个应用各用自己的快捷键。
- 在应用内确认 AI 服务商和模型的配置变更。生图使用自己的 OpenAI 密钥。Claude Code 是可选的文字对话连接，使用本机 CLI 的登录状态。Pi 需要 Node.js 22.19 或更新版本。
- 在「数据分析」里查看 AI 请求元数据，包括耗时和服务商返回的 token 用量。Handy 语音动效可手动开启，需要 macOS 14.2 或更新版本。

已在开发用 Mac 上测试快捷问答的打开、输入、关闭、重开，以及拖动悬浮球和双击返回首页，并通过 Pi 调用过本地模型。生图和 Claude Code 的请求流程使用模拟响应验证。另一台 Mac 上的全新安装、OpenAI 实际生图、Claude Code 真实回复，以及真人对着 Handy 说话时的悬浮球动效仍待实测。
