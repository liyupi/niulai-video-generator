/**
 * 量一张图在指定若干行上，主体轮廓的左右边界与宽度。
 *
 * 用法：npx tsx src/dev/probe-span.ts <图片> <y1,y2,...>   （y 为 0-1 归一化）
 *
 * 背景色取图片左上角一小块的中位色，逐行找第一个/最后一个与背景差得够远的像素。
 * 只适用于主体与背景色相分明的图（比如影院屏摄那张青底橙牛），别拿它量草原全景。
 *
 * 存在的理由：头宽是全套五官尺寸的基准（见 README），而它一直是在网格图上用眼估的。
 * 估出来的头宽和估出来的角尖间距会互相矛盾 —— 一次量出"角尖间距 1.28 头宽"配
 * "角长 0.4 头高"，两个数推出来的角倾角一个 20 度一个 45 度，只能是其中一个估错了。
 * 基准量错，所有按它折算的尺寸会一起错，而且错得很一致，看图完全发现不了。
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { probeImageSize } from '../util/proc.js';

const execFileAsync = promisify(execFile);

const [image, rowArg, mode = 'bg'] = process.argv.slice(2);
if (!image || !rowArg) {
  throw new Error('用法：npx tsx src/dev/probe-span.ts <图片> <y1,y2,...> [bg|warm|cow|g<绿通道阈值>]（y 为 0-1）');
}

const { width, height } = await probeImageSize(image);
const { stdout } = await execFileAsync(
  'ffmpeg',
  ['-v', 'error', '-i', image, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
  { maxBuffer: 512 * 1024 * 1024, encoding: 'buffer' },
);
const raw = stdout as unknown as Buffer;
const at = (x: number, y: number) => {
  const i = (y * width + x) * 3;
  return [raw[i]!, raw[i + 1]!, raw[i + 2]!] as const;
};

// 背景取左上角 24x24 的中位色
const bgSamples: number[][] = [[], [], []];
for (let y = 4; y < 28; y++) {
  for (let x = 4; x < 28; x++) {
    const p = at(x, y);
    for (let c = 0; c < 3; c++) bgSamples[c]!.push(p[c]!);
  }
}
const bg = bgSamples.map((l) => (l.sort((a, b) => a - b), l[l.length >> 1]!)) as [number, number, number];
console.log(`背景 rgb(${bg.join(',')})   图 ${width}x${height}`);

// bg 模式按"离背景色够远"判主体，warm 模式按"红明显多于蓝"判。
//
// 影院屏摄那批图四周有很重的暗角，暗角离背景色也很远，bg 模式会把暗角算成主体，
// 量出来的宽度一路顶到画面边缘。牛是暖色、投影背景是青色，warm 模式对这批图才管用。
//
// cow 模式按"红明显多于绿"判，这是唯一一个**在原片和渲染图上都成立**的判据，
// 所以对齐机位（同一行上量两张图的头宽）只能用它。warm 在渲染图上会失效：
// 橄榄绿的草地红减蓝也有 45～63，整行会被判成主体。而红减绿把草地（-18）、
// 天空（-37）、灰岩（+9）全排掉，牛身（+77）和吻部（+41）都留下。
// 副作用是角（沙褐，红减绿约 +25）会掉出去，所以量角尖间距别用这个模式。
const far =
  mode === 'warm'
    ? (p: readonly [number, number, number]) => p[0] - p[2] > 40 && p[0] > 80
    : mode === 'cow'
      ? (p: readonly [number, number, number]) => p[0] - p[1] > 30 && p[0] > 70
      // g<N> 模式：绿通道高于 N 才算主体。量吻部那块浅色区用它 ——
      // 牛身是橙的（绿通道被压得很低），吻部是浅粉，两者在绿通道上差得最开，
      // 比按亮度或饱和度分都干净。阈值必须逐图给：原片屏摄整体压暗（吻部绿 152、
      // 身体绿 93，取 120），渲染图亮（吻部 211、身体 148，取 185）。
      // 两张图各用各的阈值不影响比较 —— 比的是同一张图内部的比例，不是绝对值。
      // 仍然要先把图裁到吻部那一带：天空和草地的绿通道也不低。
      : mode.startsWith('g')
      ? (() => {
          const t = Number(mode.slice(1));
          return (p: readonly [number, number, number]) => p[1] > t;
        })()
      : (p: readonly [number, number, number]) =>
          Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]) > 90;

// 另打一列 宽/图高：原片是 4:3、渲染图是 5:3，除以图宽的话同一颗头会得出两个数。
// 竖向 fov 相同，所以"宽 / 图高"才是跨这两种画幅可比的量。
console.log('  y(归一)  y(px)   左     右    宽(px)  宽/图宽  宽/图高');
for (const s of rowArg.split(',')) {
  const yNorm = Number(s);
  const y = Math.min(height - 1, Math.max(0, Math.round(yNorm * height)));
  let left = -1;
  let right = -1;
  for (let x = 0; x < width; x++) {
    if (far(at(x, y))) {
      if (left < 0) left = x;
      right = x;
    }
  }
  const w = left < 0 ? 0 : right - left + 1;
  console.log(
    `  ${yNorm.toFixed(3).padStart(6)}  ${String(y).padStart(5)}  ` +
      `${String(left).padStart(5)}  ${String(right).padStart(5)}  ${String(w).padStart(6)}  ` +
      `${(w / width).toFixed(3)}    ${(w / height).toFixed(3)}`,
  );
}
