import { mkdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { run } from '../util/proc.js';
import { processVoiceWav, SAMPLE_RATE } from './audio.js';
import { VOICE_TABLE, type SynthRequest, type SynthResult, type TtsProvider } from './index.js';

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
    try {
      await run('say', [
        '-v', spec.voice,
        '-r', String(rate),
        `--data-format=LEI16@${SAMPLE_RATE}`,
        '-o', rawWav,
        '--', req.text,
      ]);

      const durationMs = await processVoiceWav(
        rawWav,
        req.outPath,
        spec.semitones,
        req.gainDb,
        `音色 "${spec.voice}" 未能合成「${req.text}」，请用 say -v '?' 核对音色全名`,
      );
      return { audioPath: req.outPath, durationMs, voice: spec.voice, rate };
    } finally {
      await unlink(rawWav).catch(() => {});
    }
  }
}
