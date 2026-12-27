// Contract: tests for J-1 scaffold criteria.
// Reads package.json, tsconfig.json from the repository root (accessed via import
// and fs.readFileSync with paths relative to process.cwd()).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve('.');

function readJSON(rel: string): unknown {
  const full = join(root, rel);
  assert.ok(existsSync(full), `Expected file to exist: ${rel}`);
  return JSON.parse(readFileSync(full, 'utf-8'));
}

// J-1#1: package.json has all runtime and dev dependencies listed; none are
// near-miss names, all are real npm packages by exact name as known at build time.
test('package.json lists required dependencies with correct exact names [J-1#1]', () => {
  const pkg = readJSON('package.json') as Record<string, unknown>;

  // Must be a private package (ER-002 compliance: private projects aren't published accidentally)
  assert.strictEqual(pkg.private, true, 'package.json must set "private": true');

  const devDeps = pkg.devDependencies as Record<string, string> | undefined;
  assert.ok(devDeps, 'devDependencies must be present');

  // The three known required dev dependencies with exact names (no near-misses)
  const requiredDevDeps: Array<[string, RegExp]> = [
    // exact name 'typescript' not 'Typescript' or 'typscript'
    ['typescript',       /^\d/],
    // exact name '@playwright/test' not 'playwright' or '@playwright/tests'
    ['@playwright/test', /^\d/],
    // exact name '@types/node' not 'types-node' or '@type/node'
    ['@types/node',      /^\d/],
  ];

  for (const [name, versionPattern] of requiredDevDeps) {
    assert.ok(
      Object.prototype.hasOwnProperty.call(devDeps, name),
      `devDependencies must include "${name}" (exact name)"`
    );
    assert.match(
      devDeps[name],
      versionPattern,
      `"${name}" version must be a version string`
    );
  }

  // No dependency name should be a known near-miss of the required ones
  const knownNearMisses = [
    'Typescript', 'typscript', 'type-script',
    'playwright', '@playwright/tests', 'playright',
    'types-node', '@type/node', '@types/node_',
  ];
  const allDeps = [
    ...Object.keys(devDeps),
    ...Object.keys((pkg.dependencies ?? {}) as Record<string, string>),
  ];
  for (const miss of knownNearMisses) {
    assert.ok(
      !allDeps.includes(miss),
      `Dependency "${miss}" looks like a near-miss/typosquat; use the exact name`
    );
  }
});

// J-1#3: tsc --noEmit (typecheck script) is configured to exit 0 on a clean project;
// we verify the tsconfig.json is present and contains the correct noEmit + strict flags.
test('tsconfig.json configures strict type-checking with noEmit [J-1#3]', () => {
  const tsconfig = readJSON('tsconfig.json') as Record<string, unknown>;

  const opts = tsconfig.compilerOptions as Record<string, unknown> | undefined;
  assert.ok(opts, 'tsconfig.json must have compilerOptions');

  assert.strictEqual(
    opts.noEmit,
    true,
    'compilerOptions.noEmit must be true so typecheck does not emit files'
  );

  assert.strictEqual(
    opts.strict,
    true,
    'compilerOptions.strict must be true (ADR-0027)'
  );

  // The typecheck script in package.json must invoke tsc
  const pkg = readJSON('package.json') as Record<string, unknown>;
  const scripts = pkg.scripts as Record<string, string> | undefined;
  assert.ok(scripts, 'package.json must have scripts');
  assert.ok(
    typeof scripts.typecheck === 'string' && scripts.typecheck.includes('tsc'),
    'scripts.typecheck must call tsc'
  );

  // src/ and tests/ must both be included so all project files are type-checked
  const include = tsconfig.include as string[] | undefined;
  assert.ok(Array.isArray(include), 'tsconfig.json must have an include array');
  assert.ok(
    include.some(p => p === 'src' || p.startsWith('src')),
    'tsconfig include must cover src/'
  );
  assert.ok(
    include.some(p => p === 'tests' || p.startsWith('tests')),
    'tsconfig include must cover tests/'
  );
});

// J-1#4: No file in any commit contains an access key, token, or private key.
// We scan files accessible from the working tree for common secret patterns.
test('no secrets (access keys, tokens, private keys) in repository files [J-1#4]', () => {
  // Patterns that are common indicators of committed secrets
  const secretPatterns: Array<[string, RegExp]> = [
    ['PEM private key header', /-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/],
    ['AWS access key ID',      /AKIA[0-9A-Z]{16}/],
    ['Generic API key',        /api[_-]?key\s*[:=]\s*['"][a-zA-Z0-9\-_]{20,}/i],
    ['Bearer token assignment', /bearer[_\s]+token\s*[:=]\s*['"][a-zA-Z0-9\-_.]{20,}/i],
    ['Generic secret assignment', /secret\s*[:=]\s*['"][a-zA-Z0-9\-_]{20,}/i],
  ];

  // Files we can scan (tracked repository files at the root level and in src/)
  const filesToScan: string[] = [
    'package.json',
    'tsconfig.json',
    'playwright.config.ts',
  ];

  // Also scan src/ if it exists
  const srcDir = join(root, 'src');
  if (existsSync(srcDir)) {
    const { readdirSync, statSync } = await import('node:fs') as never as typeof import('node:fs');
    // Inline a simple recursive scan limited to text files
    function scanDir(dir: string): void {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          scanDir(full);
        } else {
          filesToScan.push(full);
        }
      }
    }
    scanDir(srcDir);
  }

  for (const filePath of filesToScan) {
    const absPath = filePath.startsWith('/') ? filePath : join(root, filePath);
    if (!existsSync(absPath)) continue;
    let content: string;
    try {
      content = readFileSync(absPath, 'utf-8');
    } catch {
      continue; // binary or unreadable
    }
    for (const [label, pattern] of secretPatterns) {
      assert.ok(
        !pattern.test(content),
        `Secret pattern "${label}" found in file: ${filePath}`
      );
    }
  }
});
