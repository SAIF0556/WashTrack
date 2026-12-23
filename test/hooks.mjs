// Node module hooks for tests:
// - resolve extensionless relative imports (Metro style) by appending `.js`
// - load files under src/ and test/stubs/ as ES modules
// - swap native-only modules and the Supabase client for in-memory stubs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const srcDir = path.join(root, 'src') + path.sep;
const stubsDir = path.join(root, 'test', 'stubs');

const PACKAGE_STUBS = {
  'expo-sqlite': 'expo-sqlite.js',
  'react-native-get-random-values': 'empty.js',
};

const FILE_STUBS = {
  [path.join(root, 'src', 'lib', 'supabase.js')]: 'supabase.js',
};

const toUrl = (file) => pathToFileURL(file).href;

export async function resolve(specifier, context, nextResolve) {
  if (PACKAGE_STUBS[specifier]) {
    return { url: toUrl(path.join(stubsDir, PACKAGE_STUBS[specifier])), shortCircuit: true };
  }

  const isRelative = specifier.startsWith('./') || specifier.startsWith('../');
  if (isRelative && context.parentURL?.startsWith('file:')) {
    let target = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    if (!path.extname(target) && fs.existsSync(`${target}.js`)) target = `${target}.js`;
    if (FILE_STUBS[target]) target = path.join(stubsDir, FILE_STUBS[target]);
    return { url: toUrl(target), shortCircuit: true };
  }

  return nextResolve(specifier, context);
}

export async function load(url, context, nextLoad) {
  if (url.startsWith('file:')) {
    const file = fileURLToPath(url);
    if (file.startsWith(srcDir) || file.startsWith(stubsDir)) {
      return { format: 'module', source: fs.readFileSync(file, 'utf8'), shortCircuit: true };
    }
  }
  return nextLoad(url, context);
}
