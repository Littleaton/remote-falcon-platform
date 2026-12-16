import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { SITE_CONFIG } from '../public/config.js';

const publicRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public');
const longDashPattern = /[\u2010-\u2015\u2212]|--/;

function collectStrings(value, path = 'SITE_CONFIG', result = []) {
  if (typeof value === 'string') {
    result.push({ path, value });
    return result;
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => collectStrings(item, `${path}[${index}]`, result));
    return result;
  }

  if (value && typeof value === 'object') {
    Object.entries(value).forEach(([key, item]) => collectStrings(item, `${path}.${key}`, result));
  }

  return result;
}

test('keeps long dashes and double hyphens out of site copy', async () => {
  const [html, app] = await Promise.all([
    readFile(resolve(publicRoot, 'index.html'), 'utf8'),
    readFile(resolve(publicRoot, 'app.js'), 'utf8')
  ]);

  const visibleHtml = html
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ');
  const metaCopy = [...html.matchAll(/<meta\b[^>]*\bcontent="([^"]*)"[^>]*>/gi)].map((match) => match[1]);
  const configCopy = collectStrings(SITE_CONFIG);

  assert.doesNotMatch(visibleHtml, longDashPattern);
  metaCopy.forEach((value) => assert.doesNotMatch(value, longDashPattern));
  configCopy.forEach(({ path, value }) => {
    assert.doesNotMatch(value, longDashPattern, `${path} contains a long dash or double hyphen`);
  });
  assert.doesNotMatch(app, /[\u2010-\u2015\u2212]/);
});
