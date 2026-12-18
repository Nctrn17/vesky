# Stabilité des masques et mouvements de caméra

Essai local du 16 décembre 2026 avec Vesky 2026-12-16.1.

## Conseils pour filmer

Si le cadrage le permet, tenir le plan quelques secondes. Pour suivre une action, déplacer la caméra progressivement et éviter les allers-retours brusques. En relecture, « Pic » rejoint l’image où la surface masquée estimée est maximale. Vérifier aussi les entrées dans le champ et les changements de plan. La frise ne repère pas les visages oubliés.

## Essai à scène constante

Sur chacune de six scènes de foule, trois de jour et trois de nuit, le test applique cinq mouvements à la même image extraite à 4 s. Chaque séquence dure 2 s à 30 images/s en 640 × 360, soit 1 800 images au total. Le cadrage de base est agrandi de 30 % pour garder une marge. Les panoramiques simulent un déplacement horizontal de ±40 px en un ou cinq cycles. Les secousses atteignent ±10 px horizontalement et ±7 px verticalement. Le zoom varie de ±12 % en un cycle.

Le détecteur tourne localement. Les cadrages identiques avec la même passe de détection réutilisent leur résultat. Les colonnes de surface mesurent au pixel près l’union des rectangles avant et après stabilisation, en moyenne sur les 360 images de chaque mouvement.

| Mouvement | Surface avant | Surface après | Allers-retours des bords avant → après (px cumulés) |
| --- | ---: | ---: | ---: |
| Fixe | 16,156 % | 16,156 % | 36 → 16 |
| Panoramique lent | 21,285 % | 21,366 % | 14 366 → 6 880 |
| Panoramique rapide | 26,761 % | 26,899 % | 50 606 → 36 804 |
| Secousses | 26,311 % | 26,562 % | 39 694 → 24 942 |
| Zoom | 21,687 % | 21,766 % | 12 688 → 5 784 |

Pour deux déplacements consécutifs d’un même bord, on additionne `|d1| + |d2| − |d1 + d2|` sur les quatre bords de chaque piste continue. Un mouvement régulier dans le même sens contribue zéro. Un aller-retour d’un pixel contribue deux. Ce score inclut les inversions réelles de la caméra et ignore les apparitions et disparitions. Comparer les deux versions à mouvement identique.

Aucun rectangle stabilisé n’a perdu de pixel du rectangle initial. La stabilisation comble de petits retraits des bords pendant une ou deux images. Elle ne supprime aucune détection. Les séquences simulées isolent le déplacement du cadrage et ne reproduisent ni le mouvement des personnes ni le flou d’une vraie prise de vue. Les surfaces dépendent du contenu et ne mesurent pas la proportion de faux positifs.

## Vérification complémentaire sur 65 vidéos

Une relecture locale des détections archivées du 21 novembre a couvert 15 598 images et 1 417 160 rectangles. La stabilisation en a ajusté 454 192 sans réduire leur couverture. Les allers-retours cumulés passent de 2 494 390 à 1 585 714 px (−36,4 %). La surface masquée moyenne augmente d’environ 0,07 point selon la grille de la frise (64 × 36 en paysage, transposée en portrait).

Le calcul de la frise seule a pris environ 244 ms au total sur le PC de test, hors détection, suivi, affichage et encodage. Ces archives privées ne sont pas nécessaires pour lancer les tests ci-dessous.

## Reproduire les essais de caméra et d’interface

Depuis la racine, lancer `node outils/dev-server.mjs`, puis dans un second terminal avec Chrome installé, exécuter les commandes suivantes.

```sh
node test/stabilite.mjs
node test/test-garder-seul.mjs
node test/test-sans-trace.mjs
node test/camera.mjs
```

La dernière commande utilise les six clips locaux listés dans [camera.mjs](../../test/camera.mjs). Sans ce corpus, utiliser `node test/camera.mjs test/test2.mp4` pour contrôler le fonctionnement sur un autre exemple. Les valeurs du tableau dépendent des six sources.
