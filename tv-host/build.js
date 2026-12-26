'use strict';
const path = require('node:path');
const { readFileSync } = require('node:fs');
const { buildSync } = require('esbuild');
const [output, platform] = process.argv.slice(2);
if (!output || (platform && platform !== 'linux')) throw new Error('Usage: node tv-host/build.js <output file> [linux]');
const linux = platform === 'linux';
// Each app ships just the JS file. Keep third-party notices in that file
// even when esbuild removes the source comments.
const notices = [path.join(__dirname, '../server/vendor/qrcode-generator.LICENSE')];
if (!linux) notices.push(path.resolve(require.resolve('bcryptjs'), '../../LICENSE'));
buildSync({ absWorkingDir: path.resolve(__dirname, '..'), entryPoints: ['tv-host/runtime.js'],
  minify: true, legalComments: 'inline',
  footer: { js: notices.map(file => '/*!\n' + readFileSync(file, 'utf8') + '\n*/').join('\n') },
  outfile: path.resolve(output), bundle: true, platform: 'browser', format: 'iife', target: 'es2021',
  alias: { 'node:crypto': path.join(__dirname, 'crypto-shim.js'), crypto: path.join(__dirname, 'crypto-shim.js'), 'node:fs': path.join(__dirname, 'fs-shim.js'),
    ...(linux && { bcryptjs: path.join(__dirname, 'linux/bcrypt.js') }) },
  inject: [path.join(__dirname, 'initialize.js')],
  define: { 'process.env.KIOSK_PCO_API_BASE': 'undefined', 'process.env.TV_HOST_LINUX': String(linux) } });
