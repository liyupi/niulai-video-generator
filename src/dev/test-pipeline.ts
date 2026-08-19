/** 端到端跑通全链路并执行硬断言。这是自检循环的主入口。 */
import { mkdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { assertOutput, printResults } from '../assert.js';
import { composeVideo, writeSrt } from '../compose.js';
import { PATHS, QUALITY, deriveJank } from '../config.js';
import { captureFrames } from '../render/capture.js';
import { goldenScript } from '../script/golden.js';
import { buildTimeline } from '../timeline.js';

const jankLevel = Number(process.argv[2] ?? 100);
const qualityKey = (process.argv[3] as 'preview' | 'final') ?? 'preview';
const quality = QUALITY[qualityKey];
const jank = deriveJank(jankLevel);

const outDir = resolve(PATHS.out, `pipeline-${qualityKey}-j${jankLevel}`);
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const step = (label: string) => {
  const t = Date.now();
  return (extra = '') => console.log(`  ${label} ${Date.now() - t}ms ${extra}`);
};

console.log(`档位=${qualityKey} ${quality.width}x${quality.height} jank=${jankLevel} fps=${jank.fps}\n`);

let done = step('时间轴');
const timeline = await buildTimeline(goldenScript(), {
  quality,
  jank,
  audioDir: resolve(outDir, 'audio'),
});
done(`${timeline.shots.length} 镜头 / ${(timeline.totalMs / 1000).toFixed(2)}s / ${timeline.totalFrames} 帧`);

done = step('渲染');
const cap = await captureFrames(timeline, jank, { outDir });
done(`${cap.frameCount} 帧`);

done = step('合成');
const composed = await composeVideo(timeline, { frameDir: cap.frameDir, outDir });
const srt = await writeSrt(timeline, outDir);
done();

console.log('\n硬断言:');
const results = await assertOutput(timeline, composed.video, cap.frameDir, quality);
const allPass = printResults(results);

console.log(`\n成片 ${composed.video}`);
console.log(`字幕 ${srt}`);
process.exit(allPass ? 0 : 1);
