import { mkdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { probeDurationMs, run } from '../util/proc.js';
import { VOICE_TABLE, type SynthRequest, type SynthResult, type TtsProvider } from './index.js';

export const SAMPLE_RATE = 44_100;

/** 半音 → 频率比 */
function semitoneRatio(semitones: number): number {
  return 2 ** (semitones / 12);
}

/**
 * macOS 内置 say。选它不是因为免费，而是因为它的中文音色平板、断句错位、零情绪，
 * 与原片业余配音的违和感高度一致 —— 云端 TTS 反而要费力弄糙。
 */
export class SayProvider implements TtsProvider {
  readonly name = 'say';

  async synth(req: SynthRequest): Promise<SynthResult> {
    const spec = VOICE_TABLE[req.character];
    const rate = Math.max(90, Math.round(spec.baseRate * req.rateScale));
    await mkdir(dirname(req.outPath), { recursive: true });

    // say 默认输出 22050Hz aiff。显式指定 LEI16@44100 让采样率与后续滤镜链一致，
    // 否则 asetrate 会按错误的基准改写采样率，导致配音整体变速而且不报错。
    const rawWav = `${req.outPath}.raw.wav`;
    await run('say', [
      '-v', spec.voice,
      '-r', String(rate),
      `--data-format=LEI16@${SAMPLE_RATE}`,
      '-o', rawWav,
      '--', req.text,
    ]);

    // 音色名写错时 say 会静默产出空音频，就地炸掉比让下游拿到 0 时长更容易定位
    const rawMs = await probeDurationMs(rawWav).catch(() => 0);
    if (rawMs <= 0) {
      throw new Error(`音色 "${spec.voice}" 未能合成「${req.text}」，请用 say -v '?' 核对音色全名`);
    }

    // 变调：asetrate 同时改变音高与速度，atempo 再把时长拉回，从而只改音高。
    // 首尾各加一次 aresample 保证 asetrate 的输入输出基准都是 SAMPLE_RATE。
    const ratio = semitoneRatio(spec.semitones);
    const filters = [
      `aresample=${SAMPLE_RATE}`,
      `asetrate=${Math.round(SAMPLE_RATE * ratio)}`,
      `aresample=${SAMPLE_RATE}`,
      `atempo=${(1 / ratio).toFixed(6)}`,
      `volume=${req.gainDb.toFixed(2)}dB`,
    ].join(',');

    await run('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-i', rawWav,
      '-af', filters,
      '-ac', '1',
      '-ar', String(SAMPLE_RATE),
      '-c:a', 'pcm_s16le',
      req.outPath,
    ]);

    const durationMs = await probeDurationMs(req.outPath);

    // 变调只应改音高，不应改时长。这条断言是为了防止滤镜链回归成"配音悄悄整体变速"
    // 那类静默故障 —— 它不抛错，只让成片语速失真，极难发现。
    const drift = Math.abs(durationMs - rawMs) / rawMs;
    if (drift > 0.08) {
      throw new Error(
        `变调后时长漂移 ${(drift * 100).toFixed(1)}%（${rawMs}ms → ${durationMs}ms），` +
          `滤镜链的采样率基准可能不对：${filters}`,
      );
    }

    await unlink(rawWav).catch(() => {});

    return { audioPath: req.outPath, durationMs, voice: spec.voice, rate };
  }
}
