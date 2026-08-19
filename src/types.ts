/**
 * 全流程数据契约。
 *
 * 时间基准只有一个：TTS 产出的音频。字幕与镜头时长都是从音频实测时长反推的从动件，
 * 因此对齐误差恒为 0 —— 任何绕过 buildTimeline 直接给 startMs/endMs 赋值的写法都会破坏这个性质。
 */

export type CharacterId =
  | 'niulai' // 牛来，主角牛犊
  | 'mama' // 牛妈妈
  | 'papa' // 牛爸爸
  | 'baola' // 豹拉
  | 'snake' // 蛇
  | 'yunding' // 云玎，被牛群收留的受伤小鸟
  | 'boss' // 牛主管（转译现代故事里的权威角色）
  | 'friend' // 泛用同龄牛
  | 'narrator';

export type CharacterAction =
  | 'idle'
  | 'walk'
  | 'trip' // 被绊倒
  | 'cry_stand' // 站着掉泪，能同时露出脸、泪痕和手持道具
  | 'lie_cry' // 趴地上哭
  | 'approach' // 走近另一个角色
  | 'fly' // 突然飞起来
  | 'drink'
  | 'shake_head'
  | 'jump'
  | 'stare'; // 面对镜头一动不动

export type Location = 'grassland' | 'grassland_dusk' | 'grassland_night' | 'riverside' | 'under_tree';

/** 机位预设。awkward 是故意构图失败的那种。 */
export type CameraPreset =
  | 'wide'
  | 'medium'
  | 'closeup'
  | 'three_quarter'
  | 'profile'
  | 'low_angle'
  | 'awkward'
  | 'top_down';

// boulder 和 stone 是两种尺度的东西，不能合成一个：stone 是牛能捧在手里的
// （绊倒体那块电路板石头就是它），boulder 是两米多宽、矮于相机的中景露头
export type PropType = 'stone' | 'boulder' | 'tree' | 'grass_tuft' | 'milk_bucket' | 'flower';

export interface Prop {
  type: PropType;
  x: number;
  z: number;
  /** 缩放，1 为标准尺寸 */
  scale?: number;
  /**
   * 石头贴电路板纹理。原片里绊倒牛来的那块石头贴图就是一张电路板，
   * 「绊倒体 = 半导体」的梗在画面上本来就有暗示，复刻那一幕时必须开。
   */
  circuit?: boolean;
  /** 被某个角色捧在手里而不是放在地上 */
  heldBy?: CharacterId;
  /**
   * 尺寸不守恒：给定 [起始倍率, 结束倍率] 后道具会在镜头内平滑改变大小。
   * 用来还原牛妈妈背上那个筐一路越走越小变成杯子的著名穿模。
   */
  scaleDrift?: [number, number];
}

export interface CharacterPlacement {
  id: CharacterId;
  x: number;
  z: number;
  /** 朝向，弧度。0 面向 +Z（镜头方向） */
  facing: number;
  action: CharacterAction;
}

export interface LineDraft {
  speaker: CharacterId;
  /** 烧进画面的字幕文本，可能含故意的错别字 */
  text: string;
  /**
   * 送进 TTS 的文本。缺省时等于 text。
   * 之所以要分离：原片字幕有错别字而配音念的是对字，这个错位是还原度的关键一环。
   */
  spokenText?: string;
  /** 该句的语速倍率，覆盖随机抖动。小于 1 更慢。 */
  rateOverride?: number;
  /**
   * 合成后再把音频整体拖长的倍率（2 表示时长翻倍，音高不变）。
   * 拖长的哭喊（「妈~~~~妈~~~~」）靠它实现：只有两个字时语速再慢也拖不长，必须拉伸音频。
   */
  stretch?: number;
}

export interface ShotDraft {
  id: string;
  camera: CameraPreset;
  location: Location;
  characters: CharacterPlacement[];
  props: Prop[];
  lines: LineDraft[];
  /** 无台词镜头（如纯绊倒动作）必须显式给时长，否则时间轴无从推导 */
  silentDurationMs?: number;
}

export interface ScriptDraft {
  title: string;
  /** 用户原始输入，留档便于回归对比 */
  sourceStory: string;
  shots: ShotDraft[];
  /** 片尾曲歌词，会被合成成荒腔走板的哼唱 */
  endSongLyric?: string;
}

// ── 以下为时间轴产物，只能由 buildTimeline 生成 ──

export interface TimedLine extends LineDraft {
  shotId: string;
  /**
   * 实际烧进画面与写入 srt 的文本。
   * 与 text 的区别：原片字幕普遍不带句末句号，所以显示时去掉，
   * 但送 TTS 的原文要保留句号，否则合成时断句和停顿会不对。
   */
  displayText: string;
  audioPath: string;
  /** ffprobe 实测的音频时长，单位毫秒 */
  durationMs: number;
  startMs: number;
  endMs: number;
  /** 实际用于该句的 say 语速与音色，留档便于复现 */
  voice: string;
  rate: number;
}

export interface TimedShot extends ShotDraft {
  startMs: number;
  endMs: number;
  durationMs: number;
  timedLines: TimedLine[];
}

export interface Timeline {
  title: string;
  sourceStory: string;
  fps: number;
  width: number;
  height: number;
  totalMs: number;
  totalFrames: number;
  shots: TimedShot[];
  /** 扁平化的全部台词，按时间排序，供字幕烧制与断言使用 */
  lines: TimedLine[];
  endSongLyric?: string;
}
