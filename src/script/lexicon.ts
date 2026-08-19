/**
 * 现代词 → 草原词的唯一词表。
 *
 * 校验用它当黑名单，离线生成器用它做替换 —— 两者共用一份数据，
 * 结构上保证"被判违规的词一定有对应的替换方案"。
 * 早先黑名单和替换表分开维护，结果兜底模板把「股票」原样塞进台词，被断言抓了个正着。
 *
 * homophone 是仿照原片头号梗「绊倒体」（半导体）造的谐音词，用于长辈一本正经解释那句台词；
 * replacement 是台词里直接替换用的草原说法。
 */
export interface LexiconEntry {
  words: string[];
  homophone: string;
  replacement: string;
}

/**
 * 词表按词性分条。
 *
 * 这不是洁癖：早先把「股票」和「跌停」放进同一条、共用一个名词性 replacement，
 * 替换后会得到「我买的一张谷票一张谷票了」这种废墟。
 * 名词条目的 replacement 必须是名词短语，动作/状态条目的必须能直接当谓语用。
 */
export const GRASSLAND_LEXICON: LexiconEntry[] = [
  // 名词
  { words: ['股票', '股市', '炒股', 'A股', '基金', 'K线'], homophone: '谷票', replacement: '一张谷票' },
  { words: ['半导体', '芯片'], homophone: '绊倒体', replacement: '绊倒体' },
  { words: ['老板', '领导', '上司', '主管', '甲方'], homophone: '老斑', replacement: '领头的老牛' },
  { words: ['房贷', '贷款', '房子', '租金', '房租'], homophone: '芳带', replacement: '一片自己的草场' },
  { words: ['奶茶', '咖啡'], homophone: '奶查', replacement: '一口甜水' },
  { words: ['工资', '薪水', '奖金', '年终奖', '存款'], homophone: '公芝', replacement: '攒下的草' },
  { words: ['公司', '办公室', '会议', '邮件', '报表'], homophone: '公思', replacement: '牛群的草场' },
  { words: ['老师', '同学', '学校', '班主任'], homophone: '老屎', replacement: '老牛' },
  { words: ['手机', '电脑', '视频', '网络', '微信', '键盘'], homophone: '油系', replacement: '一块会发光的石头' },
  { words: ['地铁', '通勤', '公交', '汽车', '电梯'], homophone: '地帖', replacement: '走去草场的路' },
  { words: ['头发', '脱发', '秃头'], homophone: '头法', replacement: '头上的毛' },
  { words: ['作业', '成绩', '分数'], homophone: '罪业', replacement: '过河的考验' },
  { words: ['外卖', '快递'], homophone: '歪麦', replacement: '别人送来的草' },
  { words: ['体重'], homophone: '体众', replacement: '身上的肉' },

  // 动作与状态：replacement 必须能直接当谓语，否则替换后句子会散架
  { words: ['跌停', '跌了', '亏了', '亏损', '套牢', '绿了', '暴跌'], homophone: '跌挺', replacement: '被啃光了' },
  { words: ['涨停', '涨了', '赚了', '翻倍'], homophone: '涨挺', replacement: '长回来了' },
  { words: ['加班', '通宵', '熬夜', '996'], homophone: '夹斑', replacement: '守了一夜' },
  { words: ['迟到', '打卡'], homophone: '池倒', replacement: '晚到了草场' },
  { words: ['上班', '工作', '职场'], homophone: '上斑', replacement: '去草场' },
  { words: ['失业', '裁员', '辞职', '开除'], homophone: '湿叶', replacement: '被赶出了牛群' },
  { words: ['减肥', '长胖', '胖了'], homophone: '剪肥', replacement: '少啃了几口草' },
  { words: ['健身', '跑步', '运动'], homophone: '贱身', replacement: '在草原上跑圈' },
  { words: ['考试', '考研', '高考'], homophone: '烤石', replacement: '过一次河' },
  { words: ['相亲', '恋爱', '表白', '分手', '结婚'], homophone: '香青', replacement: '找伴' },
  { words: ['生病', '感冒', '体检', '住院'], homophone: '体捡', replacement: '身上不舒服' },
  { words: ['堵车'], homophone: '堵彻', replacement: '被牛群堵住了' },
  { words: ['打游戏', '游戏'], homophone: '油系', replacement: '玩那块发光的石头' },
];

/** 校验用的黑名单：词表里的全部现代词 */
export const MODERN_WORDS: string[] = GRASSLAND_LEXICON.flatMap((e) => e.words);

/** 按词长降序，保证「跌停」不会被更短的词先吃掉一半 */
const SORTED_PAIRS: Array<[string, string]> = GRASSLAND_LEXICON.flatMap((e) =>
  e.words.map((w) => [w, e.replacement] as [string, string]),
).sort((a, b) => b[0].length - a[0].length);

/** 把一段文本里的现代词全部换成草原说法 */
export function translateToGrassland(text: string): string {
  let out = text;
  for (const [word, replacement] of SORTED_PAIRS) out = out.replaceAll(word, replacement);
  return out;
}

/** 故事命中的全部词表条目，用于给模型明确的转译提示 */
export function matchedEntries(story: string): LexiconEntry[] {
  return GRASSLAND_LEXICON.filter((e) => e.words.some((w) => story.includes(w)));
}

// 模块级不变式：replacement 自己不能含黑名单词，否则替换完仍会被判世界观泄漏。
// 这条曾经真的踩中过 —— 「老板」的替换写成了「牛主管」，而「主管」本身就在黑名单里，
// 于是任何提到老板的故事都会在兜底阶段直接崩掉。放在加载期检查，比等某个故事触发要早得多。
for (const entry of GRASSLAND_LEXICON) {
  const selfConflict = MODERN_WORDS.filter((w) => entry.replacement.includes(w));
  if (selfConflict.length > 0) {
    throw new Error(
      `词表自指：「${entry.words[0]}」的替换词「${entry.replacement}」里含有黑名单词 ${selfConflict.join('、')}`,
    );
  }
}

/** 文本里是否还残留现代词 */
export function hasModernWords(text: string): string[] {
  return MODERN_WORDS.filter((w) => text.includes(w));
}

/** 为故事挑一个谐音梗词；词表没命中时取前两个汉字造「X 体」，保持同样的梗结构 */
export function pickHomophone(story: string): string {
  return matchEntry(story)?.homophone ?? `${firstChars(story)}体`;
}

/**
 * 为故事挑一个"烦恼对象"的草原说法。
 *
 * 返回的是词表里现成的短语而不是故事原文的替换结果：机械替换会把
 * 「我存了三年的钱买了只股票」变成「我存了三年的攒下的草买了只一张谷票」这种语法废墟。
 * 离线兜底只需要通顺且不出戏，细节表达交给 LLM。
 */
export function pickTroubleNoun(story: string): string {
  return matchEntry(story)?.replacement ?? '一件说不清的事';
}

function matchEntry(story: string): LexiconEntry | undefined {
  return GRASSLAND_LEXICON.find((e) => e.words.some((w) => story.includes(w)));
}

function firstChars(story: string): string {
  const chars = story.replace(/[^\u4e00-\u9fff]/g, '').slice(0, 2);
  return chars.length >= 2 ? chars : '牛来';
}
