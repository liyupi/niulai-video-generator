import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export async function run(cmd: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  try {
    return await execFileAsync(cmd, args, { maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    const e = err as { stderr?: string; message: string };
    throw new Error(`${cmd} 执行失败: ${e.stderr?.trim() || e.message}`);
  }
}

/**
 * 用 ffprobe 读取音频真实时长。整个项目的时间基准都来自这个函数，
 * 必须在音频的全部加工（变调、变速、增益）完成之后才调用。
 */
export async function probeDurationMs(file: string): Promise<number> {
  const { stdout } = await run('ffprobe', [
    '-v', 'error',
    '-show_entries', 'format=duration',
    '-of', 'default=noprint_wrappers=1:nokey=1',
    file,
  ]);
  const seconds = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new Error(`无法读取音频时长: ${file}（ffprobe 返回 "${stdout.trim()}"）`);
  }
  return Math.round(seconds * 1000);
}

async function volumeDetect(file: string, field: 'mean_volume' | 'max_volume'): Promise<number> {
  const { stderr } = await run('ffmpeg', ['-i', file, '-af', 'volumedetect', '-f', 'null', '-']);
  const match = stderr.match(new RegExp(`${field}:\\s*(-?[\\d.]+) dB`));
  if (!match) throw new Error(`无法测量音频电平（${field}）: ${file}`);
  return Number.parseFloat(match[1]!);
}

/** 平均电平（dB）。用于断言人声没有被配乐压过去。 */
export const measureMeanVolumeDb = (file: string) => volumeDetect(file, 'mean_volume');

/** 峰值电平（dB）。用于断言混音没有削波。 */
export const measureMaxVolumeDb = (file: string) => volumeDetect(file, 'max_volume');

/**
 * 量一张图里字幕文字的墨迹高度，返回占画面高的比例；没检出字幕返回 null。
 *
 * 做法是把图解成 8 位灰度，在下方 20% 的行里数亮度超过阈值的像素 ——
 * 白字在任何背景上都是这一带最亮的东西，字幕所在的行区间因此一目了然。
 * 只取画面中间三分之一，避开亮天空和浅色地面。
 *
 * 存在的理由：这个比例先后被目视估成 2.6% 和 4.2%，实际是 3.0-3.4%，
 * 两次都偏了 30% 以上。"占画面高百分之几"恰好是肉眼最容易觉得
 * "差不多对"、而实际误差极大的一类量。
 */
export async function measureSubtitleHeightRatio(
  image: string,
  width: number,
  height: number,
): Promise<number | null> {
  const { stdout } = await execFileAsync(
    'ffmpeg',
    ['-v', 'error', '-i', image, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'],
    { maxBuffer: 256 * 1024 * 1024, encoding: 'buffer' },
  );
  const gray = stdout as unknown as Buffer;
  if (gray.length < width * height) return null;

  const from = Math.floor(width / 3);
  const to = Math.floor((width * 2) / 3);
  let top = -1;
  let bottom = -1;
  for (let y = Math.floor(height * 0.8); y < height; y++) {
    let bright = 0;
    for (let x = from; x < to; x++) {
      if (gray[y * width + x]! > 238) bright++;
    }
    if (bright > 3) {
      if (top < 0) top = y;
      bottom = y;
    }
  }
  return top < 0 ? null : (bottom - top + 1) / height;
}

export async function probeImageSize(image: string): Promise<{ width: number; height: number }> {
  const { stdout } = await run('ffprobe', [
    '-v', 'error',
    '-select_streams', 'v',
    '-show_entries', 'stream=width,height',
    '-of', 'csv=p=0',
    image,
  ]);
  const [width, height] = stdout.trim().split(',').map(Number);
  if (!width || !height) throw new Error(`无法读取图片尺寸: ${image}`);
  return { width, height };
}

/**
 * 取一块矩形区域的代表色，返回逐通道中位数。
 *
 * 用中位数而不是均值：取样框再小也难免蹭到高光、轮廓线或背景，
 * 均值会被这些极端值拉走，而中位数在一半以上像素属于目标表面时就是准的。
 *
 * 存在的理由：造型的颜色一直靠"看着像"来判。角的颜色被当成灰白改了两轮，
 * 放大原片才发现牛妈妈的角是**褐色**、只有牛爸爸的是灰白 —— 两个角色的角
 * 用了同一套颜色常量，而这个错误在缩略图上完全看不出来。
 */
export async function sampleRegionColor(
  image: string,
  rect: { x: number; y: number; w: number; h: number },
): Promise<{ hex: string; r: number; g: number; b: number }> {
  const { stdout } = await execFileAsync(
    'ffmpeg',
    [
      '-v', 'error', '-i', image,
      '-vf', `crop=${Math.round(rect.w)}:${Math.round(rect.h)}:${Math.round(rect.x)}:${Math.round(rect.y)}`,
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-',
    ],
    { maxBuffer: 64 * 1024 * 1024, encoding: 'buffer' },
  );
  const raw = stdout as unknown as Buffer;
  const count = Math.floor(raw.length / 3);
  if (!count) throw new Error(`取样区域为空: ${image} ${JSON.stringify(rect)}`);

  const channels: number[][] = [[], [], []];
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < 3; c++) channels[c]!.push(raw[i * 3 + c]!);
  }
  const [r, g, b] = channels.map((list) => {
    list.sort((a, z) => a - z);
    return list[Math.floor(list.length / 2)]!;
  }) as [number, number, number];
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return { hex, r, g, b };
}

export async function probeVideo(file: string): Promise<{
  width: number;
  height: number;
  durationMs: number;
  nbFrames: number;
  hasAudio: boolean;
  fps: number;
}> {
  const { stdout } = await run('ffprobe', [
    '-v', 'error',
    '-show_format', '-show_streams',
    '-of', 'json',
    file,
  ]);
  const data = JSON.parse(stdout) as {
    format: { duration: string };
    streams: Array<{
      codec_type: string;
      width?: number;
      height?: number;
      nb_frames?: string;
      avg_frame_rate?: string;
    }>;
  };
  const video = data.streams.find((s) => s.codec_type === 'video');
  const audio = data.streams.find((s) => s.codec_type === 'audio');
  if (!video) throw new Error(`${file} 里没有视频流`);
  const [num, den] = (video.avg_frame_rate ?? '0/1').split('/').map(Number);
  return {
    width: video.width ?? 0,
    height: video.height ?? 0,
    durationMs: Math.round(Number.parseFloat(data.format.duration) * 1000),
    nbFrames: Number.parseInt(video.nb_frames ?? '0', 10),
    hasAudio: Boolean(audio),
    fps: den ? (num ?? 0) / den : 0,
  };
}
