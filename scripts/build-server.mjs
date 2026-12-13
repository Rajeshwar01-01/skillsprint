import { build } from 'esbuild';
await build({ entryPoints: ['server/lambda.ts'], bundle: true, platform: 'node', target: 'node24', format: 'cjs', outfile: '.build/index.cjs', minify: true, sourcemap: false });
console.log('AWS Lambda bundle written to .build/index.cjs');
