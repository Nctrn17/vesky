# vesky

*[English version](README.en.md)*

Masquer les visages d'une vidéo ou d'une photo avant de la poster, directement dans le navigateur du téléphone.
Rien n'est envoyé à un serveur : pas de compte, pas de statistiques, pas de fichier tiers chargé depuis un autre site.

## Pourquoi

Les vidéos de blocus et de manifestation servent à identifier les personnes filmées. Un flou ou une mosaïque
peuvent être défaits par une IA. Un carré plein, non : il n'y a plus d'image dessous.

## Ce que fait l'outil

Sur ordinateur compatible, coche **Turbo · expérimental** avant de choisir une vidéo pour essayer le moteur accéléré. Le moteur habituel reste sélectionné par défaut et revient à chaque nouveau fichier. Turbo garde la résolution choisie avec « Mode rapide ». Il peut modifier les masques ou manquer des visages. Vérifie la vidéo entière avant de la partager. Les [mesures et limites du moteur](entrainement/banc-reel/moteur-simd.md) détaillent les essais.

1. Tu choisis une vidéo ou une photo.
2. Vesky place un masque opaque sur chaque visage détecté. Pour une vidéo, touche le carré de style une fois pour passer du noir à « Fondu ». Ce mode peint les masques en noir avant de les colorer avec les tons environnants. Les photos proposent un gris adapté au décor. Les émojis reposent toujours sur un fond noir. Voir le [comparatif des rendus](entrainement/banc-reel/rendu.md).
3. Tu vérifies et tu ajoutes les masques manquants. En vidéo, touche un masque automatique puis maintiens « Voir (tenir) » pour regarder dessous sur l’image en pause. Il revient dès que tu relâches. Vérifie toute sa durée avant de le retirer avec ×. « Garder seul » retire pour toute leur durée les autres masques visibles sur l’image affichée, sauf notamment ceux qui passent sur le visage gardé. Les masques absents de cette image restent en place.
4. Le fichier est entièrement refait : le lieu, la date et le modèle du téléphone du fichier d'origine disparaissent.

## Ce que l'outil ne fait pas

- Il ne cache ni les vêtements, ni les tatouages, ni la voix, ni le lieu.
- Il peut rater un visage. La vérification à l'œil avant de poster reste indispensable.
- Il ne promet pas une protection totale.

## Comment le vérifier

Pas besoin de nous croire sur parole : chacun de ces points se vérifie sans rien installer de spécial.

- **App Android : aucune permission, pas même internet.** Dans les réglages du téléphone, Applications → vesky →
  Autorisations : la liste est vide. Sans la permission internet, Android interdit lui-même à l'app d'envoyer quoi que ce soit.
  Le fichier qui le déclare : `android/app/src/main/AndroidManifest.xml`.
- **Site : en mode avion.** Ouvre vesky.fr une première fois avec du réseau, puis passe en mode avion et traite une vidéo :
  tout marche. Sans réseau, rien ne peut partir.
- **Site : l'onglet Réseau du navigateur.** Sur ordinateur, ouvre les outils de développement (F12), onglet Réseau,
  puis traite une vidéo. Après le chargement de la page, aucune requête n'apparaît pendant l'analyse ni pendant l'export.
- **Site : la politique de sécurité.** Chaque fichier du site est servi avec l'en-tête `Content-Security-Policy`
  (`_headers`), visible dans l'onglet Réseau. `connect-src 'self'` interdit au navigateur toute connexion vers un autre site.
  vesky.fr lui-même ne sert que des fichiers statiques : aucun code côté serveur ne pourrait recevoir une vidéo.
- **Le test automatique** (voir « Tester ») échoue si une seule requête part après le chargement de la page.
- **Le code est public.** Les envois réseau se cherchent en quelques secondes : `grep -rn "fetch(" app.js sw.js`.
- **Le site sert ce code-là.** `bash outils/verifier-site.sh` télécharge chaque fichier de vesky.fr et le compare,
  à l'octet près, au dernier commit du dépôt (voir « Tester »).

## Comment c'est fait

- Site statique, sans étape de construction : `index.html`, `style.css`, `app.js`.
- Détection des visages : deux modèles (`models/README.md`) exécutés par ONNX Runtime Web (`detector.js`, `detect-worker.js`),
  sur plusieurs cœurs en parallèle. YuNet_n, réentraîné pour mieux voir la nuit, trouve les tout petits visages sur l'image entière (une image sur deux d'une vidéo) ;
  CenterFace trouve les autres sur l'image réduite, et pose bien moins de masques là où il n'y a pas de visage. Les images très sombres sont analysées deux fois, telles quelles et éclaircies,
  et les visages trouvés sont réunis.
- Le suivi agrandit la case de 30 %. Pour une piste brève et incertaine, Vesky peut raccourcir le maintien avant ou après la détection. Les images entre deux détections restent protégées comme avant. Voir les [essais de maintien adaptatif](entrainement/banc-reel/maintien.md).
- En vidéo, les angles peuvent s’arrondir progressivement sur un visage isolé et stable quand les deux détecteurs concordent. Les masques manuels, les photos et les masques qui se chevauchent restent rectangulaires. Voir les [essais sur la forme des masques](entrainement/banc-reel/formes.md).
- Le [banc de segmentation de tête](entrainement/banc-reel/tetes.md) reste expérimental et séparé des exports. Il peut produire un fichier HTML autonome pour mesurer la vitesse hors ligne.
- « À vérifier » classe les masques en tenant compte de leur taille, de leur durée, du score et des confirmations de CenterFace par YuNet. Aucun masque n’est retiré par ce classement. Voir les [essais de filtrage et de vitesse de YuNet](entrainement/banc-reel/yunet.md).
- Export rapide : le fichier d'origine est relu image par image, chaque image est masquée puis réencodée
  par l'encodeur du téléphone (WebCodecs, via Mediabunny). Plus rapide que la durée de la vidéo.
- Export de secours, si le navigateur ne sait pas faire l'export rapide : enregistrement de l'image masquée
  pendant qu'elle défile (canvas + MediaRecorder). `?lent` dans l'adresse force ce mode.
- Photo : JPEG.
- Installable sur l'écran d'accueil (`manifest.webmanifest`) et utilisable sans réseau : `sw.js` garde une copie
  des fichiers du site sur le téléphone. Avec du réseau, c'est la version en ligne qui est servie ;
  si le site ne répond pas en 3 secondes (réseau saturé), c'est la copie.
- Tout est servi par le site lui-même, et une politique de sécurité (`_headers`) interdit au navigateur
  toute connexion vers un autre site.

## Rangement

- À la racine : le site lui-même (`index.html`, `app.js`, `style.css`…), avec `models/` (le modèle de détection),
  `vendor/` (bibliothèques et polices) et `icons/`.
- `outils/` : construire le site publié, le servir en local, vérifier que vesky.fr sert bien ce dépôt.
- `test/` : les tests du site.
- `entrainement/` : mesure et entraînement du modèle de détection.
- `android/` et `fastlane/` : l'app Android et les textes de sa fiche.

## Mettre en ligne

Adresse : https://vesky.fr. Hébergé sur Cloudflare (Workers, fichiers statiques seulement, réglages dans `wrangler.jsonc`).

Publier :

```bash
node outils/build.mjs
npx wrangler deploy
```

## App Android

Dossier `android/` : le site entier rangé dans une app, affiché par une WebView (`MainActivity.java`).
L'app n'a aucune permission, pas même internet. Elle fait ce que le navigateur faisait seul : choisir un fichier,
enregistrer le résultat dans la galerie (Films/vesky, Images/vesky), le partager, garder l'écran allumé, et ouvrir
une vidéo partagée depuis la galerie. Les fichiers du site sont copiés dans l'app à chaque construction,
d'après la même liste que `outils/build.mjs`. Textes de la fiche : `fastlane/metadata/android/`.

Construire (JDK 17 ou plus, SDK Android 36) :

```bash
cd android && ./gradlew assembleRelease
```

L'APK sort dans `android/app/build/outputs/apk/release/`. Il est signé seulement si le fichier décrivant la clé
existe (`~/.vesky-signature/keystore.properties`, ou le chemin donné par `VESKY_KEYSTORE`).
La version de test (`assembleDebug`) embarque deux vidéos de `test/` et ouvre la page avec `?debug`,
pour piloter l'app depuis l'ordinateur (`adb forward`, puis le même protocole que `test/run-test.mjs`).

Distribution : APK sur les publications GitHub, repris par IzzyOnDroid. Pas sur le dépôt principal de F-Droid
pour l'instant : il refuse les fichiers `.wasm` déjà compilés, comme celui d'ONNX Runtime.

## Lancer en local

```bash
node outils/dev-server.mjs
```

Puis ouvrir http://localhost:5173.

## Tester

```bash
python test/make-test-video.py
node test/run-test.mjs
```

Le test ouvre Chrome sans fenêtre, analyse une vidéo dont la position des visages est connue, exporte,
puis vérifie dans le fichier produit, image par image et sur 25 points de chaque visage, qu'aucun visage
n'est visible, que les métadonnées ont disparu et qu'aucune requête n'est partie après le chargement de la page.
Il échoue (code de sortie 1) au moindre défaut.

### Aucune trace du visage dans le fichier

```bash
python test/make-faces-pair.py
node test/test-sans-trace.mjs
```

Deux vidéos identiques au pixel près, sauf l'intérieur des visages. La seconde reçoit exactement les mêmes
masques que la première, puis les deux sont exportées : les fichiers produits doivent être identiques octet
pour octet. Le résultat ne dépend donc pas du visage d'origine, et aucun filigrane ne peut permettre de le
retrouver. Le carré noir est peint sur l'image avant qu'elle parte à l'encodeur, qui ne voit jamais le visage.

### Vérifier les masques automatiques

Les barres de la frise indiquent la part estimée de l'image couverte par les masques.
Plus la barre est haute, plus la scène est cachée. « Pic » rejoint l’image la plus
masquée. Le pourcentage compte une seule fois les masques qui se chevauchent et tient
compte de tes corrections. Un pic peut simplement correspondre à une foule.

Vesky stabilise les petits mouvements des bords des masques vidéo en comblant les
retraits d'une ou deux images. La correction ajoute au maximum quatre pixels par bord.
Elle conserve la zone déjà protégée. Les photos et les masques manuels restent inchangés.

En vidéo, « À vérifier » propose jusqu’à cinq masques selon leur largeur, leur durée
et les scores de détection. Le trait jaune en haut de la frise indique la durée du suivi sélectionné.
Vérifie tout ce passage avant de retirer le masque, car le suivi peut changer de personne.
Les autres restent accessibles en touchant directement l’image.
Si « Même zone » apparaît au-dessus de la frise, touche ce bouton pour revoir une détection proche
avant ou après une interruption. La flèche indique le sens. Vesky tient compte du déplacement estimé
de la caméra. Ce peut être un autre visage. Le saut ne modifie aucun masque et ne relie pas les retraits
de deux suivis distincts. Voir les [essais sur les réapparitions](entrainement/banc-reel/decor.md).
Chaque appui met la vidéo en pause sur une détection et sélectionne le masque. Après le dernier, le parcours
reprend au début. Le bouton reste caché si aucun masque ne correspond. Un visage qui apparaît brièvement
peut être reconnaissable. Le parcours ne retire rien et ne remplace pas la vérification de toute la vidéo.

```bash
node test/test-garder-seul.mjs
node test/stabilite.mjs
```

Le test vérifie l’aperçu temporaire et le parcours des masques proposés. Il touche aussi un visage de la vidéo
de test, appuie sur « Garder seul » et vérifie que seuls les autres masques de l'image
affichée sont retirés : ni un masque qui n'apparaît que plus tard, ni un second masque qui passe sur le même visage
à un moment de la vidéo, ni un masque remis à la main.

Le second test vérifie les bords, les recouvrements, le format portrait, les corrections
et le saut au pic. Voir aussi les [essais de mouvement de caméra](entrainement/banc-reel/stabilite.md)
et la [compensation des marges sur 65 vidéos réelles](entrainement/banc-reel/compensation.md).

Le classement donne un bonus aux masques issus d’une seule analyse et à certains suivis courts selon le score
du détecteur et la proportion de détections faibles. Ces règles viennent d’un arbre de décision entraîné
hors ligne sur les 36 extraits de nuit. Aucune nouvelle analyse d’image sur le téléphone. Pour reproduire
l’expérience avec NumPy, scikit-learn et les résultats de `eval-reel.mjs` des deux banques, lancer
`python entrainement/priorites.py <dossier des banques>`. Le test de nuit sépare les extraits en deux
groupes et inverse leurs rôles pour l’apprentissage et la validation. Les annotations de jour sont provisoires.
Une piste loin des annotations n’est pas nécessairement un faux positif. Seules cinq images par extrait sont évaluées.

### Aucune date dans le fichier, même long

```bash
node test/test-metadonnees.mjs
```

Sans navigateur. Écrit des MP4 comme l'export rapide, dont une vidéo de 20 minutes à 60 images par seconde
(ses en-têtes dépassent 1 Mo) et des pistes nommées, puis vérifie qu'après nettoyage il ne reste ni date
de création, ni nom ou langue de piste, et que le fichier se relit à l'identique.

### Fichiers tiers

```bash
bash test/verifier-tiers.sh
```

Télécharge ONNX Runtime et Mediabunny depuis npm et vérifie que les fichiers du dépôt sont identiques aux
originaux, à l'octet près. Seule retouche, refaite par le script : la ligne `sourceMappingURL` de `ort.wasm.min.mjs`
est vidée. Le modèle, lui, a été réentraîné pour vesky : sa recette est dans `entrainement/entrainer-nuit.sh`.

### Le site en ligne

```bash
bash outils/verifier-site.sh
```

Télécharge chaque fichier servi par vesky.fr (la même liste que `outils/build.mjs`) et le compare, à l'octet près,
à sa version dans le dernier commit. Vérifie aussi que l'en-tête `Content-Security-Policy` reçu est celui de `_headers`.
Autre adresse : `SITE=https://… bash outils/verifier-site.sh`.

### Précision de la détection

`entrainement/eval-faces.py` mesure les visages ratés et les faux masques sur deux banques de photos annotées :
WIDER FACE (validation, de jour) et DARK FACE (de nuit). `entrainement/eval-centerface.py` compare la même règle
à CenterFace, le modèle de [deface](https://github.com/ORB-HD/deface).

## Limites connues

- Avec l'export de secours, l'export dure aussi longtemps que la vidéo.
- L'analyse est lente sur les longues vidéos.
- Test automatique sur Chrome pour ordinateur. Essayé à la main sur Android et sur iPhone.

## Composants tiers

- [YuNet_n](https://github.com/ShiqiYu/libfacedetection.train), licence BSD-3, réentraîné sur WIDER FACE et DARK FACE (`models/`).
- [CenterFace](https://github.com/Star-Clouds/CenterFace), licence MIT, dans la version publiée par [deface](https://github.com/ORB-HD/deface) (`models/`).
- [ONNX Runtime Web](https://github.com/microsoft/onnxruntime), licence MIT (`vendor/ort/`).
- [Mediabunny](https://github.com/Vanilagy/mediabunny), licence MPL-2.0 (`vendor/mediabunny/`).
- Polices Archivo et JetBrains Mono, licence SIL OFL 1.1 (`vendor/fonts/`).

## Contribuer

Avant d'ouvrir une PR, lis [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

Code sous licence [AGPL-3.0](LICENSE). Tu peux le copier, le modifier et le mettre en ligne,
à condition de publier le code de ta version sous la même licence, y compris si elle n'est servie que sur un site.

### Héberger ta propre copie

La version officielle est https://vesky.fr. Si tu mets ta propre copie en ligne :

1. **Dis que c'est une copie non officielle,** sur la page d'accueil, avec un lien vers ce dépôt.
2. **Mets un lien visible vers le code de ta version,** sur le site lui-même. Si tu as modifié un seul fichier,
   même le style ou une page de texte, c'est ton code qu'il faut publier, pas un lien vers ce dépôt (AGPL, article 13).
3. **Indique dans chaque fichier modifié** que tu l'as modifié, et quand (AGPL, article 5, a).
4. **Garde la licence** (`LICENSE`) et les mentions des composants tiers.
5. **Protège-toi dans les mentions légales.** La loi française permet à un particulier de rester anonyme
   en ne donnant ses coordonnées qu'à l'hébergeur. N'y mets pas ton adresse personnelle.

**Ne charge rien depuis un autre site.** Les gens qui utilisent cet outil veulent protéger des visages, parfois
en manifestation. Une police Google Fonts, un script de statistiques ou une image hébergée ailleurs suffit à
envoyer leur adresse IP à un tiers dès qu'ils ouvrent la page. Garde tout sur ton propre serveur, comme dans `vendor/`,
et ne desserre pas la politique de sécurité de `_headers`. Si tu modifies `app.js`, `sw.js` ou `_headers`, dis-le clairement.
