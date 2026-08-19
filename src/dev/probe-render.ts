/** 渲染 golden case 的关键帧，用于与真实剧照并排比对画风。不出片，只出图。 */
import { resolve } from 'node:path';
import { PATHS, QUALITY, deriveJank } from '../config.js';
import { captureFrames } from '../render/capture.js';
import { goldenScript } from '../script/golden.js';
import { buildTimeline } from '../timeline.js';

const jankLevel = Number(process.argv[2] ?? 100);
const jank = deriveJank(jankLevel);
const outDir = resolve(PATHS.out, `probe-render-j${jankLevel}`);

console.log(`jank=${jankLevel} fps=${jank.fps} 环境光=${jank.ambientIntensity.toFixed(2)} 雾=${jank.fogStrength.toFixed(2)}`);

const t0 = Date.now();
const timeline = await buildTimeline(goldenScript(), {
  quality: QUALITY.preview,
  jank,
  audioDir: resolve(outDir, 'audio'),
});
console.log(
  `时间轴: ${timeline.shots.length} 镜头 / ${(timeline.totalMs / 1000).toFixed(2)}s / ` +
    `${timeline.totalFrames} 帧 @ ${timeline.fps}fps（${Date.now() - t0}ms）`,
);
for (const l of timeline.lines) {
  console.log(`  [${l.startMs}-${l.endMs}] ${l.speaker}: ${l.text}`);
}

const t1 = Date.now();
const cap = await captureFrames(timeline, jank, { outDir, keyframesOnly: true });
console.log(`\n关键帧 ${cap.frameCount} 张，耗时 ${Date.now() - t1}ms`);
for (const k of cap.keyframes) console.log(`  ${k.shotId} @${Math.round(k.ms)}ms -> ${k.file}`);
