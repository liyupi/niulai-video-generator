/** 验证 say + 变调链路是否可用，并抽查各角色音色的实际时长。 */
import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PATHS } from '../config.js';
import { VOICE_TABLE } from '../tts/index.js';
import { SayProvider } from '../tts/say.js';
import type { CharacterId } from '../types.js';

const dir = resolve(PATHS.out, 'probe-tts');
await rm(dir, { recursive: true, force: true });

const provider = new SayProvider();
const samples: Array<[CharacterId, string]> = [
  ['niulai', '妈妈，我为何要奔跑？'],
  ['mama', '傻孩子，那是绊倒体，狗都不碰。'],
  ['papa', '跑不快的肥牛是要成为盘中餐的。'],
  ['baola', '少了点妈妈的味道。'],
  ['boss', '你迟到了三分钟，草原不等牛。'],
];

for (const [character, text] of samples) {
  const r = await provider.synth({
    text,
    character,
    outPath: resolve(dir, `${character}.wav`),
    rateScale: 1,
    gainDb: 0,
  });
  const spec = VOICE_TABLE[character];
  const cps = (text.length / (r.durationMs / 1000)).toFixed(2);
  console.log(
    `${character.padEnd(8)} voice=${spec.voice.padEnd(8)} semi=${String(spec.semitones).padStart(5)} ` +
      `rate=${r.rate} 时长=${r.durationMs}ms 字数=${text.length} 语速=${cps}字/秒`,
  );
}
console.log('\nsay 链路可用。音频落在', dir);
