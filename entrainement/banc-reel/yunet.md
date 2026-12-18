# YuNet et les masques inutiles

Essais locaux sur Vesky 2026-12-16.5. Les changements portent sur la copie du modèle embarquée et sur l’ordre de vérification. Les seuils de détection et la cadence restent identiques.

## Allègement du modèle

YuNet produit trois familles de sorties utilisées par Vesky, les scores de classe, les scores de présence et les cadres, à trois échelles. Les trois sorties de points de repère ne servent pas à l’application. Le script de conversion ne conserve que les nœuds nécessaires aux neuf sorties utiles. Les poids de détection sont identiques. La copie complète de 337 819 octets reste disponible pour l’entraînement. La copie du site et de l’application Android pèse 322 727 octets.

En entrée 1 920 × 1 088, les tenseurs de sortie passent de 2 741 760 à 1 028 160 octets par passe. Cette baisse de 62,5 % concerne les sorties seules. Les convolutions communes aux deux graphes représentent l’essentiel du temps de calcul.

| Largeur | Médiane avant | Médiane après |
| --- | ---: | ---: |
| 640 px | 40,55 ms | 39,20 ms |
| 1 280 px | 158,35 ms | 153,40 ms |
| 1 920 px | 361,85 ms | 354,75 ms |

Sur Chrome PC, 8 images de chacun de trois clips à chaque taille, soit 72 comparaisons. Les neuf sorties sont strictement égales valeur par valeur. Les deux premières images de chaque série sont exclues des temps. L’ordre des deux modèles alterne. Ce sont des mesures d’inférence WebAssembly, sans décodage vidéo, traitement des cadres ou export. Elles dépendent de la charge de la machine. Aucun téléphone physique testé.

## Filtrage des pistes sur 65 clips

Le banc rejoue les détections archivées de 15 598 images. Une piste faible est issue d’un seul modèle et son meilleur score reste sous 0,35 pour CenterFace ou 0,4 pour YuNet. Une piste isolée dure en outre cinq images ou moins et ne rencontre pas d’autre détection à proximité dans les six images avant et après ou pendant sa présence.

| Suppression simulée | Pistes | Gain moyen en points | Annotations vérifiées en recul | Provisoires en recul |
| --- | ---: | ---: | ---: | ---: |
| Faibles CenterFace | 637 | 0,4792 | 4 | 2 |
| Faibles YuNet | 829 | 0,1239 | 1 | 2 |
| Faibles et isolées CenterFace | 25 | 0,0038 | 0 | 0 |
| Faibles et isolées YuNet | 91 | 0,0085 | 0 | 0 |

La surface est estimée avec la grille de la frise. Sur 1 630 annotations vérifiées et 3 746 provisoires, une perte correspond au recul d’au moins un pixel dans les rectangles de référence. Ce contrôle utilise les rectangles englobants des masques. La suppression des pistes YuNet isolées empiète aussi sur un cadre complémentaire détecté à une autre échelle ou cadence. Aucun des filtres ne supprime automatiquement de masque dans l’application.

## Vérification manuelle

Le classement prend maintenant en compte les confirmations de CenterFace par YuNet. Sur chaque détection CenterFace, la présence du centre d’un cadre YuNet de score au moins 0,3 dans le rectangle CenterFace compte pour une confirmation. Les images répétées ne votent qu’une fois et une piste YuNet ne se confirme pas elle-même. La priorité diminue avec ces confirmations et avec le meilleur score de la piste.

Parmi les cinq propositions de chaque clip, on cherche les pistes qui ne croisent à aucun moment les annotations, les détections CenterFace complémentaires à haute résolution ou par tuiles, ou celles de YuNet sur les images impaires (score minimal de 0,55 pour les contrôles automatiques).

| Indicateur | Ancien ordre | Nouvel ordre |
| --- | ---: | ---: |
| Premier choix sans recoupement | 18/65 | 33/65 |
| Choix sans recoupement parmi cinq | 95/325 | 155/325 |
| Clips avec gain simulé | 52/65 | 62/65 |
| Gain moyen simulé si ces choix sont retirés | 0,216 point | 0,229 point |

L’absence de recoupement n’est pas une preuve de faux positif. Les détecteurs peuvent manquer le même visage. Ces mesures ont servi au réglage, sans validation indépendante. Il faut vérifier toute la piste avant un retrait.

## Résolution et cadence

Un autre test mesure le nombre de rectangles de visage couverts à moins de 70 % par l’union des masques, sur les mêmes 325 images annotées. Ce critère diffère de la perte d’un pixel du test précédent. CenterFace reste actif à chaque image.

| Côté maximum de YuNet | Fréquence | Surface moyenne masquée | Sous 70 % vérifiés | Sous 70 % provisoires |
| --- | ---: | ---: | ---: | ---: |
| 1 920 | 1 sur 2, normal | 16,36 % | 58 | 35 |
| 1 280 | 1 sur 2, rapide | 16,07 % | 76 | 108 |
| 1 920 | 1 sur 3 | 15,99 % | 62 | 42 |
| 1 920 | 1 sur 4 | 15,75 % | 76 | 54 |
| 1 440 | 1 sur 2 | 16,16 % | 60 | 60 |
| 1 920 | toutes | 17,04 % | 48 | 32 |

Sur le sous-ensemble des sources de plus de 1 440 pixels, le passage à 1 920 une image sur cinq au lieu de 1 280 une sur deux ferait passer 91 annotations au-dessus du seuil, et 29 en dessous. Onze clips régressent. Cette piste demande une validation supplémentaire.

## Reproduire

Pour les comparaisons de suivi, utiliser les archives locales de novembre et la référence reel.json. Les vidéos réelles ne sont pas incluses dans le dépôt.

```powershell
$reel = 'D:/datasets/skred-eval/reel'
node test/yunet-filtrage.mjs $reel
node test/yunet-revue.mjs $reel
node test/yunet-cadence.mjs $reel
node test/yunet-cadence.mjs $reel --fast
node test/yunet-hors-ligne.mjs
```

Pour la comparaison des modèles, démarrer `node outils/dev-server.mjs` dans un second terminal. La commande sans arguments utilise test/test2.mp4. Pour les trois clips de ce banc, utiliser la commande suivante.

```sh
node test/yunet-compact.mjs test/reel/11-Governor-Wolf-Remarks-At-York-Vigil-F.mp4 test/reel/16-New-Year-s-Eve-in-Najaf-Al-Rawan-St.mp4 test/reel/26-School-Strike-4-Climate-Perth-March-1.mp4
```

## Réentraînement sur les erreurs du 16 décembre

La séparation de reel-ab.json réserve 17 clips à l’apprentissage et 19 au contrôle. Elle vaut pour cet ajustement, sans garantie que le modèle initial n’ait jamais vu ces scènes. Les vidéos et les annotations restent locales. Sur les images corrigées de A, aux deux résolutions et avec la passe éclaircie de nuit, on retient les petits cadres du niveau de pas 8. Les centres proches d’une annotation fournissent 4 044 positifs faibles et 6 201 forts. Les cadres intérieurs éloignés de toutes les annotations et de score au moins 0,2 fournissent 3 735 négatifs présumés. Ces exemples avant dédoublonnage ne sont pas indépendants.

Seuls les 64 poids de la convolution 1×1 de la branche obj_8 changent. La convolution spatiale suivante étant linéaire, la variation avant sigmoïde est un produit scalaire. Trois matrices de moments 65×65 suffisent à ajuster les poids par moindres carrés régularisés. Le script de calcul et ces agrégats ont été envoyés à Vast.ai. Une RTX 4070 SUPER a calculé 27 variantes, dont sept rejouées sur B. La seconde série, plus douce, a été choisie après observation de la première. B est donc un banc de validation.

Les deux modèles utilisent les mêmes images OpenCV et les mêmes archives CenterFace. YuNet passe une image sur deux sur 4 559 images vidéo. Le rejeu utilise les réponses avant dédoublonnage à partir de 0,06 puis refait les scores et la suppression des doublons à 0,15. Une réponse initiale sous 0,06 qui remonterait au-dessus de 0,15 échappe à cette approximation. Le contrôle direct des ONNX 4 et 20 sur 29 autres images à deux tailles donne moins de 0,000001 d’écart absolu sur les probabilités recalculées. Les mesures de suivi ne sont pas des exports complets sur téléphone.

Sur 95 images annotées, un masque sans intersection avec une annotation peut encore cacher un vrai visage. Les pertes et gains comptent séparément les passages sous et au-dessus de 70 % de couverture parmi 756 annotations. Les surfaces sont des estimations sur la grille de densité du lecteur.

| Côté max | Variante | Masques sans intersection | Surface moyenne | Sous 70 % | Pertes | Gains |
|---|---|---:|---:|---:|---:|---:|
| 1920 | actuelle | 4684 | 16,708 % | 26 | 0 | 0 |
| 1920 | 4 | 4317 | 16,396 % | 26 | 1 | 1 |
| 1920 | 20 | 4617 | 16,645 % | 26 | 0 | 0 |
| 1280 | actuelle | 4036 | 16,352 % | 36 | 0 | 0 |
| 1280 | 4 | 3743 | 16,020 % | 39 | 6 | 3 |
| 1280 | 20 | 3986 | 16,282 % | 40 | 4 | 0 |

Aucun des sept essais ne préserve toutes les annotations déjà couvertes dans les deux modes. Le modèle livré reste inchangé. Le candidat 20 pèse 322 727 octets et fonctionne dans Chrome après arrêt du serveur et coupure réseau, dans un profil temporaire.

### Reproduire les essais depuis la racine

```powershell
$reel='D:/datasets/skred-eval/reel'
$work='D:/datasets/skred-eval/yu-hard'
python entrainement/yunet-erreurs.py $reel $work mine
# Dans le dossier de moments.npy, exécuter yunet-ajuster.py avec PyTorch CUDA.
# Remettre deltas.npz dans $work. Utiliser un dossier neuf si le modèle change.
foreach($side in 1920,1280){
  python entrainement/yunet-erreurs.py $reel $work cache $side B
  python entrainement/yunet-erreurs.py $reel $work export $side B -1 4 13 22 1 2 11 20
  node test/yunet-erreurs.mjs $reel $work $side B -1 4 13 22 1 2 11 20
}
python entrainement/yunet-erreurs.py $reel $work verify 20
node test/yunet-hors-ligne.mjs "$work/yu20.onnx"
# Avec le serveur de développement actif, pour comparer les temps
$env:YUNET_CANDIDATE="$work/yu20.onnx"
node test/yunet-compact.mjs test/reel/01-2018-Women-s-March-NYC-00617.mp4 test/reel/16-New-Year-s-Eve-in-Najaf-Al-Rawan-St.mp4 test/reel/26-School-Strike-4-Climate-Perth-March-1.mp4
```

Sur ces trois clips, les médianes de calcul de YuNet seul dans Chrome PC, modèle actuel puis candidat 20, sont de 39,05 et 38,75 ms en 640, 152,4 et 152,6 ms en 1280, 351,85 et 353,75 ms en 1920. Sur les 72 comparaisons, seule la sortie obj_8 change. Ces écarts inférieurs à 1 % ne permettent pas de conclure à un changement de vitesse sur téléphone.
