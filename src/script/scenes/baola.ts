import type { ScriptDraft } from '../../types.js';

/**
 * 【青草和清水】牛来、豹拉、云玎（外加小绳头）的一场戏。
 *
 * 依据 research/quotes.md 第 2 组（#8-#12）、第 5 组（#26 #27）、第 7 组，
 * 以及 research/hd-reference.md「剧情设定补充」里那条 quotes.md 没收录的细节：
 * **豹拉的尾巴被牛来错看成草蛇，是两人初遇时的笑点**。这一幕就从那个误会起头。
 *
 * 结构：认错尾巴（起因）→ 豹拉饿倒、牛来喂它青草和清水（经过）
 * → 「只有青草和清水，我还是豹吗？」（一只肉食动物的身份危机，全片最好笑的处境喜剧）
 * → 云玎从旁抛出「不一样／也一样」的哲学（爆点）→ 蛇再次出现，牛来把哲学套回自己身上（余韵）。
 *
 * 三个物种坐在一起，正好把这一幕的主题从「谁吃什么」抬到「谁是谁」——
 * 原片就是这么干的：日常琐事说着说着突然升格成本体论，且没人觉得违和。
 *
 * 台词里只有云玎那句「是不一样，但其实也一样。」是原句照搬（A 级 S4）。
 * 豹拉的「只有青草和清水，我还是豹吗？」与牛来的「将就点吧，要不然饿成狗。」
 * 是 B 级（仅 S4 一处逐场记录），措辞可能与原片有出入，但结构和笑点是确定的，照录。
 *
 * 云玎在原片里是被牛群收留的受伤小鸟，所以它一直待在地面或树下的低处，不飞。
 */
export function baolaScript(): ScriptDraft {
  return {
    title: '青草和清水',
    sourceStory: '牛来把树下豹拉的尾巴看成了草蛇，吓了一跳。豹拉饿倒在树下，牛来给它青草和清水，云玎停在旁边看着这一切。',
    endSongLyric: '一样的月亮照两样的草',
    shots: [
      {
        id: 's1',
        camera: 'wide',
        location: 'under_tree',
        characters: [
          { id: 'niulai', x: -1.6, z: -3.4, facing: 0.45, action: 'walk' },
          { id: 'baola', x: 1.8, z: -4.6, facing: -0.5, action: 'idle' },
        ],
        props: [
          { type: 'tree', x: 3.4, z: -6.5 },
          { type: 'tree', x: -7.5, z: -12 },
          { type: 'grass_tuft', x: 0.6, z: -2.4 },
        ],
        // 牛来把豹尾当成了小绳头，语气是熟人打招呼，完全没意识到那是一只豹
        lines: [{ speaker: 'niulai', text: '小绳头，你怎么长这么粗了？' }],
      },
      {
        id: 's2',
        camera: 'medium',
        location: 'under_tree',
        characters: [
          { id: 'niulai', x: -1.2, z: -2.4, facing: 0.3, action: 'jump' },
          { id: 'baola', x: 1.6, z: -3.2, facing: -0.6, action: 'idle' },
        ],
        props: [{ type: 'tree', x: 3.8, z: -6.0 }],
        // 认出来是豹的那一惊，不给台词：原片这种时刻也是沉默几秒再接话
        lines: [],
        silentDurationMs: 1800,
      },
      {
        id: 's3',
        camera: 'three_quarter',
        location: 'under_tree',
        characters: [
          { id: 'baola', x: -1.5, z: -3.4, facing: 0.8, action: 'stare' },
          { id: 'niulai', x: 1.3, z: -2.2, facing: -0.7, action: 'idle' },
        ],
        props: [{ type: 'tree', x: 4.2, z: -7.0 }],
        // A 级台词，来自截图字幕 scene_25_baola_model.jpg，被认成蛇之后的自尊反击
        lines: [{ speaker: 'baola', text: '豹可比你说的绳头厉害多了。' }],
      },
      {
        id: 's4',
        camera: 'three_quarter',
        location: 'under_tree',
        characters: [
          { id: 'niulai', x: -1.4, z: -3.0, facing: 0.78, action: 'approach' },
          { id: 'baola', x: 1.4, z: -2.2, facing: -0.72, action: 'lie_cry' },
        ],
        props: [{ type: 'grass_tuft', x: 3.0, z: -4.4 }],
        lines: [{ speaker: 'niulai', text: '你为何躺在这儿不动？' }],
      },
      {
        id: 's5',
        camera: 'profile',
        location: 'under_tree',
        characters: [{ id: 'baola', x: 0, z: -1.8, facing: 0.05, action: 'stare' }],
        props: [],
        lines: [{ speaker: 'baola', text: '我三天没吃东西了。' }],
      },
      {
        id: 's6',
        camera: 'medium',
        location: 'grassland',
        characters: [
          { id: 'niulai', x: -1.3, z: -2.6, facing: 0.7, action: 'idle' },
          { id: 'baola', x: 1.4, z: -2.2, facing: -0.68, action: 'idle' },
        ],
        // 牛来能想到的最高规格招待就是草，它没有别的概念
        props: [{ type: 'grass_tuft', x: 0.1, z: -1.4, scale: 1.2 }],
        lines: [{ speaker: 'niulai', text: '给你草，这是草原上最好的草。' }],
      },
      {
        id: 's7',
        // 换到河边是为了让「清水」真的在画面里。副作用是两个角色会站在水面上 ——
        // riverside 的水是一整块从 z=+4 铺到 z=-36 的平面，近景里根本没有岸，
        // 想站到岸上就得改 web/ 的环境搭建。低头喝水的姿势正好让它读成"涉水而饮"
        camera: 'three_quarter',
        location: 'riverside',
        characters: [
          { id: 'baola', x: -1.4, z: -2.6, facing: 0.75, action: 'drink' },
          { id: 'niulai', x: 1.4, z: -2.0, facing: -0.7, action: 'idle' },
        ],
        props: [{ type: 'grass_tuft', x: -3.2, z: -3.8 }],
        // 一只肉食动物被草和水喂着，开始怀疑自己还算不算豹
        lines: [{ speaker: 'baola', text: '只有青草和清水，我还是豹吗？' }],
      },
      {
        id: 's8',
        camera: 'closeup',
        location: 'riverside',
        characters: [{ id: 'niulai', x: 0, z: -1.5, facing: 0.06, action: 'stare' }],
        props: [],
        // 牛来的安慰方式：用一种更惨的动物做锚点
        lines: [{ speaker: 'niulai', text: '将就点吧，要不然饿成狗。' }],
      },
      {
        id: 's9',
        camera: 'wide',
        location: 'grassland',
        characters: [
          { id: 'niulai', x: -2.2, z: -3.6, facing: 0.4, action: 'idle' },
          { id: 'baola', x: 0.4, z: -3.0, facing: -0.2, action: 'idle' },
          { id: 'yunding', x: 2.6, z: -2.4, facing: -0.55, action: 'idle' },
        ],
        props: [
          { type: 'tree', x: -7.0, z: -13 },
          { type: 'grass_tuft', x: 4.0, z: -5.2 },
        ],
        // 云玎的台词永远是从旁边飘过来的一句，没头没尾，但恰好点破了整场戏
        lines: [{ speaker: 'yunding', text: '你们一个啃草，一个想肉，为何还挨在一起？' }],
      },
      {
        id: 's10',
        camera: 'three_quarter',
        location: 'grassland',
        characters: [
          { id: 'niulai', x: -1.4, z: -2.8, facing: 0.72, action: 'idle' },
          { id: 'yunding', x: 1.3, z: -2.0, facing: -0.68, action: 'stare' },
        ],
        props: [{ type: 'grass_tuft', x: 3.0, z: -4.0 }],
        lines: [{ speaker: 'niulai', text: '云玎，我们不一样，是吗？' }],
      },
      {
        id: 's11',
        // 这一幕的爆点句用侧脸特写，与《绊倒体》里「那是绊倒体」同一种处理
        camera: 'profile',
        location: 'grassland',
        characters: [{ id: 'yunding', x: 0, z: -1.4, facing: 0.05, action: 'stare' }],
        props: [],
        lines: [{ speaker: 'yunding', text: '是不一样，但其实也一样。' }],
      },
      {
        id: 's12',
        // 余韵：小绳头又出现了，牛来立刻把刚学到的哲学套上去，
        // 但它套错了对象 —— 原片里的角色也从不真的理解自己刚说过的话
        camera: 'wide',
        location: 'grassland_dusk',
        characters: [
          { id: 'niulai', x: -2.0, z: -3.4, facing: 0.35, action: 'idle' },
          { id: 'baola', x: 0.6, z: -3.8, facing: -0.15, action: 'idle' },
          { id: 'snake', x: 2.8, z: -2.6, facing: -1.1, action: 'idle' },
        ],
        props: [
          { type: 'tree', x: -8.0, z: -14 },
          { type: 'grass_tuft', x: 1.8, z: -2.2 },
        ],
        lines: [{ speaker: 'niulai', text: '小绳头，明天我们也一样吗？' }],
      },
    ],
  };
}
