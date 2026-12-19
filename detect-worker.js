// Recherche des visages dans un fil d'exécution à part, pour utiliser plusieurs cœurs du téléphone.
// Tout reste dans le navigateur : ce fichier ne fait aucune requête en dehors du site.
import { createDetector, detectBoth, DETECTOR } from './detector.js';
import { createTurbo, uncertain } from './turbo.js';

let detect = null;
let turbo = null;

self.onmessage = async (e) => {
  const m = e.data;
  try {
    if (m.type === 'init') {
      detect = await createDetector(new URL('.', self.location.href).href);
      // Un essai à blanc : si la détection ne marche pas ici, on le sait tout de suite.
      await detect(new OffscreenCanvas(64, 64), 64, 64, 64, 0.5);
      await detect.center(new OffscreenCanvas(64, 64), 64, 64, 64, 0.5);
      self.postMessage({ type: 'ready', detector: DETECTOR });
    } else if (m.type === 'detect') {
      // Aucun chargement réseau ici. En cas d'échec la passe est recalculée
      // par ONNX Runtime sur le tenseur d'origine, y compris en mode nuit.
      if (m.bundle) {
        try { turbo = await createTurbo(m.bundle); }
        catch { turbo = null; }
      }
      let accelerated = 0, rechecks = 0;
      detect.turbo = m.turbo && turbo ? (name, buffer, h, w) => {
        if (!turbo || (h * w) % 4096) return null;
        try {
          const out = turbo(name, buffer, h, w);
          if (uncertain(name, out)) { rechecks++; return null; }
          accelerated++;
          return out;
        } catch { turbo = null; return null; }
      } : null;
      const boxes = await detectBoth(detect, m.bitmap, m.w, m.h, m.maxSide, m.minScore, m.small);
      m.bitmap.close();
      self.postMessage({ type: 'done', id: m.id, boxes, accelerated, rechecks });
    }
  } catch (err) {
    self.postMessage({ type: 'error', id: m.id, message: String((err && err.message) || err) });
  }
};
