# Réapparitions dans le décor, 17 décembre 2026

Le bouton « Même zone » apparaît pour un masque automatique sélectionné en pause. Il permet de comparer deux observations et peut passer à un autre suivi. Utiliser « Voir (tenir) » pour examiner chaque image. Un visage immobile et un objet du décor peuvent se déplacer de la même façon dans le cadre. Le classement « À vérifier » et les règles de masquage restent inchangés.

## Méthode

À la sélection, zoneVisits réutilise les translations estimées par cameraMotion, sans décoder d’image supplémentaire. On examine les interruptions d’au moins cinq intervalles dans le suivi et les débuts ou fins de pistes voisines dans les 90 images précédentes et suivantes. Pour chaque sens, on garde au plus une piste voisine. Les résultats sont mémorisés en mémoire vive par suivi.

Le rapport des largeurs ne doit pas dépasser 1,35. Sans translation mesurée, les centres doivent être distants de moins du quart de la petite largeur. Cela ne garantit pas une caméra fixe. Avec mouvement, il faut au moins deux translations, un déplacement cumulé supérieur au quart de la largeur et une erreur résiduelle inférieure à 35 % de la largeur et à 70 % de la distance initiale. Un zoom, une coupure ou un mouvement de foule peuvent tromper ce rapprochement.

## Résultats

Rejeu des détections archivées de 65 vidéos, 15 598 images par mode. Le banc interroge chaque piste et vérifie que chaque cible a une détection et un masque à l’image proposée.

| Mesure | Normal | Rapide |
|---|---:|---:|
| Pistes examinées | 14 135 | 12 081 |
| Pistes avec au moins une cible | 1 702 | 1 639 |
| Dont pistes avec compensation de caméra | 161 | 146 |
| Clips avec compensation utilisée dans un saut | 28 | 33 |
| Paires vers une autre piste avec compensation, sens avant | 42 | 38 |
| Dont au moins une piste croise une annotation | 34 | 35 |
| Dont au moins une piste croise une annotation vérifiée | 15 | 17 |

La référence comprend cinq images annotées par extrait, dont les annotations de 29 clips sont provisoires. Une intersection porte sur toute la piste et peut se produire ailleurs qu’au moment du saut. Les chiffres ne mesurent donc pas la précision d’une identification du décor.

En simulant le déclassement des réapparitions associées à des pistes plus confiantes parmi les dix premières suggestions, les cinq premières sans recoupement avec la référence élargie passent de 176 à 177 sur 325 en normal et restent à 163 en rapide. Doubler le poids des réapparitions faibles donne 176 et 160. La référence élargie inclut les détections complémentaires de [l’essai temporel](temporel.md). Aucun changement de classement retenu.

Premier chronométrage Node sur PC, environ 0,55 ms par piste en normal et 0,52 ms en rapide pour la recherche seule. La version livrée ne lance cette recherche que sur demande. Aucun téléphone physique testé. Chrome a rejoué un saut aller-retour sur une vidéo avec des pistes de test et un déplacement de 60 pixels dans une fenêtre de 320 pixels. Les deux historiques de retrait sont restés vides.

## Reproduction

```powershell
node test/decor.mjs D:/datasets/skred-eval/reel
node test/yunet-hors-ligne.mjs
# Avec node outils/dev-server.mjs dans un autre terminal
node test/stabilite.mjs
node test/test-garder-seul.mjs
node test/test-sans-trace.mjs
```
