import type { ScriptDraft } from '../types.js';
import { bandaotiScript } from './scenes/bandaoti.js';

/**
 * 兼容层。
 *
 * 原本这里直接写着「绊倒体」那一幕的分镜，后来内置片段扩到三段，分镜统一挪进 scenes/。
 * 这个文件保留下来是因为 src/server.ts 与 src/dev/ 下的几个探针脚本都 import 了 goldenScript，
 * 而它们不在本次改动范围内 —— 换成薄转发比让调用方跟着改更稳妥。
 *
 * 「验收基准」这个角色仍然由绊倒体承担：它有原片可以逐帧对照。
 */
export function goldenScript(): ScriptDraft {
  return bandaotiScript();
}
