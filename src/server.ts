import { createReadStream } from 'node:fs';
import { mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import process from 'node:process';
import { assertOutput } from './assert.js';
import { buildScore } from './audio/score.js';
import { composeVideo, writeSrt } from './compose.js';
import { PATHS, QUALITY, deriveJank } from './config.js';
import { captureFrames } from './render/capture.js';
import { generateScript } from './script/index.js';
import { goldenScript } from './script/golden.js';
import { buildTimeline } from './timeline.js';
import { loadEnv } from './util/env.js';

loadEnv();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mp4': 'video/mp4',
  '.srt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.wav': 'audio/wav',
};

const PORT = Number(process.env.PORT ?? 5178);

/**
 * 生成过程用 SSE 逐阶段推送。
 *
 * 之所以不是"提交后等一个结果"：这个界面同时是录屏素材，观众要看到
 * 故事被转译、台词一句句冒出来、帧数往上走的过程 —— 过程本身就是内容。
 */
function sse(res: import('node:http').ServerResponse) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache',
    connection: 'keep-alive',
  });
  return (event: string, data: unknown) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
}

async function handleGenerate(url: URL, res: import('node:http').ServerResponse): Promise<void> {
  const send = sse(res);
  const story = url.searchParams.get('story')?.trim() ?? '';
  const golden = url.searchParams.get('golden') === '1';
  const offline = url.searchParams.get('offline') === '1';
  const ttsProvider = process.env.TTS_PROVIDER?.trim() || 'say';
  const jankLevel = Number(url.searchParams.get('jank') ?? 100);
  const qualityKey = url.searchParams.get('quality') === 'final' ? 'final' : 'preview';

  if (!story && !golden) {
    send('error', { message: '请先输入一段小故事' });
    res.end();
    return;
  }

  const jank = deriveJank(jankLevel);
  const quality = QUALITY[qualityKey];
  const name = `web-${Date.now()}`;
  const outDir = resolve(PATHS.out, name);

  try {
    await rm(outDir, { recursive: true, force: true });
    await mkdir(outDir, { recursive: true });

    send('stage', { key: 'script', label: golden ? '载入原片复刻分镜' : '理解故事，转译成牛的世界' });
    const outcome = golden
      ? { draft: goldenScript(), provider: 'golden' as const, softIssues: [] }
      : await generateScript({ story, forceOffline: offline, onProgress: (m) => send('log', { message: m }) });
    send('script', {
      title: outcome.draft.title,
      provider: outcome.provider,
      shots: outcome.draft.shots.map((s) => ({
        id: s.id,
        camera: s.camera,
        location: s.location,
        characters: s.characters.map((c) => `${c.id}·${c.action}`),
        lines: s.lines.map((l) => ({ speaker: l.speaker, text: l.text })),
      })),
    });

    send('stage', { key: 'voice', label: '逐句合成配音，用实测时长排时间轴' });
    const timeline = await buildTimeline(outcome.draft, {
      quality,
      jank,
      audioDir: resolve(outDir, 'audio'),
      ttsProvider,
    });
    send('timeline', {
      totalMs: timeline.totalMs,
      fps: timeline.fps,
      frames: timeline.totalFrames,
      lines: timeline.lines.map((l) => ({
        startMs: l.startMs,
        endMs: l.endMs,
        speaker: l.speaker,
        text: l.displayText,
      })),
    });

    send('stage', { key: 'score', label: '生成错位配乐、廉价音效与跑调片尾曲' });
    const tracks = await buildScore(timeline, jank, outDir, { ttsProvider });
    send('score', { tracks: tracks.map((t) => ({ kind: t.kind, delayMs: t.delayMs, label: t.label })) });

    send('stage', { key: 'render', label: '逐帧渲染画面' });
    const cap = await captureFrames(timeline, jank, {
      outDir,
      onProgress: (n, total) => {
        if (n % 8 === 0 || n === total) send('progress', { done: n, total });
      },
    });

    send('stage', { key: 'compose', label: '合成成片与字幕' });
    const composed = await composeVideo(timeline, {
      frameDir: cap.frameDir,
      outDir,
      extraTracks: tracks.map((t) => ({ path: t.path, delayMs: t.delayMs, gainDb: t.gainDb })),
      grain: jank.grain,
    });
    await writeSrt(timeline, outDir);

    send('stage', { key: 'assert', label: '硬断言自检' });
    const results = await assertOutput(timeline, composed.video, cap.frameDir, quality, {
      voicePath: composed.voicePath,
      voiceGainDb: composed.voiceGainDb,
      tracks,
    });
    send('assert', { results });

    // 清掉逐帧 png，同 cli.ts。网页这条路径尤其要清 —— 每次点一下生成就多出
    // 500MB 左右的中间帧，而网页用户看不到这个目录，不会想到去删。
    // 之前四次网页生成攒下了 2.4GB，而四条成片一共只有 167MB。
    await rm(cap.frameDir, { recursive: true, force: true });

    send('done', {
      video: `/out/${name}/output.mp4`,
      srt: `/out/${name}/subtitle.srt`,
      title: outcome.draft.title,
      allPass: results.every((r) => r.ok),
    });
  } catch (err) {
    send('error', { message: err instanceof Error ? err.message : String(err) });
  } finally {
    res.end();
  }
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);

  if (url.pathname === '/api/generate') {
    void handleGenerate(url, res);
    return;
  }

  const rel = url.pathname === '/' ? '/web/app/index.html' : url.pathname;
  const file = join(PATHS.root, normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (!file.startsWith(PATHS.root)) {
    res.writeHead(403).end('forbidden');
    return;
  }
  stat(file)
    .then((s) => {
      if (!s.isFile()) throw new Error('not a file');
      res.writeHead(200, {
        'content-type': MIME[extname(file)] ?? 'application/octet-stream',
        'accept-ranges': 'bytes',
      });
      createReadStream(file).pipe(res);
    })
    .catch(() => res.writeHead(404).end(`not found: ${rel}`));
});

await mkdir(PATHS.out, { recursive: true });
await writeFile(resolve(PATHS.out, '.gitkeep'), '', 'utf8').catch(() => {});
server.listen(PORT, () => {
  console.log(`牛来动画生成器  http://127.0.0.1:${PORT}`);
});
