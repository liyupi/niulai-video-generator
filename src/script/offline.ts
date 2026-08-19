import type { ScriptDraft, ShotDraft } from '../types.js';
import { createRng } from '../util/rng.js';
import { pickHomophone, pickTroubleNoun } from './lexicon.js';

/**
 * 离线规则生成器。
 *
 * 它的意义不在于替代 LLM，而在于让整条链路在没有网络或 key 失效时依然能跑通并自检 ——
 * 没有这个兜底，任何一次 API 抖动都会让自动循环停摆。
 * 模板结构照抄原片最典型的对话节奏：小辈提问 → 长辈哲理 → 小辈答非所问 → 长辈冷淡反问 → 谐音梗收尾。
 */
export function generateOffline(story: string): ScriptDraft {
  const rng = createRng(story);
  const word = pickHomophone(story);
  const trouble = pickTroubleNoun(story);

  // 说教句刻意写长：原片牛妈妈的哲理段落就是又长又绕，而且模板需要足够字数
  // 把成片撑到 30 秒下限之上 —— 早先句子太短，几个故事跑出来只有 27 秒，被断言拦下了
  const philosophies = [
    '今天就是昨天的明天，而明天的明天，其实还是今天，你现在着急的事情，昨天也不曾发生',
    '长大是将来的事，将来是明天的事，明天的事今天不必想，你今天只需要把这片草啃完',
    '是不一样，但其实也一样。草原上的每一根草都不一样，可它们最后都会进到同一个胃里',
    '烦恼是细微的积累，短时间内不易察觉。你今天迈过这道坎，明天涉过那条河，明天的明天你就不会再为这些低头了',
  ];
  const threats = [
    '不能光想着这些，草原上跑得慢的，最后都是别人的晚饭',
    '你这点事算什么，我年轻时连站都站不起来，也没见谁来问过我',
    '草原不等牛，慢一步就没有草了，没有草的牛是活不到下一个雨季的',
  ];
  const philosophy = rng.pick(philosophies);
  const threat = rng.pick(threats);

  const shots: ShotDraft[] = [
    {
      id: 's1',
      camera: 'wide',
      location: 'grassland',
      characters: [{ id: 'niulai', x: -0.8, z: -3.4, facing: 0.15, action: 'walk' }],
      props: [
        { type: 'tree', x: -6.5, z: -11 },
        { type: 'tree', x: 7.0, z: -13 },
      ],
      lines: [{ speaker: 'niulai', text: '妈妈，我今天遇到了一件事' }],
    },
    {
      id: 's2',
      camera: 'medium',
      location: 'grassland',
      characters: [
        { id: 'mama', x: -1.6, z: -3.2, facing: 0.2, action: 'stare' },
        { id: 'niulai', x: 1.2, z: -2.4, facing: -0.3, action: 'idle' },
      ],
      props: [],
      lines: [{ speaker: 'mama', text: '何事？你为何低着头' }],
    },
    {
      id: 's3',
      camera: 'medium',
      location: 'grassland',
      characters: [
        { id: 'niulai', x: -1.3, z: -2.6, facing: 0.25, action: 'cry_stand' },
        { id: 'mama', x: 1.5, z: -3.2, facing: -0.2, action: 'stare' },
      ],
      props: [{ type: 'grass_tuft', x: 2.8, z: -4.5 }],
      lines: [{ speaker: 'niulai', text: `我为了${trouble}，一整天都没有吃草，蹄子也不听我的了` }],
    },
    {
      id: 's4',
      camera: 'closeup',
      location: 'grassland',
      characters: [{ id: 'mama', x: 0, z: -1.8, facing: 0, action: 'stare' }],
      props: [],
      lines: [{ speaker: 'mama', text: `傻孩子，${philosophy}` }],
    },
    {
      id: 's5',
      camera: 'medium',
      location: 'grassland',
      characters: [
        { id: 'niulai', x: -1.2, z: -2.5, facing: 0.2, action: 'stare' },
        { id: 'mama', x: 1.4, z: -3.0, facing: -0.2, action: 'stare' },
      ],
      props: [],
      lines: [{ speaker: 'niulai', text: '我饿了' }],
    },
    {
      id: 's6',
      camera: 'closeup',
      location: 'grassland',
      characters: [{ id: 'mama', x: 0, z: -1.8, facing: 0, action: 'shake_head' }],
      props: [],
      lines: [{ speaker: 'mama', text: '不是刚吃过吗？' }],
    },
    {
      id: 's7',
      camera: 'low_angle',
      location: 'grassland',
      characters: [
        { id: 'papa', x: -1.4, z: -3.0, facing: 0.2, action: 'stare' },
        { id: 'niulai', x: 1.3, z: -2.3, facing: -0.3, action: 'idle' },
      ],
      props: [],
      lines: [{ speaker: 'papa', text: threat }],
    },
    {
      id: 's8',
      camera: 'wide',
      location: 'under_tree',
      characters: [{ id: 'niulai', x: -1.0, z: -4.2, facing: 0, action: 'fly' }],
      props: [{ type: 'tree', x: 1.4, z: -2.2 }],
      lines: [],
      silentDurationMs: 1800,
    },
    {
      id: 's9',
      camera: 'medium',
      location: 'grassland',
      characters: [
        { id: 'niulai', x: -1.2, z: -2.4, facing: 0.25, action: 'cry_stand' },
        { id: 'mama', x: 1.5, z: -3.1, facing: -0.2, action: 'approach' },
      ],
      props: [{ type: 'stone', x: 0.2, z: -1.4, circuit: true, scale: 0.9 }],
      lines: [{ speaker: 'niulai', text: '妈妈，那我脚下这个把我绊倒的东西，又是什么？' }],
    },
    {
      id: 's10',
      camera: 'closeup',
      location: 'grassland',
      characters: [{ id: 'mama', x: 0, z: -1.8, facing: 0, action: 'stare' }],
      props: [],
      lines: [{ speaker: 'mama', text: `傻孩子，那是${word}，狗都不碰` }],
    },
  ];

  return {
    title: word.length <= 4 ? word : '牛来了',
    sourceStory: story,
    endSongLyric: '雨后轻风有香',
    shots,
  };
}
