import { SPEC } from '../config.js';
import type { ScriptDraft } from '../types.js';
import { env } from '../util/env.js';
import { buildSystemPrompt, buildUserPrompt } from './prompt.js';
import { sanitizeShots } from './sanitize.js';

interface ChatResponse {
  choices: Array<{ message: { content: string } }>;
  usage?: { total_tokens: number };
}

/** 模型有时会裹上 markdown 代码块或加前后缀说明，这里把 JSON 抠出来 */
function extractJson(raw: string): unknown {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const text = (fenced?.[1] ?? raw).trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error(`模型没有返回 JSON:\n${raw.slice(0, 400)}`);
  const body = text.slice(start, end + 1);
  try {
    return JSON.parse(body);
  } catch {
    // 最常见的一种不合法输出是数组或对象末尾多一个逗号，修一次再试
    return JSON.parse(body.replace(/,(\s*[}\]])/g, '$1'));
  }
}

export interface GenerateOptions {
  story: string;
  /** 上一轮的校验问题，会作为修正要求追加进对话 */
  retryFeedback?: string[];
  temperature?: number;
}

export interface DeepSeekResult {
  draft: ScriptDraft;
  /** 自动修掉的结构问题，仅用于日志展示 */
  fixes: string[];
}

export async function generateWithDeepSeek(opts: GenerateOptions): Promise<DeepSeekResult> {
  const key = env('DEEPSEEK_API_KEY');
  const model = env('DEEPSEEK_MODEL', 'deepseek-chat');

  const messages: Array<{ role: string; content: string }> = [
    { role: 'system', content: buildSystemPrompt() },
    { role: 'user', content: buildUserPrompt(opts.story) },
  ];
  if (opts.retryFeedback?.length) {
    // 把校验失败的原因原样喂回去，比笼统地说"再写一次"有效得多
    messages.push({
      role: 'user',
      content: `上一版不合格，问题如下，请修正后重新输出完整 JSON：\n${opts.retryFeedback
        .map((f) => `- ${f}`)
        .join('\n')}`,
    });
  }

  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      // 台词需要跳脱感，温度压太低会写出四平八稳的儿童动画对白
      temperature: opts.temperature ?? 1.15,
      max_tokens: 3000,
      response_format: { type: 'json_object' },
    }),
  });

  if (!res.ok) {
    throw new Error(`DeepSeek 调用失败 ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  const data = (await res.json()) as ChatResponse;
  const content = data.choices[0]?.message?.content;
  if (!content) throw new Error('DeepSeek 返回了空内容');

  const parsed = extractJson(content) as {
    title?: string;
    shots?: unknown[];
    endSongLyric?: string;
  };

  // 结构问题就地修掉，不为枚举名写错这类小事浪费一次重试
  const { shots, fixes } = sanitizeShots(parsed.shots ?? [], SPEC.maxShots);
  return {
    draft: {
      title: parsed.title?.trim() || '牛来',
      sourceStory: opts.story,
      endSongLyric: parsed.endSongLyric,
      shots,
    },
    fixes,
  };
}
