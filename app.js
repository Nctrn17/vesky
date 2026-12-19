// vesky : masque les visages d'une vidéo ou d'une photo, entièrement dans le navigateur.
// Aucune requête réseau après le chargement de la page (voir aussi la politique de sécurité dans _headers).
import * as detector from './detector.js';
import { desktopBundle } from './turbo.js';

// Ouvert en http (certains navigateurs, comme Opera sur iPhone, ne passent pas tout seuls en https) : le navigateur
// coupe alors la copie hors ligne, l'export rapide et d'autres fonctions. On repart aussitôt sur l'adresse en https.
// www.vesky.fr : même chose vers vesky.fr, pour n'avoir qu'un seul site (une seule copie hors ligne, une seule app).
// Ancienne adresse de l'outil : on repart sur vesky.fr. Ce site-ci y est servi pendant la transition pour que les
// copies hors ligne déjà installées se mettent à jour et suivent (une redirection côté serveur les bloquerait).
const REDIRECT_OLD_HOST = true;
const OLD_HOST = REDIRECT_OLD_HOST && /^(www\.)?skred\.fr$/.test(location.hostname);
if (OLD_HOST || (location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) || location.hostname === 'www.vesky.fr') {
  const host = OLD_HOST ? 'vesky.fr' : location.host.replace(/^www\./, '');
  location.replace('https://' + host + location.pathname + location.search + location.hash);
}

const $ = (id) => document.getElementById(id);

// Deux détecteurs se partagent le travail. YuNet regarde l'image entière : il trouve les tout petits visages, mais il
// invente beaucoup de visages moyens et grands (affiches, feuillages, lanternes, flou de nuit). CenterFace regarde l'image
// réduite : il rate les visages minuscules, mais invente peu et rate moins de visages moyens et grands.
// De YuNet on ne garde donc que les cadres de moins de 4,5 % du petit côté de l'image (6 % sur une image très sombre, où
// CenterFace voit moins bien), à partir d'un score de 0,2 ; tout le reste vient de CenterFace, à partir de 0,2 aussi.
// Les tout petits cadres de CenterFace (moins de 3 % du petit côté) ne comptent qu'à partir de 0,25 : dans une foule, il
// en pose beaucoup de peu sûrs sur des nuques, des capuches ou le décor. Sans cette règle, une vraie vidéo de foule de
// jour en 720p passait de 11,8 % d'image noircie (YuNet seul) à 14 %, avec deux fois plus de masques ; avec, 11,7 %.
// Elle coûte des visages : sur le banc de nuit, 32 ratés au lieu de 26.
// Mesuré sur 65 vidéos réelles (entrainement/eval-reel.mjs) contre YuNet seul, avec la cadence de YUNET_EVERY : visages
// ratés de nuit 37 -> 32 sur 1 012, de jour 17 -> 15 sur 1 333 ; image noircie de nuit 22,7 % -> 14,6 %, de jour
// 22,0 % -> 18,5 %. Sur 3 226 photos de jour (WIDER FACE, entrainement/eval-centerface.py) : grands masques sans visage
// 386 -> 76, avec moins de visages ratés. Seul recul : sur des photos presque noires (DARK FACE), 62 visages ratés
// contre 42 sur 1 287.
const JUDGE = { score: 0.2, from: 0.045, darkFrom: 0.06, tinyFrom: 0.03, tinyScore: 0.25 };
// Version des cadres attendus de detector.js et de detect-worker.js. Le téléphone garde une copie de chaque fichier
// (sw.js) et, sur un réseau lent, peut servir une ancienne copie à côté d'un fichier neuf. Avec d'anciens cadres, judge
// ne garderait que les petits visages : mieux vaut un outil arrêté qu'une image où il manque des masques.
const DETECTOR = 3;
const MIN_SCORE = 0.3;        // en dessous, un petit visage de YuNet doit être vu deux fois de suite pour ouvrir un masque
const SMALL_SCORE = 0.2;      // score minimal d'un petit visage de YuNet : un petit carré posé à tort gêne peu
const RULE = { min: MIN_SCORE, small: SMALL_SCORE };
// YuNet sur l'image entière coûte le plus cher et ne sert plus qu'aux petits visages : sur une vidéo, il ne passe qu'une
// image sur deux, le suivi reliant ses cadres d'un passage au suivant. CenterFace passe sur toutes les images : le passer
// lui aussi une image sur deux ferait rater plus de visages (simulé hors ligne : un tiers de plus de nuit).
const YUNET_EVERY = 2;
const GROW = 1.3;             // chaque case est agrandie de 30 % autour du visage
const ANALYSIS_FPS = 30;      // images regardées par seconde de vidéo
const HOLD_FRAMES = 4;        // prolongement maximal de chaque côté, avant l'union des images voisines
const KEEP_SCORE = 0.15;      // un visage déjà suivi reste suivi même quand il devient très incertain
// Réglages du suivi d'un visage d'une image à l'autre.
const TRACK = {
  roundPadding: .06, // marge autour des détections avant arrondi, 0 garde les rectangles
  camera: true,     // compenser la translation commune lors du calcul de la marge
  stabilize: true,  // lisser les petits retraits des bords après le suivi
  gap: 20,          // un visage perdu moins de 20 images reste masqué pendant le trou
  match: 1.6,       // distance maximale entre deux images, en largeurs de visage
  lowMatch: 0.6,    // même chose pour une détection très incertaine
  // Taille maximale d'une détection incertaine qui prolonge un masque, en fois la dernière taille sûre. Mesuré sur
  // 36 vidéos réelles (entrainement/eval-reel.mjs) : surface masquée sans visage 20 % -> 16 % ; les 2 visages de plus laissés
  // visibles sur 1 012 n'étaient couverts que par hasard, par un pavé posé à côté.
  lowGrow: 1.5,
  hold: HOLD_FRAMES,  // images de masque ajoutées avant et après un visage
  adaptiveHold: true,
  unionMax: 4,      // une case couvrant 3 positions successives est gardée si elle ne dépasse pas 4 fois la plus grande
  minReach: 0.02,   // distance minimale tolérée (part du petit côté de l'image), pour les très petits visages
  // Essayé le 12/10/2026 et écarté : réunir en une seule case les cases d'une même image qui se recouvrent (une case par
  // visage). Banc vidéo réel de nuit, 180 images, 1 012 visages : actuel 65 cases par image, 37 ratés, 17,4 % de l'image
  // masquée sans visage ; réunion dès 50 % de recouvrement de la plus petite 23 cases, 35 ratés, 19,9 % ; dès 30 % 15, 31,
  // 22,9 % ; dès 15 % 12, 28, 25,0 %. Les cases en trop sont surtout des suivis distincts empilés, invisibles une fois en
  // noir ; la réunion couvre en plus les coins vides entre elles et fait de gros pavés dans les foules.
};
const DET_SIDE_DEEP = 1920;   // taille de l'image analysée (plus grand côté)
const DET_SIDE = 1280;        // avec l'option « aller plus vite »
const MAX_SIDE = 1920;        // plus grand côté de la vidéo produite
const MAX_SIDE_PHOTO = 4096;

const VERSION = '2026-12-19.3';   // affichée en bas de page, pour savoir quelle version tourne sur un téléphone
let turboBundle = null;
const DEBUG = location.hostname === 'localhost' || new URLSearchParams(location.search).has('debug');

const hasRVFC = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

const video = $('src');
const view = $('view');
const vctx = view.getContext('2d');
const work = document.createElement('canvas');
const wctx = work.getContext('2d');
const preview = document.createElement('canvas');
const pctx = preview.getContext('2d');

const S = {
  runners: [], parallel: 0,
  kind: 'video',    // 'video' ou 'photo'
  img: null,
  W: 0, H: 0, duration: 0, fps: 30, srcFps: 30,
  // Horloge : partout dans l'app, t va de 0 à duration. Le fichier, lui, peut avoir une horloge qui ne démarre pas
  // à 0 (vidéo recoupée, montée, transférée) : start est l'heure du fichier qui correspond à t = 0, et first
  // l'instant t de sa première image. Sans ces deux valeurs, les masques tomberaient à côté des visages.
  start: 0, first: 0,
  tracks: [],       // un suivi par visage : { id, dets: Map(image -> cadre), off: retraits faits à la main (isOff) }
  frames: [],       // pour chaque image, les cases à dessiner : [{ x, y, w, h, track }] en pixels
  manual: [],       // masques ajoutés à la main : [{ id, cx, cy, size, t0, t1 }]
  sel: null,        // masque sélectionné : { manual } ou { track }
  nextId: 1,
  t: 0,
  style: 'noir',     // 'decor' seulement pour une photo (styleDefaults)
  emoji: '😶',
  keepAudio: true,
  job: null,        // tâche en cours (analyse ou création), annulable
  playing: false,
  file: null,       // fichier d'origine, relu directement par l'export rapide
  fast: false,      // export rapide possible (WebCodecs) : sinon, enregistrement à vitesse normale
  srcUrl: null,
  resultUrl: null,
  resultFile: null,
  audioCtx: null,
  audioNode: null,
  wake: null,
  scanMs: 0,
  seekFallbacks: 0, // images reprises une par une après la lecture en continu
  detectMs: 0, detectCount: 0,
  raw: [],          // détections brutes, image par image
  reviewMoves: null,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const secs = (t) => t.toFixed(1).replace('.', ',') + ' s';
const isPhoto = () => S.kind === 'photo';
const isSure = (d) => d.sure;
function iou(a, b) {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return ix * iy / (a.w * a.h + b.w * b.h - ix * iy);
}
// Décide quels cadres d'une image sont gardés, et lesquels sont assez sûrs pour ouvrir un masque (voir JUDGE).
function judge(boxes) {
  const short = Math.min(S.W, S.H);
  const center = boxes.filter((b) => b.cf && (b.w / short >= JUDGE.tinyFrom || b.s >= JUDGE.tinyScore));
  for (const c of center) c.sure = c.s >= JUDGE.score;
  // De YuNet : les petits cadres seulement, sauf ceux qui doublent un visage sûr de CenterFace.
  const small = boxes.filter((d) => !d.cf && d.w / short < (d.dk ? JUDGE.darkFrom : JUDGE.from) && !center.some((c) => c.sure && iou(c, d) > 0.3));
  for (const d of small) {
    d.sure = d.s >= RULE.small;
    d.weak = d.sure && d.s < RULE.min;   // petit visage peu sûr : à confirmer (buildTracks)
  }
  const kept = center.concat(small);
  // Les grands cadres YuNet écartés du suivi peuvent signaler un visage
  // voisin. Ils servent seulement à conserver la marge temporelle initiale.
  kept.guards = boxes.filter(b => !b.cf && b.s >= MIN_SCORE);
  return kept;
}

/* ---------- Écrans ---------- */

function show(step) {
  for (const s of ['home', 'scan', 'review', 'export', 'done']) $('s-' + s).hidden = s !== step;
  const host = { scan: $('scanFrame'), review: $('stage'), export: $('exportFrame') }[step];
  if (host && view.parentNode !== host) host.prepend(view);
  window.scrollTo(0, 0);
}

function fail(el, msg) {
  el.textContent = msg;
  el.hidden = false;
}

/* ---------- App Android ---------- */

// Dans l'app Android (dossier android/), la page tourne dans une WebView sans accès à internet.
// L'app y place l'objet veskyAndroid : la page lui confie ce que le navigateur faisait seul
// (enregistrer dans la galerie, partager, garder l'écran allumé, recevoir un fichier partagé).
const ANDROID = window.veskyAndroid || null;
let androidCaps = { ab: false };
const androidWaiting = [];
if (ANDROID) {
  ANDROID.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    const i = androidWaiting.findIndex((w) => w.types.includes(m.t));
    if (i >= 0) androidWaiting.splice(i, 1)[0].resolve(m);
  };
}
function androidAsk(msg, types) {
  return new Promise((resolve) => {
    androidWaiting.push({ types, resolve });
    ANDROID.postMessage(JSON.stringify(msg));
  });
}
async function androidHello() {
  androidCaps = await androidAsk({ t: 'hello' }, ['hello']);
}
// Remet un fichier à l'app, par morceaux de 1 Mo. Réponse : 'saved', 'shared' ou 'error'.
// Un transfert à la fois : l'app n'a qu'un fichier de réception, et l'enregistrement démarre tout seul
// à la fin de l'export, pendant qu'on peut déjà toucher « Partager ».
let androidQueue = Promise.resolve();
function androidSend(file, action) {
  const run = androidQueue.then(() => androidSendNow(file, action));
  androidQueue = run.catch(() => {});
  return run;
}
async function androidSendNow(file, action) {
  ANDROID.postMessage(JSON.stringify({ t: 'begin', name: file.name, type: file.type, action }));
  const CHUNK = 1 << 20;
  for (let o = 0; o < file.size; o += CHUNK) {
    const buf = await file.slice(o, o + CHUNK).arrayBuffer();
    if (androidCaps.ab) ANDROID.postMessage(buf);
    else {
      const bytes = new Uint8Array(buf);
      let s = '';
      for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
      ANDROID.postMessage(JSON.stringify({ t: 'chunk64', d: btoa(s) }));
    }
  }
  return (await androidAsk({ t: 'end' }, ['saved', 'shared', 'error'])).t;
}

async function keepAwake(on) {
  if (ANDROID) { ANDROID.postMessage(JSON.stringify({ t: 'awake', on })); return; }
  try {
    if (on && navigator.wakeLock) S.wake = await navigator.wakeLock.request('screen');
    if (!on && S.wake) { await S.wake.release(); S.wake = null; }
  } catch { /* pas grave */ }
}

/* ---------- Chargement du détecteur (fichiers hébergés sur le site) ---------- */

// La recherche tourne dans plusieurs fils d'exécution (un par cœur disponible, 3 au plus).
// Si le navigateur ne le permet pas, elle tourne dans la page, plus lentement.
function startWorker() {
  return new Promise((resolve) => {
    let w;
    try { w = new Worker('detect-worker.js', { type: 'module' }); } catch { resolve(null); return; }
    const pending = new Map();
    let nextId = 1, broken = null, sentTurbo = false;
    const giveUp = setTimeout(() => { w.terminate(); resolve(null); }, 20000);
    // Fil tombé en panne une fois lancé : les analyses en attente échouent tout de suite (l'analyse s'arrête
    // avec un message) au lieu de rester suspendues, et celles qui suivent aussi.
    // Le fil est retiré de la liste ; si c'était le dernier, la recherche reprend dans la page pour le fichier suivant.
    const breakDown = (why) => {
      if (!broken) {
        broken = new Error(why);
        const i = S.runners.indexOf(runner);
        if (i >= 0 && S.runners.length > 1) S.runners.splice(i, 1);
        else if (i >= 0) localRunner().then((r) => { const j = S.runners.indexOf(runner); if (j >= 0) S.runners[j] = r; }, () => {});
      }
      w.terminate();
      for (const p of pending.values()) { clearTimeout(p.timer); p.ko(broken); }
      pending.clear();
    };
    // Une page restée en arrière-plan est gelée par le téléphone, fil compris : à son retour, le délai serait
    // déjà dépassé. On ne compte donc que le temps passé à l'écran.
    let shownAt = performance.now();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) shownAt = performance.now(); });
    const watch = (id) => setTimeout(() => {
      const p = pending.get(id);
      if (!p) return;
      if (document.hidden || performance.now() - shownAt < 60000) p.timer = watch(id);
      else breakDown('fil muet');
    }, 60000);
    const runner = {
      stop: () => w.terminate(),
      detect: (bitmap, maxSide, small, turbo = false) => new Promise((ok, ko) => {
        if (broken) { bitmap.close(); ko(broken); return; }
        const id = nextId++;
        // Un fil tué sans prévenir (mémoire du téléphone saturée) ne répond plus jamais.
        pending.set(id, { ok, ko, timer: watch(id) });
        const bundle = turbo && !sentTurbo ? turboBundle : null;
        w.postMessage({ type: 'detect', id, bitmap, w: bitmap.width, h: bitmap.height, maxSide, minScore: KEEP_SCORE, small, turbo, bundle }, [bitmap]);
        if (bundle) sentTurbo = true;
      }),
    };
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'ready') { clearTimeout(giveUp); if (m.detector === DETECTOR) resolve(runner); else { w.terminate(); resolve(null); } return; }   // fil d'une autre version : on s'en passe
      const p = pending.get(m.id);
      if (m.type === 'error' && !p) { if (window.diag) window.diag('worker erreur : ' + m.message); clearTimeout(giveUp); resolve(null); breakDown('fil en panne'); return; }
      if (!p) return;
      pending.delete(m.id);
      clearTimeout(p.timer);
      if (m.type === 'done') {
        if (DEBUG) {
          S.turboPasses += m.accelerated || 0;
          S.turboRechecks += m.rechecks || 0;
        }
        p.ok(m.boxes);
      } else p.ko(new Error(m.message));
    };
    w.onerror = (e) => { if (window.diag) window.diag(`worker onerror : ${e.message} ${e.filename}:${e.lineno}`); clearTimeout(giveUp); resolve(null); breakDown('fil en panne'); };
    w.postMessage({ type: 'init' });
  });
}

async function localRunner() {
  const detect = await detector.createDetector(new URL('.', location.href).href);
  return {
    detect: async (bitmap, maxSide, small) => {
      const boxes = await detector.detectBoth(detect, bitmap, bitmap.width, bitmap.height, maxSide, KEEP_SCORE, small);
      bitmap.close();
      return boxes;
    },
  };
}

// Export rapide : la bibliothèque Mediabunny (servie par le site) lit le fichier d'origine image par image
// et réécrit un MP4 avec l'encodeur du téléphone (WebCodecs), sans attendre que la vidéo défile.
// Elle est chargée dès le départ, pour qu'aucune requête ne parte une fois le fichier choisi.
let MB = null;

// Sur Android, fermer le décodeur vidéo abîme les images qu'il a déjà rendues et qui attendent encore d'être
// dessinées : elles montrent toutes la même image. Mediabunny le ferme dès la fin du fichier, alors que les
// dernières images sont encore en file : la fin de la vidéo exportée restait figée et les masques, eux, continuaient
// de bouger, à côté des visages. La fermeture attend donc que toutes les images du décodeur (et leurs copies)
// soient rendues. releaseDecoders() ferme ce qui reste une fois l'export terminé.
const waitingDecoders = new Set();
function releaseDecoders() {
  for (const close of waitingDecoders) close();
  waitingDecoders.clear();
}
function guardDecoderFrames() {
  if (window.veskyDecoderGuard) return;
  window.veskyDecoderGuard = true;
  const Decoder = window.VideoDecoder, Frame = window.VideoFrame;
  const owner = new WeakMap();   // image -> état du décodeur qui l'a rendue
  const closeDecoder = Decoder.prototype.close, closeFrame = Frame.prototype.close, cloneFrame = Frame.prototype.clone;
  const adopt = (frame, state) => { owner.set(frame, state); state.alive++; };
  window.VideoDecoder = class extends Decoder {
    constructor(init) {
      const state = { alive: 0, finish: null };
      super({ ...init, output: (frame) => { adopt(frame, state); init.output(frame); } });
      state.decoder = this;
      this.veskyState = state;
    }
    close() {
      const state = this.veskyState;
      if (!state.alive) { closeDecoder.call(this); return; }
      state.finish = () => { state.finish = null; if (this.state !== 'closed') closeDecoder.call(this); };
      waitingDecoders.add(state.finish);
    }
  };
  Frame.prototype.close = function () {
    const state = owner.get(this);
    closeFrame.call(this);
    if (!state) return;
    owner.delete(this);
    if (--state.alive === 0 && state.finish) { waitingDecoders.delete(state.finish); state.finish(); }
  };
  Frame.prototype.clone = function () {
    const copy = cloneFrame.call(this), state = owner.get(this);
    if (state) adopt(copy, state);
    return copy;
  };
  // Une image construite à partir d'une autre partage la même mémoire : elle compte aussi.
  window.VideoFrame = new Proxy(Frame, {
    construct(target, args) {
      const made = new target(...args), state = args[0] instanceof Frame ? owner.get(args[0]) : null;
      if (state) adopt(made, state);
      return made;
    },
  });
}

async function loadFastExport() {
  if (new URLSearchParams(location.search).has('lent')) return;
  if (!('VideoEncoder' in window) || !('VideoDecoder' in window)) return;
  try {
    guardDecoderFrames();
    MB = await import('./vendor/mediabunny/mediabunny.min.mjs');
    // Pas MB.canEncode : il ouvre l'encodeur vidéo du téléphone pour essayer et ne le referme pas. Tant que le
    // téléphone ne l'a pas libéré, la première vidéo choisie peut être refusée. Ici, on demande sans rien ouvrir.
    S.fast = (await VideoEncoder.isConfigSupported({ codec: 'avc1.42001f', width: 1280, height: 720, bitrate: 4e6 })).supported === true;
  } catch (e) {
    console.error(e);
  }
}

// Copie du site sur le téléphone (sw.js), pour marcher sans réseau. On attend qu'elle soit finie avant
// d'autoriser le choix d'un fichier : ainsi, plus aucune requête ne part une fois le fichier choisi.
// Exception, sur un réseau saturé : la vérification de sw.js par le navigateur peut être encore en route (voir plus bas).
async function keepOffline() {
  if (!('serviceWorker' in navigator)) return;
  try {
    // L'enregistrement fait vérifier sw.js en ligne par le navigateur. Si la copie est déjà là (elle sert cette page),
    // on n'attend cette vérification que 3 secondes : sur un réseau saturé, elle bloquait le choix du fichier.
    const ready = navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready);
    ready.catch(() => {});
    await Promise.race([ready, sleep(navigator.serviceWorker.controller ? 3000 : 15000)]);
  } catch (e) {
    console.error(e);
  }
}

// Fichier partagé depuis la galerie (Android, application installée) : sw.js l'a reçu et nous le remet.
// Dans l'app Android, c'est l'app qui l'a reçu : elle le sert à l'adresse /__partage/.
async function sharedFile() {
  if (ANDROID) {
    if (!androidCaps.shared) return null;
    try {
      const blob = await (await fetch('/__partage/fichier')).blob();
      return new File([blob], androidCaps.shared, { type: androidCaps.sharedType || blob.type });
    } catch {
      return null;
    } finally {
      ANDROID.postMessage(JSON.stringify({ t: 'partageLu' }));
    }
  }
  if (!new URLSearchParams(location.search).has('partage')) return null;
  history.replaceState(null, '', location.pathname);
  const sw = navigator.serviceWorker && navigator.serviceWorker.controller;
  if (!sw) return null;
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = (e) => resolve(e.data instanceof File ? e.data : null);
    sw.postMessage({ type: 'partage' }, [ch.port2]);
    setTimeout(() => resolve(null), 3000);
  });
}

async function init() {
  const stale = detector.DETECTOR !== DETECTOR;
  try {
    if (stale) throw new Error('detector.js : autre version');
    const cores = navigator.hardwareConcurrency || 2;
    // Sur iPhone, Safari donne peu de mémoire à une page : chaque moteur de détection en réserve une part,
    // au-delà de deux le démarrage échoue (« Out of memory »), surtout sur les modèles anciens.
    const ua = navigator.userAgent;
    const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    const wanted = clamp(cores - 1, 1, ios ? 2 : 3);
    const noWorkers = new URLSearchParams(location.search).has('simple');
    const desktop = !ANDROID && !ios && !navigator.userAgentData?.mobile &&
      !/Android|Mobile|Tablet|Silk|Kindle/i.test(ua) && /Windows|Macintosh|Linux|CrOS/.test(ua);
    const option = $('turbo');
    if (option) option.checked = false;
    // Détecteur, export rapide et copie hors ligne se préparent en même temps ; le choix d'un fichier n'est permis
    // qu'une fois les trois prêts, pour qu'aucune requête ne parte ensuite.
    const [workers, bundle] = await Promise.all([
      noWorkers ? [] : Promise.all(Array.from({ length: wanted }, startWorker)).then((w) => w.filter(Boolean)),
      desktop && option && !noWorkers ? desktopBundle().catch(() => null) : null,
      loadFastExport(),
      ANDROID ? androidHello() : keepOffline(),
    ]);
    S.runners = workers.length ? workers : [await localRunner()];
    // Safari garde la page quittée en mémoire, moteurs compris : un rechargement doublerait la mémoire prise.
    // On arrête les moteurs en quittant la page ; si Safari la ressort de sa mémoire, on la recharge.
    addEventListener('pagehide', () => { for (const r of S.runners) if (r.stop) r.stop(); });
    addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
    S.parallel = workers.length;
    if (bundle && workers.length) {
      turboBundle = bundle;
      option.disabled = false;
      $('turboOption').hidden = false;
    }
    $('file').disabled = false;
    $('pickLabel').removeAttribute('aria-disabled');
    $('pickText').innerHTML = matchMedia('(pointer: fine)').matches ? 'Glisse une vidéo ou une photo,<br>ou clique pour choisir' : 'Choisir une vidéo<br>ou une photo';
    $('footNote').textContent = matchMedia('(pointer: fine)').matches ? 'Rien ne quitte ton ordinateur.' : 'Rien ne quitte ton téléphone.';
    let file = await sharedFile();
    // Essai sur un téléphone de test (adresse avec ?essai) : la vidéo de test du site, sans passer par le sélecteur.
    if (!file && new URLSearchParams(location.search).has('essai')) {
      try { file = new File([await (await fetch('t.mov', { cache: 'no-store' })).blob()], 'essai.mov', { type: 'video/quicktime' }); } catch { file = null; }
    }
    if (file) loadFile(file);
  } catch (e) {
    console.error(e);
    if (window.diag) window.diag('init échoue : ' + (e && e.message) + ' | ' + String(e && e.stack).slice(0, 300));
    $('pickText').textContent = 'Outil indisponible';
    fail($('homeError'), stale ? 'Une mise à jour de vesky est en cours. Recharge la page dans un instant.' : "L'outil n'a pas pu se charger sur ce navigateur. Essaie avec Chrome ou Safari à jour.");
  }
}

/* ---------- Lecture du fichier d'origine ---------- */

function once(target, ok, bad, ms) {
  return new Promise((resolve, reject) => {
    const done = (fn, v) => { target.removeEventListener(ok, onOk); if (bad) target.removeEventListener(bad, onBad); fn(v); };
    const onOk = () => done(resolve);
    const onBad = () => done(reject, new Error(bad));
    target.addEventListener(ok, onOk);
    if (bad) target.addEventListener(bad, onBad);
    if (ms) setTimeout(() => done(reject, new Error('timeout')), ms);
  });
}

// Place la vidéo à l'instant t et attend que l'image soit vraiment disponible.
// Renvoie false si le navigateur n'a pas confirmé le déplacement dans le délai : l'image affichée
// est alors peut-être encore l'ancienne, et ne doit servir ni à l'analyse ni à l'export.
function seekTo(t, ms = 3000) {
  return new Promise((resolve) => {
    let seeked = false, framed = false, finished = false;
    const fin = (ok) => { if (!finished) { finished = true; video.removeEventListener('seeked', onSeeked); resolve(ok); } };
    const onSeeked = () => {
      seeked = true;
      if (framed) fin(true); else setTimeout(() => fin(true), 15);
    };
    video.addEventListener('seeked', onSeeked);
    if (hasRVFC) video.requestVideoFrameCallback(() => { framed = true; if (seeked) fin(true); });
    setTimeout(() => fin(false), ms);
    video.currentTime = t + S.start;
  });
}
// Pour l'analyse et l'export : un déplacement lent a droit à un second essai, puis on abandonne.
const seekSure = async (t) => (await seekTo(t, 10000)) || seekTo(t, 10000);

async function measureFps() {
  if (!hasRVFC) return 30;
  const times = [];
  let stop = false;
  const cb = (_, meta) => {
    times.push(meta.mediaTime);
    if (!stop) video.requestVideoFrameCallback(cb);
  };
  video.requestVideoFrameCallback(cb);
  video.muted = true;
  try { await video.play(); } catch { return 30; }
  const t0 = performance.now();
  while (times.length < 14 && performance.now() - t0 < 1500) await sleep(30);
  stop = true;
  video.pause();
  const deltas = [];
  for (let i = 1; i < times.length; i++) if (times[i] > times[i - 1]) deltas.push(times[i] - times[i - 1]);
  if (deltas.length < 4) return 30;
  deltas.sort((a, b) => a - b);
  const fps = 1 / deltas[deltas.length >> 1];
  return Number.isFinite(fps) ? fps : 30;
}

const drawSource = (ctx) => ctx.drawImage(isPhoto() ? S.img : video, 0, 0, S.W, S.H);
const frameTime = (i) => Math.min((i + 0.5) / S.fps, Math.max(0, S.duration - 0.001));
const frameIndex = (t) => clamp(Math.floor(t * S.fps), 0, Math.max(0, S.frames.length - 1));

// Numéro du dernier fichier choisi. Rien ne s'affiche pendant qu'un fichier se charge (sur iPhone, parfois plusieurs
// secondes) : si un autre est choisi entre-temps, le premier chargement s'arrête. Sinon les deux continuaient sur la
// même vidéo, et l'horloge du premier fichier (S.first, S.duration) pouvait rester : masques bien placés pendant la
// vérification, mais décalés dans le fichier produit.
let loading = 0;

async function loadFile(file) {
  if (window.diag) window.diag('loadFile ' + file.type + ' ' + file.size);
  const load = ++loading;
  resetAll();
  $('homeError').hidden = true;
  S.kind = file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/i.test(file.name) ? 'photo' : 'video';
  styleDefaults();
  // Firefox sur Android lit la vidéo mais n'en donne que du gris à la page, et n'a pas WebCodecs pour la relire
  // autrement : on le dit tout de suite plutôt qu'après une analyse qui ne verrait rien.
  if (!isPhoto() && /Android/.test(navigator.userAgent) && /Firefox\//.test(navigator.userAgent) && !('VideoDecoder' in window)) {
    if (window.diag) window.diag('vidéo refusée : Firefox Android sans WebCodecs');
    fail($('homeError'), "Firefox sur Android ne sait pas traiter les vidéos. Ouvre vesky.fr avec Chrome. Les photos, elles, marchent ici.");
    return;
  }
  S.file = file;
  S.srcUrl = URL.createObjectURL(file);
  let w, h;
  try {
    if (isPhoto()) {
      const img = await createImageBitmap(file);   // tient compte du sens de la photo (portrait ou paysage)
      if (load !== loading) { img.close(); return; }
      S.img = img;
      w = S.img.width;
      h = S.img.height;
      S.duration = 0;
    } else {
      video.src = S.srcUrl;
      await once(video, 'loadedmetadata', 'error', 20000);
      if (load !== loading) return;
      S.start = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      // Sur iPhone, Safari lit l'en-tête puis s'arrête : il ne décode aucune image tant qu'on ne lui demande pas
      // un instant précis ou la lecture. On lui demande le tout début ; s'il ne répond pas, une lecture éclair.
      if (video.readyState < 2) {
        const frame = once(video, 'loadeddata', 'error', 20000);
        video.currentTime = S.start + 0.001;
        const late = setTimeout(() => {
          if (video.readyState < 2) video.play().then(() => { video.pause(); video.currentTime = S.start; }).catch(() => {});
        }, 3000);
        await frame.finally(() => clearTimeout(late));
        if (load !== loading) return;
      }
      if (!Number.isFinite(video.duration)) {
        // Certains fichiers n'annoncent pas leur durée : on force le navigateur à la chercher.
        video.currentTime = 1e7;
        await once(video, 'durationchange', null, 5000).catch(() => {});
        if (load !== loading) return;
      }
      if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('illisible');
      w = video.videoWidth;
      h = video.videoHeight;
      S.duration = video.duration;
      if (window.diag) window.diag(`lu ${w}x${h} ${S.duration}s fast=${S.fast}`);
      if (window.diag) { await diagProbe(); if (load !== loading) return; }
      // L'export rapide lit le fichier lui-même : si sa fin tombe plus tard que ce qu'annonce le navigateur,
      // on analyse jusque-là. Analyser un peu trop loin ne coûte rien, pas assez laisserait des images sans masque.
      if (S.fast) {
        try {
          const input = new MB.Input({ source: new MB.BlobSource(file), formats: MB.ALL_FORMATS });
          const track = await input.getPrimaryVideoTrack();
          if (track) {
            const end = await track.computeDuration(), first = await track.getFirstTimestamp();
            if (load === loading) {
              S.duration = Math.max(S.duration, end - S.start);
              S.first = Math.max(0, first - S.start);
            }
          }
          input.dispose();
        } catch { /* le navigateur seul fera foi */ }
        if (load !== loading) return;
      }
    }
    if (!w || !h) throw new Error('illisible');
  } catch (e) {
    if (load !== loading) return;   // un autre fichier a été choisi entre-temps : c'est lui qui compte
    if (window.diag) window.diag('échec lecture : ' + (e && e.message));
    fail($('homeError'), IN_APP
      ? `Le navigateur de ${IN_APP} n'arrive pas à lire ce fichier. Touche ⋯ en haut à droite, puis « Ouvrir dans le navigateur » ou « dans Safari », et réessaie.`
      : "Ton navigateur n'arrive pas à lire ce fichier. Essaie avec un autre, ou enregistre-le dans un autre format.");
    return;
  }

  const k = Math.min(1, (isPhoto() ? MAX_SIDE_PHOTO : MAX_SIDE) / Math.max(w, h));
  S.W = Math.round(w * k / 2) * 2;
  S.H = Math.round(h * k / 2) * 2;
  for (const c of [view, work, preview]) { c.width = S.W; c.height = S.H; }

  if (window.diag) window.diag('analyse');
  show('scan');
  $('scanBar').style.height = '0';
  $('scanText').textContent = '0%';
  await scan();
}

/* ---------- Analyse : la vidéo est regardée 30 fois par seconde ---------- */

async function scan() {
  const job = { cancelled: false };
  S.job = job;
  await keepAwake(true);

  // On regarde 30 images par seconde. Une vidéo à 60 images par seconde est regardée une image sur deux :
  // les masques couvrent quand même toutes les images, puisqu'ils débordent de plusieurs images autour de chaque visage.
  S.srcFps = isPhoto() ? 1 : await measureFps();
  S.fps = isPhoto() ? 1 : ANALYSIS_FPS;
  const total = isPhoto() ? 1 : Math.max(1, Math.ceil(S.duration * S.fps));
  const side = !isPhoto() && $('fast').checked ? DET_SIDE : DET_SIDE_DEEP;
  const turbo = !isPhoto() && !!turboBundle && $('turbo').checked;
  if (DEBUG) { S.turboPasses = 0; S.turboRechecks = 0; }
  // some() saute les cases vides des tableaux creux. Remplir toutes les cases pour contrôler chaque image.
  const results = new Array(total).fill(null);
  const submitted = new Uint8Array(total);
  const started = performance.now();
  S.seekFallbacks = 0;
  S.detectMs = 0;
  S.detectCount = 0;
  S.found = [];

  // Les images sont distribuées aux fils d'exécution libres, au fur et à mesure.
  const free = [...S.runners], waiting = [];
  const acquire = () => (free.length ? Promise.resolve(free.pop()) : new Promise((r) => waiting.push(r)));
  const tasks = [];
  let done = 0, error = null;
  const release = (r) => { if (waiting.length) waiting.shift()(r); else free.push(r); };

  const progress = () => {
    const pct = Math.floor(done / total * 100);
    $('scanBar').style.height = pct + '%';
    $('scanText').textContent = pct + '%';
  };
  // Aperçu : une image avec ses visages masqués, de temps en temps.
  let shown = null;
  const keepForPreview = (canvas) => { if (!shown) { pctx.drawImage(canvas, 0, 0); shown = canvas; } };
  const showPreview = (canvas, boxes) => {
    if (canvas !== shown) return;
    vctx.drawImage(preview, 0, 0);
    const rects = boxes.filter(isSure).map(grow);
    const greys = S.style === 'decor' && rects.length ? decorGreys(vctx, rects, rects) : null;
    vctx.fillStyle = '#000';
    rects.forEach((b, k) => {
      if (greys) vctx.fillStyle = greys[k];
      vctx.fillRect(b.x, b.y, b.w, b.h);
    });
    shown = null;
  };
  // Certains navigateurs (Firefox sur des téléphones Xiaomi) lisent la vidéo mais n'en recopient que du gris :
  // l'analyse ne verrait aucun visage. On vérifie qu'au moins une image n'est pas d'une seule couleur.
  let sawPicture = isPhoto();
  const tiny = Object.assign(document.createElement('canvas'), { width: 32, height: 32 });
  const tctx = tiny.getContext('2d', { willReadFrequently: true });
  const checkPicture = (canvas) => {
    tctx.drawImage(canvas, 0, 0, 32, 32);
    const d = tctx.getImageData(0, 0, 32, 32).data;
    let lo = 255, hi = 0;
    for (let p = 0; p < d.length; p += 4) { const l = (d[p] * 3 + d[p + 1] * 6 + d[p + 2]) / 10; if (l < lo) lo = l; if (l > hi) hi = l; }
    if (hi - lo > 24) sawPicture = true;
  };
  // Analyse une image (déjà dessinée sur `canvas`) et range le résultat pour les images i à j.
  const sendFrame = async (canvas, i, j) => {
    submitted.fill(1, i, j + 1);
    if (!sawPicture) checkPicture(canvas);
    // Copie immédiate : en lecture continue, la toile repasse dans la réserve et peut recevoir une image plus récente
    // pendant qu'on attend un fil libre. Le résultat aurait alors été rangé à l'instant de l'ancienne image.
    const shot = createImageBitmap(canvas).catch(e => { error = e; return null; });
    const runner = await acquire();
    const bitmap = await shot;
    if (!bitmap || job.cancelled || error) { release(runner); bitmap?.close(); return; }
    const t0 = performance.now();
    // YuNet : sur les images de rang pair, pour que le résultat ne dépende pas de l'ordre d'arrivée des images, et sur
    // toute image qui en sert plusieurs (vidéo de moins de 30 images par seconde), déjà plus espacées dans le temps.
    const small = isPhoto() || i % YUNET_EVERY === 0 || j > i;
    tasks.push(runner.detect(bitmap, side, small, turbo).then((found) => {
      if (DEBUG) S.found.push({ found: found.map((b) => ({ ...b })), i, j, small });   // pour window.vesky.rejudge
      const boxes = judge(found);
      boxes.small = small;   // YuNet est passé sur cette image (voir linkPasses)
      for (const b of boxes) b.at = i;   // première image servie par cette analyse
      S.detectMs += performance.now() - t0;
      S.detectCount++;
      for (let k = i; k <= j; k++) if (!results[k]) { results[k] = boxes; done++; }
      showPreview(canvas, boxes);
      progress();
    }, (e) => { error = e; }).finally(() => release(runner)));
  };

  const submit = (canvas, i, j) => sendFrame(canvas, i, j).catch(e => { error = e; });
  if (!isPhoto()) await scanByPlayback(job, total, submit, keepForPreview, () => error);
  if (window.diag) window.diag(`lecture en continu finie : ${((performance.now() - started) / 1000).toFixed(1)} s, ${submitted.reduce((sum, n) => sum + n, 0)}/${total} images envoyées`);
  // Le reste (tout, si la lecture en continu n'est pas possible) : image par image, en se positionnant sur chacune.
  for (let i = 0; i < total && !job.cancelled && !error; i++) {
    if (submitted[i]) continue;
    if (!isPhoto()) {
      if (!await seekSure(frameTime(i))) { error = new Error('déplacement impossible à ' + frameTime(i).toFixed(2) + ' s'); break; }
      S.seekFallbacks++;
    }
    if (job.cancelled || error) break;
    drawSource(wctx);
    keepForPreview(work);
    await submit(work, i, i);
  }
  await Promise.all(tasks);
  await keepAwake(false);
  if (job.cancelled) return;
  S.job = null;
  if (error || results.some((r) => !r)) {
    // Une image non analysée serait une image non masquée : on préfère tout arrêter.
    console.error(error || 'images manquantes');
    goHome();
    fail($('homeError'), "L'analyse a échoué sur ce navigateur. Essaie avec Chrome ou Safari à jour.");
    return;
  }
  if (!sawPicture) {
    // Sans image visible, aucun visage n'a pu être trouvé : continuer donnerait une vidéo sans aucun masque.
    if (window.diag) window.diag('aucune image visible : que du gris ou une seule couleur');
    goHome();
    fail($('homeError'), "Ce navigateur n'arrive pas à afficher les images de cette vidéo, donc à y trouver les visages. Essaie avec Chrome ou Safari à jour.");
    return;
  }
  S.scanMs = performance.now() - started;
  if (window.diag) window.diag(`analyse finie : ${total} images, ${(S.scanMs / 1000).toFixed(1)} s, ${S.seekFallbacks} reprises une par une, ${S.runners.length} fils, ${Math.round(S.detectMs / Math.max(1, S.detectCount))} ms par détection`);
  linkPasses(results);
  S.raw = results;
  buildTracks(results);
  openReview(0);
}

// Lecture en continu : chaque image présentée par le navigateur est copiée au vol et envoyée à l'analyse.
// Le navigateur numérote les images présentées : si une a été sautée, on le sait, et elle sera
// reprise ensuite image par image. La lecture est mise en pause quand l'analyse ne suit pas.
async function scanByPlayback(job, total, submit, keepForPreview, failed) {
  if (!hasRVFC || document.hidden) return;
  const n = S.runners.length;
  // Trois toiles suffisent : celle de l'image en attente (prev), celle qu'on dessine, et une de marge. L'envoi
  // à l'analyse en fait une copie tout de suite (submit), la toile est donc libre dès l'image suivante.
  const ring = Array.from({ length: 3 }, () => {
    const c = document.createElement('canvas');
    c.width = S.W;
    c.height = S.H;
    return c;
  });
  const frameDur = 1 / clamp(S.srcFps, 10, 120);
  const firstSlot = (t) => Math.ceil(t * S.fps - 0.5);
  const pending = new Set();
  let ringPos = 0, prev = null, lastPresented = -1, lastTime = -1, lastSeen = performance.now();
  let paused = false, ended = false, stop = false;
  // Vitesse de lecture : normale au départ, ralentie dès qu'une image est sautée, relevée tant que tout passe.
  let rate = 1, sinceSkip = 0;
  const setRate = (r) => { rate = clamp(r, 0.25, 1); try { video.playbackRate = rate; } catch { /* vitesse refusée */ } };

  // Range l'image précédente : elle vaut jusqu'à l'image suivante, ou jusqu'à sa durée normale si une image a été sautée.
  const flush = (end) => {
    if (!prev) return;
    const i = Math.max(0, firstSlot(prev.t)), j = Math.min(total - 1, firstSlot(end) - 1);
    const cap = prev;
    prev = null;
    if (j < i) return;
    const task = submit(cap.canvas, i, j).finally(() => { pending.delete(task); });
    pending.add(task);
  };
  const onFrame = (_, meta) => {
    if (stop) return;
    lastSeen = performance.now();
    const t = meta.mediaTime - S.start;
    if (t > lastTime) {
      // Image sautée : le navigateur le dit (presentedFrames), ou pas (images abandonnées avant d'être présentées,
      // fréquent au démarrage de la lecture) : on le voit alors à l'écart entre deux instants.
      const skipped = lastPresented >= 0 && (meta.presentedFrames - lastPresented > 1 || (prev && t - prev.t > frameDur * 1.5));
      flush(skipped ? Math.min(t, (prev ? prev.t : t) + frameDur * 1.2) : t);
      // La vitesse de lecture suit le rythme de l'analyse : on ralentit quand la file s'allonge,
      // on accélère quand elle est vide. La pause n'est qu'un dernier recours.
      if (skipped) { setRate(rate * 0.75); sinceSkip = 0; }
      else if (++sinceSkip >= 10) { sinceSkip = 0; if (pending.size > n) setRate(rate * 0.85); else if (pending.size <= 1) setRate(rate * 1.1); }
      const canvas = ring[ringPos++ % ring.length];
      drawSource(canvas.getContext('2d'));
      keepForPreview(canvas);
      prev = { canvas, t };
      lastTime = t;
      lastPresented = meta.presentedFrames;
      if (pending.size >= 2 * n + 1 && !paused) { paused = true; video.pause(); }
    }
    video.requestVideoFrameCallback(onFrame);
  };
  const resume = () => {
    if (paused && !ended && !stop && !document.hidden && pending.size <= n) {
      // Une pause volontaire ne compte pas dans les quatre secondes de lecture bloquée.
      lastSeen = performance.now();
      paused = false;
      video.play().catch(() => {});
    }
  };
  const onEnded = () => { ended = true; };
  const onVisibility = () => { if (document.hidden) { paused = true; video.pause(); } else resume(); };

  if (!await seekSure(0)) return;   // tout sera repris image par image, avec la même vérification
  video.muted = true;
  setRate(rate);
  video.addEventListener('ended', onEnded);
  document.addEventListener('visibilitychange', onVisibility);
  video.requestVideoFrameCallback(onFrame);
  const timer = setInterval(resume, 50);
  try {
    lastSeen = performance.now();
    await video.play();
    // Fin normale, annulation, erreur, ou plus aucune image depuis 4 s (lecture bloquée).
    while (!ended && !job.cancelled && !failed() && (paused || document.hidden || performance.now() - lastSeen < 4000)) await sleep(50);
  } catch { /* lecture refusée : tout sera fait image par image */ }
  stop = true;
  clearInterval(timer);
  video.removeEventListener('ended', onEnded);
  document.removeEventListener('visibilitychange', onVisibility);
  video.pause();
  video.playbackRate = 1;
  if (ended && prev) flush(S.duration + 1);
  else prev = null;
  // Une copie en attente n'a pas encore inscrit sa détection dans tasks.
  // Attendre ces envois avant de lancer les reprises et de vérifier la couverture.
  await Promise.all(pending);
}

/* ---------- Suivi : une seule case par visage, d'une image à l'autre ---------- */

// Plus une marge fixe : sur un tout petit visage (une vingtaine de pixels), le cadre du détecteur tremble de quelques
// pixels et l'encodage de la vidéo produite floute le bord du carré noir. 2 pixels de chaque côté ne suffisaient pas
// (test5, vidéo de nuit : bord du petit visage visible) ; 4 à 720 pixels de petit côté, 6 à 1080.
function grow(b) {
  const edge = maskEdge();
  const w = b.w * GROW + edge, h = b.h * GROW + edge;
  return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
}

const maskEdge = () => Math.max(4, Math.min(S.W, S.H) / 90);

function union(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

const lerp = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k });

// Note sur chaque cadre d'un passage de YuNet l'image de son passage précédent (-1 pour le premier). Écrit sur les
// cadres eux-mêmes, pour que les détections puissent être recopiées telles quelles (test/test-sans-trace.mjs).
function linkPasses(results) {
  let prev = -1, seen = null;
  for (let k = 0; k < results.length; k++) {
    const r = results[k];
    if (!r || !r.small || r === seen) continue;   // une même analyse peut servir plusieurs images d'affilée
    for (const b of r) b.before = prev;
    seen = r;
    prev = k;
  }
}

// Combler un retrait d'un bord pendant une ou deux images. On travaille sur
// les pixels peints et on garde la géométrie d'origine pour les associations,
// « Garder seul » et les calculs des voisins. Aucune correction en cascade.
function stabilizeEdges(run) {
  if (run.length < 3) return;
  for (let i = 1; i < run.length - 1; i++) {
    const r = run[i];
    const left = Math.floor(r.x), top = Math.floor(r.y);
    const right = left + Math.ceil(r.w), bottom = top + Math.ceil(r.h);
    const limit = Math.min(4, Math.max(1, Math.floor(Math.min(r.w, r.h) * .04)));
    let l = left, t = top, b = bottom, x = right;
    for (let j = Math.max(0, i - 2); j < i; j++) {
      for (let k = i + 1; k <= Math.min(j + 3, run.length - 1); k++) {
        const a = run[j], c = run[k];
        const ax = Math.floor(a.x), ay = Math.floor(a.y);
        const cx = Math.floor(c.x), cy = Math.floor(c.y);
        l = Math.min(l, Math.max(ax, cx));
        t = Math.min(t, Math.max(ay, cy));
        x = Math.max(x, Math.min(ax + Math.ceil(a.w), cx + Math.ceil(c.w)));
        b = Math.max(b, Math.min(ay + Math.ceil(a.h), cy + Math.ceil(c.h)));
      }
    }
    if (l === left && t === top && x === right && b === bottom) continue;
    l = Math.max(left - limit, l);
    t = Math.max(top - limit, t);
    r.stable = { x: l, y: t, w: Math.min(right + limit, x) - l, h: Math.min(bottom + limit, b) - t };
  }
}

// Translation commune des détections fiables. Pas de nouvelle lecture vidéo.
// Une foule qui avance ensemble peut aussi produire ce signal.
function cameraMotion(tracks, n) {
  const votes = Array.from({ length: n }, () => []);
  for (const t of tracks) {
    let prev, last;
    for (const [j, d] of t.dets) {
      if (last === j - 1 && prev !== d && prev.sure && d.sure && !prev.weak && !d.weak &&
          Math.abs(d.w - prev.w) <= prev.w * .25) {
        votes[j].push({ x: d.x + d.w/2 - prev.x - prev.w/2, y: d.y + d.h/2 - prev.y - prev.h/2, at: d.x + d.w/2 });
      }
      prev = d;
      last = j;
    }
  }
  const short = Math.min(S.W, S.H);
  return votes.map(group => {
    if (group.length < 3) return null;
    const mid = group.length >> 1;
    const x = group.sort((a,b) => a.x - b.x)[mid].x;
    const y = group.sort((a,b) => a.y - b.y)[mid].y;
    const length = Math.hypot(x, y);
    if (length < short * .003) return null;
    const tol = Math.max(short * .004, length * .45);
    let left = Infinity, right = -Infinity, count = 0;
    for (const p of group) {
      if (Math.hypot(p.x - x, p.y - y) > tol) continue;
      left = Math.min(left, p.at);
      right = Math.max(right, p.at);
      count++;
    }
    return count >= Math.max(3, group.length * .5) && right - left > S.W * .2 ? { x, y, tol } : null;
  });
}

function cameraNeighbor(d, other, move, sign) {
  if (!move || !other.sure || other.weak || other === d) return other;
  const dx = sign * move.x, dy = sign * move.y;
  if (Math.hypot(other.x + other.w/2 - d.x - d.w/2 - dx,
                 other.y + other.h/2 - d.y - d.h/2 - dy) > move.tol) return other;
  return { x: other.x - dx, y: other.y - dy, w: other.w, h: other.h };
}

// La marge proportionnelle suit la caméra. Conserver les trois positions brutes
// avec la marge fixe, et la totalité de la marge du visage de l'image courante.
function cameraPadding(box, near, before, after) {
  const original = grow(box);
  const [a, d, b] = near;
  if (!before || !after || !b || !d.sure || d.s < MIN_SCORE) return original;
  const prev = cameraNeighbor(d, a, before, -1);
  const next = cameraNeighbor(d, b, after, 1);
  if (prev === a && next === b) return original;
  const edge = maskEdge();
  const safe = { x: box.x - edge/2, y: box.y - edge/2, w: box.w + edge, h: box.h + edge };
  const aligned = union(safe, grow(union(union(prev, d), next)));
  const x = Math.max(original.x, aligned.x), y = Math.max(original.y, aligned.y);
  const right = Math.min(original.x + original.w, aligned.x + aligned.w);
  const bottom = Math.min(original.y + original.h, aligned.y + aligned.h);
  // Garder les précautions de « Garder seul » sur la géométrie non compensée.
  return { x, y, w: right - x, h: bottom - y, original };
}

// Ne raccourcir que les extrémités d'une très courte piste CenterFace.
// Les petits visages de YuNet ne sont souvent analysés qu'une image sur deux.
// Mesurer la durée réelle, y compris les trous et les images répétées.
function trackHold(track, span) {
  if (!TRACK.adaptiveHold || span > 5) return TRACK.hold;
  let peak = 0;
  for (const d of track.dets.values()) {
    if (!d.cf || !(d.s < .5)) return TRACK.hold;
    peak = Math.max(peak, d.s);
  }
  return Math.min(TRACK.hold, peak >= .4 ? 3 : span <= 2 ? 1 : 2);
}

// Décider séparément de chaque côté. Inspecter les images que la piste
// quitterait, plus une image de part et d'autre pour l'alternance de YuNet.
function guardedHold(rows, index, step, d, hold) {
  if (hold === TRACK.hold) return hold;
  for (let k = hold + 1; k <= TRACK.hold + 2; k++) {
    const guards = rows[index + step * k]?.guards;
    if (!guards) continue;
    for (const b of guards) {
      if (Math.abs(b.x + b.w/2 - d.x - d.w/2) < .75 * (b.w + d.w) + 8 &&
          Math.abs(b.y + b.h/2 - d.y - d.h/2) < .75 * (b.h + d.h) + 8) return TRACK.hold;
    }
  }
  return hold;
}

// Rayon maximal d'un coin tangent au cadre protégé. Avec deux distances
// positives u et v aux bords, (R-u)² + (R-v)² = R² donne la limite.
// Ordre de Canvas roundRect : haut gauche, haut droit, bas droit, bas gauche.
function maskCorners(b, j, rows, pad, boxes) {
  const d = b.track.dets.get(j), r = b.stable || b;
  if (!d?.cf || d.s < .8 || d.h > 1.5 * d.w || r.w < 48 || r.h < r.w * .85 || r.h > r.w * 1.85) return;
  const prev = b.track.dets.get(j - 1), next = b.track.dets.get(j + 1);
  if (!prev?.cf || !next?.cf || prev.s < .35 || next.s < .35) return;
  if (Math.abs(prev.x - d.x) + Math.abs(prev.y - d.y) > .15 * d.w ||
      Math.abs(next.x - d.x) + Math.abs(next.y - d.y) > .15 * d.w) return;
  const x = Math.floor(r.x), y = Math.floor(r.y);
  const w = Math.ceil(r.w) + 1, h = Math.ceil(r.h) + 1;
  if (x <= 0 || y <= 0 || x + w >= S.W || y + h >= S.H) return;
  // Ne rien enlever à la jonction de deux masques, même si l'un est retiré ensuite.
  for (const other of boxes) {
    if (other === b) continue;
    const o = other.stable || other;
    if (o.x < r.x + r.w && o.y < r.y + r.h && o.x + o.w > r.x && o.y + o.h > r.y) return;
  }
  const start = Math.max(0, j - 2), end = Math.min(rows.length - 1, j + 2);
  // Deux confirmations YuNet distinctes, sans compter deux fois une image recopiée.
  let seen, votes = 0;
  for (let i = start; i <= end; i++) {
    const row = rows[i];
    if (row === seen || !row.guards) continue;
    seen = row;
    if (row.guards.some(p => p.s >= .55 && Math.abs(p.x - d.x) + Math.abs(p.y - d.y) +
        Math.abs(p.x + p.w - d.x - d.w) + Math.abs(p.y + p.h - d.y - d.h) < .42 * d.w)) votes++;
  }
  if (votes < 2) return;
  const max = Math.min(w, h) * .30;
  const radii = [max, max, max, max];
  function protect(p) {
    const m = 3 + pad * Math.min(p.w, p.h);
    const l = p.x - m - x, t = p.y - m - y;
    const right = x + w - p.x - p.w - m, bottom = y + h - p.y - p.h - m;
    if (l >= w || right >= w || t >= h || bottom >= h) return;
    for (let k = 0; k < 4; k++) {
      const u = Math.max(0, k === 0 || k === 3 ? l : right);
      const v = Math.max(0, k < 2 ? t : bottom);
      if (u < radii[k] && v < radii[k]) radii[k] = Math.min(radii[k], u + v + Math.sqrt(2 * u * v));
    }
  }
  for (let i = start; i <= end; i++) {
    for (const p of rows[i]) protect(p);
    if (rows[i].guards) for (const p of rows[i].guards) protect(p);
  }
  return radii.map(Math.floor);
}

// Limiter les variations des rayons dans les deux sens, sans jamais
// augmenter le rayon autorisé sur une image. Une interruption remet à zéro.
function shapeMasks(frames, rows, pad) {
  const last = new Map();
  for (let j = 0; j < frames.length; j++) {
    for (const b of frames[j]) {
      const corners = maskCorners(b, j, rows, pad, frames[j]);
      if (!corners) continue;
      const prev = last.get(b.track);
      const step = Math.max(2, Math.floor(b.w * .04));
      for (let k = 0; k < 4; k++) {
        const prior = prev?.j === j - 1 ? prev.corners[k] : 0;
        corners[k] = Math.min(corners[k], prior + step);
      }
      last.set(b.track, { j, corners });
      b.corners = corners;
    }
  }
  last.clear();
  for (let j = frames.length - 1; j >= 0; j--) {
    for (const b of frames[j]) {
      if (!b.corners) continue;
      const next = last.get(b.track);
      const step = Math.max(2, Math.floor(b.w * .04));
      for (let k = 0; k < 4; k++) {
        const following = next?.j === j + 1 ? next.corners[k] : 0;
        b.corners[k] = Math.min(b.corners[k], following + step);
      }
      last.set(b.track, { j, corners: b.corners });
    }
  }
}

function buildTracks(results, translations) {
  const N = results.length;
  const tracks = [];
  let active = [];

  // 1. On relie les visages d'une image à la suivante : les paires les plus proches d'abord.
  const floor = Math.min(S.W, S.H) * TRACK.minReach;
  for (let i = 0; i < N; i++) {
    active = active.filter((t) => i - t.lastIdx <= TRACK.gap);
    const dets = results[i];
    const pairs = [];
    for (const d of dets) {
      const sure = isSure(d);
      const limit = sure ? TRACK.match : TRACK.lowMatch;
      for (const t of active) {
        const l = t.last;
        if (l.w / d.w > 2.5 || d.w / l.w > 2.5) continue;
        // Une détection incertaine ne prolonge qu'un suivi récent, à une taille proche de la dernière taille sûre.
        if (!sure && (d.w > TRACK.lowGrow * t.sureW || i - t.sureIdx > TRACK.gap)) continue;
        // Plus le visage a été perdu longtemps, plus on le cherche loin (3 fois plus loin au maximum).
        const reach = Math.max((l.w + d.w) / 2, floor) * Math.min(3, 1 + 0.4 * (i - t.lastIdx - 1));
        // En foule, la plupart des paires sont déjà trop éloignées sur un seul axe.
        // Garder le calcul exact pour les candidates afin de préserver l'ordre des associations.
        const dx = l.x + l.w / 2 - d.x - d.w / 2;
        if (Math.abs(dx) > reach * limit) continue;
        const dy = l.y + l.h / 2 - d.y - d.h / 2;
        if (Math.abs(dy) > reach * limit) continue;
        const dist = Math.hypot(dx, dy) / reach;
        if (dist < limit) pairs.push({ d, t, dist });
      }
    }
    pairs.sort((x, y) => x.dist - y.dist);
    const usedT = new Set(), usedD = new Set();
    const assign = (d, t) => {
      usedT.add(t);
      usedD.add(d);
      t.dets.set(i, d);
      t.last = d;
      t.lastIdx = i;
      if (isSure(d)) { t.sureIdx = i; t.sureW = d.w; }
    };
    for (const p of pairs) if (!usedT.has(p.t) && !usedD.has(p.d)) assign(p.d, p.t);
    for (const d of dets) {
      if (usedD.has(d) || !isSure(d)) continue;   // trop incertain pour ouvrir un nouveau masque
      // Un petit visage peu sûr n'ouvre un masque que s'il était déjà là à l'analyse d'avant : vu une seule fois,
      // c'est presque toujours du bruit, qui ferait clignoter des carrés (mesuré : près de la moitié des cas).
      // YuNet ne passe pas sur toutes les images : l'analyse d'avant est celle de son passage précédent (d.before,
      // voir linkPasses). Photo : pas d'avant.
      if (d.weak && N > 1) {
        const k = d.before ?? (d.at ?? i) - 1;
        if (!(results[k] || []).some((p) => p.s >= SMALL_SCORE && iou(p, d) > 0.3)) continue;
      }
      const t = { id: tracks.length + 1, dets: new Map(), off: [] };
      tracks.push(t);
      active.push(t);
      assign(d, t);
    }
  }

  // 2. Pour chaque visage : on bouche les trous, on déborde de quelques images avant et après,
  //    et la case de chaque image couvre aussi la position de l'image d'avant et d'après.
  const frames = Array.from({ length: N }, () => []);
  const moves = TRACK.camera && (translations || cameraMotion(tracks, N));
  S.reviewMoves = moves;
  for (const t of tracks) {
    const idx = [...t.dets.keys()];
    const first = idx[0], last = idx[idx.length - 1];
    const hold = trackHold(t, last - first + 1);
    t.leading = guardedHold(results, first, -1, t.dets.get(first), hold);
    t.trailing = guardedHold(results, last, 1, t.dets.get(last), hold);
    // Garder les mêmes voisins pour le calcul des unions et le lissage.
    // Seule la durée d'affichage change, sans décaler un bord par arrondi.
    const a = Math.max(0, first - TRACK.hold), b = Math.min(N - 1, last + TRACK.hold);
    const path = [];
    let k = 0;
    for (let j = a; j <= b; j++) {
      if (j <= first) path.push(t.dets.get(first));
      else if (j >= last) path.push(t.dets.get(last));
      else {
        while (idx[k + 1] <= j) k++;
        path.push(idx[k] === j ? t.dets.get(j) : lerp(t.dets.get(idx[k]), t.dets.get(idx[k + 1]), (j - idx[k]) / (idx[k + 1] - idx[k])));
      }
    }
    const run = [];
    for (let j = Math.max(0, a - 1); j <= Math.min(N - 1, b + 1); j++) {
      const visible = j >= first - t.leading - 1 && j <= last + t.trailing + 1;
      const near = [path[j - a - 1], path[j - a], path[j - a + 1]].filter(Boolean);
      const box = near.reduce(union);
      const biggest = Math.max(...near.map((r) => r.w * r.h));
      // Si le visage a sauté loin d'une image à l'autre (caméra qui tourne vite), une seule case
      // couvrirait tout l'écran : on garde alors les positions séparées.
      if (box.w * box.h <= TRACK.unionMax * biggest) {
        const painted = moves && moves[j] && moves[j + 1] && t.dets.has(j)
          ? cameraPadding(box, near, moves[j], moves[j + 1]) : grow(box);
        const rect = { ...painted, track: t };
        if (visible) frames[j].push(rect);
        if (TRACK.stabilize) run.push(rect);
      } else {
        stabilizeEdges(run);
        run.length = 0;
        if (visible) for (const r of near) frames[j].push({ ...grow(r), track: t });
      }
    }
    stabilizeEdges(run);
  }
  if (TRACK.roundPadding && N > 1 && typeof CanvasRenderingContext2D !== 'undefined' &&
      CanvasRenderingContext2D.prototype.roundRect) shapeMasks(frames, results, TRACK.roundPadding);
  S.tracks = tracks;
  S.frames = frames;
  timelineDirty = true;
  briefList = null;
}

/* ---------- Dessin des masques ---------- */

function manualRect(m) {
  const s = m.size * Math.min(S.W, S.H);
  return { x: m.cx * S.W - s / 2, y: m.cy * S.H - s / 2, w: s, h: s };
}

// Retraits d'un masque automatique : liste de { from, off, at }, le dernier dont « from » est atteint décide.
// Le premier retrait vaut pour tout le visage suivi ; ensuite, retirer ou remettre ne vaut qu'à partir de l'image
// où l'on est (le suivi peut passer d'une personne à une autre). Refaire le geste sur la même image l'annule.
const isOff = (tr, j) => { let off = false; for (const e of tr.off) if (e.from <= j) off = e.off; return off; };
const isRemoved = (tr) => tr.off.some((e) => e.off);
function toggleTrack(tr, j) {
  timelineDirty = true;
  const last = tr.off[tr.off.length - 1];
  if (last && last.at === j) { tr.off.pop(); return; }
  const off = !isOff(tr, j);
  tr.off = tr.off.length ? [...tr.off.filter((e) => e.from < j), { from: j, off, at: j }] : [{ from: 0, off, at: j }];
}

// « Garder seul » : les autres masques automatiques de l'image affichée, à retirer d'un coup (pour toute leur durée)
// quand un seul visage compte et que le reste est du décor pris pour un visage. Trois précautions : on ne touche à aucun
// suivi absent de cette image (un visage qui arrive plus tard reste masqué) ; ni à un suivi qui, à un moment quelconque
// de la vidéo, se trouve empilé sur celui qu'on garde (le centre de la plus petite case tombe dans la plus grande) :
// c'est peut-être le même visage suivi deux fois, et il se retrouverait à découvert quand le suivi gardé s'arrête ; ni à
// un masque déjà gardé ou remis à la main (keep). Mesuré sur 4 vraies vidéos : sans regarder toute la durée, un quart des
// suivis retirés passaient à un autre moment sur le visage gardé.
const stackedCache = new WeakMap();
function stackedWith(tr) {
  if (stackedCache.has(tr)) return stackedCache.get(tr);
  const stacked = (a, b) => { const [s, g] = a.w * a.h < b.w * b.h ? [a, b] : [b, a]; return inside(g, s.x + s.w / 2, s.y + s.h / 2); };
  const set = new Set([tr]);
  for (const boxes of S.frames) {
    const mine = boxes.filter((b) => b.track === tr);
    if (mine.length) for (const b of boxes) if (!set.has(b.track) && mine.some((m) => stacked(m.original || m, b.original || b))) set.add(b.track);
  }
  stackedCache.set(tr, set);
  return set;
}
function othersToRemove(tr, j) {
  const spared = stackedWith(tr);
  return [...new Set((S.frames[j] || []).map((b) => b.track))].filter((t) => !spared.has(t) && !t.keep && !isOff(t, j));
}

const manualAt = (t) => S.manual.filter((m) => t >= m.t0 - 1e-3 && t <= m.t1 + 1e-3);
const inside = (r, x, y) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

// Style « décor » : chaque case prend un gris proche de ce qui l'entoure, pour se fondre dans l'image.
// La lumière est mesurée sur une bande autour de la case, sur une copie réduite de l'image, en sautant tout ce qui
// touche une case (la sienne comme celles des voisins) : rien ne vient d'un visage. Seuls 6 gris sont possibles,
// pour ne rien dire de précis sur le décor (ni teinte, ni couleur de peau d'un cou ou d'une main).
const GREYS = [24, 60, 98, 138, 180, 222];
const DECOR_W = 192;   // largeur de la copie réduite : une seule lecture de pixels par image, même avec 500 cases
let decorCanvas = null, decorLevel = new WeakMap();
function decorGreys(ctx, rects, keys) {
  const k = Math.min(1, DECOR_W / S.W);
  const w = Math.max(1, Math.round(S.W * k)), h = Math.max(1, Math.round(S.H * k));
  if (!decorCanvas || decorCanvas.width !== w || decorCanvas.height !== h) {
    decorCanvas = document.createElement('canvas');
    decorCanvas.width = w;
    decorCanvas.height = h;
  }
  const small = decorCanvas.getContext('2d', { willReadFrequently: true });
  small.drawImage(ctx.canvas, 0, 0, w, h);
  const px = small.getImageData(0, 0, w, h).data;
  // Cases en pixels de la copie, élargies de 2 pixels : la réduction mélange un pixel avec ses voisins.
  const boxes = rects.map((r) => ({ x0: r.x * k - 2, y0: r.y * k - 2, x1: (r.x + r.w) * k + 2, y1: (r.y + r.h) * k + 2 }));
  const hidden = (x, y, near) => near.some((b) => x + 1 > b.x0 && x < b.x1 && y + 1 > b.y0 && y < b.y1);
  const light = (i) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  return boxes.map((b, n) => {
    const m = Math.max(3, (b.x1 - b.x0) * 0.3);
    const X0 = Math.max(0, Math.floor(b.x0 - m)), Y0 = Math.max(0, Math.floor(b.y0 - m));
    const X1 = Math.min(w, Math.ceil(b.x1 + m)), Y1 = Math.min(h, Math.ceil(b.y1 + m));
    const near = boxes.filter((o) => o.x0 < X1 && o.x1 > X0 && o.y0 < Y1 && o.y1 > Y0);
    let sum = 0, count = 0;
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
      if (hidden(x, y, near)) continue;
      sum += light((y * w + x) * 4);
      count++;
    }
    // On garde le gris d'avant tant que la lumière ne s'en éloigne pas nettement : sinon la case clignote entre deux gris.
    const key = keys[n];
    let level = decorLevel.get(key);
    if (count) {
      const L = sum / count;
      if (level == null || Math.abs(L - GREYS[level]) > 30) level = GREYS.reduce((best, g, i) => (Math.abs(L - g) < Math.abs(L - GREYS[best]) ? i : best), 0);
    }
    if (level == null) level = 0;   // case entourée d'autres visages : rien à mesurer, on reste sur le plus sombre
    decorLevel.set(key, level);
    const g = GREYS[level];
    return `rgb(${g},${g},${g})`;
  });
}

function roundedPath(ctx, r, corners) {
  if (!corners || !ctx.roundRect) return false;
  ctx.beginPath();
  ctx.roundRect(Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w) + 1, Math.ceil(r.h) + 1, corners);
  return true;
}

// La copie réduite ne reçoit que l'image déjà occultée. Un motif commun à toute
// la scène évite les coutures entre masques et les variations de teinte par piste.
const tones = [];
function sceneTone(ctx, rects, visible) {
  const scale = 80 / Math.max(S.W, S.H);
  const w = Math.max(1, Math.round(S.W * scale)), h = Math.max(1, Math.round(S.H * scale));
  function level(i, width, height) {
    const c = tones[i] ??= document.createElement('canvas').getContext('2d');
    if (c.canvas.width !== width || c.canvas.height !== height) {
      c.canvas.width = width;
      c.canvas.height = height;
    }
    c.globalCompositeOperation = 'source-over';
    c.clearRect(0, 0, width, height);
    c.imageSmoothingQuality = 'medium';
    return c;
  }
  const small = level(0, w, h);
  small.drawImage(ctx.canvas, 0, 0, w, h);
  // Enlever les cellules des masques, puis combler les trous avec des copies
  // de plus en plus petites du décor, en conservant les tons proches en priorité.
  const kx = w / S.W, ky = h / S.H;
  for (const r of rects) {
    const x = Math.floor(r.x * kx), y = Math.floor(r.y * ky);
    small.clearRect(x, y, Math.ceil((r.x + r.w + 1) * kx) - x, Math.ceil((r.y + r.h + 1) * ky) - y);
  }
  for (let i = 1; i <= 4; i++) {
    const next = level(i, Math.ceil(w / 2**i), Math.ceil(h / 2**i));
    next.drawImage(tones[i - 1].canvas, 0, 0, next.canvas.width, next.canvas.height);
  }
  for (let i = 4; i >= 0; i--) {
    const c = tones[i];
    c.globalCompositeOperation = 'destination-over';
    if (i < 4) c.drawImage(tones[i + 1].canvas, 0, 0, c.canvas.width, c.canvas.height);
    // Renforcer l'opacité des tons disponibles. Les zones vides gardent le noir de fond.
    c.drawImage(c.canvas, 0, 0);
    c.drawImage(c.canvas, 0, 0);
  }
  ctx.save();
  ctx.beginPath();
  rects.forEach((r, i) => {
    const corners = visible[i]?.corners;
    const x = Math.floor(r.x), y = Math.floor(r.y), rw = Math.ceil(r.w)+1, rh = Math.ceil(r.h)+1;
    if (corners && ctx.roundRect) ctx.roundRect(x, y, rw, rh, corners);
    else ctx.rect(x, y, rw, rh);
  });
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(small.canvas, 0, 0, S.W, S.H);
  ctx.restore();
}

function paint(ctx, t, edit, peek = null) {
  const j = frameIndex(t);
  const auto = S.frames[j] || [];
  const manual = manualAt(t);
  const visible = auto.filter((b) => !isOff(b.track, j) && !(edit && b.track === peek));
  const rects = visible.map((r) => r.stable || r);
  for (const m of manual) rects.push(manualRect(m));

  // D'abord les cases pleines : c'est elles qui protègent.
  const greys = S.style === 'decor' && rects.length ? decorGreys(ctx, rects, [...visible.map((b) => b.track), ...manual]) : null;
  const tone = S.style === 'fondu' && rects.length && !peek;
  ctx.fillStyle = '#000';
  rects.forEach((r, k) => {
    if (greys) ctx.fillStyle = greys[k];
    if (roundedPath(ctx, r, visible[k]?.corners)) ctx.fill();
    else ctx.fillRect(Math.floor(r.x), Math.floor(r.y), Math.ceil(r.w) + 1, Math.ceil(r.h) + 1);
  });
  if (tone) sceneTone(ctx, rects, visible);

  // L'émoji est seulement posé par-dessus la case, il ne la remplace jamais.
  if (S.style === 'emoji') {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const r of rects) {
      const s = Math.min(r.w, r.h);
      ctx.font = `${Math.round(s * 0.82)}px serif`;
      ctx.fillText(S.emoji, r.x + r.w / 2, r.y + r.h / 2 + s * 0.06);
    }
  }

  if (!edit) return;
  // Repères visibles seulement pendant la vérification, jamais dans le fichier produit.
  const lw = Math.max(3, Math.min(S.W, S.H) / 180);
  ctx.lineWidth = lw;
  const frame = (r, color, solid, corners) => {
    ctx.strokeStyle = color;
    ctx.setLineDash(solid ? [] : [lw * 3, lw * 2]);
    if (roundedPath(ctx, r, corners)) ctx.stroke();
    else ctx.strokeRect(r.x, r.y, r.w, r.h);
  };
  for (const b of auto) {
    const selected = S.sel && S.sel.track === b.track;
    if (isOff(b.track, j)) frame(b.stable || b, '#ff6b5e', selected, b.corners);
    else if (selected) frame(b.stable || b, '#e9ff45', true, b.corners);
    else if (S.style === 'decor') {   // une case grise se fond dans l'image : un fin contour montre qu'elle est là
      ctx.lineWidth = lw * 0.6;
      frame(b.stable || b, 'rgba(233, 255, 69, 0.8)', true, b.corners);
      ctx.lineWidth = lw;
    }
  }
  for (const m of manual) frame(manualRect(m), '#e9ff45', S.sel && S.sel.manual === m);
  ctx.setLineDash([]);
}

/* ---------- Vérification ---------- */

let seekBusy = false, seekNext = null;

async function goTo(t, select = null) {
  if (isPhoto()) { S.t = 0; renderReview(); return; }
  seekNext = { time: clamp(t, 0, Math.max(0, S.duration - 0.001)), select };
  if (seekBusy) return;
  seekBusy = true;
  while (seekNext !== null) {
    const { time, select: target } = seekNext;
    seekNext = null;
    const ok = await seekTo(time);
    if (target && (!ok || seekNext || S.playing || $('s-review').hidden || target.list !== briefList)) continue;
    if (target?.zone && target.origin !== S.sel?.track) continue;
    S.t = time;
    if (target?.zone) {
      S.sel = { track: target.zone };
    } else if (target) {
      briefList.index = target.index;
      S.sel = { track: briefList.items[target.index].track };
      $('brief').textContent = 'À vérifier ' + (target.index + 1) + '/' + briefList.items.length + ' →';
    }
    renderReview();
  }
  seekBusy = false;
}

function renderReview() {
  drawSource(vctx);
  paint(vctx, S.t, true);
  $('time').value = S.t;
  drawTimeline();
  refreshPanels();   // le bouton × / ↺ dépend de l'image affichée
}

function openReview(t) {
  show('review');
  const time = $('time');
  time.max = S.duration;
  time.step = 1 / S.fps;
  for (const el of document.querySelectorAll('.videoOnly')) el.hidden = isPhoto();
  $('hint').textContent = (matchMedia('(pointer: fine)').matches ? 'Clique sur' : 'Touche') + ' un visage pour le masquer ou le démasquer.';
  setupBriefReview();
  $('stats').hidden = !DEBUG || isPhoto();
  if (DEBUG && !isPhoto()) {
    const n = S.frames.length;
    $('stats').textContent = `${S.W}x${S.H}, ${n} images, ${Math.round(S.scanMs / 1000)} s (${Math.round(S.scanMs / n)} ms/image), `
      + `détection ${Math.round(S.detectMs / Math.max(1, S.detectCount))} ms/image sur ${S.parallel || 'page'} fils, `
      + `${S.seekFallbacks} reprises, source ${S.srcFps.toFixed(1)} i/s, ${navigator.hardwareConcurrency || '?'} cœurs, ${navigator.deviceMemory || '?'} Go`;
  }
  sizeTimeline();
  refreshPanels();
  goTo(t);
}

// Arbre de priorites.py et régression de temporel.py. Le score sert uniquement à la revue.
// Un masque proposé peut protéger un visage sur cette image ou ailleurs dans la vidéo.
function reviewCandidate(track, rows = S.raw, sample = null) {
  let sum = 0, jumps = 0, resize = 0, change = 0, gaps = 0, last = 0, center = 0, ratio = 0, border = 0;
  let confirmations = 0;
  let analyses = 0, weak = 0, score = 0, width = 0, frame = 0, previous;
  for (const [j, d] of track.dets) {
    // Une même détection peut servir plusieurs images successives (vidéo à moins de 30 i/s).
    if (d !== previous) {
      if (previous) {
        const dt = j - last;
        const move = dt === 1 && S.reviewMoves?.[j];
        const dx = d.x - previous.x + (d.w - previous.w)/2 - (move?.x || 0);
        const dy = d.y - previous.y + (d.h - previous.h)/2 - (move?.y || 0);
        jumps += Math.min(1, (Math.abs(dx) + Math.abs(dy)) / (dt * d.w));
        resize += Math.abs(d.w - previous.w) / Math.max(d.w, previous.w);
        change += Math.abs(d.s - previous.s);
        gaps += Number(dt > (d.cf ? 1 : 2));
      }
      last = j;
      sum += d.s;
      center += Number(!!d.cf);
      ratio += Math.min(2,d.h/d.w);
      border += Number(d.x < 0 || d.y < 0 || d.x+d.w > S.W || d.y+d.h > S.H);
      analyses++;
      previous = d;
      // Si YuNet retrouve aussi ce visage, proposer en priorité d'autres pistes.
      // Ne pas compter une détection YuNet comme sa propre confirmation.
      if (d.cf && rows[j]?.guards?.some(p =>
        Math.abs(p.x + p.w / 2 - d.x - d.w / 2) < d.w / 2 &&
        Math.abs(p.y + p.h / 2 - d.y - d.h / 2) < d.h / 2)) confirmations++;
    }
    if (d.weak) weak++;
    score = Math.max(score, d.s);
    if (d.w > width) { width = d.w; frame = j; }
  }
  const priority = analyses === 1 || (analyses <= 12 && score <= 0.66484)
    || (analyses >= 13 && analyses <= 34 && weak / track.dets.size > 0.28348);
  const duration = track.dets.size + (track.leading ?? TRACK.hold) + (track.trailing ?? TRACK.hold) + 2;
  const base = width ** 2 * (1 - score) ** 3 * Math.min(30, duration) * (priority ? 2 : 1) / (1 + 4 * confirmations);
  const steps = Math.max(1, analyses - 1);
  const features = [Math.log(analyses), score, sum/analyses, center/analyses,
    ratio/analyses, border/analyses, Math.min(1, confirmations), weak/track.dets.size,
    jumps/steps, resize/steps, change/steps, gaps/steps, Math.log(width/Math.min(S.W,S.H))];
  if (sample) sample.push(...features);
  let z = 3.5122;
  for (let i = 0; i < features.length; i++) z += reviewWeights[i] * features[i];
  // Limiter l'influence du modèle et garder les grands masques persistants en vue.
  const impact = base * Math.exp(.75 * Math.min(2, z) + 1.5 * features[12])
    * Math.max(1, duration / 30) ** 1.25;
  return { track, frame, impact };
}

const reviewWeights = [-.5371, -4.2844, -2.1555, -.9485, .5363, .9056, -1.4267,
  -.1824, -.9433, -.7477, -1.0396, .0659, .0194];

// Une tête immobile suit aussi la caméra. Ces rapprochements servent uniquement
// à naviguer entre deux observations, jamais à propager le choix de l'utilisateur.
function zoneVisits(track) {
  const visits = [];
  let dx, dy, votes;
  function reset() { dx = dy = votes = 0; }
  function step(j, sign) {
    const m = S.reviewMoves?.[j];
    if (m) { dx += sign * m.x; dy += sign * m.y; votes++; }
  }
  function match(a, b) {
    const w = Math.min(a.w, b.w);
    if (Math.max(a.w, b.w) > 1.35 * w) return false;
    const x = b.x - a.x + (b.w - a.w) / 2;
    const y = b.y - a.y + (b.h - a.h) / 2;
    const fixed = Math.hypot(x, y);
    if (!votes) return fixed < .25 * w;
    const error = Math.hypot(x - dx, y - dy);
    return votes >= 2 && Math.hypot(dx, dy) > .25 * w && error < .35 * w && error < .7 * fixed;
  }
  // Chercher seulement la première piste compatible dans les trois secondes voisines.
  function neighbor(from, sign) {
    reset();
    for (let gap = 1; gap <= 90; gap++) {
      const j = from + sign * gap;
      if (!S.frames[j]) break;
      step(sign > 0 ? j : j + 1, sign);
      if (gap < 5) continue;
      for (const {track: other} of S.frames[j]) {
        if (other === track || !other.dets.has(j)) continue;
        const edge = sign > 0 ? other.dets.keys().next().value : other.lastIdx;
        if (edge === j && match(track.dets.get(from), other.dets.get(j))) {
          visits.push({track: other, frame: j, camera: !!votes});
          return;
        }
      }
    }
  }
  neighbor(track.dets.keys().next().value, -1);
  let last;
  for (const [j, d] of track.dets) {
    if (j - last >= 5) {
      reset();
      for (let k = last + 1; k <= j; k++) step(k, 1);
      if (match(track.dets.get(last), d)) {
        visits.push({track, frame: last, camera: !!votes}, {track, frame: j, camera: !!votes});
      }
    }
    last = j;
  }
  neighbor(last, 1);
  return visits;
}

let briefList = null;
function setupBriefReview() {
  const button = $('brief');
  if (!button) return;
  button.hidden = true;
  if (isPhoto()) return;
  const items = [];
  for (const track of S.tracks) {
    const item = reviewCandidate(track);
    // Même limite que le banc. Éviter de trier des milliers de suivis dans une foule.
    const index = items.findIndex((other) => other.impact < item.impact);
    if (index >= 0) items.splice(index, 0, item);
    else if (items.length < 5) items.push(item);
    if (items.length > 5) items.pop();
  }
  briefList = { items, index: -1 };
  button.hidden = !items.length;
  button.textContent = 'À vérifier (' + items.length + ') →';
  button.onclick = () => {
    if (seekBusy || !briefList || !items.length) return;
    stopPlay();
    endPeek();
    const index = (briefList.index + 1) % items.length;
    goTo(frameTime(items[index].frame), { list: briefList, index });
  };
}

// Zone réellement occupée par l'image dans le canevas affiché (l'image est centrée, sans déformation).
function drawnRect() {
  const r = view.getBoundingClientRect();
  const k = Math.min(r.width / S.W, r.height / S.H);
  const w = S.W * k, h = S.H * k;
  return { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, w, h, k };
}

// Grille de 64 × 36, transposée pour le format portrait. Deux mots de 32 bits
// par ligne. Le OU compte un recouvrement une seule fois, sans lire l'image.
function inMask(b, px, py) {
  const r = b.stable || b;
  if (!b.corners) return inside(r, px, py);
  const x = px - Math.floor(r.x), y = py - Math.floor(r.y);
  const w = Math.ceil(r.w) + 1, h = Math.ceil(r.h) + 1;
  if (x < 0 || y < 0 || x > w || y > h) return false;
  const radius = b.corners[y < h/2 ? (x < w/2 ? 0 : 1) : (x < w/2 ? 3 : 2)];
  const dx = radius - Math.min(x, w - x), dy = radius - Math.min(y, h - y);
  return dx <= 0 || dy <= 0 || dx*dx + dy*dy <= radius*radius;
}

function maskDensity() {
  const grid = new Uint32Array(72);
  const portrait = S.H > S.W;
  const sx = 64 / Math.max(S.W, S.H), sy = 36 / Math.min(S.W, S.H);
  function mark(r, box) {
    const x = Math.floor(portrait ? r.y : r.x), y = Math.floor(portrait ? r.x : r.y);
    const a = clamp(Math.round(x * sx), 0, 64);
    const b = clamp(Math.round((x + Math.ceil(portrait ? r.h : r.w) + 1) * sx), 0, 64);
    if (b <= a) return;
    const start = Math.max(0, Math.round(y * sy));
    const end = Math.min(36, Math.round((y + Math.ceil(portrait ? r.w : r.h) + 1) * sy));
    if (box?.corners) {
      for (let row = start; row < end; row++) {
        const cy = (row + .5) / sy;
        for (let col = a; col < b; col++) {
          const cx = (col + .5) / sx;
          if (inMask(box, portrait ? cy : cx, portrait ? cx : cy)) {
            grid[2 * row + (col >>> 5)] |= 1 << (col & 31);
          }
        }
      }
      return;
    }
    const lo = a >= 32 ? 0 : (-1 << a) & (-1 >>> Math.max(0, 32 - b));
    const hi = b <= 32 ? 0 : (-1 << Math.max(0, a - 32)) & (-1 >>> (64 - b));
    for (let row = start; row < end; row++) {
      grid[2 * row] |= lo;
      grid[2 * row + 1] |= hi;
    }
  }
  const manual = S.manual.map(m => ({ m, rect: manualRect(m) }));
  const counts = new Uint16Array(S.frames.length);
  let peak = 0;
  for (let j = 0; j < counts.length; j++) {
    grid.fill(0);
    for (const r of S.frames[j]) if (!isOff(r.track, j)) mark(r.stable || r, r);
    if (manual.length) {
      const t = frameTime(j);
      for (const { m, rect } of manual) if (t >= m.t0 - 1e-3 && t <= m.t1 + 1e-3) mark(rect);
    }
    let count = 0;
    for (let word of grid) {
      // Nombre de bits à 1 par octet, puis somme des quatre octets.
      word -= (word >>> 1) & 0x55555555;
      word = (word & 0x33333333) + ((word >>> 2) & 0x33333333);
      count += (((word + (word >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
    }
    counts[j] = count;
    if (count > counts[peak]) peak = j;
  }
  return { counts, peak };
}

function densityLabel(count) {
  const percent = Math.round(100 * count / (64 * 36));
  return count && percent === 0 ? '< 1 %' : percent + ' %';
}
let density = null;
const peakButton = $('densityPeak');
if (peakButton) peakButton.onclick = () => {
  if (!density || isPhoto()) return;
  stopPlay();
  endPeek();
  S.sel = null;
  goTo(frameTime(density.peak));
};

// Une barre représente le maximum de son intervalle pour garder les pics brefs.
function drawDensity(ctx, W, H) {
  density = maskDensity();
  const { counts, peak } = density;
  const max = counts[peak] || 0;
  const bins = Math.min(counts.length, Math.max(1, Math.floor(W / (4 * (window.devicePixelRatio || 1)))));
  const step = W / bins;
  const scale = H * .72 / Math.max(max, 2304 * .10);
  for (let i = 0; i < bins; i++) {
    const from = Math.floor(i * counts.length / bins), to = Math.floor((i + 1) * counts.length / bins);
    let value = 0;
    for (let j = from; j < to; j++) value = Math.max(value, counts[j]);
    if (!value) continue;
    const height = Math.max(1, Math.round(value * scale));
    ctx.fillStyle = peak >= from && peak < to ? '#e4ff3a' : '#efede6';
    ctx.fillRect(Math.floor(i * step), Math.round(H * .88) - height, Math.max(1, Math.floor(step * .8)), height);
  }
  if (peakButton) {
    $('density').hidden = false;
    peakButton.disabled = max === 0;
    peakButton.textContent = 'Pic ' + densityLabel(max) + ' ↗';
    peakButton.setAttribute('aria-label', 'Aller au pic de masquage, ' + densityLabel(max) + ' à ' + secs(frameTime(peak)));
  }
}

// Le fond de la frise ne change que lors d'une correction ou d'un redimensionnement.
const timelineBase = document.createElement('canvas');
let timelineDirty = true;
function sizeTimeline() {
  timelineDirty = true;
  const c = $('tracks');
  const r = c.getBoundingClientRect();
  if (!r.width) return;
  const dpr = window.devicePixelRatio || 1;
  c.width = Math.round(r.width * dpr);
  c.height = Math.round(r.height * dpr);
}

function drawTimeline() {
  if (isPhoto()) return;
  const c = $('tracks');
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  if (!W) return;
  ctx.clearRect(0, 0, W, H);
  if (timelineDirty || !density) {
    timelineBase.width = W;
    timelineBase.height = H;
    drawDensity(timelineBase.getContext('2d'), W, H);
    timelineDirty = false;
  }
  ctx.drawImage(timelineBase, 0, 0);
  const label = densityLabel(density.counts[frameIndex(S.t)] || 0);
  const now = $('densityNow');
  if (now) {
    const text = label.startsWith('<') ? label : '≈ ' + label;
    if (now.textContent !== text) now.textContent = text;
  }
  $('time').setAttribute('aria-valuetext', secs(S.t) + ', image masquée à environ ' + label);
  ctx.fillStyle = '#e4ff3a';
  // Étendue du suivi sélectionné, y compris les images de garde et les positions
  // voisines. Le trait reste visible après retrait pour faciliter la vérification.
  const selected = S.sel?.track;
  if (selected) {
    const start = Math.max(0, selected.dets.keys().next().value - (selected.leading ?? TRACK.hold) - 1);
    const end = Math.min(S.frames.length, selected.lastIdx + (selected.trailing ?? TRACK.hold) + 2);
    ctx.fillRect(Math.floor(start / S.frames.length * W), 0,
      Math.max(2, Math.ceil((end - start) / S.frames.length * W)), Math.max(2, H * .12));
  }
  for (const m of S.manual) ctx.fillRect(Math.floor(m.t0 / S.duration * W), Math.floor(H * .92), Math.max(2, Math.ceil((m.t1 - m.t0) / S.duration * W)), H);
  const x = Math.round(S.t / Math.max(0.001, S.duration) * (W - 3));
  ctx.fillRect(x, 0, 3, H);
}

function stopPlay() {
  if (!S.playing) return;
  S.playing = false;
  video.pause();
  $('play').textContent = '▶';
}

async function togglePlay() {
  if (S.playing) { stopPlay(); S.t = video.currentTime - S.start; renderReview(); return; }
  S.playing = true;
  $('play').textContent = '❚❚';
  video.muted = true;
  if (S.t >= S.duration - 0.05) await seekTo(0);
  try { await video.play(); } catch { stopPlay(); return; }
  const tick = () => {
    if (!S.playing) return;
    S.t = Math.min(video.currentTime - S.start, S.duration);
    renderReview();
    if (video.ended) { stopPlay(); return; }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const zoneButton = $('sameZone');
const zoneCache = new WeakMap();
function zoneTarget() {
  const track = S.sel?.track;
  if (!track || isPhoto() || S.playing || !selectedRect()) return null;
  if (!zoneCache.has(track)) zoneCache.set(track, zoneVisits(track));
  const visits = zoneCache.get(track);
  const j = frameIndex(S.t);
  return visits.find(v => v.frame > j) || visits.find(v => v.frame < j);
}
if (zoneButton) zoneButton.onclick = () => {
  if (seekBusy) return;
  const visit = zoneTarget();
  if (!visit) return;
  endPeek();
  goTo(frameTime(visit.frame), {list: briefList, origin: S.sel.track, zone: visit.track});
};

// La barre jaune sous le masque sélectionné : taille et durée pour un masque ajouté, retrait pour un automatique.
function refreshPanels() {
  const m = S.sel && S.sel.manual;
  const tr = S.sel && S.sel.track;
  $('maskBar').hidden = !m && !tr;
  $('mMinus').hidden = !m;
  $('mPlus').hidden = !m;
  $('mAll').hidden = !m || isPhoto();
  $('mAll').classList.toggle('on', !!m && m.t0 <= 0 && m.t1 >= S.duration);
  const j = frameIndex(S.t);
  const off = tr && isOff(tr, j);
  if (zoneButton) {
    const visit = zoneTarget();
    zoneButton.hidden = !visit;
    $('densityCaption').hidden = !!visit;
    if (visit) {
      zoneButton.textContent = visit.frame > j ? 'Même zone →' : '← Même zone';
      zoneButton.setAttribute('aria-label', 'Examiner un masque dans la même zone à ' + secs(frameTime(visit.frame)));
    }
  }
  if ($('mPeek')) $('mPeek').hidden = !tr || off || isPhoto();
  const last = tr && tr.off[tr.off.length - 1];
  const fromHere = tr && tr.off.length && last.at !== j && !isPhoto() ? " à partir d'ici" : '';
  if ($('mOnly')) $('mOnly').hidden = !tr || off || !othersToRemove(tr, j).length;   // absent si index.html vient d'une copie plus ancienne
  $('mDelete').textContent = off ? '↺' : '×';
  $('mDelete').title = tr ? (off ? 'Remettre ce masque' : 'Retirer ce masque') + fromHere : 'Retirer';
  const removed = S.tracks.filter(isRemoved).length;
  $('restoreAll').hidden = !removed;
  $('restoreAll').textContent = removed > 1 ? `Remettre les ${removed} masques retirés` : 'Remettre le masque retiré';
  placeMaskBar();
}

function selectedRect() {
  if (S.sel && S.sel.manual) return manualAt(S.t).includes(S.sel.manual) ? manualRect(S.sel.manual) : null;
  if (S.sel && S.sel.track) {
    const box = (S.frames[frameIndex(S.t)] || []).find((b) => b.track === S.sel.track);
    return box?.stable || box || null;
  }
  return null;
}

function placeMaskBar() {
  const bar = $('maskBar');
  if (bar.hidden) return;
  const r = selectedRect();
  if (!r) { bar.hidden = true; return; }
  const d = drawnRect();
  const stage = $('stage').getBoundingClientRect();
  const bw = bar.offsetWidth || 176, bh = 44;
  let x = d.left + (r.x + r.w / 2) * d.k - bw / 2 - stage.left;
  let y = d.top + (r.y + r.h) * d.k + 8 - stage.top;
  if (y + bh > stage.height - 8) y = d.top + r.y * d.k - bh - 8 - stage.top;
  x = clamp(x, 8, stage.width - bw - 8);
  y = clamp(y, 8, stage.height - bh - 8);
  bar.style.left = x + 'px';
  bar.style.top = y + 'px';
}

function canvasPoint(e) {
  const d = drawnRect();
  return { x: (e.clientX - d.left) / d.w, y: (e.clientY - d.top) / d.h };
}

let drag = null;
const selectedManual = () => S.sel && S.sel.manual;
const deselect = () => { S.sel = null; refreshPanels(); renderReview(); };

view.addEventListener('pointerdown', (e) => {
  if ($('s-review').hidden) return;
  e.preventDefault();
  stopPlay();
  const p = canvasPoint(e);
  if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) { deselect(); return; }
  const px = p.x * S.W, py = p.y * S.H;

  // 1. Un masque ajouté à la main : on le sélectionne et on peut le faire glisser.
  let m = manualAt(S.t).reverse().find((x) => inside(manualRect(x), px, py));
  // 2. Un masque automatique : on le sélectionne, pour pouvoir le retirer ou le remettre.
  const auto = m ? null : (S.frames[frameIndex(S.t)] || []).filter((b) => inMask(b, px, py)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
  if (auto) {
    S.sel = { track: auto.track };
    refreshPanels();
    renderReview();
    return;
  }
  // 3. Rien à cet endroit : on pose un nouveau masque.
  if (!m) {
    m = { id: S.nextId++, cx: p.x, cy: p.y, size: 0.12, t0: Math.max(0, S.t - 1), t1: Math.min(S.duration, S.t + 1) };
    S.manual.push(m);
  }
  S.sel = { manual: m };
  drag = { m, dx: m.cx - p.x, dy: m.cy - p.y };
  view.setPointerCapture(e.pointerId);
  refreshPanels();
  renderReview();
});

view.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const p = canvasPoint(e);
  drag.m.cx = clamp(p.x + drag.dx, 0, 1);
  drag.m.cy = clamp(p.y + drag.dy, 0, 1);
  renderReview();
});

for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) view.addEventListener(ev, () => {
  if (!drag) return;
  drag = null;
  timelineDirty = true;
  drawTimeline();
});


$('mMinus').onclick = () => { const m = selectedManual(); if (!m) return; m.size = clamp(m.size / 1.25, 0.04, 0.9); timelineDirty = true; renderReview(); };
$('mPlus').onclick = () => { const m = selectedManual(); if (!m) return; m.size = clamp(m.size * 1.25, 0.04, 0.9); timelineDirty = true; renderReview(); };
$('mAll').onclick = () => {
  const m = selectedManual();
  if (!m) return;
  const whole = m.t0 <= 0 && m.t1 >= S.duration;
  timelineDirty = true;
  if (whole) { m.t0 = Math.max(0, S.t - 1); m.t1 = Math.min(S.duration, S.t + 1); } else { m.t0 = 0; m.t1 = S.duration; }
  refreshPanels();
  renderReview();
};
// Aperçu sur une seule image. Aucun retrait enregistré, aucun état de dévoilement lu par l'export.
const peekButton = $('mPeek');
let endPeek = () => {};
if (peekButton) {
  let holding = false;
  const start = () => {
    if (holding || seekBusy || $('s-review').hidden || peekButton.hidden || !S.sel?.track || !selectedRect()) return;
    stopPlay();
    holding = true;
    drawSource(vctx);
    paint(vctx, S.t, true, S.sel.track);
  };
  endPeek = () => {
    if (!holding) return;
    holding = false;
    if (!$('s-review').hidden) renderReview();
  };
  peekButton.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    peekButton.setPointerCapture(e.pointerId);
    start();
  };
  peekButton.oncontextmenu = (e) => e.preventDefault();
  peekButton.onkeydown = (e) => {
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) start(); }
  };
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture', 'keyup', 'blur']) peekButton.addEventListener(ev, endPeek);
  window.addEventListener('blur', endPeek);
  document.addEventListener('visibilitychange', endPeek);
}
$('mDelete').onclick = () => {
  // Un masque remis à la main est gardé par « Garder seul » ; retiré à la main, il ne l'est plus.
  if (S.sel && S.sel.track) { const tr = S.sel.track, j = frameIndex(S.t); toggleTrack(tr, j); tr.keep = !isOff(tr, j); refreshPanels(); renderReview(); return; }
  S.manual = S.manual.filter((x) => x !== selectedManual());
  timelineDirty = true;
  deselect();
};
if ($('mOnly')) $('mOnly').onclick = () => {
  const tr = S.sel && S.sel.track;
  if (!tr) return;
  const j = frameIndex(S.t);
  for (const t of othersToRemove(tr, j)) toggleTrack(t, j);
  for (const t of stackedWith(tr)) t.keep = true;
  refreshPanels();
  renderReview();
};
$('restoreAll').onclick = () => {
  timelineDirty = true;
  for (const t of S.tracks) { t.off = []; t.keep = false; }
  refreshPanels();
  renderReview();
};

$('time').addEventListener('input', (e) => { stopPlay(); goTo(+e.target.value); });
$('prev').onclick = () => { stopPlay(); goTo(S.t - 1 / S.fps); };
$('next').onclick = () => { stopPlay(); goTo(S.t + 1 / S.fps); };
$('play').onclick = togglePlay;

// Le bouton carré fait défiler les styles de masque.
// Le style décor est réservé aux photos : sur une vidéo, les cases changent de gris d'une image à l'autre et attirent l'œil.
const STYLES = [['decor', ''], ['noir', ''], ['fondu', ''], ['emoji', '😶'], ['emoji', '💀'], ['emoji', '🐸']];
const stylesHere = () => STYLES.filter(([st]) => st !== (isPhoto() ? 'fondu' : 'decor'));
const showStyle = () => {
  const button = $('styleBtn');
  const name = {noir:'Noir', decor:'Gris', fondu:'Fondu', emoji:S.emoji}[S.style];
  button.title = 'Style du masque · ' + name + ' · Changer de style';
  button.setAttribute('aria-label', button.title);
  button.innerHTML = S.style === 'emoji' ? S.emoji : S.style === 'fondu'
    ? '<span class="toneIcon">Fondu</span>'
    : `<span class="sq${S.style === 'decor' ? ' decor' : ''}"></span>`;
};
// À chaque fichier : décor pour une photo, noir pour une vidéo. Le choix reste modifiable pendant la vérification.
function styleDefaults() {
  if (!isPhoto()) S.style = 'noir';
  else if (S.style !== 'emoji') S.style = 'decor';
  showStyle();
}
$('styleBtn').onclick = () => {
  const list = stylesHere();
  const i = list.findIndex(([st, em]) => st === S.style && (st !== 'emoji' || em === S.emoji));
  const [st, em] = list[(i + 1) % list.length];
  S.style = st;
  if (em) S.emoji = em;
  showStyle();
  renderReview();
};
$('audioBtn').onclick = () => {
  S.keepAudio = !S.keepAudio;
  $('audioBtn').classList.toggle('on', S.keepAudio);
  $('audioNote').textContent = S.keepAudio ? 'Son gardé. La voix aussi permet de reconnaître quelqu\'un.' : 'Son coupé : la vidéo sera muette.';
};
document.addEventListener('keydown', (e) => {
  if ($('s-review').hidden || isPhoto() || e.target.tagName === 'INPUT') return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); stopPlay(); goTo(S.t - 1 / S.fps); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); stopPlay(); goTo(S.t + 1 / S.fps); }
  else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
});
window.addEventListener('resize', () => { if (!$('s-review').hidden) { sizeTimeline(); renderReview(); } });

// Diagnostic : plusieurs façons de recopier l'image de la vidéo, pour savoir lesquelles donnent autre chose que du gris
// sur ce navigateur (écart de luminosité dans l'image : 0 = une seule couleur).
async function diagProbe() {
  const c = Object.assign(document.createElement('canvas'), { width: 32, height: 32 });
  const ctx = c.getContext('2d', { willReadFrequently: true });
  const spread = () => {
    const d = ctx.getImageData(0, 0, 32, 32).data;
    let lo = 255, hi = 0;
    for (let p = 0; p < d.length; p += 4) { const l = (d[p] * 3 + d[p + 1] * 6 + d[p + 2]) / 10; if (l < lo) lo = l; if (l > hi) hi = l; }
    return Math.round(hi - lo);
  };
  const probe = async (name, fn) => {
    try { ctx.clearRect(0, 0, 32, 32); await fn(); window.diag(`essai ${name} : écart ${spread()}`); } catch (e) { window.diag(`essai ${name} : erreur ${e && e.message}`); }
  };
  const draw = () => ctx.drawImage(video, 0, 0, 32, 32);
  const bitmap = async () => { const b = await createImageBitmap(video); ctx.drawImage(b, 0, 0, 32, 32); b.close(); };
  window.diag(`api VideoDecoder=${'VideoDecoder' in window} VideoEncoder=${'VideoEncoder' in window} VideoFrame=${'VideoFrame' in window} rvfc=${hasRVFC}`);
  for (const codec of ['avc1.42001f', 'vp8', 'vp09.00.10.08']) {
    if ('VideoEncoder' in window) try { window.diag(`encodeur ${codec} ${(await VideoEncoder.isConfigSupported({ codec, width: 1280, height: 720, bitrate: 4e6 })).supported}`); } catch (e) { window.diag(`encodeur ${codec} erreur ${e && e.message}`); }
  }
  if ('VideoDecoder' in window) try { window.diag(`décodeur avc ${(await VideoDecoder.isConfigSupported({ codec: 'avc1.64002a' })).supported}`); } catch (e) { window.diag(`décodeur erreur ${e && e.message}`); }
  const t = Math.min(0.5, S.duration / 2);
  await seekTo(t);
  await probe('dessin', draw);
  await probe('bitmap', bitmap);
  if ('VideoFrame' in window) await probe('videoframe', () => { const f = new VideoFrame(video); ctx.drawImage(f, 0, 0, 32, 32); f.close(); });
  // Même chose avec la vidéo affichée en grand, puis en cours de lecture.
  const old = video.style.cssText;
  video.style.cssText = 'opacity:1;width:160px;height:160px;z-index:98';
  await seekTo(t);
  await sleep(500);
  await probe('affichée dessin', draw);
  await probe('affichée bitmap', bitmap);
  video.muted = true;
  try { await video.play(); await sleep(400); await probe('lecture dessin', draw); await probe('lecture bitmap', bitmap); } catch (e) { window.diag('lecture refusée ' + (e && e.message)); }
  video.pause();
  video.style.cssText = old;
  await probe('cachée après lecture', draw);
  await seekTo(0);
}

/* ---------- Création du fichier masqué ---------- */

// Diagnostic : quelles variantes du fichier produit Safari accepte de lire dans la page.
function diagPreview(raw, scrubbed) {
  const tries = { brut: raw, nettoye: scrubbed, sansType: new Blob([scrubbed]), brutSansType: new Blob([raw]) };
  for (const [k, b] of Object.entries(tries)) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0';
    v.onloadedmetadata = () => window.diag(`essai ${k} : lu ${v.videoWidth}x${v.videoHeight}`);
    v.onerror = () => window.diag(`essai ${k} : erreur ${v.error && v.error.code}`);
    document.body.append(v);
    v.src = URL.createObjectURL(b);
  }
}

async function finish(blob, name, info, whole = false) {
  if (S.resultUrl) URL.revokeObjectURL(S.resultUrl);
  if (S.previewUrl) URL.revokeObjectURL(S.previewUrl);
  // Fichier d'un seul tenant, et une adresse pour l'aperçu distincte de celle du téléchargement :
  // sur iPhone, Safari n'affichait pas l'aperçu une fois le téléchargement lancé.
  // `whole` : le fichier est déjà d'un seul tenant, inutile d'en refaire une copie en mémoire.
  if (!whole) blob = new Blob([await blob.arrayBuffer()], { type: blob.type });
  if (window.diag && S.exportT0) window.diag(`export fini : ${((performance.now() - S.exportT0) / 1000).toFixed(1)} s`);
  S.resultUrl = URL.createObjectURL(blob);
  S.previewUrl = URL.createObjectURL(blob);
  S.resultFile = new File([blob], name, { type: blob.type });
  $('result').hidden = isPhoto();
  $('resultImg').hidden = !isPhoto();
  // Safari sur iPhone refuse parfois de lire dans la page la vidéo qu'il vient de produire (erreur 4), alors que
  // le fichier enregistré se lit très bien. Plutôt qu'un lecteur cassé, on dit où la regarder.
  $('result').onerror = () => {
    if (isPhoto() || !S.previewUrl) return;
    $('result').hidden = true;
    $('doneCheck').textContent = "L'aperçu ne s'affiche pas ici. Ouvre la vidéo enregistrée et regarde-la en entier avant de poster.";
  };
  (isPhoto() ? $('resultImg') : $('result')).src = S.previewUrl;
  $('download').href = S.resultUrl;
  $('download').download = name;
  $('share').hidden = !ANDROID && !(navigator.canShare && navigator.canShare({ files: [S.resultFile] }));
  $('doneTitle').textContent = isPhoto() ? 'Prête.' : 'Prête.';
  $('doneCheck').textContent = isPhoto() ? 'Regarde-la de près avant de poster.' : 'Regarde-la en entier avant de poster.';
  $('doneInfo').textContent = `${info}, ${(blob.size / 1e6).toFixed(1).replace('.', ',')} Mo.`;
  show('done');
  // Le téléchargement part tout seul. Le bouton reste là si le navigateur l'a bloqué, ou pour recommencer.
  $('download').click();
}

async function exportPhoto() {
  S.sel = null;
  decorLevel = new WeakMap();
  S.exportT0 = performance.now();
  $('fatal').hidden = true;
  drawSource(vctx);
  paint(vctx, 0, false);
  const blob = await new Promise((r) => view.toBlob(r, 'image/jpeg', 0.92));
  if (!blob) { fail($('fatal'), "Ce navigateur n'a pas pu créer la photo."); return; }
  finish(await stripJpeg(blob), 'photo-masquee.jpg', 'Fichier JPEG');
}

// Certains navigateurs (Safari) glissent leurs propres métadonnées dans le JPEG qu'ils produisent. On ne garde que ce
// qu'il faut pour afficher l'image : APP0 (JFIF), APP14 (couleurs Adobe) et les données. Repris de Masque (onestlatech/masque, AGPL-3.0).
async function stripJpeg(blob) {
  const b = new Uint8Array(await blob.arrayBuffer());
  if (b[0] !== 0xff || b[1] !== 0xd8) return blob;
  const parts = [b.subarray(0, 2)];
  for (let i = 2; i + 4 <= b.length;) {
    if (b[i] !== 0xff) return blob;   // forme inattendue : on rend la photo telle quelle plutôt qu'un fichier cassé
    const m = b[i + 1];
    if (m === 0xda) { parts.push(b.subarray(i)); break; }   // après SOS, ce ne sont plus que les données de l'image
    const end = i + 2 + ((b[i + 2] << 8) | b[i + 3]);
    if (!((m >= 0xe0 && m <= 0xef && m !== 0xe0 && m !== 0xee) || m === 0xfe)) parts.push(b.subarray(i, end));
    i = end;
  }
  return new Blob(parts, { type: 'image/jpeg' });
}

// Le navigateur écrit dans un fichier MP4 la date et l'heure de sa création. On les remet à zéro :
// le fichier produit ne dit plus quand il a été fait. On efface aussi le nom du logiciel qui l'a écrit, et ce que
// l'export rapide reprend des pistes du fichier d'origine : leur nom et leur langue.
// La boîte moov, qui porte tout cela, est cherchée puis lue en entier. Seul le premier Mo du fichier était lu :
// sur une longue vidéo, moov le dépasse (vers 20 min à 60 images par seconde, 32 min à 30) et rien n'était nettoyé.
async function scrubMp4Dates(blob) {
  // Boîtes du premier niveau : on ne lit que leur en-tête, jusqu'à trouver moov.
  let at = 0, len = 0;
  for (;;) {
    if (at + 8 > blob.size) return blob;
    const h = new DataView(await blob.slice(at, at + 16).arrayBuffer());
    const t = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
    len = h.getUint32(0);
    if (len === 1 && h.byteLength === 16) len = Number(h.getBigUint64(8));   // taille écrite sur 64 bits (grosse boîte mdat)
    else if (len === 0) len = blob.size - at;                                  // boîte qui va jusqu'à la fin du fichier
    if (len < 8 || at + len > blob.size) return blob;   // boîte coupée ou de forme inattendue : on n'y touche pas
    if (t === 'moov') break;
    at += len;
  }
  const head = new Uint8Array(await blob.slice(at, at + len).arrayBuffer());
  scrubMp4Bytes(head);
  return new Blob([blob.slice(0, at), head, blob.slice(at + len)], { type: blob.type });
}

// Même nettoyage, fait sur place dans les octets : la boîte moov seule, ou le fichier entier quand il est déjà en mémoire.
function scrubMp4Bytes(head) {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const type = (p) => String.fromCharCode(head[p + 4], head[p + 5], head[p + 6], head[p + 7]);
  const walk = (start, end) => {
    for (let p = start; p + 8 <= end;) {
      const size = view.getUint32(p);
      if (size < 8 || p + size > end) return;   // boîte coupée ou de forme inattendue : on n'y touche pas
      const t = type(p);
      if (t === 'moov' || t === 'trak' || t === 'mdia' || t === 'minf' || t === 'stbl') walk(p + 8, p + size);
      else if (t === 'mvhd' || t === 'tkhd' || t === 'mdhd') {
        head.fill(0, p + 12, p + 12 + (head[p + 8] === 1 ? 16 : 8));
        const lang = head[p + 8] === 1 ? 40 : 28;
        if (t === 'mdhd' && size >= lang + 4) head.set([0x55, 0xc4], p + lang);   // langue de la piste : « und », non précisée
      }
      else if (t === 'hdlr') head.fill(0, p + 32, p + size);   // nom donné à la piste par le logiciel
      else if (t === 'stsd' && size >= 16 + 82 && /^(avc|hvc|hev|vp0|av0)/.test(type(p + 16))) head.fill(0, p + 16 + 50, p + 16 + 82);   // nom de l'encodeur
      // Nom de piste, étiquettes : la boîte est vidée et devient « free », que les lecteurs ignorent.
      else if (t === 'udta' || t === 'meta') { head.set([102, 114, 101, 101], p + 4); head.fill(0, p + 8, p + size); }
      p += size;
    }
  };
  walk(0, head.length);
}

function pickMime() {
  if (!window.MediaRecorder) return null;
  const list = [
    'video/mp4;codecs="avc1.640028,mp4a.40.2"',
    'video/mp4;codecs="avc1.42E01F,mp4a.40.2"',
    'video/mp4',
    'video/webm;codecs="vp9,opus"',
    'video/webm;codecs="vp8,opus"',
    'video/webm',
  ];
  return list.find((m) => MediaRecorder.isTypeSupported(m)) || null;
}

// Export rapide. Renvoie false s'il n'a pas pu aller au bout : l'export suivant se fera par enregistrement.
async function exportFast() {
  const job = { cancelled: false };
  S.job = job;
  $('fatal').hidden = true;
  show('export');
  $('exportBar').style.width = '0';
  $('exportPct').textContent = '0%';
  $('exportText').textContent = '';
  await keepAwake(true);

  let made = null, audioKept = false, input = null;
  try {
    input = new MB.Input({ source: new MB.BlobSource(S.file), formats: MB.ALL_FORMATS });
    const output = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new MB.BufferTarget() });
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(S.W, S.H) : Object.assign(document.createElement('canvas'), { width: S.W, height: S.H });
    const ctx = canvas.getContext('2d');
    let first = null;
    const conversion = await MB.Conversion.init({
      input,
      output,
      video: {
        // L'image est toujours refaite, redressée et masquée : celle d'origine n'est jamais recopiée telle quelle.
        forceTranscode: true,
        allowTransformationMetadata: false,
        width: S.W,
        height: S.H,
        fit: 'fill',
        codec: 'avc',
        bitrate: clamp(S.W * S.H * 4, 2_500_000, 10_000_000),
        process: (sample) => {
          // La bibliothèque compte le temps depuis sa première image ; on le remet sur l'horloge de l'analyse.
          if (first == null) first = sample.timestamp;
          sample.draw(ctx, 0, 0, S.W, S.H);
          paint(ctx, sample.timestamp - first + S.first, false);
          return canvas;
        },
        processedWidth: S.W,
        processedHeight: S.H,
      },
      audio: { discard: !S.keepAudio },
      tags: {},   // rien du fichier d'origine (lieu, date, modèle du téléphone) n'est repris
      showWarnings: false,
    });
    const kept = conversion.utilizedTracks;
    if (!conversion.isValid || kept.filter((t) => t.type === 'video').length !== 1) throw new Error('vidéo non prise en charge');
    audioKept = kept.some((t) => t.type === 'audio');
    conversion.onProgress = (p) => {
      const pct = Math.floor(clamp(p * 100, 0, 100));
      $('exportBar').style.width = pct + '%';
      $('exportPct').textContent = pct + '%';
    };
    job.cancel = () => conversion.cancel();
    await conversion.execute();
    // Nettoyé sur place puis copié une seule fois : une longue vidéo ne tient en mémoire qu'en deux exemplaires
    // au plus, au lieu de quatre, ce qui évite que la page plante sur un téléphone.
    const bytes = new Uint8Array(output.target.buffer);
    const raw = window.diag ? new Blob([bytes], { type: 'video/mp4' }) : null;
    scrubMp4Bytes(bytes);
    made = new Blob([bytes], { type: 'video/mp4' });
    if (raw) diagPreview(raw, made);
  } catch (e) {
    if (!job.cancelled) console.error(e);
  }
  if (input) try { input.dispose(); } catch { /* déjà libéré */ }
  releaseDecoders();
  S.job = null;
  await keepAwake(false);

  if (job.cancelled) { openReview(0); return true; }
  if (!made || !made.size) return false;
  const sound = audioKept ? 'avec le son' : S.keepAudio ? "sans le son (il n'a pas pu être repris)" : 'sans le son';
  finish(made, 'video-masquee.mp4', `Fichier MP4, ${sound}, export rapide`, true);
  return true;
}

async function exportVideo() {
  endPeek();
  stopPlay();
  S.sel = null;
  decorLevel = new WeakMap();   // le fichier produit ne dépend pas des images regardées avant
  S.exportT0 = performance.now();
  if (window.diag) window.diag(`export ${S.style}, ${S.fast ? 'rapide' : 'de secours'}`);
  if (S.fast) {
    if (await exportFast()) return;
    // L'enregistrement doit démarrer juste après un appui sur le bouton (pour le son sur iPhone) : on redemande.
    S.fast = false;
    openReview(0);
    fail($('fatal'), "L'export rapide n'a pas marché ici. Touche Exporter à nouveau : la vidéo sera créée à vitesse normale.");
    return;
  }
  const mime = pickMime();
  if (!mime || !view.captureStream) {
    fail($('fatal'), "Ce navigateur ne sait pas créer de vidéo. Essaie avec Chrome ou Safari à jour.");
    return;
  }
  $('fatal').hidden = true;

  // À faire tout de suite, pendant que le navigateur sait encore que l'utilisateur vient de toucher le bouton
  // (sinon l'iPhone refuse de lire la vidéo avec le son).
  const keepAudio = S.keepAudio;
  let audioDest = null, audioFailed = false;
  if (keepAudio) {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      S.audioCtx = S.audioCtx || new AC();
      S.audioCtx.resume();
      S.audioNode = S.audioNode || S.audioCtx.createMediaElementSource(video);
      audioDest = S.audioCtx.createMediaStreamDestination();
      S.audioNode.connect(audioDest);
    } catch (e) {
      console.error(e);
      audioFailed = true;
    }
  }
  video.muted = !keepAudio;
  video.volume = 1;
  const unlock = video.play();
  if (unlock) await unlock.then(() => video.pause(), () => {});

  const job = { cancelled: false };
  S.job = job;
  show('export');
  $('exportBar').style.width = '0';
  $('exportPct').textContent = '0%';
  $('exportText').textContent = audioFailed ? "Le son n'a pas pu être repris : la vidéo sera muette." : '';
  await keepAwake(true);

  const draw = (t) => {
    vctx.drawImage(video, 0, 0, S.W, S.H);
    paint(vctx, t, false);
  };

  const sought = await seekSure(0);
  if (job.cancelled || !sought) {
    // Sans confirmation, l'image affichée n'est peut-être pas la première : ses masques ne lui iraient pas.
    if (audioDest) S.audioNode.disconnect(audioDest);
    video.muted = true;
    S.job = null;
    await keepAwake(false);
    openReview(0);
    if (!job.cancelled) fail($('fatal'), "La création de la vidéo a échoué sur ce navigateur. Essaie avec Chrome ou Safari à jour.");
    return;
  }
  draw(0);

  // La vidéo produite est un enregistrement de cette image masquée : l'original n'y entre jamais.
  const stream = view.captureStream();
  if (audioDest) for (const tr of audioDest.stream.getAudioTracks()) stream.addTrack(tr);

  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: clamp(S.W * S.H * 4, 2_500_000, 10_000_000), audioBitsPerSecond: 128_000 });
  const chunks = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
  const stopped = new Promise((r) => { rec.onstop = r; });
  rec.start();
  draw(0);

  let running = true;
  const frame = (t) => {
    if (!running) return;
    draw(t);
    const pct = Math.floor(clamp(t / S.duration * 100, 0, 100));
    $('exportBar').style.width = pct + '%';
    $('exportPct').textContent = pct + '%';
  };
  const loop = hasRVFC
    ? (_, meta) => { frame(meta.mediaTime - S.start); if (running) video.requestVideoFrameCallback(loop); }
    : () => { frame(video.currentTime - S.start); if (running) requestAnimationFrame(loop); };
  if (hasRVFC) video.requestVideoFrameCallback(loop); else requestAnimationFrame(loop);

  // Si la page passe en arrière-plan, on met tout en pause pour ne pas abîmer la vidéo.
  const onHide = () => {
    if (document.hidden) { video.pause(); if (rec.state === 'recording') rec.pause(); }
    else { if (rec.state === 'paused') rec.resume(); video.play().catch(() => {}); }
  };
  document.addEventListener('visibilitychange', onHide);

  let failed = false;
  try {
    const ended = once(video, 'ended', 'error');
    while (document.hidden && !job.cancelled) await sleep(300);
    await video.play();
    job.cancel = () => video.dispatchEvent(new Event('ended'));
    await ended;
  } catch (e) {
    console.error(e);
    failed = true;
  }
  video.pause();
  if (!job.cancelled && !failed) { frame(S.duration); await sleep(200); }
  running = false;
  document.removeEventListener('visibilitychange', onHide);
  if (rec.state !== 'inactive') rec.stop();
  await stopped;
  for (const tr of stream.getTracks()) tr.stop();
  if (audioDest) S.audioNode.disconnect(audioDest);
  video.muted = true;
  S.job = null;
  await keepAwake(false);

  if (job.cancelled) { openReview(0); return; }
  if (failed || !chunks.length) {
    openReview(0);
    fail($('fatal'), "La création de la vidéo a échoué sur ce navigateur. Essaie avec Chrome ou Safari à jour.");
    return;
  }

  const type = (rec.mimeType || mime).split(';')[0];
  const mp4 = type.includes('mp4');
  const made = new Blob(chunks, { type });
  finish(mp4 ? await scrubMp4Dates(made) : made, 'video-masquee.' + (mp4 ? 'mp4' : 'webm'), `Fichier ${mp4 ? 'MP4' : 'WebM'}${audioDest ? ', avec le son' : ', sans le son'}`);
}

$('export').onclick = () => (isPhoto() ? exportPhoto() : exportVideo());
$('share').onclick = async () => {
  if (ANDROID) { await androidSend(S.resultFile, 'share'); return; }
  try { await navigator.share({ files: [S.resultFile] }); } catch { /* partage annulé */ }
};
// Dans l'app Android, « Télécharger » devient « Enregistrer » : le fichier va dans la galerie.
if (ANDROID) {
  $('download').innerHTML = 'Enregistrer<span>↓</span>';
  $('share').textContent = 'Partager';
  $('download').addEventListener('click', async (e) => {
    e.preventDefault();
    const where = isPhoto() ? 'Images/vesky' : 'Films/vesky';
    const r = await androidSend(S.resultFile, 'save');
    $('doneInfo').textContent = $('doneInfo').textContent.replace(/ (Enregistrée|Pas enregistrée).*$/, '')
      + (r === 'saved' ? ` Enregistrée dans ${where}.` : " Pas enregistrée : réessaie avec le bouton.");
  });
}
$('back').onclick = () => { $('result').pause(); openReview(S.t); };

/* ---------- Annuler, recommencer ---------- */

function cancelJob() {
  if (!S.job) return;
  S.job.cancelled = true;
  if (S.job.cancel) S.job.cancel();
}

function resetAll() {
  cancelJob();
  S.job = null;
  stopPlay();
  keepAwake(false);
  $('result').pause();
  $('result').removeAttribute('src');
  $('resultImg').removeAttribute('src');
  if (S.srcUrl) URL.revokeObjectURL(S.srcUrl);
  if (S.resultUrl) URL.revokeObjectURL(S.resultUrl);
  if (S.previewUrl) URL.revokeObjectURL(S.previewUrl);
  S.srcUrl = S.resultUrl = S.previewUrl = S.resultFile = S.img = S.file = null;
  S.tracks = [];
  briefList = null;
  if ($('brief')) $('brief').onclick = null;
  S.frames = [];
  density = null;
  tones.length = 0;
  S.raw = [];
  S.reviewMoves = null;
  S.manual = [];
  S.sel = null;
  S.t = 0;
  S.start = S.first = 0;
  $('fatal').hidden = true;
}

function goHome() {
  resetAll();
  if ($('turbo')) $('turbo').checked = false;
  video.removeAttribute('src');
  video.load();
  $('file').value = '';
  show('home');
}

$('scanCancel').onclick = goHome;
$('exportCancel').onclick = cancelJob;
$('restart2').onclick = goHome;

for (const ev of ['dragenter', 'dragover']) $('pickLabel').addEventListener(ev, (e) => { e.preventDefault(); $('pickLabel').classList.add('over'); });
for (const ev of ['dragleave', 'drop']) $('pickLabel').addEventListener(ev, (e) => { e.preventDefault(); $('pickLabel').classList.remove('over'); });
$('pickLabel').addEventListener('drop', (e) => {
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f && !$('file').disabled) loadFile(f);
});
// Diagnostic à l'écran (adresse avec ?diag) : pour voir ce qui se passe sur un téléphone sans outils de développeur.
// Le journal survit à un rechargement de la page.
if (/[?&](diag|essai)\b/.test(location.search)) {
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:0;right:0;top:0;max-height:30vh;pointer-events:none;overflow:auto;margin:0;padding:6px;font:10px/1.3 monospace;background:#000c;color:#0f0;z-index:99;white-space:pre-wrap';
  document.body.append(box);
  const t0 = performance.now();
  const log = (m) => {
    let all = '';
    try { all = (sessionStorage.getItem('diag') || '') + `${((performance.now() - t0) / 1000).toFixed(1)} ${m}\n`; sessionStorage.setItem('diag', all); } catch { all += m + '\n'; }
    box.textContent = all;
    box.scrollTop = 1e9;
  };
  window.diag = log;
  log(`--- chargement, sw=${!!(navigator.serviceWorker && navigator.serviceWorker.controller)} nav=${performance.getEntriesByType('navigation')[0]?.type}`);
  for (const ev of ['pagehide', 'pageshow', 'visibilitychange', 'focus', 'blur']) window.addEventListener(ev, () => log(ev + ' ' + document.visibilityState));
  $('file').addEventListener('click', () => log('clic sélecteur'));
  $('file').addEventListener('cancel', () => log('sélecteur annulé'));
  $('file').addEventListener('input', () => log('input ' + $('file').files.length));
  $('file').addEventListener('change', () => { const f = $('file').files[0]; log(`change ${f ? `${f.name} ${f.type} ${f.size}` : 'vide'}`); });
  for (const ev of ['loadstart', 'loadedmetadata', 'loadeddata', 'error', 'stalled', 'suspend', 'abort', 'emptied']) video.addEventListener(ev, () => log('video ' + ev + (ev === 'error' && video.error ? ' ' + video.error.code + ' ' + video.error.message : '')));
  window.addEventListener('error', (e) => log('ERREUR ' + e.message));
  for (const ev of ['loadeddata', 'error']) $('result').addEventListener(ev, () => log('aperçu ' + ev + (ev === 'error' && $('result').error ? ' ' + $('result').error.code + ' ' + $('result').error.message : '')));
  window.addEventListener('unhandledrejection', (e) => log('REJET ' + (e.reason && e.reason.message)));
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('controllerchange', () => log('controllerchange'));
}

$('file').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  if (f) loadFile(f);
});

// iPhone : la photothèque ne transmet pas toujours la vidéo choisie (restée dans iCloud, ou qu'elle n'arrive pas à
// préparer) et se ferme sans rien rendre. « Choisir le fichier » passe : si rien n'arrive, on le dit.
if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) {
  let waiting = null;
  const nothingCame = () => {
    if (waiting) return;
    waiting = setTimeout(() => {
      waiting = null;
      if (!S.file && !$('s-home').hidden) fail($('homeError'), "Aucune vidéo reçue : la photothèque de l'iPhone n'en transmet pas toujours. Enregistre la vidéo dans Fichiers (Partager, puis « Enregistrer dans Fichiers »), puis touche le carré et « Choisir le fichier ».");
    }, 4000);
  };
  $('file').addEventListener('cancel', nothingCame);
  $('file').addEventListener('click', () => addEventListener('focus', nothingCame, { once: true }));
  $('file').addEventListener('change', () => { clearTimeout(waiting); waiting = null; });
}

/* ---------- Navigateur intégré d'une app ---------- */

// Ouvert depuis un lien TikTok, Instagram ou Facebook, vesky tourne dans le navigateur de l'app, qui lit mal
// les vidéos. On invite à rouvrir la page dans le vrai navigateur, par le menu ⋯ qu'elles mettent en haut à droite.
const IN_APP = ((ua) => /musical_ly|BytedanceWebview|TikTok/.test(ua) ? 'TikTok' : /Instagram/.test(ua) ? 'Instagram' : /FBAN|FBAV|FB_IAB/.test(ua) ? 'Facebook' : null)(navigator.userAgent);
if (IN_APP) {
  $('inAppText').textContent = `Tu es dans le navigateur de ${IN_APP}, qui lit mal les vidéos. Touche ⋯ en haut à droite, puis « Ouvrir dans le navigateur » ou « dans Safari ».`;
  $('inApp').hidden = false;
}

/* ---------- Installer l'app ---------- */

// Le site s'installe déjà comme une app (manifest.webmanifest, sw.js) : ce bouton le fait savoir.
// Android : la fenêtre d'installation du navigateur. iPhone : Apple ne permet pas de bouton, on montre les gestes.
// Rien n'apparaît si l'app est déjà ouverte depuis l'écran d'accueil, ni sur ordinateur.
{
  const installed = !!ANDROID || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const touch = matchMedia('(pointer: coarse)').matches;
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  let prompt = null;
  const button = $('install'), sheet = $('iosSheet');
  const closeSheet = () => { sheet.hidden = true; button.focus(); };

  if (!installed && touch && ios) {
    button.hidden = false;
    if (/Instagram|FBAN|FBAV|TikTok|musical_ly|Snapchat|LinkedInApp|Twitter/.test(ua)) $('iosInApp').hidden = false;
    else if (/CriOS|FxiOS|EdgiOS/.test(ua)) $('iosShare').textContent = "Touche le bouton Partager, dans la barre d'adresse";
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    if (installed || !touch) return;
    prompt = e;
    button.hidden = false;
  });
  window.addEventListener('appinstalled', () => { button.hidden = true; prompt = null; });
  button.onclick = async () => {
    if (ios) {
      sheet.hidden = false;
      $('iosClose').focus();
    } else if (prompt) {
      const p = prompt;
      prompt = null;
      button.hidden = true;   // refusée ou acceptée, la fenêtre ne peut servir qu'une fois
      await p.prompt();
    }
  };
  $('iosClose').onclick = closeSheet;
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });
}

// Accès aux données pour les tests : en local, ou avec ?debug (version de test de l'app Android).
if (DEBUG) window.vesky = {
  S, frameIndex, setupBriefReview, maskDensity, stabilizeEdges, localRunner, paint, inMask,
  retrack: (o) => { Object.assign(TRACK, o); buildTracks(S.raw); },
  // Refait le tri des détections gardées de l'analyse (S.found) avec d'autres réglages, puis le suivi.
  rejudge: (o, t = {}, r = {}) => {
    Object.assign(JUDGE, o);
    Object.assign(RULE, r);
    Object.assign(TRACK, t);
    const results = [];
    for (const { found, i, j, small } of S.found) {
      const boxes = judge(found.map((b) => ({ ...b })));
      boxes.small = small;
      for (const b of boxes) b.at = i;
      for (let k = i; k <= j; k++) if (!results[k]) results[k] = boxes;
    }
    for (let k = 0; k < results.length; k++) results[k] ||= [];
    linkPasses(results);
    S.raw = results;
    buildTracks(results);
  },
};

$('version').textContent = 'version ' + VERSION;

init();
