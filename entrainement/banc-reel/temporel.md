# Classement temporel des masques du 17 décembre 2026

La version 2026-12-17.1 change seulement l’ordre des cinq suggestions « À vérifier ». La détection, les masques automatiques et l’export ne dépendent pas de ce score. Aucun apprentissage sur le téléphone. Aucun envoi de données.

## Mesure sur vidéos réelles

Rejeu local des détections archivées de 65 extraits, soit 15 598 images dans chacun des deux modes. La référence associe les annotations de cinq images par extrait, les détections CenterFace complémentaires à plusieurs échelles et les détections YuNet des images impaires à 1 920 pixels. Seuil des détecteurs de contrôle fixé à 0,55. Une suggestion est comptée si aucun de ses rectangles, sur toute sa durée, ne croise la référence. Cela ne prouve pas l'absence de visage. Les deux modes utilisent la même référence.

| Groupe | Normal avant → après | Rapide avant → après |
|---|---:|---:|
| 17 clips A, apprentissage | 37 → 42 sur 85 | 38 → 45 sur 85 |
| 19 clips B, validation | 45 → 56 sur 95 | 44 → 52 sur 95 |
| 29 clips de jour, annotations provisoires | 73 → 78 sur 145 | 58 → 66 sur 145 |
| Ensemble | 155 → 176 sur 325 | 140 → 163 sur 325 |

La première suggestion seule passe de 33 à 34 sur 65 dans les deux modes. Sur la grille de densité, retirer toutes les suggestions sans recoupement libérerait en moyenne 0,229 → 0,230 point d’image en mode normal et 0,210 → 0,209 en rapide. Aucun retrait réel. Le gain concerne surtout la pertinence des suggestions. Les paramètres de classement ont été comparés sur ce banc, qui ne constitue donc pas un test final indépendant.

## Apprentissage

Régression logistique ajustée sur les deux résolutions de A avec le même poids total par clip. Les 13 variables décrivent le nombre d’analyses, les scores maximal et moyen, la part de CenterFace, la forme, les bords, les confirmations, les scores faibles, le déplacement après compensation disponible sur images adjacentes, les variations de largeur et de score, les interruptions et la largeur relative. Les images répétées n’ajoutent aucun vote de confirmation. Les coefficients arrondis et la constante sont dans reviewCandidate et reviewWeights. Le classement combine l’ancien score, la régression plafonnée, la largeur et la durée. Une forte pondération de la régression privilégiait les petits masques au détriment de la surface récupérable.

Même au-dessus de 3 sur le score linéaire avant pondération, trois des quatre pistes proposées de jour en mode normal croisent la référence. Le score n’est pas une probabilité validée de faux positif. Aucune suppression automatique.

Sur PC, le calcul du score et le tri du banc Node prennent en moyenne 2,8 ms par extrait en normal et 2,1 ms en rapide. Ce chronométrage exclut la détection et l’export. Le navigateur limite sa liste à cinq sans tri complet. Test hors ligne dans Chrome avec réseau coupé, serveur arrêté et vérification de l’intégrité des masques. Aucun téléphone physique mesuré.

## Reproduction depuis la racine

```powershell
$reel='D:/datasets/skred-eval/reel'
$out='D:/datasets/skred-eval/temporel.json'
node test/temporel.mjs $reel $out
python entrainement/temporel.py $out
node test/yunet-revue.mjs $reel
node test/yunet-hors-ligne.mjs
```

Le JSON intermédiaire contient les statistiques de pistes. Il reste dans le dossier du banc, hors de l’application. Le script Python utilise NumPy et scikit-learn.
