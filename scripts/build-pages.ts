// Builds the game as a static site for GitHub Pages (owner-added; the factory never changes this file).
// The page and its scripts are taken from the running dev server (src/serve.ts), so the site is what the tests open.
// Addresses that start at the server's root are made relative, so the site works under /pong/.
// Run: node scripts/build-pages.ts [outDir], default _site. A file the server does not serve fails the build.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.resolve(root, process.argv[2] ?? "_site");
/** Node-only files that are not part of the page. */
const SERVER_ONLY = new Set(["serve.ts"]);

const port = await new Promise<number>((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => {
    const { port } = s.address() as AddressInfo;
    s.close(() => done(port));
  });
});
const server = spawn(process.execPath, ["src/serve.ts"], { cwd: root, env: { ...process.env, PORT: String(port) }, stdio: "inherit" });

async function get(url: string): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${port}${url}`);
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

try {
  for (let i = 0; ; i++) {
    try { await get("/"); break; } catch (e) {
      if (i >= 50 || server.exitCode !== null) throw e;
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, "src"), { recursive: true });
  const html = (await get("/")).replace(/((?:src|href)=["'])\/(?!\/)/g, "$1./");
  fs.writeFileSync(path.join(out, "index.html"), html);
  const built = ["index.html"];
  for (const name of fs.readdirSync(path.join(root, "src"), { recursive: true, encoding: "utf8" }).sort()) {
    const from = path.join(root, "src", name);
    if (!fs.statSync(from).isFile() || SERVER_ONLY.has(name)) continue;
    const to = name.replace(/\.ts$/, ".js");
    fs.mkdirSync(path.dirname(path.join(out, "src", to)), { recursive: true });
    if (name.endsWith(".ts")) fs.writeFileSync(path.join(out, "src", to), await get(`/src/${to}`));
    else fs.copyFileSync(from, path.join(out, "src", to));
    built.push(`src/${to}`);
  }
  // GitHub Pages runs Jekyll unless told not to; this site has nothing for it.
  fs.writeFileSync(path.join(out, ".nojekyll"), "");
  console.log(`Built ${built.length} files into ${path.relative(root, out) || "."}: ${built.join(", ")}`);
} finally {
  server.kill();
}
