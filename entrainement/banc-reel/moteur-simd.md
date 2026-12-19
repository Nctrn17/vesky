# Détection sur Android avec WebAssembly SIMD

Le site propose Turbo en option sur les navigateurs de bureau compatibles.
ONNX Runtime reste le moteur par défaut. Le choix de Turbo concerne une
seule vidéo. Aucun changement de cadence ou de résolution ne lui est associé.
Le site prépare `models/turbo-v1.bin` (7,6 Mo) sur ordinateur avant le choix
du fichier et vérifie son empreinte avant utilisation. Le modèle est gardé
dans le cache local. Les téléphones et l'application Android ne le chargent pas.
Les outils de compilation et de mesure restent hors du site. La préparation des
tenseurs mesure la luminosité pendant la séparation des canaux RGB ou BGR.
Le mode nuit conserve deux inférences avec exactement les mêmes entrées.

## Protocole

Deux montages A et B de 64 secondes chacun, 1280 × 720, 30 images/s,
sans son. Chaque montage réunit huit extraits publics distincts de huit
secondes du corpus local `test/reel`. La liste ordonnée se trouve dans
`montages.mjs`. Les coupes permettent de charger le processeur en continu
mais ne reproduisent pas un plan-séquence. Ce test ne mesure pas l'export.
Les scènes, la température initiale et la contention mémoire influencent
le résultat. Comparer les moteurs avec le même fichier et le même appareil.

Le banc Android sert uniquement sur 127.0.0.1 via un port ADB temporaire.
Il charge les ressources avant la sélection, puis refuse les fichiers et
ne reçoit du navigateur que les mesures de ce test, dont les rectangles
pour la comparaison. Les fichiers de mesure restent sur le PC dans
`test/rendu`, ignoré par Git. Aucune sélection dans la galerie. La liaison
USB reste active pour suivre la chauffe. Le banc interroge Android toutes les
7,5 secondes et suspend les nouvelles inférences au niveau 2. Au niveau 3,
il interrompt le test. Le temps total inclut les pauses.

## Reproduire depuis la racine

Utiliser Node 24, FFmpeg, Python avec NumPy et ONNX, Zig 0.13 et, pour le
téléphone, ADB avec un seul Android autorisé et Chrome au premier plan.
Le générateur refuse les modèles dont l'empreinte a changé. Il ne prend en
charge que les deux graphes actuels. Ne pas publier les fichiers générés.

```sh
node outils/build.mjs
node test/entrees-detecteur.mjs
node test/yunet-hors-ligne.mjs
node entrainement/simd/montages.mjs
python entrainement/simd/compiler.py
zig cc -target wasm32-freestanding -O3 -msimd128 -mrelaxed-simd -DFUSED -ffp-contract=off -fno-strict-aliasing -nostdlib -s '-Wl,--no-entry' '-Wl,--export=centerface' '-Wl,--export=yunet' '-Wl,--export=__heap_base' -o test/rendu/net.wasm test/rendu/net.c
node entrainement/simd/comparer.mjs --dense
node entrainement/simd/assembler.mjs
node entrainement/simd/android.mjs B simd
node entrainement/simd/android.mjs B ort
node entrainement/simd/masques.mjs B
```

L'assembleur écrit le fichier binaire et affiche son empreinte à comparer à
celle de `turbo.js`. Pour vérifier l'intégration, lancer `node outils/dev-server.mjs`
puis `node test/turbo.mjs` avec la vidéo synthétique `test/test2.mp4`.
Le script de montage évite d'écraser les vidéos existantes. Laisser refroidir
entre les deux essais Android. Répéter avec A. Le banc exige quatre fils
et contrôle les 1 920 résultats. Le mode strict se compile sans
`-DFUSED -mrelaxed-simd`. Le moteur expérimental utilise les poids float32
du dépôt et des convolutions spécialisées. Les opérations fusionnées et
la sigmoïde peuvent produire des écarts numériques selon le processeur.

## Critères de comparaison

`comparer.mjs --dense` échantillonne une image par seconde, sans la passe
de nuit additionnelle. Il compare les sorties brutes sur les mêmes pixels
et les seuils 0,10 de CenterFace et 0,15, 0,20, 0,30 de YuNet. L'option
`--raw` désactive le retour au moteur d'origine. Sur B, au deuxième
échantillon, la cellule 6631 du niveau 8 de YuNet obtient 0,15000000448
avec ONNX Runtime contre 0,14999996729 en calcul fusionné et 0,14999999704
en calcul strict. Le seuil de maintien change donc de côté.

Le banc recalcule la passe du modèle concerné avec ONNX Runtime dès qu'un
score se trouve à moins de 0,00001 d'un seuil surveillé. Cette marge est
empirique. Elle ne couvre pas toutes les décisions du suivi, les égalités
entre candidats ou l'arrondi des contours. Le chargement des deux moteurs
augmente la mémoire requise. `masques.mjs` compare ensuite les rectangles
stabilisés arrondis et les coins de chaque image, indépendamment de l'ordre.
Une différence exige une inspection. Même une égalité parfaite ne prouve
pas que le détecteur initial a trouvé tous les visages.

## Résultats du banc local

Sur Chrome PC, ajouter `--pc` aux commandes Android et de comparaison des
masques. Le montage A a pris 301,70 s avec ONNX Runtime et 227,31 s avec
le prototype, soit 24,7 % de temps gagné sur ces deux passages. Les 1 920
images ont été traitées dans les deux cas. Les géométries diffèrent sur
35 images. Le nombre de reprises diffère aussi (7 contre 11). Impossible
d'attribuer ces écarts au seul calcul SIMD. Les différences touchent les 31
premières images, puis quatre autres images avec un pixel de différence sur
un bord ou une position. L'équivalence de couverture n'est pas établie.

Sur PC avec les mêmes pixels en entrée, les 128 échantillons du mode dense
ont passé les seuils surveillés sans divergence après 14 recalculs CenterFace
et 6 YuNet. Ce contrôle ne teste ni le suivi ni les coins des masques.

Sur le Nothing A059, le montage A avec le moteur de référence à quatre fils
a pris 244,87 s (3,83 s/s). Sur B, le prototype à quatre fils a pris
732,67 s dont 307,38 s de pauses thermiques du banc. Ces deux mesures sont
sur des vidéos différentes et ne permettent pas de calculer un gain. B a
traité les 1 920 images mais une longue pause a déclenché des recherches
image par image. Le délai de blocage de la lecture a depuis été corrigé.
Le test `test/analyse.mjs` simule une pause de 4,6 s et une reprise lente.
