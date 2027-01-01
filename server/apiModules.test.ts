import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

function collectApiEntryFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectApiEntryFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function findMissingRelativeImportExtensions(entryFiles: string[]): Array<{ file: string; spec: string }> {
  const visited = new Set<string>();
  const missing: Array<{ file: string; spec: string }> = [];
  const queue = [...entryFiles];
  const relImportRegex =
    /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]|import\(\s*['"](\.[^'"]+)['"]\s*\)/g;

  while (queue.length > 0) {
    const current = path.normalize(queue.shift()!);
    if (visited.has(current) || !fs.existsSync(current)) continue;
    visited.add(current);

    const content = fs.readFileSync(current, 'utf8');
    let match: RegExpExecArray | null;
    relImportRegex.lastIndex = 0;
    while ((match = relImportRegex.exec(content)) !== null) {
      const spec = match[1] || match[2];
      if (!spec) continue;
      if (!/\.(ts|tsx|js|mjs|cjs|json)$/.test(spec)) {
        missing.push({ file: current.replace(/\\/g, '/'), spec });
      }
      let target = path.normalize(path.join(path.dirname(current), spec));
      if (!fs.existsSync(target) && fs.existsSync(`${target}.ts`)) {
        target = `${target}.ts`;
      }
      if (fs.existsSync(target)) {
        queue.push(target);
      }
    }
  }

  return missing;
}

test('every relative import reachable from api/ uses an explicit file extension', () => {
  const apiFiles = collectApiEntryFiles(path.resolve('api'));
  assert.ok(apiFiles.length > 0, 'Expected api/ files to exist');
  const missing = findMissingRelativeImportExtensions(apiFiles);
  assert.deepEqual(
    missing,
    [],
    `Found relative imports without explicit extensions reachable from api/: ${JSON.stringify(missing)}`
  );
});

test('all api/ modules load directly with Node (--experimental-strip-types) without a bundler', () => {
  const apiFiles = collectApiEntryFiles(path.resolve('api'));
  for (const absFile of apiFiles) {
    const relPath = path.relative(process.cwd(), absFile).replace(/\\/g, '/');
    const urlSpec = new URL(`file://${absFile}`).href;
    const res = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--input-type=module',
        '-e',
        `import(${JSON.stringify(urlSpec)}).then((mod) => { if (!mod || typeof mod.default !== 'function') throw new Error('Missing default handler export'); })`,
      ],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
      }
    );
    assert.equal(
      res.status,
      0,
      `Plain Node failed to load ${relPath} (exit ${res.status}):\n${res.stderr || res.stdout}`
    );
  }
});
