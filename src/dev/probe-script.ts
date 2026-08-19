/** 只跑剧本层：验证 DeepSeek 出的台词能否通过牛来风格校验，以及离线兜底是否可用。 */
import { generateScript } from '../script/index.js';
import { validateScript } from '../script/validate.js';

const story = process.argv.slice(2).join(' ') || '我存了三年的钱买了只股票，第二天就跌停了';
const offline = process.env.OFFLINE === '1';

console.log(`故事: ${story}`);
console.log(`模式: ${offline ? '离线规则引擎' : 'DeepSeek'}\n`);

const t0 = Date.now();
const outcome = await generateScript({
  story,
  forceOffline: offline,
  onProgress: (m) => console.log(`  · ${m}`),
});

console.log(`\n采用 ${outcome.provider}，共 ${outcome.attempts.length} 次尝试，耗时 ${Date.now() - t0}ms`);
console.log(`片名《${outcome.draft.title}》  片尾曲「${outcome.draft.endSongLyric ?? '—'}」\n`);

let chars = 0;
for (const shot of outcome.draft.shots) {
  const who = shot.characters.map((c) => `${c.id}:${c.action}`).join(' ');
  console.log(`[${shot.id}] ${shot.camera.padEnd(9)} ${shot.location.padEnd(15)} ${who}`);
  for (const line of shot.lines) {
    chars += line.text.length;
    console.log(`         ${line.speaker}: ${line.text}`);
  }
  if (!shot.lines.length) console.log(`         （无台词，${shot.silentDurationMs}ms）`);
}
console.log(`\n台词总字数 ${chars}，预估时长约 ${(chars / 4 + outcome.draft.shots.length * 0.55).toFixed(1)}s`);

const issues = validateScript(outcome.draft);
if (issues.length === 0) console.log('校验: 无任何问题');
else for (const i of issues) console.log(`校验 ${i.severity === 'hard' ? '✗' : '△'} ${i.message}`);
