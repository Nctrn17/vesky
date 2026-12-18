# Comparatif des rendus vidéo · Vesky 2026-12-17.3

« Fondu » est le deuxième style vidéo, après le noir. Les photos gardent leur fonctionnement habituel. Le bouton de style change le rendu dans la vérification et dans les deux chemins d’export. Le masque noir reste le choix initial pour chaque nouvelle vidéo.

## Cinq pistes

Sur six extraits réels du banc, huit images réparties dans chaque clip dont une de chauffe, les détections ont été rejouées avec le suivi, la stabilisation, le maintien et les arrondis de Vesky. Les clips sont Women’s March NYC, Governor Wolf, Jovem, Najaf, Perth et Ganga Aarti. La comparaison porte sur les mêmes positions pour les cinq rendus.

| Rendu | Écart moyen de luminance au bord gauche sur 255 | Observation |
|---|---:|---|
| Noir | 79,35 | Délimitation très visible |
| Ovale englobant | non comparable | Surface opaque de 15,87 à 22,17 % sur ces 42 images |
| Dégradé ardoise | 62,15 | Bande uniforme dans les foules |
| Gris local | 42,08 | Le centre des grands groupes reste gris |
| Fondu | 36,41 | Dégradé continu entre les masques qui se chevauchent |

L’écart absolu est mesuré horizontalement entre chaque pixel entièrement opaque du masque noir dont le voisin deux pixels à gauche se trouve hors masque, et ce voisin. Il décrit le contraste local, sans mesurer la lisibilité humaine ni le nombre de faux positifs. Les ovales testés sont volontairement assez grands pour contenir les rectangles. Cette expérience ne reproduit pas l’application Masque.

Sur trois séquences continues en 1 920 × 1 080, 90 images chacune, ce même écart passe de 81,70 à 37,13. Les lectures synchrones de Canvas donnent sur ce PC une médiane de 2 ms pour Noir et 6 ms pour Fondu, et un 95e centile de 8,3 et 10,7 ms. Ces mesures dépendent de la charge et du moteur de rendu. Elles incluent une lecture d’un pixel pour forcer le dessin, excluent la détection et l’encodage et ne prédisent pas la vitesse sur téléphone. Le rendu peut changer de couleur entre les images, particulièrement avec les lumières de nuit. Les bandes de masques restent visibles dans les scènes denses.

## Protection et fonctionnement local

La première passe peint exactement les masques noirs habituels, y compris les ajouts manuels. La seconde réduit l’image déjà protégée à 80 pixels de grand côté et efface les cellules des rectangles. Quatre réductions supplémentaires permettent de propager les couleurs du voisinage. La texture commune est appliquée dans les contours du masque. Les cellules qui restent transparentes laissent voir le fond noir. Aucune lecture de pixels en JavaScript dans ce rendu, aucun modèle supplémentaire et aucun accès réseau. En mode « Voir (tenir) », les autres masques restent noirs.

Après arrêt du serveur et coupure réseau, deux canevas indépendants ont donné les mêmes pixels en modifiant 129 564 pixels entièrement occultés sur trois images de test, dont une verticale. La réutilisation d’un seul canevas pouvait modifier l’anticrénelage d’un bord, y compris sur un témoin noir inchangé. Deux exports rapides MP4 avec sept masques identiques et des contenus différents sous les masques ont donné des fichiers identiques octet pour octet. Ces contrôles ne prouvent pas la détection de tous les visages. Vérifier la vidéo avant diffusion.

## Comparaison avec Masque

Le [moteur de rendu de Masque](https://github.com/onestlatech/masque/blob/9f4254f09a20f481dfe3ea939fcb6bd2a295ff39/src/lib/anonymize/render.ts) propose par défaut un ovale opaque, avec une extension de 30 % de la dimension initiale de chaque côté. Il saute les masques entièrement recouverts et propose aussi flou, mosaïque et émoji. Les modes flou et mosaïque rééchantillonnent la zone source. Vesky agrandit la dimension totale de 30 % plus une marge fixe, puis tient compte des images voisines. Son mode Fondu utilise uniquement une image déjà masquée. Les différences de détection et de suivi empêchent de déduire un classement des applications à partir de ces seules formules.

## Reproduction locale

Avec les clips sous test/reel et un serveur lancé par `node outils/dev-server.mjs`, exécuter les commandes suivantes. Le comparatif local ne doit pas être publié sans contrôle. Les médias et le banc HTML sont ignorés par Git.

```powershell
$reel='D:/datasets/skred-eval/reel'
node test/rendu.mjs $reel
node test/rendu.mjs $reel --film
ffmpeg -framerate 30 -i test/rendu/film-%d.jpg -frames:v 270 -pix_fmt yuv420p -crf 17 -movflags +faststart test/rendu/comparaison.mp4
node test/rendu-mobile.mjs $reel
node test/yunet-hors-ligne.mjs
$env:FONDU='1'
node test/test-sans-trace.mjs
```

Le fichier test/rendu/mobile.html est autonome. Il mesure le dessin en 720p et 1080p avec les coordonnées de 60 images et un fond synthétique, sans les vidéos.

## Contrôle sur téléphone

Sur un Nothing A059, Chrome Android 159, le banc synthétique donne 1,17 ms par image en Noir et 11,16 ms en Fondu en 720p. En 1080p, les médianes sont de 2,77 et 16,62 ms.

Essai distinct sur la version web 2026-12-17.3 servie localement par USB. Une fois le site et le clip en cache, le serveur a refusé les requêtes de ressources. Seuls les résultats du banc sont revenus au PC par USB. Le téléphone est resté connecté. Le test utilise test2.mp4, un montage de cinq secondes à 30 images/s avec son et visages de plusieurs tailles. Le second fichier est un agrandissement du premier. Chaque ligne représente une seule analyse et deux exports des mêmes pistes, dans l’ordre inverse à la seconde résolution. Les téléchargements automatiques étaient désactivés pour ce test.

| Résolution | Analyse | Export Noir | Export Fondu | Total Noir | Total Fondu |
|---|---:|---:|---:|---:|---:|
| 720 × 1280 | 25,33 s | 2,13 s | 5,42 s | 27,46 s | 30,75 s |
| 1080 × 1920 | 35,50 s | 3,21 s | 5,49 s | 38,70 s | 40,99 s |

Les quatre MP4 ont été créés en export rapide avec la durée et les dimensions attendues. Les totaux excluent la vérification humaine et l’enregistrement dans la galerie. Un seul appareil et une séquence courte ne suffisent pas pour prévoir la chauffe, la mémoire et le temps de traitement de longues vidéos de foule.
