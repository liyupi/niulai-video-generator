/**
 * 分层截图探针。
 *
 * 用来定位"画面上出现了不该有的东西"这类问题：同一帧分别截 WebGL 画布层与整个
 * #frame（画布 + 字幕 DOM），两张一比就知道多出来的东西是 3D 物体还是 DOM 元素。
 * 排查完可以留着，下次遇到同类问题不用再临时写一遍。
 */
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright';
import { deriveJank, PATHS, QUALITY } from '../config.js';
import { startStaticServer } from '../render/server.js';
import { goldenScript } from '../script/golden.js';
import { buildTimeline } from '../timeline.js';

const outDir = resolve(PATHS.out, 'probe-layer');
await mkdir(outDir, { recursive: true });

const jank = deriveJank(100);
const quality = QUALITY.preview;
const audioDir = resolve(outDir, 'audio');
await mkdir(audioDir, { recursive: true });
const timeline = await buildTimeline(goldenScript(), { jank, quality, audioDir });

const shotId = process.argv[2] ?? 's5';
const shot = timeline.shots.find((s) => s.id === shotId);
if (!shot) throw new Error(`没有这个镜头：${shotId}`);
const ms = shot.startMs + shot.durationMs * 0.5;

const server = await startStaticServer();
const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars'],
});
try {
  const page = await browser.newPage({ viewport: { width: timeline.width, height: timeline.height } });
  await page.goto(`${server.origin}/web/scene/index.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.NIULAI_READY === true');
  await page.evaluate(
    ([tl, jk]) => {
      const frame = document.getElementById('frame')!;
      frame.style.width = `${(tl as { width: number }).width}px`;
      frame.style.height = `${(tl as { height: number }).height}px`;
      return (window as unknown as { NIULAI: { init: (a: unknown, b: unknown) => unknown } }).NIULAI.init(tl, jk);
    },
    [timeline, jank] as unknown[],
  );
  await page.evaluate(
    (t) => (window as unknown as { NIULAI: { renderAt: (n: number) => unknown } }).NIULAI.renderAt(t),
    ms,
  );

  // 元素截图截的是该元素在页面上的矩形区域，会连带上层 DOM 一起拍进来，
  // 所以分层必须靠显隐控制而不是换 locator
  await page.locator('#frame').screenshot({ path: resolve(outDir, `${shotId}-both.png`) });
  await page.evaluate(() => (document.getElementById('subtitle')!.style.display = 'none'));
  await page.locator('#frame').screenshot({ path: resolve(outDir, `${shotId}-canvas.png`) });
  await page.evaluate(() => {
    document.getElementById('subtitle')!.style.display = '';
    document.getElementById('stage')!.style.visibility = 'hidden';
  });
  await page.locator('#frame').screenshot({ path: resolve(outDir, `${shotId}-dom.png`) });
  await page.evaluate(() => (document.getElementById('stage')!.style.visibility = ''));

  // 列出字幕元素的实际计算样式，确认没有别处塞进来的背景
  const style = await page.evaluate(() => {
    const el = document.getElementById('subtitle')!;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      background: cs.backgroundColor,
      boxShadow: cs.boxShadow,
      textShadow: cs.textShadow,
      fontFamily: cs.fontFamily,
      fontSize: cs.fontSize,
      rect: { x: r.x, y: r.y, w: r.width, h: r.height },
      text: el.textContent,
    };
  });
  console.log(`镜头 ${shotId} @${Math.round(ms)}ms`);
  console.log(style);
  console.log(`→ ${outDir}`);
} finally {
  await browser.close();
  await server.close();
}
