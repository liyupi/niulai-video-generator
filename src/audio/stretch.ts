import { rename } from 'node:fs/promises';
import { probeDurationMs, run } from '../util/proc.js';

/**
 * 把音频拖长（factor > 1）或压短（factor < 1），音高不变。
 *
 * 为什么不在 TTS provider 里做：拖长哭喊是台词层的表达需求，任何 provider 都该支持，
 * 放在 provider 之后处理才与具体 TTS 解耦。
 * atempo 的时间拉伸伪影会让声音发含糊 —— 这恰好就是业余配音拖长嗓子的质感，属于想要的效果。
 *
 * 处理完必须重新 probe：时间轴只认加工完成后的真实时长。
 */
export async function stretchAudio(file: string, factor: number): Promise<number> {
  if (!Number.isFinite(factor) || factor <= 0) throw new Error(`非法的拉伸倍率: ${factor}`);
  if (Math.abs(factor - 1) < 1e-3) return probeDurationMs(file);

  // atempo 单级有效范围是 [0.5, 2]，超出就串联多级
  const stages: number[] = [];
  let remaining = factor;
  while (remaining > 2.0001) {
    stages.push(0.5);
    remaining /= 2;
  }
  while (remaining < 0.4999) {
    stages.push(2);
    remaining *= 2;
  }
  stages.push(1 / remaining);

  const tmp = `${file}.stretch.wav`;
  await run('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-i', file,
    '-af', stages.map((s) => `atempo=${s.toFixed(6)}`).join(','),
    '-ac', '1',
    '-c:a', 'pcm_s16le',
    tmp,
  ]);
  await rename(tmp, file);
  return probeDurationMs(file);
}
