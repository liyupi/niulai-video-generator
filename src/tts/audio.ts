import { unlink } from 'node:fs/promises';
import { probeDurationMs, run } from '../util/proc.js';

export const SAMPLE_RATE = 44_100;

/** 将半音数转换为频率倍率。 */
function semitoneRatio(semitones: number): number {
  return 2 ** (semitones / 12);
}

/**
 * 对 TTS 生成的临时 WAV 做统一的采样率、变调、增益和时长校验。
 *
 * macOS say 与 Windows SAPI 的原始输出格式不同，但下游只需要一个
 * 44.1kHz 单声道 WAV；把这段处理放在 provider 之外可以避免两套实现逐渐漂移。
 */
export async function processVoiceWav(
  rawPath: string,
  outPath: string,
  semitones: number,
  gainDb: number,
  emptyMessage = `原始配音为空: ${rawPath}`,
): Promise<number> {
  try {
    const rawMs = await probeDurationMs(rawPath).catch(() => 0);
    if (rawMs <= 0) throw new Error(emptyMessage);

    // asetrate 同时改变音高与速度，atempo 再把时长拉回，从而只改音高。
    // 首尾各加一次 aresample，保证不同 TTS 引擎的输入采样率不会影响结果。
    const ratio = semitoneRatio(semitones);
    const filters = [
      `aresample=${SAMPLE_RATE}`,
      `asetrate=${Math.round(SAMPLE_RATE * ratio)}`,
      `aresample=${SAMPLE_RATE}`,
      `atempo=${(1 / ratio).toFixed(6)}`,
      `volume=${gainDb.toFixed(2)}dB`,
    ].join(',');

    await run('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-i', rawPath,
      '-af', filters,
      '-ac', '1',
      '-ar', String(SAMPLE_RATE),
      '-c:a', 'pcm_s16le',
      outPath,
    ]);

    const durationMs = await probeDurationMs(outPath);
    const drift = Math.abs(durationMs - rawMs) / rawMs;
    if (drift > 0.08) {
      throw new Error(
        `变调后时长漂移 ${(drift * 100).toFixed(1)}%（${rawMs}ms → ${durationMs}ms），` +
          `滤镜链的采样率基准可能不对：${filters}`,
      );
    }
    return durationMs;
  } finally {
    await unlink(rawPath).catch(() => {});
  }
}
