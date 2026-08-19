/**
 * 把"颜色像不像"变成两列数字。
 *
 * 按 swatches.ts 的配方，在原片剧照和对应复刻图的同一部位各取一块，量出中位色并列印，
 * 同时把取样框画到两张图上输出，好确认框没有飘到别的地方去 ——
 * 一个飘到背景上的取样框会给出一个看着很合理的错数字，比没数字更坏。
 *
 * 用法：npx tsx src/dev/swatch.ts [剧照id...]
 * 前置：out/refshot/ 里得有对应的 -gen.png，也就是先跑一遍 src/dev/refshot.ts
 */
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { PATHS } from '../config.js';
import { probeImageSize, run, sampleRegionColor } from '../util/proc.js';
import { REF_SHOTS } from './refshots.js';
import { SWATCHES, type Swatch } from './swatches.js';

type Rect = { x: number; y: number; w: number; h: number };

function toPixels(norm: [number, number, number, number], size: { width: number; height: number }): Rect {
  return {
    x: norm[0] * size.width,
    y: norm[1] * size.height,
    w: Math.max(2, norm[2] * size.width),
    h: Math.max(2, norm[3] * size.height),
  };
}

/** 感知距离的粗算：加权欧氏距离，绿的权重最高，够用来排序谁差得多 */
function colorDistance(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }): number {
  return Math.round(
    Math.sqrt(2 * (a.r - b.r) ** 2 + 4 * (a.g - b.g) ** 2 + 3 * (a.b - b.b) ** 2) / 3,
  );
}

/** 把取样框画到图上，另存一份，好人工确认框的位置 */
async function writeOverlay(src: string, dest: string, boxes: { rect: Rect; label: string }[]): Promise<void> {
  const filters = boxes.flatMap(({ rect, label }, i) => {
    const x = Math.round(rect.x);
    const y = Math.round(rect.y);
    return [
      `drawbox=x=${x}:y=${y}:w=${Math.round(rect.w)}:h=${Math.round(rect.h)}:color=magenta@1:t=2`,
      `drawtext=text='${i + 1}':fontcolor=magenta:fontsize=15:font='PingFang SC':` +
        `x=${x}:y=${Math.max(0, y - 17)}:box=1:boxcolor=black@0.6:boxborderw=2`,
      `drawtext=text='${i + 1} ${label}':fontcolor=white:fontsize=14:font='PingFang SC':` +
        `x=6:y=${6 + i * 18}:box=1:boxcolor=black@0.55:boxborderw=3`,
    ];
  });
  await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-vf', filters.join(','), dest]);
}

const wanted = new Set(process.argv.slice(2));
const shots = [...new Set(SWATCHES.map((s) => s.shot))].filter((id) => !wanted.size || wanted.has(id));
if (!shots.length) throw new Error(`没有匹配的剧照 id。可用: ${[...new Set(SWATCHES.map((s) => s.shot))].join(', ')}`);

const outDir = resolve(PATHS.out, 'swatch');
await mkdir(outDir, { recursive: true });

let worst = 0;
for (const shot of shots) {
  const recipe = REF_SHOTS.find((r) => r.id === shot);
  if (!recipe) throw new Error(`swatches.ts 里的 "${shot}" 在 refshots.ts 里没有对应配方`);
  const refPath = resolve(PATHS.research, recipe.ref);
  const genPath = resolve(PATHS.out, 'refshot', `${shot}-gen.png`);
  if (!existsSync(genPath)) throw new Error(`缺少复刻图 ${genPath}，先跑 npx tsx src/dev/refshot.ts ${shot}`);
  // 原片截图是版权素材、不随仓库分发，所以缺图对克隆者是正常状态而不是故障
  if (!existsSync(refPath)) {
    throw new Error(
      `缺少原片图 ${refPath}。原片截图是版权素材，不随仓库分发 —— ` +
        '取用方式见 README 的「参考素材」一节。取色工具需要原片和复刻图成对才有意义。',
    );
  }

  const refSize = await probeImageSize(refPath);
  const genSize = await probeImageSize(genPath);
  const rows = SWATCHES.filter((s) => s.shot === shot);

  console.log(`\n【${recipe.label}】${recipe.ref}`);
  console.log('  部位            原片      复刻      差  色键');
  const refBoxes: { rect: Rect; label: string }[] = [];
  const genBoxes: { rect: Rect; label: string }[] = [];

  for (const row of rows as Swatch[]) {
    const refRect = toPixels(row.ref, refSize);
    const refColor = await sampleRegionColor(refPath, refRect);
    refBoxes.push({ rect: refRect, label: row.part });

    let genCell = '  --   ';
    let diffCell = ' -';
    if (row.gen) {
      const genRect = toPixels(row.gen, genSize);
      const genColor = await sampleRegionColor(genPath, genRect);
      genBoxes.push({ rect: genRect, label: row.part });
      const d = colorDistance(refColor, genColor);
      worst = Math.max(worst, d);
      genCell = genColor.hex;
      diffCell = `${d}`.padStart(2, ' ') + (d > 24 ? ' ←' : '');
    }
    console.log(
      `  ${row.part.padEnd(14, ' ')}${refColor.hex}  ${genCell}  ${diffCell}  ${row.palette ?? ''}`,
    );
  }

  await writeOverlay(refPath, resolve(outDir, `${shot}-ref.png`), refBoxes);
  if (genBoxes.length) await writeOverlay(genPath, resolve(outDir, `${shot}-gen.png`), genBoxes);
  console.log(`  → ${resolve(outDir, `${shot}-ref.png`)}`);
}

console.log(`\n最大色差 ${worst}（超过 24 的那几行已标 ←，也就是并排放能看出来的程度）`);
console.log('先看 out/swatch/ 里的叠加图确认取样框落在该落的表面上，再信上面的数字。');
