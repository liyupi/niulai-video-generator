import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import process from 'node:process';

let loaded = false;

/** 读取项目根目录的 .env。密钥只从这里来，代码里不出现明文。 */
export function loadEnv(): void {
  if (loaded) return;
  const file = resolve(import.meta.dirname, '../../.env');
  if (existsSync(file)) process.loadEnvFile(file);
  loaded = true;
}

export function env(key: string, fallback?: string): string {
  loadEnv();
  const value = process.env[key]?.trim();
  if (value) return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`缺少环境变量 ${key}，请在 .env 中配置`);
}
