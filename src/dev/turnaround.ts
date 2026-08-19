/**
 * 生成每个预置角色的三视图（正面 / 侧面 / 背面 / 斜侧），并打印实测比例。
 *
 * 这是造型层的验收工具：成片里角色一直在动、被机位裁切，一个做错方向的耳朵
 * 可能连续几十帧都看不出来；固定机位一转圈就藏不住了。
 *
 * 用法：npx tsx src/dev/turnaround.ts [角色id...]
 */
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { deriveJank, PATHS } from '../config.js';
import { startStaticServer } from '../render/server.js';
import type { CharacterId } from '../types.js';
import { run } from '../util/proc.js';

const ALL: CharacterId[] = ['niulai', 'mama', 'papa', 'boss', 'friend', 'baola', 'snake', 'yunding'];
const LABELS: Record<string, string> = {
  niulai: '牛来（主角·无角）',
  mama: '牛妈妈',
  papa: '牛爸爸',
  boss: '牛主管',
  friend: '牛同伴',
  baola: '豹拉',
  snake: '草蛇（小绳头）',
  yunding: '云玎',
};
const VIEWS = [
  { angle: 0, name: '正面' },
  { angle: 40, name: '斜侧' },
  { angle: 90, name: '侧面' },
  { angle: 180, name: '背面' },
];
const SIZE = 420;

const requested = process.argv.slice(2).filter((a): a is CharacterId => (ALL as string[]).includes(a));
const targets = requested.length ? requested : ALL;

const outDir = resolve(PATHS.out, 'turnaround');
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const jank = deriveJank(100);
const server = await startStaticServer();
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});

try {
  const page = await browser.newPage({ viewport: { width: SIZE, height: SIZE }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto(`${server.origin}/web/scene/turnaround.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.TURNAROUND_READY === true', undefined, { timeout: 20_000 });
  await page.evaluate(
    ([size, jk]) =>
      (window as unknown as { TURNAROUND: { init: (a: unknown, b: unknown) => unknown } }).TURNAROUND.init(size, jk),
    [SIZE, jank] as unknown[],
  );
  if (errors.length) throw new Error(`三视图台初始化报错:\n${errors.join('\n')}`);

  for (const id of targets) {
    const box = (await page.evaluate(
      (charId) =>
        (window as unknown as { TURNAROUND: { show: (s: string) => unknown } }).TURNAROUND.show(charId),
      id,
    )) as { height: number; width: number; depth: number; minY: number };

    const tiles: string[] = [];
    for (const v of VIEWS) {
      await page.evaluate(
        (angle) => (window as unknown as { TURNAROUND: { view: (n: number) => unknown } }).TURNAROUND.view(angle),
        v.angle,
      );
      const tile = resolve(outDir, `${id}-${String(v.angle).padStart(3, '0')}.png`);
      await page.locator('#stage').screenshot({ path: tile });
      tiles.push(tile);
    }

    // 四视图横向拼一张，并在每格左上角标注视角
    const sheet = resolve(outDir, `${id}.png`);
    const labels = VIEWS.map(
      (v, i) =>
        `drawtext=text='${v.name}':fontcolor=white:fontsize=18:font='PingFang SC':x=${i * SIZE + 10}:y=8:` +
        `box=1:boxcolor=black@0.55:boxborderw=5`,
    ).join(',');
    await run('ffmpeg', [
      '-y', '-loglevel', 'error',
      ...tiles.flatMap((t) => ['-i', t]),
      '-filter_complex',
      `hstack=inputs=${tiles.length}[row];[row]${labels},` +
        `drawtext=text='${LABELS[id] ?? id}':fontcolor=white:fontsize=22:font='PingFang SC':` +
        `x=(w-text_w)/2:y=h-32:box=1:boxcolor=black@0.6:boxborderw=7`,
      sheet,
    ]);

    // 悬空或陷地在成片里几乎发现不了，这里直接量出来
    const footNote = Math.abs(box.minY) > 0.03 ? `  ⚠ 脚底离地 ${box.minY.toFixed(3)}` : '';
    console.log(
      `${(LABELS[id] ?? id).padEnd(14, ' ')} 高 ${box.height.toFixed(2)} 宽 ${box.width.toFixed(2)} ` +
        `深 ${box.depth.toFixed(2)}${footNote}`,
    );
    console.log(`  → ${sheet}`);
  }

  if (errors.length) throw new Error(`三视图渲染报错:\n${errors.join('\n')}`);
  console.log(`\n共 ${targets.length} 个角色，目录 ${outDir}`);
} finally {
  await browser.close();
  await server.close();
}
