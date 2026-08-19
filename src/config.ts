import { resolve } from 'node:path';

export interface Quality {
  width: number;
  height: number;
  /** 预览档降低分辨率以换取迭代速度，帧率仍由 jank 决定，避免两档节奏不一致 */
  label: 'preview' | 'final';
}

export const QUALITY: Record<'preview' | 'final', Quality> = {
  preview: { width: 854, height: 480, label: 'preview' },
  final: { width: 1920, height: 1080, label: 'final' },
};

/**
 * 「故意做烂」的具体参数。全部由单一滑块 jank(0-100) 派生，
 * 这样自检循环可以整体拉滑块渲染多版对比真实剧照，而不必逐项试错。
 * 需要单独试某一项时用 deriveJank 的第二个参数覆盖。
 */
export interface JankParams {
  jank: number;
  /** 帧率。拉满时 8fps，动作像 PPT 翻页 */
  fps: number;
  /** 动作是否用阶梯插值（无补间，硬切） */
  stepAnimation: boolean;
  /** 动作阶梯的量化档数，越小越卡 */
  animationSteps: number;
  /**
   * 是否用平面着色让棱面可见。
   * 默认关闭：真实剧照里牛来的头是平滑圆润的，它的粗糙来自形状拼装感而非低面数棱角，
   * 开这个会做出另一种丑（棱角风），反而偏离原片。
   */
  flatShading: boolean;
  /** 环境光强度。拉满时极高，画面死平没有立体感 */
  ambientIntensity: number;
  /** 是否投射阴影 */
  shadows: boolean;
  /** 几何体细分段数。保持中等即可，原片是平滑球面而不是低模棱面 */
  geometrySegments: number;
  /** 头身比失真强度：头越大越怪，这是原片比例违和感的主要来源 */
  proportionError: number;
  /** 雾的浓度倍率。原片远景几乎被白雾吞掉，是廉价 3D「开雾遮丑」的典型手法 */
  fogStrength: number;
  /** 字幕出现错别字的概率 */
  typoRate: number;
  /** 配音音量随机抖动幅度（dB） */
  volumeJitterDb: number;
  /** 语速随机抖动比例，导致断句忽快忽慢 */
  rateJitter: number;
  /** 机位随机偏移强度，拉满时角色会怼在画框边缘 */
  framingErrorStrength: number;
  /** 镜头切换时不留缓冲的概率（台词还没说完就切） */
  hardCutRate: number;
  /** BGM 与画面情绪错位的强度 */
  bgmMismatch: number;
  /**
   * 画面噪点强度，加在合成阶段的屏幕空间。
   *
   * 原片牛身上那层密密麻麻带蓝紫红杂点的细颗粒，一度被当成毛皮贴图的质感反复去做，
   * 始终做不像。破案的线索是它在特写、中景、远景里**密度完全一样** ——
   * 贴图里的高频细节一定会随距离被 mipmap 抹平，密度跟距离无关就说明它不在贴图上，
   * 而是压制成视频时的编码噪点。所以它属于合成阶段，不属于材质。
   */
  grain: number;
}

export function deriveJank(jank: number, overrides: Partial<JankParams> = {}): JankParams {
  const j = Math.max(0, Math.min(100, jank)) / 100;
  const lerp = (a: number, b: number) => a + (b - a) * j;

  const base: JankParams = {
    jank,
    fps: Math.round(lerp(24, 8)),
    stepAnimation: j > 0.5,
    animationSteps: Math.round(lerp(60, 6)),
    flatShading: false,
    // 环境光占比高才有原片那种死平的光感，但要与方向光（0.42）相加控制在 1.0 附近：
    // 超过 1 会让高饱和色的最高通道被 clamp 截断，角色整体去饱和发白。
    ambientIntensity: lerp(0.34, 0.7),
    shadows: j < 0.6,
    geometrySegments: Math.round(lerp(28, 14)),
    proportionError: j,
    fogStrength: lerp(0.35, 1),
    typoRate: lerp(0, 0.22),
    volumeJitterDb: lerp(0, 6),
    rateJitter: lerp(0, 0.35),
    framingErrorStrength: lerp(0, 1),
    hardCutRate: lerp(0, 0.3),
    bgmMismatch: j,
    grain: lerp(0.15, 1),
  };
  return { ...base, ...overrides };
}

export const SPEC = {
  /** 成片时长目标区间，超出会被硬断言拦下 */
  minTotalMs: 30_000,
  maxTotalMs: 60_000,
  minShots: 8,
  maxShots: 12,
  /** 每句台词前后的静默留白，计入时间轴，保证确定性 */
  leadSilenceMs: 120,
  tailSilenceMs: 260,
  /** 镜头切换额外留白 */
  shotPaddingMs: 180,
  /** 字幕安全区：文本宽度不得超过画面宽度的这个比例 */
  subtitleSafeRatio: 0.86,
} as const;

export const PATHS = {
  root: resolve(import.meta.dirname, '..'),
  out: resolve(import.meta.dirname, '../out'),
  research: resolve(import.meta.dirname, '../research'),
} as const;
