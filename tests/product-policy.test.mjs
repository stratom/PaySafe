import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
test('active product code contains no provisional labels or source names', () => {
  const forbidden = /demo|mock|carcasa/i;
  function inspect(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) inspect(file);
      else if (/\.(?:tsx?|jsx?|css|html)$/.test(entry.name)) {
        assert.equal(forbidden.test(entry.name), false, `Provisional source name: ${file}`);
        assert.equal(forbidden.test(fs.readFileSync(file, 'utf8')), false, `Provisional label in ${file}`);
      }
    }
  }
  inspect(path.join(root, 'src'));
  assert.equal(forbidden.test(fs.readFileSync(path.join(root, 'index.html'), 'utf8')), false);
  assert.equal(forbidden.test(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).description), false);
});
