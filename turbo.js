// Module et poids issus des deux modèles locaux (entrainement/simd/assembler.mjs).
// Le cache de l'application mobile ne contient pas ce fichier de poids.
const url = 'models/turbo-v1.bin';
const digest = '64d53922168f0bbbf490924e22e943791da3b8c01cac8ad383fa0ca92142699b';

function parts(bytes) {
  const view = new DataView(bytes);
  const weights = 8 + view.getUint32(0, true);
  const layout = weights + view.getUint32(4, true);
  return {
    'net.wasm': new Uint8Array(bytes, 8, weights - 8),
    'net.bin': new Uint8Array(bytes, weights, layout - weights),
    'net.json': new Uint8Array(bytes, layout),
  };
}

export async function desktopBundle() {
  const cache = await caches.open('vesky');
  const valid = async bytes => {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') === digest;
  };
  const saved = await cache.match(url);
  let bytes = saved && await saved.arrayBuffer();
  if (!bytes || !await valid(bytes)) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(url, { signal: controller.signal, credentials: 'omit' });
      if (!response.ok) return null;
      bytes = await response.arrayBuffer();
    } finally { clearTimeout(timeout); }
    if (!await valid(bytes)) return null;
    await cache.put(url, new Response(bytes));
  }
  return WebAssembly.validate(parts(bytes)['net.wasm']) ? bytes : null;
}

export function createTurbo(bytes) {
  const files = parts(bytes);
  return engine(name => files[name]);
}

async function engine(load) {
  const [wasm, params, layout] = await Promise.all(['net.wasm', 'net.bin', 'net.json'].map(load));
  const meta = JSON.parse(new TextDecoder().decode(layout));
  const {
    instance: { exports: e },
  } = await WebAssembly.instantiate(wasm);
  const base = e.__heap_base.value;
  const start = base + params.byteLength;
  const reserve = (n) => {
    if (n > e.memory.buffer.byteLength) e.memory.grow(Math.ceil((n - e.memory.buffer.byteLength) / 65536));
  };
  reserve(start);
  new Uint8Array(e.memory.buffer, base, params.byteLength).set(new Uint8Array(params));
  return (name, buffer, h, w) => {
    const { peak, outputs } = meta[name],
      n = h * w,
      q = n / 1024;
    if (
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      w <= 0 ||
      h <= 0 ||
      w > 1920 ||
      h > 1920 ||
      q % 4 ||
      w % 32 ||
      h % 32 ||
      buffer.length !== 3 * n
    )
      throw Error('dimensions');
    reserve(start + 4 * q * peak);
    const x = new Float32Array(e.memory.buffer, start);
    for (let i = 0; i < n; i++) {
      x[i * 3] = buffer[i];
      x[i * 3 + 1] = buffer[n + i];
      x[i * 3 + 2] = buffer[n * 2 + i];
    }
    e[name](base, start, h, w);
    const result = {};
    for (const [key, [offset, c, stride]] of Object.entries(outputs)) {
      const len = n / (stride * stride);
      let data = x.subarray(offset * q, offset * q + len * c);
      if (name === 'centerface' && c === 2) {
        const copy = new Float32Array(len * 2);
        for (let i = 0; i < len; i++) {
          copy[i] = data[i * 2];
          copy[i + len] = data[i * 2 + 1];
        }
        data = copy;
      } else if (!key.startsWith('bbox')) {
        for (let i = 0; i < data.length; i++) data[i] = 1 / (1 + Math.exp(-data[i]));
      }
      for (const v of data) if (!Number.isFinite(v)) throw Error('Sortie non finie');
      result[key] = { data };
    }
    return result;
  };
}
export { engine };

// Marge expérimentale, sans garantie sur les autres décisions du suivi.
export function uncertain(name, out) {
  if (name === 'centerface') return out['537'].data.some((v) => Math.abs(v - 0.1) < 1e-5);
  for (const stride of [8, 16, 32]) {
    const cls = out['cls_' + stride].data,
      obj = out['obj_' + stride].data;
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(cls[i] * obj[i]);
      if (Math.abs(score - 0.15) < 1e-5 || Math.abs(score - 0.2) < 1e-5 || Math.abs(score - 0.3) < 1e-5)
        return true;
    }
  }
  return false;
}
