import type { ScriptDraft } from '../../types.js';

/**
 * 【盘中餐】牛爸爸的冷漠教育。
 *
 * 依据 research/quotes.md 第 4 组（#20 #21 #22）与「剧情要点」第 10-11 条：
 * 牛来慢动作飞起来一头撞树 → 趴地上哭 → 牛爸爸不安慰，反问「那哭的不该是树吗？」
 * → 牛来答非所问说饿 → 牛爸爸把关心说成生存威胁「跑不快的肥牛是要成为盘中餐的」
 * → 牛来把「盘中餐」当成一种草 → 牛妈妈打圆场收尾。
 *
 * 全片人物关系的缩影：父亲的每一句关心都以「你会被吃掉」结尾，儿子完全没接住，
 * 只关心盘中餐是不是好吃 —— 答非所问的落差就是笑点本身。
 *
 * 台词里只有「不能光想着吃，跑不快的肥牛是要成为盘中餐的。」是原句照搬（A 级，三来源一致）。
 * 「那哭的不该是树吗？」同为 A 级，但一段戏里保留两句原封不动的长台词就成了金句拼盘，
 * 因此改写成「撞的是树，哭的为何是你？」——同一个逻辑（受伤的是树不是你），换个说法。
 *
 * 撞树发生在树下，说教挪回开阔草原：原片父亲训话时总是站在空旷处，
 * 背后什么都没有，那种无处可躲的空旷本身就是压迫感的来源。
 */
export function panzhongcanScript(): ScriptDraft {
  return {
    title: '盘中餐',
    sourceStory: '牛来一头撞在树上，趴在地上哭。牛爸爸不但不安慰，还告诉他跑不快的牛会被吃掉，牛妈妈最后带他去草原上跑圈。',
    endSongLyric: '青草长在风里头',
    shots: [
      {
        id: 's1',
        // 原片这一幕是牛来慢动作飞起来，然后一头撞在树上
        camera: 'wide',
        location: 'under_tree',
        characters: [{ id: 'niulai', x: -1.0, z: -4.0, facing: 0, action: 'fly' }],
        props: [
          { type: 'tree', x: 1.2, z: -2.0 },
          { type: 'tree', x: -6.0, z: -9.0 },
        ],
        lines: [],
        silentDurationMs: 2200,
      },
      {
        id: 's2',
        camera: 'medium',
        location: 'under_tree',
        characters: [{ id: 'niulai', x: -0.4, z: -2.2, facing: 0.2, action: 'lie_cry' }],
        props: [{ type: 'tree', x: 2.2, z: -2.6 }],
        // 撞了树，第一反应是质问树为什么长在这儿：因果关系整个反过来
        lines: [{ speaker: 'niulai', text: '树，你为何长在这儿？' }],
      },
      {
        id: 's3',
        camera: 'three_quarter',
        location: 'under_tree',
        characters: [
          { id: 'papa', x: -1.5, z: -4.2, facing: 0.82, action: 'approach' },
          { id: 'niulai', x: 1.2, z: -2.2, facing: -0.78, action: 'cry_stand' },
        ],
        props: [{ type: 'tree', x: 4.5, z: -7.5 }],
        lines: [{ speaker: 'papa', text: '撞的是树，哭的为何是你？' }],
      },
      {
        id: 's4',
        camera: 'profile',
        location: 'under_tree',
        characters: [{ id: 'papa', x: 0, z: -1.8, facing: 0.05, action: 'stare' }],
        props: [{ type: 'tree', x: 3.6, z: -6.0 }],
        // 拿树当榜样教育儿子，论据和结论毫无关系，但说得极其笃定
        lines: [{ speaker: 'papa', text: '这棵树站了一百年，它都没哭过。' }],
      },
      {
        id: 's5',
        // 答非所问：父亲正说到「一百年」，儿子只关心眼下饿不饿
        camera: 'closeup',
        location: 'grassland',
        characters: [{ id: 'niulai', x: 0, z: -1.5, facing: 0, action: 'stare' }],
        props: [],
        lines: [{ speaker: 'niulai', text: '我饿了。' }],
      },
      {
        id: 's6',
        camera: 'three_quarter',
        location: 'grassland',
        characters: [
          { id: 'papa', x: -1.4, z: -3.4, facing: 0.75, action: 'stare' },
          { id: 'niulai', x: 1.3, z: -2.2, facing: -0.68, action: 'idle' },
        ],
        props: [{ type: 'grass_tuft', x: -3.4, z: -4.6 }],
        lines: [{ speaker: 'papa', text: '不能光想着吃，跑不快的肥牛是要成为盘中餐的。' }],
      },
      {
        id: 's7',
        // 低机位仰视：原片长辈训话时常用，把父亲拍得比实际大一圈
        camera: 'low_angle',
        location: 'grassland',
        characters: [{ id: 'papa', x: 0, z: -2.0, facing: -0.15, action: 'stare' }],
        props: [{ type: 'grass_tuft', x: 2.6, z: -3.4 }],
        lines: [{ speaker: 'papa', text: '草原上跑得慢的，最后都进了别人的嘴。' }],
      },
      {
        id: 's8',
        camera: 'closeup',
        location: 'grassland',
        characters: [{ id: 'niulai', x: 0, z: -1.5, facing: 0.08, action: 'stare' }],
        props: [],
        // 把生存威胁听成一道菜名，还追问它是不是草 —— 全片最典型的接不住话
        lines: [{ speaker: 'niulai', text: '盘中餐，是一种草吗？' }],
      },
      {
        id: 's9',
        camera: 'profile',
        location: 'grassland',
        characters: [{ id: 'papa', x: 0, z: -1.7, facing: 0, action: 'stare' }],
        props: [],
        lines: [{ speaker: 'papa', text: '盘中餐不是草，是你。' }],
      },
      {
        id: 's10',
        camera: 'medium',
        location: 'grassland',
        characters: [
          { id: 'niulai', x: 1.1, z: -2.2, facing: -0.6, action: 'cry_stand' },
          { id: 'papa', x: -1.5, z: -3.6, facing: 0.7, action: 'idle' },
        ],
        props: [],
        // 时间哲学式的拖延：把「跑」推给明天，把「吃」留给今天
        lines: [{ speaker: 'niulai', text: '那我明天再跑，今天先吃草。' }],
      },
      {
        id: 's11',
        camera: 'three_quarter',
        location: 'grassland',
        characters: [
          { id: 'mama', x: -1.4, z: -4.0, facing: 0.8, action: 'approach' },
          { id: 'niulai', x: 1.2, z: -2.2, facing: -0.7, action: 'idle' },
        ],
        props: [{ type: 'grass_tuft', x: 3.2, z: -5.0 }],
        // 原片 B 级台词（#22）的同义改写：母亲永远站在父亲那边，但落点是「跟妈妈走」
        lines: [{ speaker: 'mama', text: '爸爸说得有道理，走，跟妈妈跑两圈去。' }],
      },
      {
        id: 's12',
        camera: 'wide',
        location: 'grassland_dusk',
        characters: [
          { id: 'mama', x: -1.8, z: -4.4, facing: 0.3, action: 'walk' },
          { id: 'niulai', x: 0.8, z: -3.6, facing: 0.25, action: 'walk' },
        ],
        props: [
          { type: 'tree', x: -8.0, z: -14 },
          { type: 'grass_tuft', x: 3.6, z: -6.0 },
        ],
        // 母亲的安慰最后还是拐回了生存威胁，全家人一个语法
        lines: [{ speaker: 'mama', text: '今天跑不动，明天就跑不掉。' }],
      },
    ],
  };
}
