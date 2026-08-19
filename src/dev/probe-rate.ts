/** 标定 say -r 与中文实际字/秒的关系，用于把语速拉到接近原片的迟缓感。 */
import { mkdir, rm, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PATHS } from '../config.js';
import { probeDurationMs, run } from '../util/proc.js';

const dir = resolve(PATHS.out, 'probe-rate');
await rm(dir, { recursive: true, force: true });
await mkdir(dir, { recursive: true });

const text = '傻孩子，那是绊倒体，狗都不碰。';
const voices = ['Tingting', 'Grandma (中文（中国大陆）)', 'Grandpa (中文（中国大陆）)'];
const rates = [70, 90, 110, 130, 150, 170, 190];

for (const voice of voices) {
  const row: string[] = [];
  for (const rate of rates) {
    const f = resolve(dir, `t.aiff`);
    await run('say', ['-v', voice, '-r', String(rate), '-o', f, '--', text]);
    const ms = await probeDurationMs(f);
    row.push(`r${rate}=${(text.length / (ms / 1000)).toFixed(1)}字/秒(${ms}ms)`);
    await unlink(f).catch(() => {});
  }
  console.log(`${voice.padEnd(26)} ${row.join('  ')}`);
}
