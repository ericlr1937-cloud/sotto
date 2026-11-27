import { isEnglish } from './workspace/locale.js';

const serviceMessages = new Map([
  ['请从当前预览地址打开页面。', 'Open the page from the current preview address.'],
  ['尝试次数较多，请在十分钟后重新配对。', 'Too many attempts. Try pairing again in 10 minutes.'],
  ['配对码不正确或已过期，请在 Mac 上重新查看。', 'The pairing code is incorrect or expired. Check the code on the Mac.'],
  ['当前配对设备较多，请稍后重试。', 'Too many devices are paired. Try again shortly.'],
  ['请先与 Mac 配对，再使用录音转写。', 'Pair with the Mac to transcribe recordings.'],
  ['请先与 Mac 配对，再使用文字整理。', 'Pair with the Mac to use draft cleanup.'],
  ['文件或消息太大，请缩短后重试。', 'The file or message is too large. Shorten it and try again.'],
  ['收到的内容为空。', 'The file or message is empty.'],
  ['请上传录音文件。', 'Select an audio recording to upload.'],
  ['Mac 上的离线识别模型尚未就绪。', 'The local speech recognition model on the Mac is unavailable.'],
  ['另一段录音正在转写，请稍后重试。', 'A recording is already being transcribed. Try again shortly.'],
  ['录音上传中断。', 'The audio upload was interrupted.'],
  ['无法读取这段录音。', 'Could not read this recording.'],
  ['录音时长需要在 0.2 秒到 2 小时之间。', 'The recording must be between 0.2 seconds and 2 hours.'],
  ['这段录音未识别出文字。', 'No speech was recognized in this recording.'],
  ['本地模型未能完成转写，请重试或切换语音模型。', 'The local model could not transcribe the recording. Try again or switch models.'],
  ['所选语音识别模型当前不可用，请在设置中重新选择。', 'The selected speech recognition model is unavailable. Select a model in Settings.'],
  ['请输入需要整理的草稿。', 'Enter a draft to clean up.'],
  ['每次最多整理 4000 个字。', 'Each draft can contain up to 4,000 characters.'],
  ['所选文字模型当前不可用。', 'The selected cleanup model is unavailable.'],
  ['另一段草稿正在整理，请稍后重试。', 'A draft is already being cleaned up. Try again shortly.'],
  ['本机模型未能完成整理，原稿仍可使用。', 'The local model could not finish cleanup. Your original draft is still available.'],
]);

export function serviceError(message, fallback) {
  if (!serviceMessages.has(message)) return fallback;
  return isEnglish ? serviceMessages.get(message) : message;
}
