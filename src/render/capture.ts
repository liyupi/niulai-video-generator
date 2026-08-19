import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import type { JankParams } from '../config.js';
import type { Timeline } from '../types.js';
import { startStaticServer } from './server.js';

export interface CaptureResult {
  frameDir: string;
  frameCount: number;
  /** 关键帧（每镜头首帧）的文件路径，供视觉自检与对比图使用 */
  keyframes: Array<{ shotId: string; ms: number; file: string }>;
}

export interface CaptureOptions {
  outDir: string;
  onProgress?: (done: number, total: number) => void;
  /** 只渲染每个镜头的首帧，用于快速看画风，不出片 */
  keyframesOnly?: boolean;
}

/**
 * 逐帧截图。
 *
 * 刻意不使用 requestAnimationFrame 驱动动画，而是由 Node 侧按帧号驱动 renderAt(ms)：
 * 渲染耗时与真实时间脱钩，因此同一时间轴每次都得到逐字节可复现的帧序列 —— 这是自检循环能成立的前提。
 */
export async function captureFrames(
  timeline: Timeline,
  jank: JankParams,
  opts: CaptureOptions,
): Promise<CaptureResult> {
  const frameDir = resolve(opts.outDir, 'frames');
  await rm(frameDir, { recursive: true, force: true });
  await mkdir(frameDir, { recursive: true });

  const server = await startStaticServer();
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch({
      args: [
        // headless Chromium 默认走 SwiftShader 软渲染，这几个开关让 WebGL 在无 GPU 环境下可用
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--hide-scrollbars',
      ],
    });
    const page: Page = await browser.newPage({
      viewport: { width: timeline.width, height: timeline.height },
      deviceScaleFactor: 1,
    });

    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });

    await page.goto(`${server.origin}/web/scene/index.html`, { waitUntil: 'load' });
    await page.waitForFunction('window.NIULAI_READY === true', undefined, { timeout: 20_000 });

    await page.evaluate(
      ([tl, jk]) => {
        const frame = document.getElementById('frame')!;
        frame.style.width = `${(tl as Timeline).width}px`;
        frame.style.height = `${(tl as Timeline).height}px`;
        return (window as unknown as { NIULAI: { init: (a: unknown, b: unknown) => unknown } }).NIULAI.init(tl, jk);
      },
      [timeline, jank] as [Timeline, JankParams],
    );

    if (errors.length) throw new Error(`渲染页初始化报错:\n${errors.join('\n')}`);

    const stage = page.locator('#frame');
    const keyframes: CaptureResult['keyframes'] = [];
    const msPerFrame = 1000 / timeline.fps;

    const targets: Array<{ index: number; ms: number }> = [];
    if (opts.keyframesOnly) {
      for (const shot of timeline.shots) {
        // 取镜头中段而非首帧：首帧动作幅度为 0，看不出姿态
        const ms = shot.startMs + shot.durationMs * 0.5;
        targets.push({ index: targets.length, ms });
      }
    } else {
      for (let i = 0; i < timeline.totalFrames; i++) targets.push({ index: i, ms: i * msPerFrame });
    }

    for (const target of targets) {
      const info = (await page.evaluate(
        (ms) => (window as unknown as { NIULAI: { renderAt: (n: number) => { shotId: string } } }).NIULAI.renderAt(ms),
        target.ms,
      )) as { shotId: string };

      const file = resolve(frameDir, `${String(target.index).padStart(5, '0')}.png`);
      await stage.screenshot({ path: file, animations: 'disabled' });

      if (opts.keyframesOnly || target.ms === timeline.shots.find((s) => s.id === info.shotId)?.startMs) {
        keyframes.push({ shotId: info.shotId, ms: target.ms, file });
      }
      opts.onProgress?.(target.index + 1, targets.length);
    }

    if (errors.length) throw new Error(`渲染过程中报错:\n${errors.join('\n')}`);
    return { frameDir, frameCount: targets.length, keyframes };
  } finally {
    await browser?.close();
    await server.close();
  }
}
