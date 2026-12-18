# Compensation du mouvement commun dans Vesky 2026-12-16.2

Le réglage actif estime une translation à partir des pistes existantes. Il ne relance aucun détecteur et n’envoie rien sur le réseau. Une foule entière qui marche peut imiter un panoramique. Une rotation ou un zoom ne se résument pas à une translation.

## Ce qui change

Pour chaque paire d’images, Vesky prend le déplacement médian des centres de détections fiables de tailles proches. Il faut au moins trois votes concordants représentant au moins la moitié des votes, répartis sur plus de 20 % de la largeur. Le mouvement doit dépasser 0,3 % du petit côté. Une même détection recopiée ne vote pas.

La correction exige un mouvement commun de chaque côté de l’image et une détection courante de score au moins 0,3. Chaque position voisine compatible est ramenée dans le repère courant pour calculer la marge proportionnelle. La case conserve les trois positions brutes avec la marge fixe et le cadre courant agrandi. Les associations, les durées, les masques manuels et le contrôle de chevauchement de « Garder seul » restent inchangés.

## Mesures du 16 décembre 2026

Le banc rejoue les détections CenterFace et YuNet archivées de 65 extraits réels, soit 15 598 images. La surface est estimée par la grille de la frise. Sur 325 images de référence, un contrôle distinct compare les pixels effectivement masqués dans les rectangles annotés, avec les arrondis du dessin. Une perte compte dès le premier pixel découvert. Un visage présent sur plusieurs images peut compter plusieurs fois.

| Essai | Surface moyenne | Annotations vérifiées en recul sur 1 630 | Provisoires en recul sur 3 746 |
| --- | ---: | ---: | ---: |
| Référence | 16,399 % | — | — |
| Marges corrigées avec le déplacement des pistes, retenu | 16,388 % | 0 | 0 |
| Même correction avec flux optique | 16,343 % | 1 | 2 |
| Association prédite par flux optique à 50 % | 16,315 % | 11 | 14 |
| Association prédite par flux optique à 100 % | 16,212 % | 19 | 19 |
| Déplacement des prolongements avant et après une piste par flux optique | 16,491 % | 1 | 0 |

La correction retenue réduit la surface moyenne sur 30 clips, avec un gain maximal de 0,181 point sur un clip. La grille change sur 341 images. L’absence de perte sur ces annotations ne garantit ni la détection de chaque visage, ni la préservation des pixels entre les images annotées. Ces extraits ont servi au réglage. Une validation indépendante reste souhaitable.

Le flux optique a été mesuré séparément sur les 65 vidéos d’origine, en 240 × 136 avec Lucas-Kanade sur 80 points au maximum. Il a fourni 8 340 translations jugées exploitables. Les variantes modifiant les associations ou les prolongements ont été écartées après les essais exploratoires.

Trois vidéos complètes ont aussi été réanalysées dans Chrome sur PC, avec le détecteur de l’application. Sur 240 images par clip, la surface passe de 41,878 à 41,854 % pour Malasaña, de 27,724 à 27,593 % pour Equality March et reste à 1,595 % pour v02. Les nombres de pistes restent respectivement de 463, 200 et 109. Cette vérification porte sur la densité et la répétabilité du suivi.

Sur la dernière exécution sur PC, le suivi des 65 clips a pris 6,54 s sans compensation et 6,56 s avec compensation. Ces durées excluent la détection et l’export. La différence varie entre les exécutions et ne permet pas de prédire le temps sur téléphone.

## Où reste la surface masquée ?

Dans des essais séparés, couper le maintien de quatre images en début et fin de piste abaisse la surface à 15,691 % mais diminue la couverture de six annotations vérifiées. Ramener le délai maximal de raccord de 20 à une image donne 14,032 % et 102 reculs. Supprimer l’union des positions voisines donne 13,884 % et 111 reculs. Ces effets ne s’additionnent pas. Ces options sont restées hors de l’application.

## Reproduire les comparaisons de marges

Depuis la racine, avec le corpus privé local et ses archives de novembre, lancer les commandes PowerShell suivantes. La première comparaison fonctionne sans Python. La seconde utilise NumPy et OpenCV et ne conserve que des translations.

```powershell
$reel = 'D:/datasets/skred-eval/reel'
node test/camera-reel.mjs $reel
python entrainement/camera.py $reel "$env:TEMP/vesky-translations.json"
node test/camera-reel.mjs $reel "$env:TEMP/vesky-translations.json"
```

Avec `node outils/dev-server.mjs` lancé dans un autre terminal et Chrome installé, exécuter les contrôles synthétiques puis, si les clips sont disponibles localement, la réanalyse vidéo.

```sh
node test/camera-marges.mjs
node test/camera-video.mjs test/reel/72-Fiestas-del-Dos-de-Mayo-Malasana.mp4 test/reel/04-02019-0730-VP-Equality-March-2019-in-.mp4 test/reel/v02.mp4
```
