import type { ScriptDraft } from '../../types.js';
import { bandaotiScript } from './bandaoti.js';
import { baolaScript } from './baola.js';
import { panzhongcanScript } from './panzhongcan.js';

/**
 * 内置片段库。
 *
 * 这些是手写分镜，不走 LLM，也不需要联网 —— 它们的价值在于有原片可以逐帧对照，
 * 因此比任何新编故事都更能暴露还原度问题，同时也是 UP 主直接可用的成品。
 *
 * 三段合起来覆盖全部六个预置角色：
 *   绊倒体     niulai / mama / snake
 *   盘中餐     niulai / papa / mama
 *   青草和清水 niulai / baola / yunding / snake
 * 少一段就会有角色的建模、音色、动作从来没在成片里跑过 —— 这类死角只有靠覆盖来堵。
 */
export interface SceneEntry {
  id: string;
  /** 列表里显示的中文标题 */
  title: string;
  /** 一句话简介，讲这段戏演的是什么 */
  summary: string;
  build: () => ScriptDraft;
}

export const SCENE_LIST: SceneEntry[] = [
  {
    id: 'bandaoti',
    title: '绊倒体',
    summary: '牛来逗蛇时被石头绊倒又被咬，牛妈妈鉴定那块石头是「绊倒体，狗都不碰」。全片头号出圈段落。',
    build: bandaotiScript,
  },
  {
    id: 'panzhongcan',
    title: '盘中餐',
    summary: '牛来撞树哭了，牛爸爸反问哭的为何不是树，接着把关心说成「跑不快的肥牛是要成为盘中餐的」。',
    build: panzhongcanScript,
  },
  {
    id: 'baola',
    title: '青草和清水',
    summary: '牛来把豹拉的尾巴认成草蛇，给饿倒的豹拉喂草喂水，云玎在旁边点破「是不一样，但其实也一样」。',
    build: baolaScript,
  },
];

export const SCENES: Record<string, () => ScriptDraft> = Object.fromEntries(
  SCENE_LIST.map((s) => [s.id, s.build]),
);

/** 无参数或 --scene=list 时打印的可用片段清单。indent 用于嵌进用法说明时对齐。 */
export function formatSceneList(indent = '  '): string {
  const width = Math.max(...SCENE_LIST.map((s) => s.id.length));
  return SCENE_LIST.map((s) => `${indent}${s.id.padEnd(width)}  《${s.title}》${s.summary}`).join('\n');
}

export { bandaotiScript, baolaScript, panzhongcanScript };
