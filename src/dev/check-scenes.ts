/**
 * 内置片段的静态体检。
 *
 * 出片一次要一分钟，而字数超范围、镜头数越界、照抄原片台词这些问题在渲染前就能查出来。
 * 这里跑的是给 LLM 用的那套 validateScript —— 手写分镜绕过了生成链路，
 * 不主动跑一遍就等于没人管它是否还符合同一套硬约束。
 *
 * 顺带打印按字数推算的成片时长：标定值取自绊倒体实测（127 字 → 音频 32.4 秒）。
 */
import { SPEC } from '../config.js';
import { SCENE_LIST } from '../script/scenes/index.js';
import { validateScript } from '../script/validate.js';
import type { CharacterId } from '../types.js';

/** 每字的语音时长，实测标定 */
const MS_PER_CHAR = 255;

let allOk = true;

for (const scene of SCENE_LIST) {
  const draft = scene.build();
  const lines = draft.shots.flatMap((s) => s.lines);
  const chars = lines.reduce((n, l) => n + l.text.length, 0);
  const silentMs = draft.shots.reduce((n, s) => n + (s.lines.length === 0 ? s.silentDurationMs ?? 0 : 0), 0);
  // 拉伸句的时长由 stretch 决定，与字数无关，单独估
  const stretched = lines.filter((l) => l.stretch);
  const plainChars = chars - stretched.reduce((n, l) => n + l.text.length, 0);
  const estMs =
    plainChars * MS_PER_CHAR +
    stretched.reduce((n, l) => n + (l.spokenText ?? l.text).length * MS_PER_CHAR * (l.stretch ?? 1), 0) +
    lines.length * (SPEC.leadSilenceMs + SPEC.tailSilenceMs) +
    draft.shots.length * SPEC.shotPaddingMs +
    silentMs;

  const cast = [...new Set(lines.map((l) => l.speaker))];
  const onscreen = [...new Set(draft.shots.flatMap((s) => s.characters.map((c) => c.id)))] as CharacterId[];
  const cameras = [...new Set(draft.shots.map((s) => s.camera))];
  const issues = validateScript(draft);
  const hard = issues.filter((i) => i.severity === 'hard');
  if (hard.length > 0) allOk = false;

  console.log(`\n《${draft.title}》 ${scene.id}`);
  console.log(`  镜头 ${draft.shots.length} / 台词 ${lines.length} 句 ${chars} 字 / 预估 ${(estMs / 1000).toFixed(1)}s`);
  console.log(`  出场 ${onscreen.join(' ')}   有台词 ${cast.join(' ')}`);
  console.log(`  机位 ${cameras.join(' ')}`);
  for (const i of issues) console.log(`  ${i.severity === 'hard' ? '✗' : '△'} ${i.message}`);
  if (hard.length === 0) console.log('  ✓ 无硬性问题');
}

const covered = new Set(SCENE_LIST.flatMap((s) => s.build().shots.flatMap((sh) => sh.characters.map((c) => c.id))));
const required: CharacterId[] = ['niulai', 'mama', 'papa', 'baola', 'snake', 'yunding'];
const missing = required.filter((c) => !covered.has(c));
console.log(`\n角色覆盖：${missing.length === 0 ? `六个预置角色全部出场（${required.join(' ')}）` : `缺 ${missing.join(' ')}`}`);
if (missing.length > 0) allOk = false;

process.exit(allOk ? 0 : 1);
