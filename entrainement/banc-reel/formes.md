# Forme des masques vidéo

Vesky 2026-12-16.4, mesures locales du 16 décembre 2026.

## Choix de la forme

Les essais exploratoires sur 325 images de référence ont écarté l’ellipse inscrite dans le rectangle. Elle restituait en moyenne 2,41 points d’image mais diminuait la couverture de 240 annotations vérifiées et de 383 provisoires. L’arrondi systématique de rayon égal à 25 % des dimensions libérait environ 0,58 point, avec 72 reculs vérifiés et 81 provisoires. Un recul est compté dès qu’un pixel masqué du rectangle annoté redevient visible. Plusieurs annotations peuvent représenter une même personne.

Vesky conserve donc la case entière si elle touche un bord de l’image, chevauche une autre case ou mesure moins de 48 pixels de large. Il faut trois observations CenterFace consécutives, un score courant d’au moins 0,8 et deux confirmations YuNet distinctes parmi les cinq images voisines, image courante incluse. Une détection très allongée ou un déplacement trop rapide conserve le rectangle.

Pour chaque angle, le rayon est plafonné à 30 % du petit côté. Il est réduit si nécessaire pour préserver les cadres détectés à proximité avec une marge de trois pixels plus 6 % de leur petit côté. Deux passages temporels limitent les changements de rayon sans agrandir la découpe autorisée. La même géométrie sert à dessiner, sélectionner, calculer la densité et exporter. Les photos et les masques manuels restent rectangulaires. Le navigateur conserve les rectangles si Canvas ne propose pas roundRect.

Ce calcul utilise les positions des détections. Il ne segmente pas la silhouette du crâne, les cheveux ou les oreilles. Le corpus ne donne pas d’angle de pose fiable pour chiffrer les résultats de profil séparément.

## Vérification sur les vidéos

Sur 65 extraits et 15 598 images rejouées à partir des détections archivées, les coins libèrent des pixels sur 1 069 images de 29 clips. Le gain moyen, en incluant les images inchangées, atteint **0,010 point**. Il atteint 0,333 point en moyenne sur le meilleur clip, et 0,587 point sur la meilleure image. Les angles n’enlèvent aucune piste. Le calcul des rayons prend environ 560 ms sur ce PC pour tout le corpus.

Le banc considère comme potentiellement découvert tout pixel qui dépasse même partiellement de la courbe, après prise en compte des autres masques. Ce calcul donne une borne haute sur la surface récupérée. Aucun recul observé dans les 1 630 annotations vérifiées, les 3 746 provisoires, les cadres CenterFace et YuNet complémentaires au seuil de 0,55 et les 43 074 propositions SCRFD au seuil de 0,5 sur 3 120 images, une sur cinq. Ces propositions se recouvrent parfois. Elles ne constituent pas une annotation exhaustive. Le même corpus a servi à la mise au point et à la mesure. L’absence de recul mesuré ne garantit pas l’anonymat sur une autre vidéo.

Trois extraits ont été sélectionnés pour leur gain élevé puis réanalysés depuis les vidéos originales dans Chrome sur PC. Les surfaces sont estimées par la frise. Les temps correspondent au dessin seul, médiane de cinq passages sur 240 images, sans le décodage, la détection ni l’encodage.

| Clip | Images avec arrondi | Surface avant → après | Dessin avant → après |
| --- | ---: | ---: | ---: |
| 11 Governor | 238 | 12,63 → 12,41 % | 19,8 → 32,0 ms |
| 14 Jovem | 205 | 16,80 → 16,66 % | 26,5 → 33,9 ms |
| 26 School | 97 | 22,21 → 22,17 % | 47,2 → 54,5 ms |

Les valeurs varient avec la machine et ne prédisent pas le temps sur téléphone. Le test d’export sans trace vérifie séparément que les deux MP4 d’essai sont identiques octet pour octet.

## Reproduire les mesures

Avec le corpus privé, PowerShell, Python, OpenCV, NumPy et ONNX Runtime, la première commande génère uniquement des coordonnées temporaires de contrôle. Le calcul SCRFD est facultatif. Aucun modèle additionnel ne s’exécute dans l’application.

```powershell
$reel = 'D:/datasets/skred-eval/reel'
python test/formes-scrfd.py $reel D:/datasets/skred-eval/modeles/scrfd/scrfd_500m_kps.onnx "$env:TEMP/vesky-corner-check.json"
node test/formes-reel.mjs $reel "$env:TEMP/vesky-corner-check.json"
```

Dans un autre terminal, lancer `node outils/dev-server.mjs`. Le premier test ci-dessous est synthétique et fonctionne sans le corpus. Les comparaisons requièrent les clips locaux dans test/reel. Les PNG avant/après sont ignorés par Git.

```powershell
node test/formes.mjs
node test/formes-apercu.mjs $reel
$env:SHAPE='1'
node test/camera-video.mjs test/reel/11-Governor-Wolf-Remarks-At-York-Vigil-F.mp4 test/reel/14-Jovem-protesta-contra-operacao-polici.mp4 test/reel/26-School-Strike-4-Climate-Perth-March-1.mp4
```
