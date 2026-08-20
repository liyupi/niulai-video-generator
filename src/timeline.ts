import { resolve } from 'node:path';
import process from 'node:process';
import { stretchAudio } from './audio/stretch.js';
import { SPEC, type JankParams, type Quality } from './config.js';
import { createProvider, type TtsProvider } from './tts/index.js';
import type { ScriptDraft, Timeline, TimedLine, TimedShot } from './types.js';
import { createRng } from './util/rng.js';

export interface BuildTimelineOptions {
  quality: Quality;
  jank: JankParams;
  /** 音频文件落盘目录 */
  audioDir: string;
  ttsProvider?: string;
}

/**
 * 字幕显示文本：去掉句末句号，保留问号与感叹号。
 * 依据真实字幕帧的观察 —— 陈述句字幕不带句号，而疑问句是带问号的。
 */
export function toDisplayText(text: string): string {
  return text.replace(/[。．.]+$/u, '');
}

/**
 * 唯一允许生成 Timeline 的入口。
 *
 * 顺序是不可颠倒的：先合成音频、量出真实时长，再由时长反推字幕与镜头的时间边界。
 * 字幕的 startMs/endMs 直接取自对应音频段，因此音字对齐误差恒为 0，
 * 而不是"尽量对齐"。任何在别处手写 startMs 的改动都会破坏这个性质。
 */
export async function buildTimeline(
  draft: ScriptDraft,
  opts: BuildTimelineOptions,
): Promise<Timeline> {
  const { quality, jank, audioDir } = opts;
  const provider: TtsProvider = await createProvider(opts.ttsProvider ?? (process.env.TTS_PROVIDER?.trim() || 'say'));
  const rng = createRng(`${draft.sourceStory}::${jank.jank}::tts`);

  const shots: TimedShot[] = [];
  const flatLines: TimedLine[] = [];
  let cursor = 0;

  for (const shot of draft.shots) {
    const shotStart = cursor;
    const timedLines: TimedLine[] = [];

    for (const [index, line] of shot.lines.entries()) {
      const spoken = line.spokenText ?? line.text;
      // 抖动仍然消耗一次随机数，保证有无覆盖都不影响后续序列，序列可复现
      const jitter = 1 + rng.range(-jank.rateJitter, jank.rateJitter);
      const rateScale = line.rateOverride ?? jitter;
      const gainDb = rng.range(-jank.volumeJitterDb, jank.volumeJitterDb);
      const outPath = resolve(audioDir, `${shot.id}-${index}.wav`);

      const synth = await provider.synth({
        text: spoken,
        character: line.speaker,
        outPath,
        rateScale,
        gainDb,
      });

      // 拉伸是在 provider 之后做的，因此时长必须以拉伸后的实测值为准
      const durationMs = line.stretch
        ? await stretchAudio(synth.audioPath, line.stretch)
        : synth.durationMs;

      const startMs = cursor + SPEC.leadSilenceMs;
      const endMs = startMs + durationMs;
      const timed: TimedLine = {
        ...line,
        shotId: shot.id,
        displayText: toDisplayText(line.text),
        audioPath: synth.audioPath,
        durationMs,
        startMs,
        endMs,
        voice: synth.voice,
        rate: synth.rate,
      };
      timedLines.push(timed);
      flatLines.push(timed);
      cursor = endMs + SPEC.tailSilenceMs;
    }

    if (shot.lines.length === 0) {
      // 无台词镜头没有音频可依，必须由剧本显式给时长，否则时间轴无从推导
      if (!shot.silentDurationMs || shot.silentDurationMs <= 0) {
        throw new Error(`镜头 ${shot.id} 既无台词也无 silentDurationMs，时间轴无法推导时长`);
      }
      cursor = shotStart + shot.silentDurationMs;
    }

    cursor += SPEC.shotPaddingMs;
    shots.push({
      ...shot,
      startMs: shotStart,
      endMs: cursor,
      durationMs: cursor - shotStart,
      timedLines,
    });
  }

  const totalMs = cursor;
  return {
    title: draft.title,
    sourceStory: draft.sourceStory,
    fps: jank.fps,
    width: quality.width,
    height: quality.height,
    totalMs,
    totalFrames: Math.ceil((totalMs / 1000) * jank.fps),
    shots,
    lines: flatLines,
    endSongLyric: draft.endSongLyric,
  };
}

/** 给定毫秒，返回当时应显示的字幕（没有则 null）。渲染与字幕烧制共用，保证两边一致。 */
export function lineAt(timeline: Timeline, ms: number): TimedLine | null {
  for (const line of timeline.lines) {
    if (ms >= line.startMs && ms < line.endMs) return line;
  }
  return null;
}

export function shotAt(timeline: Timeline, ms: number): TimedShot {
  for (const shot of timeline.shots) {
    if (ms >= shot.startMs && ms < shot.endMs) return shot;
  }
  const last = timeline.shots.at(-1);
  if (!last) throw new Error('时间轴里没有任何镜头');
  return last;
}
