# Sotto Quick AI

[简体中文](./README.zh-CN.md) · [Release notes](./RELEASE-NOTES.md)

Sotto is an open-source Mac workspace for quick AI questions, voice dictation, writing, and file analysis. Keep a small orb on your desktop to ask from any app, or open the workspace to work with notes, charts, and AI request history. Connect the model providers you use, including local models via Ollama.

[Download for Apple silicon](https://github.com/ericlr1937-cloud/sotto/releases/latest)

## Install and open

1. Use a Mac with Apple silicon running macOS 13 or later. Install Python 3.11 or later first. The app looks for Python in `/opt/homebrew/bin`, `/usr/local/bin`, and `/usr/bin`, in that order. To use Pi chat and file tools, also install Node.js 22.19 or later.
2. Download the Apple silicon ZIP from [Releases](https://github.com/ericlr1937-cloud/sotto/releases/latest). Extract it and move `Sotto Quick AI.app` to **Applications**.
3. Open the app. The workspace opens on the Mac, and the menu bar provides access to Quick AI. This build is ad hoc signed and unnotarized. macOS may ask you to approve opening it.

To check the download, save the `.zip.sha256` file alongside the ZIP and run `shasum -a 256 -c Sotto-Quick-AI-1.1-macOS-arm64.zip.sha256` in that folder.

If the workspace does not load, check `python3 --version` in Terminal, then quit and reopen Sotto. For Pi, check `node --version`. The workspace is served at `http://127.0.0.1:8799` on the Mac running Sotto. Open the [phone-sized settings preview](http://127.0.0.1:8799/mobile.html?lang=en#settings) from a browser on that Mac. The packaged service listens on that Mac’s loopback address.

The public build comes with a sample 3D device and demo team content. It includes a mobile layout preview for desktop browsers.

## Set up AI

1. Open **Settings → AI configuration → Add model**. Choose a provider and enter its connection details. You can sync its model list or enter a model ID. Use **Confirm and save** to apply the changes.
2. For OpenAI, add your own API key and choose **Confirm and verify**. Enable the models you plan to use. For a model you add manually, choose **Confirm and enable**. In **Sotto AI → Tools → Images**, submit a prompt to OpenAI with this connection.
3. For a local Pi session, make sure Node is installed and configure a model connection. For the optional Claude Code connection, install the Claude Code CLI and sign in to your own account outside Sotto. Choose a Claude Code model in Sotto AI. This connection is available for text chat from the local Mac.

## Use the orb, dictate, and view activity

- Click the desktop orb once, press **Option–Shift–Space**, or use the menu bar to open Quick AI. Click **Close** or press **Esc** to dismiss it. Double-click the orb to open the Sotto home page. The phone-sized preview uses touch controls.
- The default Sotto dictation shortcut is **Control–Shift–D**. Press it once to record and again to transcribe. To change the key combination, open **Settings → Shortcuts → Sotto dictation**, choose **Edit**, then select **Confirm**. Under **Settings → Speech transcription**, you can choose the same locally installed voice model as Handy. Your existing Handy shortcut still controls Handy.
- To enable the orb’s speech animation, open the Sotto menu bar menu and select **Handy 语音动效**. Allow microphone permission if requested. Sotto uses audio level for the animation while Handy is recording.
- Handy voice feedback requires macOS 14.2 or newer. To transcribe in Sotto using a Whisper model from Handy, download the model in Handy and install `ffmpeg` and `whisper-cli` (for example, `brew install ffmpeg whisper-cpp`).
- In **Analytics → AI request log**, inspect up to 100 requests from the past seven days. Entries include time, provider, model, result, latency, and token counts where the provider reports them. Settings and local records are stored under `~/Library/Application Support/Sotto`.

File analysis accepts text, CSV, TSV, JSON, the first visible sheet of an XLSX file, and PDFs with a text layer. The Mac ZIP includes the PDF library. Cloud connections receive the prompt and the context you send. Remove credentials and personal request history from issue reports.

## Build from source

Install macOS Command Line Tools, Python 3.11+ with pip, Bun and Node.js 22.19+. From the repository root, run:

```sh
npm --prefix pi-assistant ci
bash mac-quick-ai/build.sh
```

The app is built at `dist/Sotto Quick AI.app`. For web development, `python3 server.py` starts the loopback preview on port 8799. Quit the Mac app first if it already owns that port.

Sotto’s source is available under the [MIT license](./LICENSE). Bundled third-party packages keep their own licenses, including the [viewer](./web/vendor/mask-viewer/README.md), [orb styles](./web/vendor/voiceorbs/README.md), and [Pi dependencies](./third-party/pi/README.md).

See the [release notes](./RELEASE-NOTES.md) for verified behavior and current limitations.
