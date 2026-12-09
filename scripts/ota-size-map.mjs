#!/usr/bin/env node
/**
 * Writes the size map the app reads to say how big an update is before anyone
 * downloads it: `{ "bundleBytes": 15366359, "assets": { "<key>": bytes } }`.
 *
 * Run against the directory `expo export` produced. Every asset file there is
 * named by the key the app sees in its update manifest, so the app can add up
 * only the files its device does not already hold.
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const directory = process.argv[2] ?? 'ota-export';

function directoryEntries(path) {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    return [];
  }
}

function bundleBytes(exportDirectory) {
  const root = join(exportDirectory, '_expo', 'static', 'js');
  let total = 0;
  for (const platform of directoryEntries(root)) {
    for (const file of directoryEntries(join(root, platform.name))) {
      if (file.isFile() && /\.(hbc|js)$/.test(file.name)) {
        total += statSync(join(root, platform.name, file.name)).size;
      }
    }
  }
  return total;
}

function assetSizes(exportDirectory) {
  const assets = {};
  for (const file of directoryEntries(join(exportDirectory, 'assets'))) {
    if (!file.isFile()) {
      continue;
    }
    const key = file.name.replace(/\.[^.]+$/, '');
    if (!key) {
      continue;
    }
    assets[key] = statSync(join(exportDirectory, 'assets', file.name)).size;
  }
  return assets;
}

const bundle = bundleBytes(directory);
const assets = assetSizes(directory);
if (bundle <= 0) {
  console.error(`No bundle found under ${directory}; the size map was not written.`);
  process.exit(1);
}
process.stdout.write(`${JSON.stringify({ bundleBytes: bundle, assets })}\n`);
