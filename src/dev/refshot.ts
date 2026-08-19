/**
 * 剧照复刻：按 refshots.ts 里的配方逐张渲染，并与原片并排出图。
 *
 * 这是造型和画面的主验收口。以前判断"像不像"靠的是拿成片某个固定帧号去碰运气
 * 对上原片剧照，角色姿势和机位都不受控，结论只能停留在"看着不像"。
 * 现在每张原片剧照都有一份可复现的配方，改一次模型重跑一次，
 * 哪张变好哪张退步一目了然。
 *
 * 用法：npx tsx src/dev/refshot.ts [配方id...]
 */
import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { deriveJank, PATHS } from '../config.js';
import { startStaticServer } from '../render/server.js';
import { run } from '../util/proc.js';
import { REF_SHOTS } from './refshots.js';

const WIDTH = 640;
const HEIGHT = 384;
const FONT = "font='PingFang SC'";

const wanted = new Set(process.argv.slice(2));
const targets = wanted.size ? REF_SHOTS.filter((s) => wanted.has(s.id)) : REF_SHOTS;
if (!targets.length) {
  console.error(`没有匹配的配方。可用：${REF_SHOTS.map((s) => s.id).join(', ')}`);
  process.exit(1);
}

const outDir = resolve(PATHS.out, 'refshot');
// 只在重渲全套时清空。指定了配方就只覆盖那几张 ——
// 无条件清空会把上一轮其他配方的图一起删掉，而迭代时最常做的恰恰是
// 只重渲正在改的那一两张，然后想回头对比其余的有没有退步。
if (!wanted.size) await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const jank = deriveJank(100);
const server = await startStaticServer();
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});

try {
  const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.goto(`${server.origin}/web/scene/refshot.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.REFSHOT_READY === true', undefined, { timeout: 20_000 });
  await page.evaluate(
    ([w, h, jk]) =>
      (window as unknown as { REFSHOT: { init: (a: unknown, b: unknown, c: unknown) => unknown } }).REFSHOT.init(w, h, jk),
    [WIDTH, HEIGHT, jank] as unknown[],
  );
  if (errors.length) throw new Error(`复刻台初始化报错:\n${errors.join('\n')}`);

  let ok = 0;
  for (const shot of targets) {
    await page.evaluate(
      (s) => (window as unknown as { REFSHOT: { render: (x: unknown) => unknown } }).REFSHOT.render(s),
      shot as unknown,
    );
    const rendered = resolve(outDir, `${shot.id}-gen.png`);
    await page.locator('#stage').screenshot({ path: rendered });

    const sheet = resolve(outDir, `${shot.id}.png`);
    // 原片截图不随仓库分发（版权素材），所以缺图是别人克隆下来的**正常状态**，
    // 不是故障。直接让 ffmpeg 报"No such file"会让人以为是工具坏了。
    const refFile = resolve(PATHS.research, shot.ref);
    if (!existsSync(refFile)) {
      console.log(`- ${shot.id.padEnd(14, ' ')} 跳过对照：缺 research/${shot.ref}`);
      console.log(`   渲染图已出：${rendered}`);
      console.log('   原片截图是版权素材，不随仓库分发。取用方式见 README 的「参考素材」一节。');
      continue;
    }
    try {
      await run('ffmpeg', [
        '-y', '-loglevel', 'error',
        '-i', resolve(PATHS.research, shot.ref),
        '-i', rendered,
        '-filter_complex',
        `[0:v]scale=-2:${HEIGHT},pad=iw:ih+34:0:34:color=0x141815,` +
          `drawtext=${FONT}:text='原片':fontcolor=white:fontsize=20:x=12:y=6[a];` +
          `[1:v]scale=-2:${HEIGHT},pad=iw:ih+34:0:34:color=0x141815,` +
          `drawtext=${FONT}:text='复刻 · ${shot.label}':fontcolor=0xE8873F:fontsize=20:x=12:y=6[b];` +
          '[a][b]hstack=inputs=2',
        sheet,
      ]);
      ok++;
      console.log(`✓ ${shot.id.padEnd(14, ' ')} ${shot.label}`);
      console.log(`   核对：${shot.check}`);
      console.log(`   → ${sheet}`);
    } catch (err) {
      console.log(`✗ ${shot.id}: ${err instanceof Error ? err.message.slice(0, 160) : err}`);
    }
  }

  if (errors.length) throw new Error(`复刻渲染报错:\n${errors.join('\n')}`);
  console.log(`\n${ok}/${targets.length} 张，目录 ${outDir}`);
} finally {
  await browser.close();
  await server.close();
}
