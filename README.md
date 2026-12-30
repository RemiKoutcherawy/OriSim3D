# OriSim3D

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=RemiKoutcherawy_OriSim3D&metric=alert_status)](https://sonarcloud.io/project/overview?id=RemiKoutcherawy_OriSim3D)

**Simulateur de pliages origami en 3D**

**[Demo](https://remikoutcherawy.github.io/demo.html)**

**[Android]([https://play.google.com/store/apps/details?id=com.remikoutcherawy.orisim3d](https://play.google.com/store/apps/details?id=rk.or.android&hl=fr))** Work in progress

**[iOS](https://apps.apple.com/fr/app/orisim3d/id690082883)** Work in progress

## Fonctionnalités

* Créer des plis par cliquer-glisser entre points ou plis
* Voir un pliage par cliquer-glisser une face, avec un pli sélectionné
* Couches superposées ordonnées automatiquement par le pliage
* Visualisation 3D en temps réel
* Flèches à pointe triangulaire, courbes pour les pliages (écran et export SVG), droites pour le
  tracé des plis, dans un style simplifié inspiré d’Ori Studio ; variantes vallée et montagne dans le module partagé
* Export des diagrammes avec une flèche par pli, dessinée comme dans un livre sur l’étape qui précède
* Import et export de patrons à plat au format `.cp`, compatible avec les fichiers Ori Studio /
  Oriedita de référence

## Format `.cp`

Le menu **Fichier** permet d’importer un `.cp` et d’exporter le patron courant avec **Exporter CP**.
Les codes lus sont `1` pour un bord, `2` pour une montagne, `3` pour une vallée et `4` (ou tout
autre code) pour une ligne auxiliaire. À l’import, le patron est recentré et mis à l’échelle dans
la vue 2D.

À l’ouverture, le patron est traduit en instructions (`d`, `split`, `by2d`, `path2d`, `mountain`,
`valley`) : on peut le parcourir pas à pas, le plier, puis enregistrer le tout en script. Si la feuille
n’est pas un rectangle, ou si un pli s’arrête au milieu du papier, le patron est affiché tel quel, sans
instructions, et un message le signale dans la console.

Le patron s’ouvre à plat, et le bouton lecture le plie : la dernière instruction, `t 3000 collapse`,
plie en une seule animation tous les plis marqués montagne ou vallée. Elle s’utilise aussi à la
console, sur une feuille encore à plat. Le résultat est toujours plié à plat, car un `.cp` ne contient
pas les angles. Le papier peut se traverser pendant le mouvement, et s’étirer sur un patron de plusieurs
centaines de faces, dont le calcul est écourté. Si les plis ne se referment pas à
plat, ou si le patron est trop complexe, la console en donne la raison et la feuille reste à plat.

`path2d p0 10 20 30 40 p2` coupe une face le long d’une ligne brisée, de `p0` à `p2` en passant par les
points (10, 20) et (30, 40) du patron, qui sont créés.

Le `.cp` est uniquement un format d’échange du **patron à plat** : il ne conserve ni l’état 3D
plié, ni la superposition des faces, ni la timeline, ni les flèches. Le script texte natif reste
le format maître pour enregistrer l’ensemble du modèle et de ses instructions.

## Plis composés

Ces commandes font en une seule étape les plis nommés dans les livres, sur un papier plié à plat. Elles tracent
elles-mêmes les plis, les marquent montagne ou vallée et ordonnent les couches. Précédées de `t 1500`, elles sont animées.

| Commande | Arguments |
|---|---|
| `reverseInside a b pointe` | la pointe rentre entre les deux couches, en pliant sur la ligne `a b` |
| `reverseOutside a b pointe` | la pointe se retourne autour des deux couches |
| `crimpFold a b c d pointe` | deux renversés intérieurs, sur `a b` puis sur `c d`, plus près de la pointe |
| `squashFold sommet charnière pointe` | le bord plié `sommet pointe` s’ouvre et s’aplatit sur `sommet charnière` |
| `swivelFold sommet charnière pointe arrivée` | comme `squashFold`, mais le bord s’aplatit sur `sommet arrivée` |
| `petalFold pointe sommet` | la pointe se lève vers le sommet, ses deux côtés se replient au milieu |
| `rabbitEar a b oreille` | les deux côtés de l’oreille vont sur `a b`, l’oreille se couche vers `b` |

Les arguments sont des points, `p4` par exemple, et la commande plie toutes les couches du rabat. Un seul pli composé
par ligne. Si le pli est impossible, la console en donne la raison et le papier ne change pas. Le menu Plis de base,
« Plis composés (commandes) », les montre tous ; le bouton lecture passe au suivant.

## Autres simulateurs

[Origami Simulator](https://origamisimulator.org/) 

[Oriedita](https://oriedita.github.io/) 

[ORIPA](https://github.com/oripa/oripa) 

[Origami Editor 3D](https://sourceforge.net/projects/origamieditor3d/)

## Reproduire un diagramme du livre papier

Garder le livre à côté de l'écran. Une étape du livre correspond en général à un geste.

1. **Tracer le pli.** Glisser d'un point à un autre trace le pli qui passe par les deux points,
   ou, s'ils sont déjà reliés, celui qui les amène l'un sur l'autre. Glisser d'un pli à un autre
   trace leur bissectrice.
2. **Choisir l'axe.** Cliquer sur le pli : il devient rouge.
3. **Plier.** Glisser vers l'axe une face qui le borde. Tout le papier relié à cette face, d'un
   côté de l'axe, se colore puis tourne avec elle. Il n'y a rien à sélectionner.
4. **Lire montagne ou vallée.** Le pliage marque lui-même les plis : tirets pour une vallée,
   tiret-point pour une montagne, trait plein pour les bords, plein et fin pour un pli pas encore plié.
   Pour corriger, survoler un pli et taper `m` ou `v` ; recommencer retire la marque.
5. **Revenir en arrière.** Ctrl+Z, les boutons ou le curseur des étapes.
6. **Exporter.** Menu Fichier, puis Exporter. « Exporter instruction » garde le modèle complet.

À savoir :

* Au bord ouvert d'une pile, seule la couche saisie se plie. Au bord d'une pliure, les couches
  reliées par cette pliure suivent ensemble.
* Si le pli ne sépare pas le papier en deux, seule la face saisie tourne. Pour choisir soi-même,
  cliquer d'abord sur les faces à plier : la sélection remplace le calcul automatique.
* Dans la vue 2D, la molette ou deux doigts zooment ; glisser hors du papier, ou avec le bouton
  droit, déplace la vue ; un double-clic hors du papier la recadre.
* Édition > Labels affiche les numéros des points, plis et faces, utiles pour la console.
  Dans la vue 2D, l’élément survolé affiche toujours le sien.
* Édition > Lignes 3D affiche ou masque les traits dessinés sur le modèle 3D. La sélection et le survol restent visibles.
* Cliquer sur un point, un pli ou une face écrit dans la console ses coordonnées, ses longueurs ou son décalage.
* `check` sélectionne les plis étirés et signale ceux qui sont pliés à l’inverse de leur marque montagne ou vallée.
* `offset 10 f2` avance la face `f2` d’une couche, `offset -10 f2` la recule, quel que soit le côté visible.
* Le menu « Plis de base » propose des bases prêtes à l'emploi.
