/**
 * 多故事回归。
 *
 * 目的不是看片，而是防止我对着单个例子调参：只用 golden case 迭代，很容易写出
 * 只在那一个故事上成立的参数。这里用题材差异很大的故事各跑一遍完整链路，
 * 任何一个断言挂掉就算回归失败。
 */
import { rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { assertOutput, type CheckResult } from '../assert.js';
import { buildScore } from '../audio/score.js';
import { composeVideo, writeSrt } from '../compose.js';
import { PATHS, QUALITY, deriveJank } from '../config.js';
import { captureFrames } from '../render/capture.js';
import { generateScript } from '../script/index.js';
import { buildTimeline } from '../timeline.js';
import { loadEnv } from '../util/env.js';

loadEnv();

const STORIES = [
  '我存了三年的钱买了只股票，第二天就跌停了',
  '我上班迟到了三分钟，被老板在会议上点名批评',
  '我减肥两个月，昨天吃了一顿火锅全都反弹了',
  '我熬夜到凌晨四点打游戏，第二天体检发现心律不齐',
  '我第一次相亲，对方看了我一眼就说去洗手间，然后再也没回来',
  '我攒钱想买房，看了三十套发现首付又涨了',
];

const mode = process.argv[2] === 'deepseek' ? 'deepseek' : 'offline';
const limit = Number(process.argv[3] ?? STORIES.length);
const jank = deriveJank(100);
const quality = QUALITY.preview;

interface Row {
  story: string;
  provider: string;
  shots: number;
  seconds: number;
  lines: number;
  failed: CheckResult[];
  error?: string;
}

const rows: Row[] = [];

for (const [i, story] of STORIES.slice(0, limit).entries()) {
  const outDir = resolve(PATHS.out, `regression-${mode}-${i + 1}`);
  await rm(outDir, { recursive: true, force: true });
  process.stdout.write(`\n[${i + 1}/${Math.min(limit, STORIES.length)}] ${story}\n`);

  try {
    const outcome = await generateScript({ story, forceOffline: mode === 'offline' });
    const timeline = await buildTimeline(outcome.draft, {
      quality,
      jank,
      audioDir: resolve(outDir, 'audio'),
    });
    const tracks = await buildScore(timeline, jank, outDir);
    const cap = await captureFrames(timeline, jank, { outDir });
    const composed = await composeVideo(timeline, {
      frameDir: cap.frameDir,
      outDir,
      extraTracks: tracks.map((t) => ({ path: t.path, delayMs: t.delayMs, gainDb: t.gainDb })),
      grain: jank.grain,
    });
    await writeSrt(timeline, outDir);

    const results = await assertOutput(timeline, composed.video, cap.frameDir, quality, {
      voicePath: composed.voicePath,
      voiceGainDb: composed.voiceGainDb,
      tracks,
    });
    const failed = results.filter((r) => !r.ok);
    rows.push({
      story,
      provider: outcome.provider,
      shots: timeline.shots.length,
      seconds: timeline.totalMs / 1000,
      lines: timeline.lines.length,
      failed,
    });
    console.log(
      `      ${failed.length === 0 ? '全部通过' : `${failed.length} 项失败`}  ` +
        `${timeline.shots.length} 镜头 / ${(timeline.totalMs / 1000).toFixed(1)}s / 《${outcome.draft.title}》`,
    );
    for (const f of failed) console.log(`      ✗ ${f.name} — ${f.detail}`);

    // 帧序列很占空间，成片留下就够了
    await rm(cap.frameDir, { recursive: true, force: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    rows.push({ story, provider: '-', shots: 0, seconds: 0, lines: 0, failed: [], error: message });
    console.log(`      崩溃: ${message}`);
  }
}

const ok = rows.filter((r) => !r.error && r.failed.length === 0).length;
console.log(`\n${'─'.repeat(70)}\n回归结果（${mode}）：${ok}/${rows.length} 个故事完全通过`);
for (const r of rows) {
  const status = r.error ? '崩溃' : r.failed.length === 0 ? '通过' : `${r.failed.length}项失败`;
  console.log(`  ${status.padEnd(8)} ${r.seconds.toFixed(1).padStart(5)}s ${r.shots}镜 ${r.lines}句  ${r.story}`);
}

await writeFile(
  resolve(PATHS.out, `regression-${mode}.json`),
  JSON.stringify(rows, null, 2),
  'utf8',
);
process.exit(ok === rows.length ? 0 : 1);
