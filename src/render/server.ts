import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { PATHS } from '../config.js';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
};

export interface StaticServer {
  origin: string;
  close(): Promise<void>;
}

/**
 * 极简静态服务。
 *
 * 之所以需要它：Chromium 在 file:// 下会以 CORS 为由拒绝加载 ES module，
 * 而渲染页要用 importmap 引 three。起个本地 http 比引入打包器轻得多。
 */
export async function startStaticServer(): Promise<StaticServer> {
  const server: Server = createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]!);
    const rel = normalize(urlPath).replace(/^(\.\.[/\\])+/, '');
    const file = join(PATHS.root, rel);

    if (!file.startsWith(PATHS.root)) {
      res.writeHead(403).end('forbidden');
      return;
    }
    stat(file)
      .then((s) => {
        if (!s.isFile()) throw new Error('not a file');
        res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
        createReadStream(file).pipe(res);
      })
      .catch(() => {
        res.writeHead(404).end(`not found: ${rel}`);
      });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('静态服务启动失败');
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
