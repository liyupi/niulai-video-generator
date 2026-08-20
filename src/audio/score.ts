import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';
import type { JankParams } from '../config.js';
import type { Timeline } from '../types.js';
import { probeDurationMs, run } from '../util/proc.js';
import { createRng } from '../util/rng.js';

export interface ScoreTrack {
  path: string;
  delayMs: number;
  gainDb: number;
  kind: 'bgm' | 'sfx' | 'endsong';
  label: string;
}

/** 五声音阶（宫商角徵羽）频率，片尾曲名《雨后轻风有香》就是这个调子的路子 */
const PENTATONIC = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25];

/**
 * 用一次 filter_complex 把若干正弦音符接成一段旋律，再循环铺满整片。
 *
 * 刻意用大增益推入削波来制造失真：干净的正弦听着像"电子琴演示音"，
 * 削波后那种廉价、发毛的音色才接近业余作品自带的配乐质感。
 */
async function synthMelody(
  notes: Array<{ freq: number; ms: number }>,
  loopToMs: number,
  outPath: string,
  distortion: number,
): Promise<string> {
  const args: string[] = ['-y', '-loglevel', 'error'];
  for (const n of notes) {
    args.push('-f', 'lavfi', '-i', `sine=frequency=${n.freq.toFixed(2)}:duration=${(n.ms / 1000).toFixed(3)}:sample_rate=44100`);
  }

  const loopMs = notes.reduce((a, n) => a + n.ms, 0);
  const loops = Math.max(1, Math.ceil(loopToMs / loopMs));
  // 每个音符加短促的淡入淡出，否则拼接处会有爆音
  const faded = notes
    .map((n, i) => `[${i}:a]afade=t=in:st=0:d=0.012,afade=t=out:st=${((n.ms - 25) / 1000).toFixed(3)}:d=0.025[n${i}]`)
    .join(';');
  const chain =
    `${faded};${notes.map((_, i) => `[n${i}]`).join('')}concat=n=${notes.length}:v=0:a=1[mel];` +
    `[mel]aloop=loop=${loops - 1}:size=${Math.round((loopMs / 1000) * 44100)},` +
    `volume=${(1 + distortion * 7).toFixed(2)},alimiter=limit=0.85:level=disabled,` +
    `atrim=0:${(loopToMs / 1000).toFixed(3)}[out]`;

  args.push('-filter_complex', chain, '-map', '[out]', '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', outPath);
  await run('ffmpeg', args);
  return outPath;
}

/**
 * BGM。
 *
 * bgmMismatch 越高，旋律的情绪与画面越不搭：哭戏配欢快的快速大调，
 * 平静场面配缓慢低音。原片的听觉违和感很大一部分来自配乐和内容各说各话。
 */
export async function buildBgm(timeline: Timeline, jank: JankParams, outDir: string): Promise<ScoreTrack> {
  const rng = createRng(`${timeline.sourceStory}::bgm`);
  const cryingRatio =
    timeline.shots.filter((s) => s.characters.some((c) => c.action === 'cry_stand' || c.action === 'lie_cry')).length /
    Math.max(1, timeline.shots.length);

  // 画面越悲伤，配乐越欢快 —— 这就是那个错位
  const upbeat = jank.bgmMismatch * cryingRatio > 0.15;
  const noteMs = upbeat ? 190 : 460;
  const notes = Array.from({ length: 8 }, () => ({
    freq: PENTATONIC[Math.floor(rng.next() * PENTATONIC.length)]! * (upbeat ? 2 : 1),
    ms: noteMs,
  }));

  const path = resolve(outDir, 'bgm.wav');
  await synthMelody(notes, timeline.totalMs, path, jank.bgmMismatch * 0.5);
  return {
    path,
    delayMs: 0,
    // 配乐要能听见、要突兀，但不能盖过台词 —— 首版调得太响，实测比人声高 6.6dB，台词全被埋了
    gainDb: -24 + jank.bgmMismatch * 3,
    kind: 'bgm',
    label: upbeat ? '欢快五声音阶（与哭戏错位）' : '缓慢低音五声音阶',
  };
}

/** 哪些动作该配音效，以及配什么。音色一律廉价、突兀、时机略偏。 */
const SFX_FOR_ACTION: Record<string, { notes: number[]; ms: number }> = {
  trip: { notes: [392, 294, 196], ms: 110 }, // 下滑三音：摔倒
  fly: { notes: [330, 440, 587, 784], ms: 130 }, // 上滑四音：飞起来
  jump: { notes: [440, 660], ms: 90 },
  lie_cry: { notes: [523, 494], ms: 200 },
};

export async function buildSfx(timeline: Timeline, jank: JankParams, outDir: string): Promise<ScoreTrack[]> {
  const tracks: ScoreTrack[] = [];
  const rng = createRng(`${timeline.sourceStory}::sfx`);

  for (const shot of timeline.shots) {
    for (const c of shot.characters) {
      const spec = SFX_FOR_ACTION[c.action];
      if (!spec) continue;
      const path = resolve(outDir, `sfx-${shot.id}-${c.id}-${c.action}.wav`);
      await synthMelody(
        spec.notes.map((freq) => ({ freq, ms: spec.ms })),
        spec.notes.length * spec.ms,
        path,
        0.35 + jank.bgmMismatch * 0.3,
      );
      // 时机故意偏一点：原片音效经常和动作差半拍
      const offset = Math.round(rng.range(-120, 320) * jank.bgmMismatch);
      tracks.push({
        path,
        delayMs: Math.max(0, shot.startMs + Math.round(shot.durationMs * 0.28) + offset),
        gainDb: -17,
        kind: 'sfx',
        label: `${shot.id} ${c.action}`,
      });
    }
  }
  return tracks;
}

/**
 * 片尾曲。
 *
 * 原片片尾曲《雨后轻风有香》由导演的母亲亲自演唱，所以这里不用乐器，
 * 而是让 TTS「唱」：先把语音拖长，再用 vibrato 把音高摇出去，
 * 得到的就是那种一本正经却完全跑调的哼唱。
 */
export async function buildEndSong(
  timeline: Timeline,
  outDir: string,
  lyric: string,
): Promise<ScoreTrack | null> {
  if (!lyric.trim()) return null;
  const raw = resolve(outDir, 'endsong-raw.wav');
  const out = resolve(outDir, 'endsong.wav');

  await run('say', [
    '-v', 'Grandma (中文（中国大陆）)',
    '-r', '95',
    '--data-format=LEI16@44100',
    '-o', raw,
    '--', lyric,
  ]);

  await run('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-i', raw,
    // 拖长 + 音高摇摆 + 一点混响，凑出业余清唱的效果
    '-af', 'atempo=0.62,vibrato=f=5.5:d=0.85,aecho=0.8:0.7:60:0.35,volume=1.3',
    '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le',
    out,
  ]);

  const durationMs = await probeDurationMs(out);
  // 让片尾曲在最后一句台词之后进来，压在收尾镜头上
  const lastLine = timeline.lines.at(-1);
  const start = lastLine ? Math.min(lastLine.endMs + 200, Math.max(0, timeline.totalMs - durationMs)) : 0;
  // 片尾曲本身电平低（TTS 拖长后更低），要提上来才听得见那份跑调
  return { path: out, delayMs: Math.max(0, Math.round(start)), gainDb: 4, kind: 'endsong', label: lyric };
}

export async function buildScore(
  timeline: Timeline,
  jank: JankParams,
  outDir: string,
  opts: { ttsProvider?: string } = {},
): Promise<ScoreTrack[]> {
  const dir = resolve(outDir, 'score');
  await mkdir(dir, { recursive: true });
  const tracks: ScoreTrack[] = [await buildBgm(timeline, jank, dir)];
  tracks.push(...(await buildSfx(timeline, jank, dir)));
  // 片尾清唱目前使用 macOS say；其他 provider 先跳过，避免 Windows 运行到这里才调用 say。
  const ttsProvider = opts.ttsProvider ?? (process.env.TTS_PROVIDER?.trim() || 'say');
  if (ttsProvider === 'say') {
    const song = await buildEndSong(timeline, dir, timeline.endSongLyric ?? '');
    if (song) tracks.push(song);
  }
  return tracks;
}
