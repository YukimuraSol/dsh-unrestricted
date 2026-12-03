/**
 * Client build: src/client/*.tsx -> lib/client.js in the harness module-loader
 * shell (window.__ModuleLoader__.load({ id, factory })). React stays external
 * and arrives through the factory's `require`; everything else is inlined.
 *
 * ponytail: the wrapper is banner+footer rather than a rolldown plugin. It
 * reproduces the shipped artifact's shape, not its exact indentation.
 */
import { readFileSync } from 'node:fs'

const id = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).name

// The `module`/`exports` pair is the CJS preamble the loader factory provides;
// the cjs output format only emits the body, so the shell declares it here.
const banner = `window.__ModuleLoader__.load({
\tid: ${JSON.stringify(id)},
\tfactory: (require) => {
\t\tvar module = { exports: {} };
\t\tvar exports = module.exports;`
const footer = `\t\treturn module.exports;
\t}
});`

export default {
  entry: ['src/client/index.tsx'],
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  target: 'es2022',
  sourcemap: true,
  clean: false,
  dts: false,
  deps: { neverBundle: ['react', 'react-dom', 'react/jsx-runtime'] },
  outputOptions: {
    entryFileNames: 'client.js',
    chunkFileNames: 'client-[name].js',
  },
  banner,
  footer,
}
