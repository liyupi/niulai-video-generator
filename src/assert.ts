import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { SPEC, type Quality } from './config.js';
import type { Timeline } from './types.js';
import {
  measureMaxVolumeDb,
  measureMeanVolumeDb,
  measureSubtitleHeightRatio,
  probeDurationMs,
  probeVideo,
} from './util/proc.js';

export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

/** 中文按整宽、西文与数字按半宽估算显示宽度，用于判断字幕会不会超出安全区 */
function displayWidth(text: string): number {
  let w = 0;
  for (const ch of text) w += /[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1 : 0.55;
  return w;
}

/**
 * 硬断言。
 *
 * 这些是不依赖主观判断的性质，每次出片都必须全绿。
 * 最重要的一条是对齐：字幕时间码必须与音频实测时长严格一致，误差为 0 而不是"足够小"。
 * 一旦有人绕过 buildTimeline 手写时间，这条会立刻失败。
 */
export interface AudioMixInfo {
  voicePath: string;
  voiceGainDb: number;
  /** 配乐音轨及其混入增益 */
  tracks: Array<{ path: string; gainDb: number; kind: string }>;
}

export async function assertOutput(
  timeline: Timeline,
  videoPath: string,
  frameDir: string,
  quality: Quality,
  audioMix?: AudioMixInfo,
): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const check = (name: string, ok: boolean, detail: string) => results.push({ name, ok, detail });

  // ── 时间轴自身的一致性 ──
  let alignmentError = 0;
  for (const line of timeline.lines) {
    const actual = await probeDurationMs(line.audioPath);
    alignmentError = Math.max(alignmentError, Math.abs(line.endMs - line.startMs - actual));
  }
  check(
    '音字对齐误差为 0',
    alignmentError === 0,
    alignmentError === 0
      ? `${timeline.lines.length} 句台词的字幕时长与音频实测时长逐句完全一致`
      : `最大偏差 ${alignmentError}ms —— 说明有人绕过 buildTimeline 手写了时间码`,
  );

  let monotonic = true;
  let prevEnd = -1;
  for (const line of timeline.lines) {
    if (line.startMs < prevEnd || line.endMs <= line.startMs) monotonic = false;
    prevEnd = line.endMs;
  }
  check('字幕时间单调递增且不重叠', monotonic, monotonic ? '无重叠、无倒序、无零长字幕' : '存在重叠或倒序的字幕段');

  const shotsCovered = timeline.shots.every(
    (s) => s.durationMs > 0 && (s.timedLines.length > 0 || (s.silentDurationMs ?? 0) > 0),
  );
  check(
    '每个镜头都有时长与内容',
    shotsCovered,
    shotsCovered ? `${timeline.shots.length} 个镜头均有台词或显式静默时长` : '存在空镜头',
  );

  const lastShot = timeline.shots.at(-1);
  const continuous =
    timeline.shots.every((s, i) => i === 0 || s.startMs === timeline.shots[i - 1]!.endMs) &&
    timeline.shots[0]?.startMs === 0 &&
    lastShot?.endMs === timeline.totalMs;
  check('镜头首尾相接无空隙', continuous, continuous ? '镜头边界连续覆盖整条时间轴' : '镜头之间存在空隙或重叠');

  const overflow = timeline.lines.filter(
    (l) => displayWidth(l.displayText) * (quality.height * 0.021) > quality.width * SPEC.subtitleSafeRatio,
  );
  check(
    '字幕不超出安全区',
    overflow.length === 0,
    overflow.length === 0 ? '全部字幕在安全区内' : `超框: ${overflow.map((l) => l.displayText).join(' / ')}`,
  );

  // 原片字幕不带句末句号，显示层必须已经处理掉
  const withPeriod = timeline.lines.filter((l) => /[。．.]$/u.test(l.displayText));
  check(
    '字幕无句末句号',
    withPeriod.length === 0,
    withPeriod.length === 0 ? '与原片字幕的标点习惯一致' : `仍带句号: ${withPeriod.map((l) => l.displayText).join(' / ')}`,
  );

  // ── 帧序列 ──
  const frames = (await readdir(frameDir)).filter((f) => f.endsWith('.png')).sort();
  check(
    '帧序列完整无缺号',
    frames.length === timeline.totalFrames &&
      frames.every((f, i) => f === `${String(i).padStart(5, '0')}.png`),
    `期望 ${timeline.totalFrames} 帧，实际 ${frames.length} 帧`,
  );

  // 字幕字号：量渲出来的墨迹高度，而不是相信配置里的比例。
  // 配置里那个数是 CSS em box，跟字形实际高度差着汉字的字面率，
  // 光看常量没法知道画面上到底多大。原片实测 3.0-3.4%，这里放宽到 3-5%：
  // 下限防止字幕缩成一条看不清的细线，上限防止它涨成正规字幕组那种横幅。
  const firstLine = timeline.lines[0];
  if (firstLine) {
    const midMs = (firstLine.startMs + firstLine.endMs) / 2;
    const idx = Math.min(timeline.totalFrames - 1, Math.floor((midMs / 1000) * timeline.fps));
    const ratio = await measureSubtitleHeightRatio(
      join(frameDir, `${String(idx).padStart(5, '0')}.png`),
      quality.width,
      quality.height,
    );
    check(
      '字幕字号落在原片量程内',
      ratio !== null && ratio >= 0.03 && ratio <= 0.05,
      ratio === null
        ? '在有台词的那一帧上没有检出字幕'
        : `墨迹高占画面 ${(ratio * 100).toFixed(2)}%（原片 3.0-3.4%，允许 3-5%）`,
    );
  }

  // ── 成片本身 ──
  const probe = await probeVideo(videoPath);
  check(
    '分辨率正确',
    probe.width === quality.width && probe.height === quality.height,
    `${probe.width}x${probe.height}（期望 ${quality.width}x${quality.height}）`,
  );
  check('含音频流', probe.hasAudio, probe.hasAudio ? '音视频双流齐全' : '成片没有音频流');
  check(
    '帧率与时间轴一致',
    Math.abs(probe.fps - timeline.fps) < 0.02,
    `${probe.fps.toFixed(2)}fps（期望 ${timeline.fps}fps）`,
  );

  // 帧数取整会带来最多一帧的误差，超过一帧就说明合成参数有问题
  const oneFrameMs = 1000 / timeline.fps;
  const durationDrift = Math.abs(probe.durationMs - timeline.totalMs);
  check(
    '成片时长与时间轴一致',
    durationDrift <= oneFrameMs + 40,
    `成片 ${probe.durationMs}ms vs 时间轴 ${timeline.totalMs}ms（偏差 ${durationDrift}ms，容差 ${Math.round(oneFrameMs + 40)}ms）`,
  );

  const inRange = timeline.totalMs >= SPEC.minTotalMs && timeline.totalMs <= SPEC.maxTotalMs;
  check(
    `成片时长落在 ${SPEC.minTotalMs / 1000}-${SPEC.maxTotalMs / 1000} 秒`,
    inRange,
    `${(timeline.totalMs / 1000).toFixed(2)}s`,
  );

  const shotsInRange = timeline.shots.length >= SPEC.minShots && timeline.shots.length <= SPEC.maxShots;
  check(
    `镜头数落在 ${SPEC.minShots}-${SPEC.maxShots}`,
    shotsInRange,
    `${timeline.shots.length} 个镜头`,
  );

  // ── 混音比例 ──
  // 配乐可以廉价、可以突兀、可以情绪错位，但台词是全部笑点所在，听不清就本末倒置。
  // 首版把 BGM 调到比人声还响 6.6dB，台词全被埋了，所以留这条断言守住底线。
  if (audioMix) {
    const voiceDb = (await measureMeanVolumeDb(audioMix.voicePath)) + audioMix.voiceGainDb;
    const bgm = audioMix.tracks.find((t) => t.kind === 'bgm');
    if (bgm) {
      const bgmDb = (await measureMeanVolumeDb(bgm.path)) + bgm.gainDb;
      const margin = voiceDb - bgmDb;
      check(
        '人声明显高于配乐',
        margin >= 5,
        `人声 ${voiceDb.toFixed(1)}dB，配乐 ${bgmDb.toFixed(1)}dB，高出 ${margin.toFixed(1)}dB（要求 ≥5dB）`,
      );
    }
  }

  const peak = await measureMaxVolumeDb(videoPath);
  check('成片未削波', peak <= -0.3, `峰值 ${peak.toFixed(1)}dB`);

  return results;
}

export function printResults(results: CheckResult[]): boolean {
  const pass = results.filter((r) => r.ok).length;
  for (const r of results) console.log(`  ${r.ok ? '✓' : '✗'} ${r.name} — ${r.detail}`);
  console.log(`\n断言 ${pass}/${results.length} 通过`);
  return pass === results.length;
}
