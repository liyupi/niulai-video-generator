/**
 * 临时取色：命令行直接给图和归一化矩形，打印中位色。
 *
 * 用法：npx tsx src/dev/probe-color.ts <图片> <x> <y> <w> <h> [名字]
 *
 * swatches.ts 是**已经定下来**的取样点，改动要慎重；而摸索阶段常常需要在一张图上
 * 试十几个位置才能找到该量的那一块。这两件事混在一个文件里会让配方表越写越脏。
 */
import { probeImageSize, sampleRegionColor } from '../util/proc.js';

const [image, x, y, w, h, name] = process.argv.slice(2);
if (!image || !x || !y || !w || !h) {
  throw new Error('用法：npx tsx src/dev/probe-color.ts <图片> <x> <y> <w> <h> [名字]（xywh 为 0-1 归一化）');
}

const size = await probeImageSize(image);
const color = await sampleRegionColor(image, {
  x: Number(x) * size.width,
  y: Number(y) * size.height,
  w: Number(w) * size.width,
  h: Number(h) * size.height,
});
// 顺手打印 R-B：判断一块灰不灰，看红蓝通道之差比看色相方便得多
console.log(`${(name ?? '').padEnd(12, ' ')}${color.hex}  rgb(${color.r},${color.g},${color.b})  R-B=${color.r - color.b}`);
