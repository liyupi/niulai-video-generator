import type { CameraPreset, CharacterAction, CharacterId, Location, PropType, ShotDraft } from '../types.js';
import { translateToGrassland } from './lexicon.js';

/**
 * 结构规整。
 *
 * 设计取舍：模型很爱发明枚举值（`wave` 动作、`grassland_dawn` 场景），这类错误纯属结构性的，
 * 修掉它不影响台词创意，所以直接就地映射到最近的合法值，而不是浪费一次 API 调用退回重写。
 * 只有创意问题（照抄原片台词、世界观没转译、缺少标志性语感）才值得让模型重来。
 */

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
const CHARACTERS = new Set<CharacterId>([
  'niulai', 'mama', 'papa', 'baola', 'snake', 'yunding', 'boss', 'friend', 'narrator',
]);

const ACTION_ALIASES: Record<string, CharacterAction> = {
  wave: 'shake_head', nod: 'shake_head', shake: 'shake_head', turn: 'shake_head',
  run: 'walk', walking: 'walk', move: 'walk', chase: 'walk',
  cry: 'cry_stand', crying: 'cry_stand', sad: 'cry_stand', weep: 'cry_stand', sob: 'cry_stand',
  fall: 'trip', stumble: 'trip', trip_over: 'trip',
  sit: 'idle', stand: 'idle', wait: 'idle', think: 'idle', breathe: 'idle',
  look: 'stare', watch: 'stare', gaze: 'stare', face_camera: 'stare',
  eat: 'drink', graze: 'drink', bite: 'drink', lower_head: 'drink',
  flying: 'fly', float: 'fly', rise: 'fly',
  leap: 'jump', hop: 'jump',
  walk_to: 'approach', come: 'approach', enter: 'approach',
};

const LOCATION_ALIASES: Record<string, Location> = {
  grassland_dawn: 'grassland_dusk', dawn: 'grassland_dusk', dusk: 'grassland_dusk',
  sunset: 'grassland_dusk', evening: 'grassland_dusk',
  night: 'grassland_night', dark: 'grassland_night',
  river: 'riverside', water: 'riverside', lake: 'riverside', stream: 'riverside',
  tree: 'under_tree', forest: 'under_tree', woods: 'under_tree',
  desert: 'grassland', field: 'grassland', plain: 'grassland', meadow: 'grassland',
};

const CAMERA_ALIASES: Record<string, CameraPreset> = {
  close_up: 'closeup', close: 'closeup', face: 'closeup', extreme_closeup: 'closeup',
  long: 'wide', far: 'wide', long_shot: 'wide', establishing: 'wide', full: 'wide',
  low: 'low_angle', worm: 'low_angle', up: 'low_angle',
  top: 'top_down', bird: 'top_down', aerial: 'top_down', overhead: 'top_down',
  mid: 'medium', two_shot: 'medium', normal: 'medium',
  side: 'profile', side_view: 'profile', profile_shot: 'profile',
  three_quarters: 'three_quarter', angled: 'three_quarter', over_shoulder: 'three_quarter',
};

const PROP_ALIASES: Record<string, PropType> = {
  rock: 'stone', stones: 'stone',
  boulders: 'boulder', outcrop: 'boulder', big_rock: 'boulder',
  trees: 'tree', bush: 'grass_tuft', grass: 'grass_tuft', shrub: 'grass_tuft',
  bucket: 'milk_bucket', basket: 'milk_bucket', cup: 'milk_bucket',
  flowers: 'flower',
};

const CHARACTER_ALIASES: Record<string, CharacterId> = {
  niu_lai: 'niulai', calf: 'niulai', child: 'niulai', son: 'niulai',
  mother: 'mama', mom: 'mama', ma: 'mama', niumama: 'mama',
  father: 'papa', dad: 'papa', pa: 'papa', niupapa: 'papa',
  leopard: 'baola', bao: 'baola', baolai: 'baola',
  serpent: 'snake', xiaoshengtou: 'snake',
  manager: 'boss', leader: 'boss', teacher: 'boss', niuboss: 'boss',
  cow: 'friend', other: 'friend', niuer: 'friend',
  bird: 'yunding', lark: 'yunding', yunque: 'yunding', yunzhen: 'yunding',
};

function coerce<T>(value: unknown, valid: Set<T>, aliases: Record<string, T>, fallback: T): T {
  if (typeof value === 'string') {
    const raw = value.trim();
    if (valid.has(raw as T)) return raw as T;
    const key = raw.toLowerCase().replace(/[\s-]+/g, '_');
    if (valid.has(key as T)) return key as T;
    if (aliases[key]) return aliases[key]!;
  }
  return fallback;
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface SanitizeReport {
  fixes: string[];
  shots: ShotDraft[];
}

/** 同镜头角色靠太近会互相穿模，沿 x 轴向两侧推开 */
function separate(characters: ShotDraft['characters'], fixes: string[], tag: string): void {
  const sorted = [...characters].sort((a, b) => a.x - b.x);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const cur = sorted[i]!;
    if (cur.x - prev.x < 2.0) {
      cur.x = prev.x + 2.0;
      fixes.push(`${tag} 角色 ${cur.id} 与 ${prev.id} 过近，x 推到 ${cur.x.toFixed(1)} 避免穿模`);
    }
  }
}

export function sanitizeShots(raw: unknown[], maxShots: number): SanitizeReport {
  const fixes: string[] = [];
  const list = Array.isArray(raw) ? raw : [];

  if (list.length > maxShots) {
    fixes.push(`镜头数 ${list.length} 超出上限，截断到 ${maxShots}`);
  }

  const shots: ShotDraft[] = list.slice(0, maxShots).map((item, i) => {
    const s = (item ?? {}) as Record<string, unknown>;
    const tag = `镜头${i + 1}`;

    const camera = coerce<CameraPreset>(s.camera, CAMERAS, CAMERA_ALIASES, 'medium');
    if (typeof s.camera === 'string' && camera !== s.camera) fixes.push(`${tag} 机位 "${s.camera}" → ${camera}`);

    const location = coerce<Location>(s.location, LOCATIONS, LOCATION_ALIASES, 'grassland');
    if (typeof s.location === 'string' && location !== s.location) {
      fixes.push(`${tag} 场景 "${s.location}" → ${location}`);
    }

    const rawChars = Array.isArray(s.characters) ? s.characters : [];
    const characters = rawChars.map((c, k) => {
      const o = (c ?? {}) as Record<string, unknown>;
      const id = coerce<CharacterId>(o.id, CHARACTERS, CHARACTER_ALIASES, 'niulai');
      if (typeof o.id === 'string' && id !== o.id) fixes.push(`${tag} 角色 "${o.id}" → ${id}`);
      const action = coerce<CharacterAction>(o.action, ACTIONS, ACTION_ALIASES, 'idle');
      if (typeof o.action === 'string' && action !== o.action) fixes.push(`${tag} 动作 "${o.action}" → ${action}`);
      return {
        id,
        x: clamp(num(o.x, k * 2 - 1), -3.2, 3.2),
        z: clamp(num(o.z, -2.4), -6, -1),
        facing: num(o.facing, 0),
        action,
      };
    });
    if (characters.length === 0) {
      characters.push({ id: 'niulai', x: 0, z: -2.4, facing: 0, action: 'idle' });
      fixes.push(`${tag} 没有角色，补入牛来`);
    }
    separate(characters, fixes, tag);

    const rawProps = Array.isArray(s.props) ? s.props : [];
    const props = rawProps
      .map((p) => {
        const o = (p ?? {}) as Record<string, unknown>;
        const type = coerce<PropType>(o.type, PROPS, PROP_ALIASES, 'grass_tuft');
        if (typeof o.type === 'string' && type !== o.type) fixes.push(`${tag} 道具 "${o.type}" → ${type}`);
        return {
          type,
          x: clamp(num(o.x, 3), -12, 12),
          z: clamp(num(o.z, -8), -16, -1),
          circuit: o.circuit === true,
        };
      })
      .slice(0, 6);

    const rawLines = Array.isArray(s.lines) ? s.lines : [];
    const lines = rawLines
      .map((l) => {
        const o = (l ?? {}) as Record<string, unknown>;
        const speaker = coerce<CharacterId>(o.speaker, CHARACTERS, CHARACTER_ALIASES, characters[0]!.id);
        const original = typeof o.text === 'string' ? o.text.trim() : '';
        // 残留的现代词直接换成草原说法：这是无损的世界观转译，
        // 比为了一个「跌停」把整份剧本退回重写划算得多
        const text = translateToGrassland(original);
        if (text !== original) fixes.push(`${tag} 台词现代词转译: 「${original}」→「${text}」`);
        return { speaker, text };
      })
      .filter((l) => l.text.length > 0)
      .slice(0, 2);

    // 说话的角色必须在场，否则观众听到画外音却看不到人
    for (const line of lines) {
      if (!characters.some((c) => c.id === line.speaker)) {
        const before = line.speaker;
        line.speaker = characters[0]!.id;
        fixes.push(`${tag} 说话者 ${before} 不在场，改为 ${line.speaker}`);
      }
    }

    const shot: ShotDraft = { id: `s${i + 1}`, camera, location, characters, props, lines };
    if (lines.length === 0) {
      shot.silentDurationMs = clamp(num(s.silentDurationMs, 1800), 800, 3000);
      if (typeof s.silentDurationMs !== 'number') {
        fixes.push(`${tag} 无台词却没给时长，补 ${shot.silentDurationMs}ms`);
      }
    }
    return shot;
  });

  return { fixes, shots };
}
