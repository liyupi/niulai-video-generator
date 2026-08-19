import type { SynthRequest, SynthResult, TtsProvider } from './index.js';

/**
 * 腾讯云语音合成占位实现。
 *
 * 接口与 SayProvider 完全一致：产出单声道 44.1k PCM wav，并在全部加工完成后返回实测时长。
 * 只要保持这个契约，下游时间轴、字幕、渲染、合成一行都不用改。
 * 待补齐 TENCENT_SECRET_ID / TENCENT_SECRET_KEY 后实现签名与 TextToVoice 调用。
 */
export class TencentProvider implements TtsProvider {
  readonly name = 'tencent';

  async synth(_req: SynthRequest): Promise<SynthResult> {
    throw new Error(
      '腾讯云 TTS 尚未接入：请在 .env 填入 TENCENT_SECRET_ID / TENCENT_SECRET_KEY 后实现 src/tts/tencent.ts',
    );
  }
}
