import type { CharacterAction, CameraPreset, Location, PropType, ScriptDraft } from '../types.js';
import { GRASSLAND_LEXICON, hasModernWords } from './lexicon.js';
import { REAL_LINES } from './prompt.js';

/** 去掉标点与空白，用于判断两句台词是否实质相同 */
function normalize(text: string): string {
  return text.replace(/[\s，。！？、；：""''~～—…,.!?;:"'-]/g, '');
}

const REAL_LINE_SET = new Set(Object.values(REAL_LINES).flat().map(normalize));

/** 判定照抄的最短长度（去标点后的字数） */
const COPY_MIN_LENGTH = 8;

const CHARACTER_IDS = new Set([
  'niulai', 'mama', 'papa', 'baola', 'snake', 'yunding', 'boss', 'friend', 'narrator',
]);
const ACTIONS = new Set<CharacterAction>([
  'idle', 'walk', 'trip', 'cry_stand', 'lie_cry', 'approach', 'fly', 'drink', 'shake_head', 'jump', 'stare',
]);
const CAMERAS = new Set<CameraPreset>([
  'wide', 'medium', 'closeup', 'three_quarter', 'profile', 'low_angle', 'awkward', 'top_down',
]);
const LOCATIONS = new Set<Location>([
  'grassland', 'grassland_dusk', 'grassland_night', 'riverside', 'under_tree',
]);
const PROPS = new Set<PropType>(['stone', 'boulder', 'tree', 'grass_tuft', 'milk_bucket', 'flower']);

export interface ValidationIssue {
  /** hard 会导致重新生成，soft 只记录 */
  severity: 'hard' | 'soft';
  message: string;
}


/**
 * 结构校验 + 风格校验。
 *
 * 风格校验是这里的重点：LLM 很容易写出"通顺的儿童动画台词"，那是最大的失败模式 ——
 * 结构完全合法，但一点也不像牛来。所以必须对谐音梗、答非所问、书面语反问这些
 * 标志性特征做命中检查，不达标就退回重新生成。
 */
export function validateScript(draft: ScriptDraft): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const hard = (message: string) => issues.push({ severity: 'hard', message });
  const soft = (message: string) => issues.push({ severity: 'soft', message });

  // ── 结构 ──
  if (!draft.title?.trim()) hard('缺少片名');
  if (!Array.isArray(draft.shots) || draft.shots.length === 0) {
    hard('没有任何镜头');
    return issues;
  }
  if (draft.shots.length < 8 || draft.shots.length > 12) {
    hard(`镜头数 ${draft.shots.length}，要求 8-12`);
  }

  let totalChars = 0;
  let silentShots = 0;
  for (const [i, shot] of draft.shots.entries()) {
    const tag = `镜头${i + 1}`;
    if (!CAMERAS.has(shot.camera)) hard(`${tag} 机位非法: ${shot.camera}`);
    if (!LOCATIONS.has(shot.location)) hard(`${tag} 场景非法: ${shot.location}`);
    if (!shot.characters?.length) hard(`${tag} 没有角色`);

    for (const c of shot.characters ?? []) {
      if (!CHARACTER_IDS.has(c.id)) hard(`${tag} 角色 id 非法: ${c.id}`);
      if (!ACTIONS.has(c.action)) hard(`${tag} 动作非法: ${c.action}`);
      if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) hard(`${tag} 坐标非法`);
    }
    // 同镜头角色靠太近会互相穿模
    const xs = (shot.characters ?? []).map((c) => c.x).sort((a, b) => a - b);
    for (let k = 1; k < xs.length; k++) {
      if (Math.abs(xs[k]! - xs[k - 1]!) < 1.4) soft(`${tag} 两个角色的 x 距离过近，可能穿模`);
    }

    for (const p of shot.props ?? []) {
      if (!PROPS.has(p.type)) hard(`${tag} 道具非法: ${p.type}`);
    }

    if (!shot.lines?.length) {
      silentShots++;
      if (!shot.silentDurationMs || shot.silentDurationMs <= 0) {
        hard(`${tag} 无台词但没给 silentDurationMs，时间轴无法推导`);
      }
    }
    for (const line of shot.lines ?? []) {
      if (!CHARACTER_IDS.has(line.speaker)) hard(`${tag} 说话者非法: ${line.speaker}`);
      if (!line.text?.trim()) hard(`${tag} 有空台词`);
      totalChars += line.text?.length ?? 0;
    }
  }

  if (silentShots > 2) soft(`有 ${silentShots} 个无台词镜头，偏多`);

  // 字数与成片时长的换算按实测标定：语音约 4.1 字/秒，加上镜头留白与静默镜头约 7 秒固定开销，
  // 30-60 秒大致对应 105-190 字。留了一点余量给语速抖动（jank 拉满时 ±35%）。
  if (totalChars < 100) hard(`台词总字数 ${totalChars} 偏少，成片会短于 30 秒`);
  if (totalChars > 190) hard(`台词总字数 ${totalChars} 偏多，成片会超过 60 秒`);

  // ── 风格 ──
  const allText = draft.shots.flatMap((s) => (s.lines ?? []).map((l) => l.text)).join('\n');

  const leaked = hasModernWords(allText);
  if (leaked.length > 0) hard(`世界观转译失败，台词里出现现代词汇: ${leaked.join('、')}`);

  // few-shot 最典型的失败模式：模型把范例当成了要输出的内容，于是原封不动照抄原片台词，
  // 结果任何故事都产出同一堆金句。允许一句致敬，多了就必须重写。
  const allLines = draft.shots.flatMap((s) => s.lines ?? []);
  const copied = allLines.filter((l) => {
    const n = normalize(l.text);
    // 短句豁免：「我饿了」「不是刚吃过吗」这类是通用汉语表达，撞上原片纯属必然，
    // 判它们照抄会把连合法的兜底模板都毙掉。只有足够长的句子才构成实质抄袭。
    if (n.length < COPY_MIN_LENGTH) return false;
    if (REAL_LINE_SET.has(n)) return true;
    // 也算上"把范例塞进更长句子里"的情况
    return [...REAL_LINE_SET].some((real) => real.length >= COPY_MIN_LENGTH && n.includes(real));
  });
  if (copied.length > 1) {
    hard(
      `照抄了 ${copied.length} 句原片台词（${copied.map((l) => l.text).join('；')}）。` +
        '范例只是用来学语感的，必须针对本次故事自己创作新台词，最多保留一句致敬',
    );
  }

  // 世界观转译到位的正向证据：故事里的现代概念必须在台词里以草原说法出现，
  // 否则模型只是写了一段和用户故事无关的通用牛来对白。
  const story = draft.sourceStory ?? '';
  const matched = GRASSLAND_LEXICON.find((e) => e.words.some((w) => story.includes(w)));
  if (matched) {
    const echoed =
      allText.includes(matched.homophone) ||
      allText.includes(matched.replacement) ||
      matched.replacement.split('').some((ch) => /[\u4e00-\u9fff]/.test(ch) && allText.includes(matched.replacement.slice(-2)));
    if (!echoed) {
      hard(
        `故事的核心概念没有被转译进台词：应该出现「${matched.homophone}」或「${matched.replacement}」这类草原说法，` +
          '否则这段剧本和用户的故事无关',
      );
    }
  }

  const literaryQuestion = /为何|是吗？|不该|难道|何时|多远/.test(allText);
  if (!literaryQuestion) hard('没有任何书面语反问句（如"你为何哭了"），缺少最标志性的语感');

  const philosophy = /今天|明天|昨天|将来|长大|一样|以后/.test(allText);
  if (!philosophy) soft('缺少时间哲学式的绕口令台词');

  const survival = /吃|饿|盘中餐|狼|抓走|跑不快|活/.test(allText);
  if (!survival) soft('缺少牛爸爸式的生存威胁台词');

  const shortEnough = draft.shots
    .flatMap((s) => s.lines ?? [])
    .filter((l) => l.text.length > 34);
  if (shortEnough.length > 1) soft(`有 ${shortEnough.length} 句台词超过 34 字，原片除说教外句子都短`);

  const withPeriod = draft.shots
    .flatMap((s) => s.lines ?? [])
    .filter((l) => /。$/.test(l.text));
  if (withPeriod.length > draft.shots.length) {
    soft('大量台词带句末句号，显示层会去掉，但说明模型没照做格式要求');
  }

  return issues;
}

export function hardIssues(issues: ValidationIssue[]): ValidationIssue[] {
  return issues.filter((i) => i.severity === 'hard');
}
