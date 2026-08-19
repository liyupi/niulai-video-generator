import type { ScriptDraft } from '../../types.js';

/**
 * 【绊倒体】全片头号出圈段落的完整复刻。
 *
 * 依据 research/quotes.md 第 1 组（#1 #3 #4 #6 均为 A 级）与 research/screenshots/scene_21_bandaoti.jpg，
 * 剧情顺序按 quotes.md「四、剧情要点」第 8 条：
 * 牛来逗蛇（小绳头）→ 被凭空冒出的石头绊倒 → 哭喊「妈~~~~妈~~~~」→ 牛妈妈问「你为何哭了」
 * → 牛来捧着那块贴电路板纹理的石头 → 「傻孩子，那是绊倒体，狗都不碰。」→ 再被蛇咬 → 余韵。
 *
 * 与旧版 golden 的区别：旧版是把散落各处的金句（撞树、盘中餐）拼在一起，
 * 撞树和盘中餐已各自独立成《盘中餐》一幕。这里只留一条因果链，让它成为一段有头有尾的戏 ——
 * 起因是逗蛇，经过是绊倒，爆点是「绊倒体」，余韵是牛来从此看什么都像要绊他的东西
 * （原片里牛来此后杯弓蛇影，见树枝就当成蛇，同一个心理机制）。
 *
 * 台词里只有「傻孩子，那是绊倒体，狗都不碰。」是原句照搬 —— 这是本片的身份证，
 * 换任何一个字都不再是那句梗。牛妈妈那句「草蛇一定是你先招惹它」按原意重写，
 * 避免一段里出现两句原封不动的原片长台词。
 *
 * 场景一律用蓝天草原：屏摄剧照里这一幕天空偏橙红，据此曾把前六镜设成黄昏，
 * 但高清原片同场景的天空是淡蓝，橙红是影院投影加手机曝光的产物（见 research/hd-reference.md）。
 */
export function bandaotiScript(): ScriptDraft {
  return {
    title: '绊倒体',
    sourceStory: '牛来在草原上追着一条草蛇玩，被一块凭空冒出来的石头绊倒，又被蛇咬了一口，趴在地上哭着找妈妈。',
    endSongLyric: '雨后轻风有香',
    shots: [
      {
        id: 's1',
        camera: 'wide',
        location: 'grassland',
        characters: [
          { id: 'niulai', x: -1.4, z: -3.6, facing: 0.35, action: 'walk' },
          { id: 'snake', x: 1.6, z: -4.2, facing: 1.1, action: 'idle' },
        ],
        props: [
          { type: 'tree', x: -7.5, z: -12 },
          { type: 'tree', x: 8.2, z: -14 },
          { type: 'grass_tuft', x: 2.6, z: -5 },
        ],
        // 「小绳头」是牛来给蛇起的名字，A 级（S5 S8）
        lines: [{ speaker: 'niulai', text: '小绳头，你别跑。' }],
      },
      {
        id: 's2',
        camera: 'three_quarter',
        location: 'grassland',
        characters: [
          { id: 'niulai', x: -1.3, z: -2.8, facing: 0.7, action: 'approach' },
          { id: 'snake', x: 1.5, z: -2.2, facing: -0.9, action: 'idle' },
        ],
        props: [{ type: 'grass_tuft', x: 3.4, z: -4.6 }],
        lines: [{ speaker: 'niulai', text: '你为何不理牛来？' }],
      },
      {
        id: 's3',
        camera: 'medium',
        location: 'grassland',
        characters: [
          { id: 'niulai', x: 0, z: -2.2, facing: 0, action: 'trip' },
          { id: 'snake', x: 1.6, z: -1.4, facing: 1.2, action: 'idle' },
        ],
        // 石头贴电路板纹理：原片画面本身就给了「绊倒体＝半导体」的视觉暗示
        props: [{ type: 'stone', x: 0.4, z: -0.9, circuit: true, scale: 0.9 }],
        // 无台词的纯动作镜头，时长必须显式给出
        lines: [],
        silentDurationMs: 1600,
      },
      {
        id: 's4',
        camera: 'low_angle',
        location: 'grassland',
        characters: [{ id: 'niulai', x: 0, z: -1.8, facing: 0.15, action: 'lie_cry' }],
        props: [{ type: 'stone', x: 1.5, z: -1.2, circuit: true, scale: 0.8 }],
        // 原片字幕真的用波浪号拉长，配音也确实拖得很长。
        // 标点不会让 TTS 拖长，必须靠 rateOverride 压语速 + stretch 拉伸音频。
        lines: [
          { speaker: 'niulai', text: '妈~~~~妈~~~~', spokenText: '妈妈', rateOverride: 0.6, stretch: 2.6 },
        ],
      },
      {
        id: 's5',
        // 对话戏用斜侧近景、两头牛侧身相对，复刻原片双牛对话的构图。
        // 早先全片对话都是两头牛并排朝镜头，像合影而不像在说话
        camera: 'three_quarter',
        location: 'grassland',
        characters: [
          { id: 'mama', x: -1.5, z: -4.6, facing: 0.85, action: 'approach' },
          { id: 'niulai', x: 1.1, z: -2.0, facing: -0.8, action: 'cry_stand' },
        ],
        props: [{ type: 'grass_tuft', x: -3.2, z: -4 }],
        lines: [{ speaker: 'mama', text: '牛来，你为何哭了？' }],
      },
      {
        id: 's6',
        // 中景而非特写：这一镜要同时看到牛来上半身和它捧着的那块石头，
        // 特写距离下石头会被放大成糊在画面下方的一条灰块，看着像字幕底条
        camera: 'medium',
        location: 'grassland',
        characters: [{ id: 'niulai', x: 0, z: -1.6, facing: 0.1, action: 'cry_stand' }],
        props: [{ type: 'stone', x: 0, z: 0, circuit: true, scale: 0.85, heldBy: 'niulai' }],
        // 后半句是牛来式的逻辑断裂：石头自己跑过来的，说得理所当然
        lines: [{ speaker: 'niulai', text: '我被一块石头绊了一下，它自己跑到我脚下的。' }],
      },
      {
        id: 's7',
        // 全片最出圈的一句用侧脸特写：只有侧面能同时读出耳朵、吻部和角的弯曲
        camera: 'profile',
        location: 'grassland',
        characters: [{ id: 'mama', x: 0, z: -1.7, facing: 0, action: 'stare' }],
        props: [],
        lines: [{ speaker: 'mama', text: '傻孩子，那是绊倒体，狗都不碰。' }],
      },
      {
        id: 's8',
        camera: 'medium',
        location: 'grassland',
        characters: [
          { id: 'niulai', x: -0.6, z: -2.0, facing: 0.4, action: 'cry_stand' },
          { id: 'snake', x: 1.8, z: -1.3, facing: -1.2, action: 'idle' },
        ],
        props: [{ type: 'grass_tuft', x: 2.8, z: -3.0 }],
        lines: [
          { speaker: 'niulai', text: '妈~妈~，牛来！？', spokenText: '妈妈，牛来', rateOverride: 0.7, stretch: 1.6 },
        ],
      },
      {
        id: 's9',
        camera: 'three_quarter',
        location: 'grassland',
        characters: [
          { id: 'mama', x: -1.4, z: -3.2, facing: 0.72, action: 'stare' },
          { id: 'niulai', x: 1.2, z: -2.2, facing: -0.65, action: 'cry_stand' },
        ],
        props: [],
        // 原片同处是「草蛇，一定是你先招惹它，它才会咬你的。」（B 级 S4）。
        // 一段戏里只留一句原封不动的原片长台词，这句按原意改写，语感照旧：
        // 孩子被咬了，母亲第一反应是替蛇讲道理
        lines: [{ speaker: 'mama', text: '草蛇也是有脾气的，你先招它，它自然要咬你。' }],
      },
      {
        id: 's10',
        // 答非所问：母亲正在讲道理，牛来突然报生理需求（原片 #36→#37 的结构）
        camera: 'closeup',
        location: 'grassland',
        characters: [{ id: 'niulai', x: 0, z: -1.5, facing: 0, action: 'stare' }],
        props: [],
        lines: [{ speaker: 'niulai', text: '我饿了。' }],
      },
      {
        id: 's11',
        camera: 'profile',
        location: 'grassland',
        characters: [{ id: 'mama', x: 0, z: -1.7, facing: 0.05, action: 'stare' }],
        props: [],
        lines: [{ speaker: 'mama', text: '不是刚吃过吗？' }],
      },
      {
        id: 's12',
        // 余韵：原片里牛来此后杯弓蛇影，看见树枝就以为是蛇。
        // 这里换成看见草也怀疑是绊倒体 —— 同一个心理机制，且把梗收回来
        camera: 'wide',
        location: 'grassland',
        characters: [{ id: 'niulai', x: -0.8, z: -3.4, facing: 0.25, action: 'walk' }],
        props: [
          { type: 'grass_tuft', x: 1.4, z: -2.6 },
          { type: 'stone', x: 3.2, z: -5.0, circuit: true, scale: 0.7 },
          { type: 'tree', x: -7.0, z: -13 },
        ],
        lines: [{ speaker: 'niulai', text: '明天这根草，是不是也是绊倒体？' }],
      },
    ],
  };
}
