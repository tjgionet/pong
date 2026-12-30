import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

const PORT = Number(process.env.PORT ?? 4173);

// J-22: the body is exactly the screen and never scrolls; the court is centred in it.
// The canvas keeps its 400x600 drawing size, and only its shown size follows the screen:
// as wide as fits both the screen's width and (2/3 of) its height, so it is always 2:3
// and touches two opposite edges. The vh line is for browsers without dvh.
const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Pong</title>
    <style>
      html, body { margin: 0; padding: 0; overflow: hidden; }
      body { background: #111; display: flex; justify-content: center; align-items: center; height: 100vh; height: 100dvh; }
      canvas { flex: none; width: min(100vw, calc(100vh * 2 / 3)); width: min(100vw, calc(100dvh * 2 / 3)); height: auto; aspect-ratio: 2 / 3; touch-action: none; }
      h1 { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    </style>
  </head>
  <body>
    <h1>Pong</h1>
    <script type="module" src="/src/main.js"></script>
  </body>
</html>
`;

function serveTs(filePath: string): string {
  const src = readFileSync(filePath, 'utf-8');
  // Rewrite .ts imports to .js so the browser requests them via our server
  const rewritten = src.replace(/from\s+'(\..*)\.ts'/g, "from '$1.js'");
  return stripTypeScriptTypes(rewritten);
}

const server = createServer((req, res) => {
  const url = req.url ?? '/';

  if (url === '/' || url === '/index.html') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
    return;
  }

  // Serve TypeScript source files as JavaScript
  if (url.startsWith('/src/') && url.endsWith('.js')) {
    const tsPath = resolve('.' + url.replace(/\.js$/, '.ts'));
    try {
      const js = serveTs(tsPath);
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(js);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
    }
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Server listening on http://127.0.0.1:${PORT}/`);
});
