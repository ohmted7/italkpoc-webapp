import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let codecReadyPromise = null;
let codecSandbox = null;

export function loadWasmCodec() {
  if (codecReadyPromise) return codecReadyPromise;

  codecReadyPromise = new Promise((resolve, reject) => {
    try {
      const codecoDir = path.resolve(__dirname, '../client/public/static/codeco');
      const tytJsPath = path.join(codecoDir, 'tyt.js');
      const codecoJsPath = path.join(codecoDir, 'codeco.js');

      const silentConsole = {
        log: () => {},
        warn: (...args) => console.warn('[WASM]', ...args),
        error: (...args) => console.error('[WASM]', ...args),
      };

      const sandbox = {
        require: (mod) => {
          if (mod === 'fs') return fs;
          if (mod === 'path') return path;
          throw new Error(`Unsupported require in WASM sandbox: ${mod}`);
        },
        process,
        console: silentConsole,
        Buffer,
        Uint8Array,
        Int8Array,
        Int16Array,
        Int32Array,
        Uint16Array,
        Uint32Array,
        Float32Array,
        Float64Array,
        ArrayBuffer,
        DataView,
        WebAssembly,
        TextEncoder,
        TextDecoder,
        Math,
        Date,
        setTimeout,
        clearTimeout,
        __dirname: codecoDir,
        __filename: tytJsPath,
      };

      sandbox.Module = {
        locateFile: (p) => path.join(codecoDir, p),
        onRuntimeInitialized: () => {
          codecSandbox = sandbox;
          resolve(sandbox);
        },
      };

      vm.createContext(sandbox);
      vm.runInContext(fs.readFileSync(tytJsPath, 'utf8'), sandbox);
      vm.runInContext(fs.readFileSync(codecoJsPath, 'utf8'), sandbox);
    } catch (err) {
      reject(err);
    }
  });

  return codecReadyPromise;
}

export function getCodec() {
  return codecSandbox;
}
