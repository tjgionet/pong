import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { stripTypeScriptTypes } from 'node:module';

const PORT = Number(process.env.PORT ?? 4173);

const html = `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Pong</title>
    <style>
      *, *::before, *::after { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #111;
      }
      body {
        display: flex;
        justify-content: center;
        align-items: center;
      }
      #court-wrapper {
        /* JS will set width/height to maintain 2:3 ratio and fill viewport */
        position: relative;
        display: flex;
        justify-content: center;
        align-items: center;
      }
      #court-wrapper canvas {
        display: block;
        width: 100%;
        height: 100%;
        background: #000;
        position: relative;
        z-index: 20;
      }
    </style>
  </head>
  <body>
    <div id="court-wrapper">
    </div>
    <script type="module" src="/src/main.js"></script>
    <script type="module" src="/src/resize.js"></script>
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
