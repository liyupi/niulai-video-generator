import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Timeline } from './types.js';
import { run } from './util/proc.js';

/** 人声整体增益。配乐可以突兀、可以廉价，但不能让台词听不清 */
const VOICE_GAIN_DB = 4;

/**
 * 限幅上限（线性幅度）。
 * 留足余量的原因有两个：提增益后单句人声本来就会顶到 0dBFS，
 * 而 AAC 是有损编码，解码后的采样间峰值还会略高于编码前，贴顶就会削波。
 *
 * level=disabled 是必须的：alimiter 默认开着 auto level，会把限幅后的信号重新
 * 放大到限幅线，于是峰值永远贴顶，limit 参数看起来完全没生效。
 */
const VOICE_LIMIT = 'alimiter=limit=0.8:level=disabled';
const MIX_LIMIT = 'alimiter=limit=0.85:level=disabled';

/**
 * 把逐句音频按时间轴铺到一条静音轨上。
 *
 * 关键点：每段音频的落位用 adelay 精确指定为时间轴里的 startMs，
 * 而 startMs 本身就是从这段音频的实测时长累加出来的，所以配音与字幕天然同步，
 * 不存在"对齐"这个动作，也就不存在对齐误差。
 */
async function buildVoiceTrack(timeline: Timeline, outDir: string): Promise<string> {
  const out = resolve(outDir, 'voice.wav');
  const args: string[] = ['-y', '-loglevel', 'error'];

  // 底噪轨：长度等于成片总长，保证音轨不会比视频短
  args.push('-f', 'lavfi', '-t', (timeline.totalMs / 1000).toFixed(3), '-i', 'anullsrc=r=44100:cl=mono');
  for (const line of timeline.lines) args.push('-i', line.audioPath);

  const parts: string[] = [];
  const labels: string[] = ['[0:a]'];
  for (const [i, line] of timeline.lines.entries()) {
    // say 的输出电平偏低（实测约 -23dB），不提就会被配乐压住，而台词是全部笑点所在
    parts.push(`[${i + 1}:a]adelay=${line.startMs}|${line.startMs},volume=${VOICE_GAIN_DB}dB[v${i}]`);
    labels.push(`[v${i}]`);
  }
  const filter =
    parts.length > 0
      ? `${parts.join(';')};${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=first,` +
        `${VOICE_LIMIT}[out]`
      : '[0:a]acopy[out]';

  args.push('-filter_complex', filter, '-map', '[out]', '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', out);
  await run('ffmpeg', args);
  return out;
}

/** 生成 srt。时间码直接来自音频段边界，与烧进画面的硬字幕是同一份数据。 */
export async function writeSrt(timeline: Timeline, outDir: string): Promise<string> {
  const pad = (n: number, w = 2) => String(n).padStart(w, '0');
  const stamp = (ms: number) =>
    `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(
      Math.floor(ms / 1000) % 60,
    )},${pad(ms % 1000, 3)}`;

  // 用 displayText 而非 text，保证 srt 与烧进画面的硬字幕逐字一致
  const body = timeline.lines
    .map((l, i) => `${i + 1}\n${stamp(l.startMs)} --> ${stamp(l.endMs)}\n${l.displayText}\n`)
    .join('\n');
  const file = resolve(outDir, 'subtitle.srt');
  await writeFile(file, body, 'utf8');
  return file;
}

export interface ComposeOptions {
  frameDir: string;
  outDir: string;
  /** 额外混入的音轨（BGM、音效、片尾曲），可为空 */
  extraTracks?: Array<{ path: string; delayMs: number; gainDb: number }>;
  /** 画面噪点强度 0-1，来自 jank。0 为完全干净 */
  grain?: number;
}

/**
 * 画面噪点滤镜。
 *
 * 这一层是补上一个长期找错了地方的差距。把原片的牛身放大看，是密密麻麻一格一格的
 * 细点，还带着蓝紫和红的杂点；此前一直想在毛皮**贴图**里复刻它，反复做不像。
 * 原因是：原片那层细点在特写、中景、远景里密度**完全一样**，
 * 而贴图里的高频细节必然随距离被 mipmap 抹平 —— 密度跟距离无关就说明它不在贴图上，
 * 而是压制成视频时的编码噪点，加在屏幕空间里。
 *
 * 色度给得比亮度重，因为原片那些杂点是**彩色**的（蓝紫、红），
 * 只加亮度噪点得到的是黑白的胶片颗粒，不是原片那种廉价的压缩感。
 * allf=t 让噪点逐帧变化：静止的噪点会被看成贴在镜头上的脏。
 */
function grainFilter(grain: number): string | null {
  if (grain <= 0.01) return null;
  // 强度是在成片帧上逐档比出来的：拉满时 16/30 的颗粒密度与原片吻合。
  // 一开始给的 12/22 在 1080p 上几乎看不出来 —— noise 的取值范围是 0~100，
  // 凭直觉给的"中等值"其实落在很轻的一档。
  const luma = Math.round(5 + 11 * grain);
  const chroma = Math.round(8 + 22 * grain);
  return `noise=c0s=${luma}:c1s=${chroma}:c2s=${chroma}:allf=t+u`;
}

export interface ComposeResult {
  video: string;
  voicePath: string;
  voiceGainDb: number;
}

export async function composeVideo(timeline: Timeline, opts: ComposeOptions): Promise<ComposeResult> {
  const voice = await buildVoiceTrack(timeline, opts.outDir);
  const output = resolve(opts.outDir, 'output.mp4');

  const args = [
    '-y', '-loglevel', 'error',
    '-framerate', String(timeline.fps),
    '-i', resolve(opts.frameDir, '%05d.png'),
    '-i', voice,
  ];

  const extras = opts.extraTracks ?? [];
  for (const track of extras) args.push('-i', track.path);

  // 画面和音频合用一条 filter_complex。视频一旦要过滤镜就不能再走 -vf，
  // 因为 -vf 和 -filter_complex 不能同时作用在同一路流上。
  const grain = grainFilter(opts.grain ?? 0);
  const chains: string[] = [];
  const videoMap = grain ? '[vout]' : '0:v';
  if (grain) chains.push(`[0:v]${grain}[vout]`);

  if (extras.length > 0) {
    const labels = ['[1:a]'];
    for (const [i, track] of extras.entries()) {
      chains.push(`[${i + 2}:a]adelay=${track.delayMs}|${track.delayMs},volume=${track.gainDb}dB[e${i}]`);
      labels.push(`[e${i}]`);
    }
    // amix 用 normalize=0 保留各轨的相对音量，末尾挂 alimiter 兜住峰值防削波
    chains.push(
      `${labels.join('')}amix=inputs=${labels.length}:normalize=0:duration=first,${MIX_LIMIT}[aout]`,
    );
    args.push('-filter_complex', chains.join(';'), '-map', videoMap, '-map', '[aout]');
  } else {
    if (chains.length > 0) args.push('-filter_complex', chains.join(';'));
    args.push('-map', videoMap, '-map', '1:a');
  }

  args.push(
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    // 低帧率片源用 CRF 定质量，避免动态码率把大片纯色区域压出色带
    '-crf', '22',
    '-preset', 'medium',
    // 但 CRF 必须配一个码率上限，否则颗粒滤镜会把码率顶到 50 Mbps：
    // noise 的 allf=t+u 每帧重新生成噪点，相邻帧之间没有任何可预测的部分，
    // x264 于是放弃帧间预测、把每一帧都当关键帧编 —— 8fps 的 1080p 跑出
    // 45 秒 280MB，一个上传都费劲的体积。
    // 压掉一部分噪点反而更贴原片：原片那层颗粒本来就是压缩产物，
    // 花几十 Mbps 去无损保留一层"压缩痕迹"是自相矛盾的。
    '-maxrate', '8M',
    '-bufsize', '16M',
    '-c:a', 'aac',
    '-b:a', '160k',
    // 视频轨可能比音轨短几十毫秒（帧数取整），以视频为准截断，避免结尾黑帧
    '-shortest',
    '-movflags', '+faststart',
    output,
  );

  await run('ffmpeg', args);
  // voice.wav 里已经含了 VOICE_GAIN_DB，所以对外报告的附加增益是 0，
  // 断言直接量这个文件就等于量最终人声电平
  return { video: output, voicePath: voice, voiceGainDb: 0 };
}
