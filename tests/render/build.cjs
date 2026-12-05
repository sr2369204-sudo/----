const fs = require('fs');
const path = require('path');
const here = __dirname;
const root = path.resolve(here, '../..');
const babel = (name) => require(require.resolve(name, { paths: [root] }));
const targets = [
  ['src/features/reader/components/MushafPageViewer.tsx', 'MushafPageViewer.cjs'],
  ['src/features/reader/services/mushaf-page-markup.ts', 'mushaf-page-markup.cjs'],
  ['src/features/reader/assets/surah-name-art.ts', 'surah-name-art.cjs'],
  ['src/features/reader/assets/surah-header-art.ts', 'surah-header-art.cjs'],
  ['src/features/errors/friendly-error.ts', 'friendly-error.cjs'],
];
const map = {
  'react-native': '../stubs/react-native.cjs',
  'expo-file-system': '../stubs/expo-file-system.cjs',
  'react-native-webview': '../stubs/react-native-webview.cjs',
  '@/features/reader/services/mushaf-page-markup': './mushaf-page-markup.cjs',
  '@/features/reader/assets/surah-name-art': './surah-name-art.cjs',
  '@/features/reader/assets/surah-header-art': './surah-header-art.cjs',
  '@/features/errors/friendly-error': './friendly-error.cjs',
};
function build() {
  const out = path.join(here, '.build');
  fs.mkdirSync(out, { recursive: true });
  for (const [rel, name] of targets) {
    const file = path.join(root, rel);
    const res = babel('@babel/core').transformSync(fs.readFileSync(file, 'utf8'), {
      filename: file, babelrc: false, configFile: false,
      plugins: [
        [babel('@babel/plugin-transform-typescript'), { isTSX: rel.endsWith('.tsx'), allExtensions: true }],
        [babel('@babel/plugin-transform-react-jsx'), { runtime: 'automatic' }],
        babel('@babel/plugin-transform-modules-commonjs'),
      ],
    });
    const rewritten = res.code.replace(/require\("([^"]+)"\)/g, (match, spec) => {
      if (map[spec]) return 'require("' + map[spec] + '")';
      if (spec.startsWith('@/')) return 'require("./stubs/empty.cjs")';
      if (spec.startsWith('.')) {
        const resolved = path.resolve(path.dirname(file), spec).replace(/\.(ts|tsx)$/, '');
        const known = targets.find(([r]) => r.replace(/\.(ts|tsx)$/, '').endsWith(resolved.slice(root.length)));
        return known ? 'require("./' + known[1] + '")' : 'require("./stubs/empty.cjs")';
      }
      return match;
    });
    fs.writeFileSync(path.join(out, name), rewritten);
  }
  return out;
}
module.exports = { build, root };
