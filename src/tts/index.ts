import type { CharacterId } from '../types.js';

export interface SynthRequest {
  text: string;
  character: CharacterId;
  outPath: string;
  /** 语速抖动系数，1 为标准 */
  rateScale: number;
  /** 音量增益，dB */
  gainDb: number;
}

export interface SynthResult {
  audioPath: string;
  durationMs: number;
  voice: string;
  rate: number;
}

export interface TtsProvider {
  readonly name: string;
  synth(req: SynthRequest): Promise<SynthResult>;
}

/**
 * 角色音色表。
 *
 * 原片是导演与母亲两人配全部角色，音色高度重用本身就是还原度的一部分，
 * 所以这里刻意只用少数几个系统音色，靠变调派生角色差异。
 * semitones 为正是升调（显得年幼），为负是降调（显得年长或凶）。
 */
export interface VoiceSpec {
  voice: string;
  baseRate: number;
  semitones: number;
}

/**
 * macOS 新一代音色存在中英文同名版本，`say -v Grandma` 会命中英文音色并对中文文本产出空音频，
 * 因此这里必须使用带语言标记的完整名。Tingting 是上一代音色，名称唯一。
 */
const ZH = (name: string) => `${name} (中文（中国大陆）)`;

/**
 * baseRate 已按实测标定：say -r 在中文下约为 r150→3.8字/秒、r170→4.4字/秒、r190→5.4字/秒。
 * 原片配音迟缓、平板、带停顿，因此整体压在 4 字/秒附近，而非 say 的默认语速。
 */
export const VOICE_TABLE: Record<CharacterId, VoiceSpec> = {
  // Tingting 断句机械、毫无情绪，最接近原片配音那种违和感，留给主角
  niulai: { voice: 'Tingting', baseRate: 176, semitones: 3.5 },
  mama: { voice: ZH('Grandma'), baseRate: 157, semitones: 0 },
  papa: { voice: ZH('Grandpa'), baseRate: 150, semitones: -1.5 },
  baola: { voice: ZH('Rocko'), baseRate: 170, semitones: 1 },
  snake: { voice: ZH('Shelley'), baseRate: 138, semitones: -3 },
  // 云玎在原片里和牛妈妈同为孙丽芳配音，这里也用同一个音色，只把音调抬高做成小鸟
  yunding: { voice: ZH('Grandma'), baseRate: 182, semitones: 6 },
  boss: { voice: ZH('Eddy'), baseRate: 164, semitones: -4 },
  friend: { voice: ZH('Sandy'), baseRate: 174, semitones: 2 },
  narrator: { voice: 'Tingting', baseRate: 157, semitones: 0 },
};

export async function createProvider(name: string): Promise<TtsProvider> {
  switch (name) {
    case 'say': {
      const { SayProvider } = await import('./say.js');
      return new SayProvider();
    }
    case 'tencent': {
      const { TencentProvider } = await import('./tencent.js');
      return new TencentProvider();
    }
    case 'windows': {
      const { WindowsProvider } = await import('./windows.js');
      return new WindowsProvider();
    }
    default:
      throw new Error(`未知的 TTS_PROVIDER: ${name}（可选 say / windows / tencent）`);
  }
}
