import { mkdir, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import process from 'node:process';
import { assertOutput, printResults } from './assert.js';
import { buildScore } from './audio/score.js';
import { composeVideo, writeSrt } from './compose.js';
import { PATHS, QUALITY, deriveJank } from './config.js';
import { captureFrames } from './render/capture.js';
import { generateScript } from './script/index.js';
import { SCENES, SCENE_LIST, formatSceneList } from './script/scenes/index.js';
import { buildTimeline } from './timeline.js';
import { loadEnv } from './util/env.js';
import type { Timeline } from './types.js';

loadEnv();

interface Args {
  story: string;
  jank: number;
  quality: 'preview' | 'final';
  offline: boolean;
  /** 内置片段 id；为空表示走 LLM/规则引擎生成 */
  scene: string | null;
  outDir: string;
  noScore: boolean;
  keepFrames: boolean;
}

/** --golden 是内置片段只有一段时的历史写法，保留下来直接映射到绊倒体 */
const GOLDEN_SCENE = 'bandaoti';

function usage(): string {
  return (
    `用法：npm run gen -- "你的小故事" [--jank=100] [--quality=final] [--offline]\n` +
    `      npm run gen -- --scene=<id> [--jank=100] [--quality=final]\n\n` +
    `  --scene    生成一段内置的原片复刻片段，不走大模型也不需要联网。\n` +
    `             用 --scene=list 只打印清单。可选：\n${formatSceneList('             ')}\n` +
    `  --golden   等同 --scene=${GOLDEN_SCENE}\n` +
    `  --offline  跳过大模型，用内置规则引擎生成（无需网络）\n` +
    `  --quality  preview(854x480，默认) 或 final(1920x1080)\n` +
    `  --jank     0-100 的粗糙度，默认 100\n` +
    `  --out      输出目录名（相对 out/），默认按片段 id 或时间戳命名`
  );
}

const BOOL_FLAGS = new Set(['golden', 'offline', 'no-score', 'keep-frames']);

function parseArgs(argv: string[]): Args {
  const flags = new Map<string, string>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      if (v !== undefined) {
        flags.set(k!, v);
      } else {
        // 布尔开关不能吞掉下一个参数，否则 `--golden --jank=100` 会把 jank 当成 golden 的值
        const next = argv[i + 1];
        if (next && !next.startsWith('--') && BOOL_FLAGS.has(k!) === false) {
          flags.set(k!, next);
          i++;
        } else {
          flags.set(k!, 'true');
        }
      }
    } else rest.push(a);
  }
  const requested = flags.get('scene') ?? (flags.get('golden') === 'true' ? GOLDEN_SCENE : undefined);
  const story = rest.join(' ').trim();
  const quality = flags.get('quality') === 'final' ? 'final' : 'preview';

  // --scene=list 只查清单，不出片
  if (requested === 'list' || requested === 'true') {
    console.log(`可用的内置片段：\n${formatSceneList()}`);
    process.exit(0);
  }
  if (requested && !SCENES[requested]) {
    console.error(`没有名为「${requested}」的内置片段。可用的是：\n${formatSceneList()}`);
    process.exit(1);
  }

  // out 是 name 的别名：写 --out=xxx 更符合直觉，之前它被静默忽略，
  // 结果 1080p 那次覆盖掉了 preview 的产物。
  // 内置片段默认落到 scene-<id>/，唯独 bandaoti 仍叫 golden/：它是回归基准，
  // 历史产物和文档里都按这个目录名引用
  const defaultName = requested
    ? requested === GOLDEN_SCENE
      ? 'golden'
      : `scene-${requested}`
    : `story-${Date.now()}`;
  const name = flags.get('name') ?? flags.get('out') ?? defaultName;

  if (!story && !requested) {
    console.error(usage());
    process.exit(1);
  }

  return {
    story,
    jank: Number(flags.get('jank') ?? 100),
    quality,
    offline: flags.get('offline') === 'true',
    scene: requested ?? null,
    noScore: flags.get('no-score') === 'true',
    keepFrames: flags.get('keep-frames') === 'true',
    outDir: resolve(PATHS.out, name),
  };
}

const args = parseArgs(process.argv.slice(2));
const jank = deriveJank(args.jank);
const quality = QUALITY[args.quality];
const ttsProvider = process.env.TTS_PROVIDER?.trim() || 'say';

await rm(args.outDir, { recursive: true, force: true });
await mkdir(args.outDir, { recursive: true });

const stage = (n: number, total: number, label: string) => {
  const t = Date.now();
  console.log(`[${n}/${total}] ${label}`);
  return (extra = '') => console.log(`      完成 ${((Date.now() - t) / 1000).toFixed(1)}s ${extra}`);
};

const sceneEntry = args.scene ? SCENE_LIST.find((s) => s.id === args.scene)! : null;

const TOTAL = 6;
console.log(
  `牛来动画生成器  ${quality.width}x${quality.height} / 粗糙度 ${args.jank} / ${jank.fps}fps\n` +
    `${sceneEntry ? `模式：原片片段复刻《${sceneEntry.title}》` : `故事：${args.story}`}\n`,
);

// 1. 剧本
let done = stage(1, TOTAL, sceneEntry ? '载入原片复刻分镜' : '理解故事，转译成牛的世界');
const outcome = sceneEntry
  ? { draft: sceneEntry.build(), provider: 'scene' as const, attempts: [], softIssues: [] }
  : await generateScript({ story: args.story, forceOffline: args.offline, onProgress: (m) => console.log(`      · ${m}`) });
done(`《${outcome.draft.title}》${outcome.draft.shots.length} 镜头 / 来源 ${outcome.provider}`);
for (const s of outcome.softIssues) console.log(`      △ ${s.message}`);

await writeFile(resolve(args.outDir, 'script.json'), JSON.stringify(outcome.draft, null, 2), 'utf8');

// 2. 配音与时间轴（音频时长决定一切下游时间）
done = stage(2, TOTAL, '逐句合成配音，用实测时长排时间轴');
const timeline: Timeline = await buildTimeline(outcome.draft, {
  quality,
  jank,
  audioDir: resolve(args.outDir, 'audio'),
  ttsProvider,
});
done(`${(timeline.totalMs / 1000).toFixed(2)}s / ${timeline.lines.length} 句 / ${timeline.totalFrames} 帧`);
for (const l of timeline.lines) {
  console.log(`      ${String(l.startMs).padStart(6)}ms ${l.speaker.padEnd(7)} ${l.displayText}`);
}
await writeFile(resolve(args.outDir, 'timeline.json'), JSON.stringify(timeline, null, 2), 'utf8');

// 3. 配乐
let tracks: Awaited<ReturnType<typeof buildScore>> = [];
if (args.noScore) {
  console.log(`[3/${TOTAL}] 配乐（已跳过）`);
} else {
  done = stage(3, TOTAL, '生成错位配乐、廉价音效与跑调片尾曲');
  tracks = await buildScore(timeline, jank, args.outDir, { ttsProvider });
  done(`${tracks.length} 条音轨`);
  for (const t of tracks) console.log(`      ${t.kind.padEnd(7)} @${String(t.delayMs).padStart(6)}ms  ${t.label}`);
}

// 4. 渲染
done = stage(4, TOTAL, '逐帧渲染画面');
let lastPct = -1;
const cap = await captureFrames(timeline, jank, {
  outDir: args.outDir,
  onProgress: (n, total) => {
    const pct = Math.floor((n / total) * 10) * 10;
    if (pct !== lastPct) {
      lastPct = pct;
      process.stdout.write(`      ${pct}% (${n}/${total})\r`);
    }
  },
});
done(`${cap.frameCount} 帧`);

// 5. 合成
done = stage(5, TOTAL, '合成成片与字幕');
const composed = await composeVideo(timeline, {
  frameDir: cap.frameDir,
  outDir: args.outDir,
  extraTracks: tracks.map((t) => ({ path: t.path, delayMs: t.delayMs, gainDb: t.gainDb })),
  grain: jank.grain,
});
const srt = await writeSrt(timeline, args.outDir);
done();

// 6. 断言
console.log(`[6/${TOTAL}] 硬断言`);
const results = await assertOutput(timeline, composed.video, cap.frameDir, quality, {
  voicePath: composed.voicePath,
  voiceGainDb: composed.voiceGainDb,
  tracks,
});
const pass = printResults(results);

// 7. 清掉逐帧 png。必须在断言之后 —— 断言要抽帧检查构图和字幕墨迹高度。
//
// 不清的话每次 final 质量的生成会留下 500MB 左右的中间帧（1080p、8fps、
// 四百多张 png），跑四次就是 2GB，而它们在成片合出来之后没有任何用处。
// 想留着排查渲染问题就加 --keep-frames。
if (!args.keepFrames) {
  await rm(cap.frameDir, { recursive: true, force: true });
}

console.log(`\n成片   ${composed.video}`);
console.log(`字幕   ${srt}`);
console.log(`分镜   ${resolve(args.outDir, 'script.json')}`);
if (!pass) console.log('\n有断言未通过，成片仍已生成，但请先看上面的失败项。');
process.exit(pass ? 0 : 1);
