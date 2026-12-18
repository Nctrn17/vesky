# Maintien adaptatif des masques vidéo

Vesky 2026-12-16.3, essai local du 16 décembre 2026.

## Règle retenue

Vesky calcule le maintien avant et après chaque piste. Il conserve les quatre images de chaque côté dès que la piste inclut une détection YuNet, dure plus de cinq images entre sa première et sa dernière détection incluses, ou atteint un score de 0,5. Les images répétées et les trous comptent dans la durée.

Pour les autres pistes, toutes issues de CenterFace, la durée de départ dépend du meilleur score de la piste.

| Durée de la piste | Meilleur score | Maintien de chaque côté |
| --- | --- | ---: |
| 1 ou 2 images | inférieur à 0,4 | 1 image |
| 3 à 5 images | inférieur à 0,4 | 2 images |
| 1 à 5 images | de 0,4 inclus à 0,5 exclu | 3 images |

La présence d’un cadre YuNet de score au moins 0,3 à proximité des images qui seraient retirées rétablit le maintien de quatre images du côté concerné. Ce contrôle inclut les grands cadres normalement écartés du suivi et tient compte du passage de YuNet une image sur deux.

L’union des positions voisines ajoute encore une image de chaque côté. Par exemple, une détection isolée à 0,25 sans indice voisin garde au moins cinq images de masque au lieu de onze, sauf aux extrémités de la vidéo. Les pistes, les raccords et le lissage restent identiques. La frise de sélection et la priorité de revue tiennent compte de la durée ajustée.

## Résultats sur 65 vidéos

Le test rejoue 15 598 images à partir des détections archivées de novembre. La référence utilise la compensation de caméra et quatre images de maintien. Sur 14 135 pistes, 254 sont raccourcies d’au moins un côté. Les 802 rectangles retirés correspondent à des occurrences sur 697 images, jamais à des pistes supprimées.

| Indicateur | Gain mesuré |
| --- | ---: |
| Surface récupérée en moyenne, au pixel près | 0,021 point |
| Surface récupérée sur les images les plus masquées de chaque clip | 0,075 point |
| Gain moyen du meilleur clip selon la frise | 0,201 point |
| Gain maximal sur une image isolée, au pixel près | 20,329 points |

La frise estime une baisse de 16,388 % à 16,367 % en moyenne, avec un gain sur 59 clips. Les images les plus masquées correspondent aux 10 % les plus chargées de chaque clip avant correction, ex æquo compris, soit 1 590 images. Le gain maximal est ponctuel et peu représentatif du rendu général.

Le suivi seul a pris 9,15 s puis 9,23 s au total sur une exécution PC, hors tri des détections, inférence et export. Ces mesures dépendent de la charge de la machine. Le téléphone n’a pas été chronométré. Aucun modèle supplémentaire ne tourne dans l’application.

## Vérification de la couverture

Le test compare les pixels noirs avant et après dans chaque rectangle de référence. Une perte compte dès qu’un pixel masqué redevient visible. Tous les rectangles conservés ont exactement les mêmes coordonnées après stabilisation.

| Contrôle | Nombre de rectangles | Rectangles en recul |
| --- | ---: | ---: |
| Annotations vérifiées | 1 630 | 0 |
| Annotations provisoires | 3 746 | 0 |
| CenterFace à plusieurs résolutions et par tuiles, score ≥ 0,55 | 431 141 | 0 |
| YuNet sur les images impaires, score ≥ 0,55 | 119 589 | 0 |

Un troisième détecteur, SCRFD 500M à 640 pixels, a également testé les 697 images modifiées à partir des vidéos d’origine. Aucune des 7 024 propositions de score au moins 0,5 n’a perdu de pixel masqué. Plusieurs propositions peuvent concerner le même visage. Ces mesures ne couvrent pas les visages manqués par tous les détecteurs. Le corpus a servi à la mise au point, une validation indépendante reste souhaitable.

La première règle CenterFace sans contrôle de proximité libérait 0,058 point en moyenne et 0,364 dans les passages denses. Malgré zéro perte sur les annotations, dix cadres YuNet sur les images impaires perdaient des pixels. Cette variante a été écartée. Un maintien uniforme de deux images faisait déjà reculer trois annotations vérifiées et trois provisoires.

Dans Chrome, trois clips de 240 images ont été réanalysés avec le détecteur de l’application. La frise passe de 5,192 à 5,086 % sur Holika Dahan, de 28,957 à 28,918 % sur NYC et reste à 22,222 % sur School Strike. Le nombre de pistes est resté identique dans chaque comparaison. La réanalyse peut différer des archives en raison du décodage et de la cadence des images disponibles.

## Reproduire les essais

Avec le corpus privé sur disque, lancer depuis la racine du dépôt les commandes suivantes. Le modèle SCRFD est facultatif. Son utilisation nécessite Python, NumPy, OpenCV et ONNX Runtime. Les rectangles passent directement du processus Node au processus Python.

```powershell
node test/maintien-reel.mjs D:/datasets/skred-eval/reel
node test/maintien-reel.mjs D:/datasets/skred-eval/reel D:/datasets/skred-eval/modeles/scrfd/scrfd_500m_kps.onnx
```

Avec Chrome installé et `node outils/dev-server.mjs` dans un second terminal, les 15 cas synthétiques fonctionnent sans le corpus. Le test suivant attend les trois clips dans le dossier local ignoré par Git.

```powershell
node test/maintien.mjs
$env:HOLD='1'
node test/camera-video.mjs test/reel/26-School-Strike-4-Climate-Perth-March-1.mp4 test/reel/48-Holika-Dahan-2023-Holi-bonfire-on-Hol.mp4 test/reel/37-NYC-celebrates-Bin-Laden-s-death-3.mp4
```
