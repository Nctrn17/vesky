# Noir et Fondu face à la reconnaissance faciale

Essai local du 17 décembre 2026 sur la version 2026-12-17.3. On cherche à savoir si une machine rapproche mieux un masque de la bonne référence avec Fondu qu’avec Noir. Le test ne cherche le nom de personne. Il ne consulte aucune base externe de visages. Le banc de reconnaissance est distinct de Vesky et ne fait pas partie du site ni de l’application.

## Échantillon et limites

Les deux styles ont été dessinés sur les mêmes neuf images consécutives de chacun des 65 clips à 30 images/s. La fenêtre débute sur l’une des cinq images annotées, choisie pour favoriser les visages d’au moins 40 pixels de large, avec une contribution plafonnée à 120 pixels par annotation. La sélection favorise donc les scènes où la reconnaissance est envisageable. Les positions des masques proviennent du rejeu normal à 1 920 pixels maximum. Le dessin utilise la fonction paint de Vesky et la vidéo lue par Chrome à sa résolution native. On compare les PNG et deux encodages séparés par FFmpeg en H.264, YUV 4:2:0, préréglage veryfast et CRF 23 ou 35. Chaque encodage porte sur neuf images. Il ne simule pas exactement un réseau social particulier.

SCRFD-500M repère les visages sur les originaux. Une piste doit être visible sur les neuf images et reliée par recouvrement à une référence située douze images avant la première, avec des étapes intermédiaires tous les trois intervalles. Au plus trois pistes par extrait, les plus larges en premier. Après ce filtre, **59 pistes de 28 clips** sont exploitables. Les 37 autres clips ne comptent ni comme succès, ni comme échecs de reconnaissance. Il s’agit de suivis automatiques, sans identité certifiée ni garantie que toutes les personnes soient distinctes.

## Deux niveaux de test

**Détection après masquage.** À partir des cinq points de repère de l’original, on aligne chaque zone à 112 × 112. Sur ces recadrages, SCRFD retrouve une détection au bon endroit dans 473 images originales sur 531, réparties sur 56 pistes. Zéro détection sur 531 pour chacun des six couples style et compression. Cette mesure concerne les recadrages et le seuil du banc, elle ne valide pas toute l’image.

**Comparaison forcée.** On conserve le même alignement même si le détecteur ne trouve rien sur l’image masquée. On compare les représentations par similarité cosinus aux références originales. Trois méthodes sont testées.

- Image unique au milieu de la fenêtre.
- Moyenne des neuf vecteurs normalisés, renormalisée ensuite.
- Maximum des neuf scores pour chaque référence, ce qui donne neuf occasions de réussir, y compris pour les mauvaises références.

Chaque modèle doit d’abord retrouver sa référence sur l’original. Pour réussir ensuite, le score doit atteindre 0,35 et dépasser les scores des références des autres clips. Ce seuil exploratoire commun n’est pas calibré pour une exploitation réelle. Les comparaisons entre clips servent de contrôles négatifs présumés. Le test ne prouve ni l’identité des personnes ni la récupération des traits d’un visage.

## Correspondances au premier rang avec score d’au moins 0,35

Chaque triplet donne les résultats sur PNG, H.264 CRF 23, puis H.264 CRF 35. Les essais ne s’additionnent pas.

| Modèle | Méthode | Originaux retenus sur 59 | Noir | Fondu |
|---|---|---:|---|---|
| SFace | Centrale | 59 | 0 / 0 / 0 | 1 / 1 / 2 |
| SFace | Moyenne | 59 | 0 / 0 / 0 | 1 / 1 / 2 |
| SFace | Maximum | 59 | 0 / 0 / 0 | 0 / 2 / 1 |
| InsightFace MBF | Centrale | 58 | 0 / 0 / 0 | 0 / 0 / 0 |
| InsightFace MBF | Moyenne | 59 | 0 / 0 / 0 | 0 / 0 / 0 |
| InsightFace MBF | Maximum | 59 | 0 / 0 / 0 | 0 / 0 / 0 |
| InsightFace R50 | Centrale | 59 | 0 / 0 / 0 | 0 / 0 / 0 |
| InsightFace R50 | Moyenne | 59 | 0 / 0 / 0 | 0 / 0 / 0 |
| InsightFace R50 | Maximum | 59 | 0 / 0 / 0 | 0 / 0 / 0 |

Les plus hauts scores avec la bonne référence après masquage atteignent 0,274 pour MBF et 0,289 pour R50, toutes configurations confondues.

## Pourquoi un score élevé peut tromper

Pour SFace, sur l’image centrale sans compression, Fondu atteint 0,35 pour 2 des 59 paires attendues et pour **161 des 3 336 paires entre clips**. Après compression CRF 35, ces nombres sont 3 et 138. Avec le meilleur score sur neuf images en CRF 35, ils passent à 4 et 269. Dans ce dernier cas, une seule des quatre pistes bat toutes les références des autres clips. Pour Noir, aucune vraie paire présumée ne franchit ce seuil dans les six essais image unique ou moyenne ou maximum avec les deux niveaux de compression, ni sur les PNG. Au seuil de 0,5, SFace ne remonte aucune piste masquée avec les deux styles, alors qu'il retrouve les 59 originaux au meilleur score sur neuf images.

La sensibilité de SFace à Fondu peut donc aussi produire des rapprochements erronés. Le classement relatif moyen de la bonne référence par rapport aux références des autres clips reste compris entre 47,1 et 49,4 % en Fondu et entre 50,7 et 52,0 % en Noir. Une référence classée au hasard donne en moyenne 50 %. Une absence de différence détectable ne démontre pas une équivalence.

### Contrôle par permutation

On réattribue au hasard les 59 références 5 000 fois, en utilisant les mêmes permutations pour les deux styles et les trois niveaux de compression. Pour ce test complémentaire on inclut aussi les autres pistes du même clip. Pour chaque configuration, on compte combien de requêtes dépassent le seuil et donnent la référence attendue en premier. La valeur p unilatérale est la proportion corrigée de permutations donnant au moins autant de succès. Le test reste exploratoire, car les pistes d’une même scène ne sont pas indépendantes et les neuf configurations réutilisent les mêmes observations.

| Fondu avec SFace | PNG | CRF 23 | CRF 35 |
|---|---:|---:|---:|
| Image centrale, succès observés / attendus au hasard | 1 / 0,92 | 1 / 0,93 | 2 / 0,85 |
| Moyenne des vecteurs, succès observés / attendus | 1 / 0,95 | 1 / 0,94 | 2 / 0,92 |
| Maximum des scores, succès observés / attendus | 0 / 0,99 | 2 / 0,98 | 1 / 0,98 |

Pour Fondu, les valeurs p de ce comptage vont de 0,185 à 1. Le rang relatif de la bonne référence ne s’améliore dans aucun essai par rapport au noir. Avec Noir, le rang relatif sur image centrale CRF 35 atteint 52,0 % (p unilatérale de 0,039 avant correction des comparaisons multiples). Cette fluctuation isolée ne se retrouve pas au seuil de correspondance. Ces tests ne permettent pas d’établir une égalité de risque.

## Reproduction

Utiliser un dossier de travail neuf hors du site. Les poids sont réservés au banc de recherche. On utilise [SFace OpenCV](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface) renommé sface.onnx, ainsi que w600k_mbf.onnx et w600k_r50.onnx des [paquets InsightFace](https://github.com/deepinsight/insightface/releases/tag/v0.7) buffalo_sc et buffalo_l. Les deux derniers partagent un jeu d’entraînement. Placer les trois fichiers directement dans le répertoire de travail. Le modèle de détection est celui du banc eval-scrfd.py dans le répertoire voisin modeles/scrfd. Le PC de test utilise ONNX Runtime CPU, OpenCV, NumPy et FFmpeg.

```powershell
# Lancer node outils/dev-server.mjs dans un autre terminal pendant le rendu.
$work='D:/datasets/skred-eval/confidentiel-17'
node test/confidentialite.mjs D:/datasets/skred-eval/reel "$work/replay"
python entrainement/compression-test.py $work
python entrainement/confidentialite.py $work
python entrainement/confidentialite.py $work --audit
python entrainement/confidentialite.py $work --permutations
```

Dans les tableaux du script, les colonnes suivent cet ordre. Original, Noir PNG, Fondu PNG, Noir CRF 23, Fondu CRF 23, Noir CRF 35, Fondu CRF 35. Les vecteurs de visage et les recadrages restent en mémoire. Les images masquées et leurs encodages temporaires sont dans le sous-dossier replay et peuvent être supprimés après les tests. Les résultats ne couvrent pas les images hors fenêtre, les détections manquées sur d’autres scènes, la démarche, les vêtements, la voix, ni le rapprochement avec une base d’identités réelles.
