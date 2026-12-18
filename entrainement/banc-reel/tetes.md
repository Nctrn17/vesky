# Segmentation de tête sur téléphone

Essai du 16 décembre 2026. **Ne pas utiliser les sorties du laboratoire pour anonymiser une vidéo.** Le laboratoire permet d’observer la silhouette prédite et de mesurer la durée du calcul sur l’appareil. Les masques de Vesky 2026-12-16.4 restent inchangés.

## Séparation des données

Sur Vast.ai, une RTX 3060 a entraîné le premier réseau pendant 3 000 étapes de 192 exemples, soit 576 000 têtes synthétiques générées sur place. Seul le script tetes.py était nécessaire. Aucun extrait réel ni aucune annotation du corpus n’ont été envoyés à cette instance. Les poids numériques ont été récupérés en NPZ, chargés sans pickle puis exportés en ONNX localement. L’instance a été détruite et sa disparition vérifiée.

Les ajustements et tests sur les vidéos sont locaux. Le premier essai du programme MediaPipe a journalisé un échec de télémétrie et a été interrompu. Le calcul final utilise directement LiteRT avec le fichier local de segmentation multiclasse, entrée normalisée entre −1 et 1, puis softmax. La référence additionne les classes cheveux et peau du visage. Ces contours automatiques sont imparfaits, en particulier en foule et dans l’obscurité.

## Protocole et résultats

Les 65 vidéos fournissent 1 040 images espacées de 15 images et comprenant les 325 images annotées. Le banc conserve 3 968 cadres CenterFace intérieurs à l’image, de score au moins 0,55 et de dimensions au moins 48 × 48. Les autres masques restent tels quels. L’entrée du réseau est un recadrage RVB de 48 × 48 et sa sortie une carte de 24 × 24.

Le professeur intervient sur le plus grand cadre admissible de chaque image. Seules les références dont le premier plan dépasse 10 % sont utilisées pour l’apprentissage et la mesure d’accord. Un clip sur trois par ordre de nom est réservé au contrôle avant l’ajustement, soit 22 clips. On obtient 394 références pour l’apprentissage et 219 pour le contrôle. Le modèle Micro est entraîné localement à partir de zéro sur les mêmes références que la version ajustée. Le recouvrement moyen est l’intersection divisée par l’union, calculée par vignette. Le rappel porte sur les pixels de référence.

| Variante | Taille ONNX | Recouvrement moyen | Rappel |
| --- | ---: | ---: | ---: |
| Ellipse fixe | — | 53,6 % | 66,7 % |
| Synthétique Vast.ai | 60 237 octets | 55,4 % | 65,4 % |
| Synthétique ajusté localement | 60 237 octets | 65,7 % | 85,0 % |
| Micro local | 12 885 octets | 64,9 % | 88,0 % |

## Risque de perte de couverture

Le banc soustrait les pixels encore masqués après modification, en tenant compte des masques qui se chevauchent. Les angles actuels sont approximés au centre des pixels, sans l’anticrénelage Canvas. Une annotation recule dès qu’un pixel masqué y devient visible. Le gain est exprimé en points de surface de l’image, avec une seconde mesure sur les 352 images des clips réservés. Une occurrence ne représente pas nécessairement une personne différente.

| Règle pour Micro | Gain moyen | Gain réservé | Reculs vérifiés / 1 630 | Provisoires / 3 746 | Autres détections en recul |
| --- | ---: | ---: | ---: | ---: | ---: |
| Prédiction directe à 0,5 | 1,0075 | 0,9408 | 206 | 450 | non mesuré |
| Dilatation et cadre protégé | 0,0599 | 0,0394 | 1 | 11 | non mesuré |
| Idem sur le plus grand visage | 0,0394 | 0,0163 | 0 | 2 | 39 |
| Grand visage de confiance avec marge accrue | 0,0264 | 0,0063 | 0 | 0 | 10 |
| Idem, sans autre masque en chevauchement | 0,0019 | 0,0030 | 0 | 0 | 0 |
| Plus grand visage déjà arrondi et marge accrue | 0,0014 | 0,0022 | 0 | 0 | 0 |

La dilatation utilise un noyau de 5 × 5 et un seuil de 0,18. Le cadre protégé comprend trois pixels et 5 % du petit côté de la détection. La marge accrue porte cette part à 10 %. Le grand visage de confiance exige un score de 0,8 et au moins 80 pixels de petit côté du masque. Les autres détections comprennent les passages CenterFace à haute résolution et par tuiles ainsi que YuNet, au seuil de 0,55. Elles se recouvrent parfois.

La règle sans chevauchement ne modifie que 35 images sur 1 040. Supprimer les masques pour lesquels Micro prédit moins de 25 % de premier plan retire six occurrences, mais une annotation provisoire et douze détections supplémentaires perdent des pixels. Aucun de ces réglages ne justifie de modifier les exports. Les tests ne couvrent pas les images intermédiaires, le scintillement et les visages manqués par tous les modèles.

## Calcul hors ligne

Sur Chrome PC, après chargement du moteur ONNX Runtime Web fourni dans le dépôt, le réseau a été coupé pour la page. Les 3 968 prédictions Micro en lots de 32 concordent avec PyTorch à moins de 0,000001. Le banc chronomètre séparément le recadrage Canvas sur une source synthétique, la conversion et l’inférence, hors décodage vidéo, détection et export. Médianes de 80 mesures après 10 passages de chauffe.

| Visages simultanés | PC | PC avec ralentissement CPU ×4 |
| --- | ---: | ---: |
| 1 | 1,3 ms | 3,7 ms |
| 4 | 4,3 ms | 10,5 ms |
| 8 | 8,5 ms | 19,0 ms |

Aucun téléphone physique n’a été testé. Le fichier autonome de 21 097 octets utilise une seconde implémentation en JavaScript pur, avec les poids intégrés. En ouvrant le fichier hors ligne dans Chrome à 360 pixels de largeur, le calcul seul prend 1,5 ms en médiane sur PC. L’écart maximal avec PyTorch sur 40 vignettes est inférieur à 0,000001. La lecture d’une vidéo locale, la navigation, le zoom et la fermeture du média ont été vérifiés. Ce laboratoire requiert un cadrage manuel et ne produit aucun export.

## Reproduire sur la machine de développement

Le dossier de travail doit être dédié à l’essai et se trouver hors du site. Les fichiers local.npz et pred.npz contiennent des données intermédiaires privées. Les retirer après les tests. Prévoir Python, NumPy, OpenCV, PyTorch, ONNX, ONNX Runtime, ai-edge-litert, Node et Chrome.

```powershell
$work = 'D:/datasets/skred-eval/vesky-head-16'
$reel = 'D:/datasets/skred-eval/reel'
$teacher = 'D:/datasets/skred-eval/vesky-distill-13/seg.tflite'
# Sur GPU, uniquement si les poids initiaux sont à recréer
# python entrainement/tetes.py head.npz
# En local avec head.npz dans le dossier de travail
node entrainement/tetes-replay.mjs $reel $work
$env:PYTHONPATH = "$work/lib"
python entrainement/tetes-reference.py $reel $work $teacher
python entrainement/tetes-ajuster.py $work
python entrainement/tetes-eval.py $work $reel
python entrainement/tetes-eval.py $work $reel --filter
python entrainement/tetes-labo.py "$work/micro.onnx" "$work/Vesky-labo.html"
# Lancer node outils/dev-server.mjs dans un autre terminal pour les contrôles Chrome
node test/tetes-wasm.mjs "$work/micro.onnx" $work
node test/tetes-labo.mjs "$work/Vesky-labo.html" $work
```

Les poids, les vidéos et les vignettes ne sont pas inclus dans le site. Aucun service distant n’est nécessaire au fichier autonome.
