import type { ScriptDraft } from '../types.js';
import { generateWithDeepSeek } from './deepseek.js';
import { generateOffline } from './offline.js';
import { hardIssues, validateScript, type ValidationIssue } from './validate.js';

export interface ScriptAttempt {
  index: number;
  provider: 'deepseek' | 'offline';
  ok: boolean;
  issues: ValidationIssue[];
}

export interface ScriptOutcome {
  draft: ScriptDraft;
  provider: 'deepseek' | 'offline';
  attempts: ScriptAttempt[];
  /** 最终采用的这一版仍存在的非致命问题 */
  softIssues: ValidationIssue[];
}

export interface GenerateScriptOptions {
  story: string;
  maxAttempts?: number;
  /** 跳过 LLM 直接用规则引擎，自检时用它可以完全离线且结果确定 */
  forceOffline?: boolean;
  onProgress?: (message: string) => void;
}

/**
 * 剧本生成编排。
 *
 * 校验失败时把具体原因喂回模型重试，而不是简单地再抽一次 —— 最常见的失败模式是
 * 模型写出"通顺的儿童动画台词"：结构完全合法但毫无牛来味，只有把"缺少书面语反问"
 * 这类具体问题说给它，才会真的改。
 * 全部重试都失败时回落到规则引擎，保证链路永不中断。
 */
export async function generateScript(opts: GenerateScriptOptions): Promise<ScriptOutcome> {
  const maxAttempts = opts.maxAttempts ?? 3;
  const attempts: ScriptAttempt[] = [];
  const log = opts.onProgress ?? (() => {});

  if (!opts.forceOffline) {
    let feedback: string[] = [];
    for (let i = 1; i <= maxAttempts; i++) {
      try {
        log(`调用 DeepSeek 生成剧本（第 ${i}/${maxAttempts} 次）`);
        const { draft, fixes } = await generateWithDeepSeek({ story: opts.story, retryFeedback: feedback });
        if (fixes.length > 0) log(`自动规整 ${fixes.length} 处结构问题：${fixes.slice(0, 4).join('；')}`);
        const issues = validateScript(draft);
        const hard = hardIssues(issues);
        attempts.push({ index: i, provider: 'deepseek', ok: hard.length === 0, issues });

        if (hard.length === 0) {
          log(`剧本通过校验：${draft.shots.length} 镜头`);
          return {
            draft,
            provider: 'deepseek',
            attempts,
            softIssues: issues.filter((x) => x.severity === 'soft'),
          };
        }
        feedback = hard.map((h) => h.message);
        log(`第 ${i} 次未通过：${feedback.join('；')}`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        attempts.push({ index: i, provider: 'deepseek', ok: false, issues: [{ severity: 'hard', message }] });
        log(`第 ${i} 次调用出错：${message}`);
        feedback = [message];
      }
    }
    log('DeepSeek 连续失败，回落到离线规则引擎');
  }

  const draft = generateOffline(opts.story);
  const issues = validateScript(draft);
  const hard = hardIssues(issues);
  attempts.push({ index: attempts.length + 1, provider: 'offline', ok: hard.length === 0, issues });
  if (hard.length > 0) {
    // 兜底模板自己都过不了校验属于代码 bug，必须暴露而不是继续出片
    throw new Error(`离线兜底剧本未通过校验（这是模板本身的 bug）：${hard.map((h) => h.message).join('；')}`);
  }
  return { draft, provider: 'offline', attempts, softIssues: issues.filter((x) => x.severity === 'soft') };
}
