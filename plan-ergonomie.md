# Plan de développement — Ergonomie et restitution : du livre papier au modèle 3D

## Objectif

Créer d'autres modèles **à partir de diagrammes d'origami tels qu'on les trouve dans les
livres**, de la manière la plus rapide et ergonomique possible. Le livre papier reste à côté
de l'écran : **aucun calque image ou scan dans l'application**.

Privilégier la simplicité : petits lots incrémentaux, chacun livrable en PR avec tests, sans
nouveau format de fichier, sans framework et sans solveur physique.

Workflow cible :

> **Livre papier à côté** → tracer les plis → cliquer l'axe et glisser la face → angle exact
> et M/V au clavier → régler la superposition des faces à la souris → exporter en `.cp` ou
> en SVG avec des flèches lisibles, dans un style inspiré d'Ori Studio.

## État d’avancement

| Lot | État | Livraison |
|---|---|---|
| 1 — Sélection automatique du côté mobile | Intégré | [PR #41](https://github.com/RemiKoutcherawy/OriSim3D/pull/41) |
| 2 — Angles exacts, raccourcis M/V et vue 2D épurée | Intégré | [PR #41](https://github.com/RemiKoutcherawy/OriSim3D/pull/41) |
| 3 — Superposition des faces | Intégré, devenue automatique | [PR #39](https://github.com/RemiKoutcherawy/OriSim3D/pull/39) |
| 4 — Flèches inspirées d’Ori Studio | Intégré | [PR #40](https://github.com/RemiKoutcherawy/OriSim3D/pull/40) |
| 5 — Import/export `.cp` | Intégré | [PR #40](https://github.com/RemiKoutcherawy/OriSim3D/pull/40) |
| 6 — Bases, confort 2D et guide utilisateur | Intégré | [PR #41](https://github.com/RemiKoutcherawy/OriSim3D/pull/41) |

Le plan initial et son périmètre ont été approuvés dans la
[PR #38](https://github.com/RemiKoutcherawy/OriSim3D/pull/38). Les PR #39, #40 et #41 sont
fermées sans fusion GitHub : leurs commits ont été intégrés directement dans `master`.

Le résultat s’écarte du plan sur quatre points, la suite du document décrivant l’intention d’origine :

- le pliage ordonne lui-même les couches : Alt + clic, Alt + glisser et la commande `order`
  ont été retirés ;
- le pliage marque lui-même montagne ou vallée ; seules les touches `m` et `v` corrigent un pli ;
- les gestes ne donnent que des angles multiples de 45°, sans angle libre ;
- un `.cp` ouvert est traduit en instructions quand c’est possible.

Ajouté depuis, au-delà du plan :

- `collapse` plie tout un patron marqué montagne/vallée ;
- les plis composés des livres sont des commandes : `reverseInside`, `reverseOutside`, `crimpFold`, `squashFold`,
  `swivelFold`, `petalFold`, `rabbitEar` (voir le README). Ils ne se font pas encore à la souris ;
- `check` signale les plis contraires à leur marque, et la vue 2D affiche le label de l’élément survolé.

---

## Comment je peux prendre en charge le développement

Chaque lot ci-dessous est conçu pour être réalisé **de bout en bout par l'agent** :

- inspection du code et la plus petite modification compatible avec l'existant ;
- implémentation dans les modules ES actuels, sans dépendance ni build step ;
- ajout de tests Deno et exécution de toute la suite `deno test --allow-read --allow-write test` ;
- modèle de démonstration et documentation à jour ;
- branche `vibe/…`, commit vérifié et PR draft avec le résultat des checks.

Ta validation reste nécessaire sur trois points : **l'ergonomie réelle avec le livre papier,
le rendu visuel des flèches et l'ouverture des fichiers `.cp` dans Ori Studio**.

Règle commune de fin de lot : la fonction cible ne demande **aucune commande console**, les
tests existants passent, les nouveaux comportements sont testés et une PR séparée est ouverte
depuis `master` après fusion du lot précédent — pas de PR empilées.

---

## Ce qui existe déjà (à réutiliser)

- **Gestes 2D/3D** (`js/Helper.js`) : plis par glisser, axe armé par clic sur un segment,
  pliage d'une face ou d'un point, sélection de piles, double-clic point = `adjust`, tactile
  et stylet.
- **Timeline + undo/redo + snapshots** (`js/Command.js`, `js/Timeline.js`).
- **Superposition** : `face.offset` est déjà utilisé par `View3d` et par l'export SVG ;
  `order`/`offset` existent en console et `pickFaces3d()` sait déjà trouver les faces
  superposées et les trier en profondeur.
- **Persistance** (`js/ReadWrite.js`) : script texte natif et JSON FOLD en import/export,
  import/export `.cp` du patron à plat, exports SVG et diagrammes SVG par étape. Le `.cp`
  ne conserve ni 3D, ni calques, ni timeline, ni flèches.
- **Flèches** (`js/Arrow.js`, `js/Helper.js`, `js/ReadWrite.js`) : générateur partagé de
  courbes et pointes triangulaires pour l’écran et le SVG, avec variantes vallée, montagne
  et pli-dépli. La flèche du geste de pliage courant est enregistrée pour l’export SVG.
- **Templates de bases** dans `templates/`, mais leur menu est commenté dans `index.html`.
- **Assignation M/V** en commandes (`mountain`/`valley`), avec pointillés en vue 2D.

## Les manques à traiter

1. **Côté mobile manuel** (`Helper.rotatePointIds`, lot 1) : une étape de livre devrait être
   « une ligne + un côté + un angle », pas une sélection de toutes les faces.
2. **Angle et assignation peu directs** (lot 2) : angle seulement au glisser (`rotationLabel`),
   clavier limité à undo/redo, labels 2D toujours visibles.
3. **Finitions** (lot 6) : menu des bases commenté, navigation 2D et guide utilisateur à
   compléter.

Ces manques sont traités dans `master`. Restent à faire par l’utilisateur la validation visuelle des
flèches et l’ouverture des `.cp` dans Ori Studio.

## Principes directeurs

- **1 étape de diagramme = 1 geste à l'écran.**
- La topologie papier 2D (`xf,yf`) reste la source de vérité pour le côté mobile, même en 3D.
- Réutiliser `face.offset`, le picking de piles et les commandes existantes plutôt que créer
  un second système de calques.
- Le script texte natif reste le format maître pour l'état complet ; **`.cp` est un format
  d'échange du patron à plat**, pas un conteneur pour la 3D, la timeline ou les flèches.
- Un même générateur géométrique pour les flèches à l'écran et dans le SVG.

---

## Lots réalisables par l'agent

### Lot 1 — Plier sans sélectionner les faces

- Calculer le côté mobile par **flood fill dans la topologie 2D** depuis la face glissée,
  sans traverser la ligne de l'axe. Les faces étant découpées le long des plis, cela donne
  une rotation rigide cohérente sans correctif `adjust` pour les plis simples.
- Surbrillance des faces mobiles pendant le glisser ; sélection manuelle conservée comme
  surcharge lorsqu'une ou plusieurs faces sont déjà sélectionnées.
- **Livrable agent** : méthode dans `Model.js`, intégration dans `Helper.js`, tests dans
  `Model.test.ts` et `Helper.test.ts`, modèle de démonstration.
- **Validation utilisateur** : plier plusieurs étapes d'un modèle du livre sans sélectionner
  aucune face ni aucun point.
- **Point de vigilance** : en 3D, toutes les épaisseurs du côté choisi bougent ensemble
  (« plier toute la pile »), comportement à documenter.

### Lot 2 — Angles exacts, M/V et vue épurée

- Aimantation à 0 / ±45 / ±90 / ±135 / ±180 pendant le glisser ; Shift pour un angle libre.
- Raccourcis `m`/`v` sur le segment survolé, avec second appui pour effacer l'assignation.
- Respect de `model.labels` dans `View2d` pour masquer les numéros.
- **Livrable agent** : modifications bornées de `Helper.js` et `View2d.js`, tests des angles,
  des raccourcis et du rendu des labels.
- **Validation utilisateur** : réaliser des plis à 90° et 180° et marquer vallée/montagne
  sans ouvrir la console.

### Lot 3 — Superposition des faces à la souris

- **Interaction retenue** : **Alt + clic** sur une pile pour choisir la couche active, puis
  **Alt + glisser vertical** pour la déplacer — vers le haut pour la rapprocher, vers le bas
  pour l'éloigner. Sans clic préalable, le glisser déplace la face visible au sommet. Aucun
  mode Calques et aucune commande console.
- Surbrillance de la couche active et affichage du rang cible pendant le glisser. Alt + glisser
  ne doit déclencher ni rotation de caméra, ni pli, ni tracé.
- Réutiliser `pickFaces3d()` et `face.offset` ; ajouter une opération de réordonnancement
  dans `Model.js` et émettre une instruction enregistrée pour que timeline et undo/redo
  continuent de fonctionner.
- **Livrable agent** : geste souris, feedback visuel, opération de modèle, tests de picking
  et de réordonnancement, vérification que l'export SVG utilise le nouvel ordre.
- **Validation utilisateur** : changer plusieurs superpositions sur un modèle réel, sans
  commande `order` ou `offset`, puis annuler/rétablir.

### Lot 4 — Flèches esthétiques inspirées d'Ori Studio

- Périmètre initial volontairement limité aux **flèches de pliage**, pas à une reprise
  complète de l'atelier de diagrammes d'Ori Studio.
- Langage visuel cible : traits fins et homogènes, **courbes souples**, pointes triangulaires
  pleines, variantes vallée/montagne et pli-dépli, lignes de pli coordonnées. Les flèches
  restent attachées au papier et à l'axe concerné.
- Créer un petit module géométrique partagé, par exemple `js/Arrow.js`, utilisé à la fois
  par la preview de `Helper.js` et par l'export SVG de `ReadWrite.js`.
- Première version : flèche de pliage courante à l'écran et dans le SVG ; le module partagé
  propose aussi la variante pli-dépli, sans geste dédié dans cette PR.
- **Hors périmètre initial** : callouts, close-ups, fenêtres X-ray, divisions égales et mise
  en page complète de livre.
- **Livrable agent** : générateur de courbes/pointes, intégration écran + SVG, tests de
  géométrie et de sortie SVG vectorielle.
- **Validation utilisateur** : revue visuelle du style et de la lisibilité sur deux ou trois
  étapes du livre.

### Lot 5 — Import/export `.cp` compatible Ori Studio

- Ajouter la lecture et l'écriture `.cp` dans `ReadWrite.js`, avec entrées dans le menu
  Fichier et extension acceptée par le sélecteur de fichiers.
- Définir le dialecte cible à partir de **fichiers `.cp` réellement exportés par Ori Studio
  ou Oriedita** : coordonnées 2D, bords, montagne, vallée et plis non assignés. À l'import,
  reconstruire un modèle plat et recalculer les faces si le fichier ne les contient pas.
- Conserver le FOLD existant ; le `.cp` devient un échange supplémentaire, pas un remplacement.
- **Limites explicites** : `.cp` ne conserve ni état 3D plié, ni offsets de calques, ni
  timeline, ni flèches. Le script natif reste le format maître pour ces informations.
- **Livrable agent** : parseur/sérialiseur, commandes et menu, fixtures de référence, tests
  d'import, d'export et d'aller-retour géométrie + assignations.
- **Validation utilisateur** : ouvrir dans Ori Studio un `.cp` produit par OriSim3D et
  rouvrir dans OriSim3D un petit `.cp` produit par Ori Studio.
- **Référence retenue** : des exemples publics Ori Studio / Oriedita, versionnés comme fixtures
  dans `test/`, couvrant au moins un bord, une montagne et une vallée.

### Lot 6 — Finitions et guide de création

- Réactiver le menu « Plis de base » après vérification de chaque fichier de `templates/`.
- Ajouter zoom molette et déplacement dans la vue 2D si le besoin se confirme sur des
  patrons denses.
- README : « Reproduire un diagramme du livre papier » — tracer, plier, M/V, régler les
  calques, exporter `.cp`/SVG. **Aucune étape de calque image.**
- **Livrable agent** : petites PR séparées, tests de chargement des templates et guide à jour.

---

## Ordre proposé

| Ordre | Lot | Résultat démontrable |
|---|---|---|
| 1 | Superposition souris | Alt + clic et Alt + glisser pour réordonner une pile, avec undo et export |
| 2 | Pliage direct | Plier sans sélection, avec preview du côté mobile |
| 3 | Angles et M/V | Saisie rapide et précise sans console |
| 4 | Flèches Ori Studio | Flèches courbes homogènes à l'écran et en SVG |
| 5 | Interop `.cp` | Échange de patrons à plat avec Ori Studio, basé sur des exemples publics |
| 6 | Finitions | Bases accessibles et guide complet |

Cet ordre était la proposition initiale ; les six lots sont maintenant intégrés dans `master`.

## Hors scope volontaire

- **Calque image ou scan dans l'application** : supprimé du plan, le livre papier suffit.
- Collisions pendant le mouvement. Le collapse, l’ordre des couches et les plis renversés, d’abord exclus, ont été réalisés.
- Nouveau format maître, keyframes, framework ou build step, export vidéo.
- Reproduction complète de toutes les fonctionnalités de diagrammes d'Ori Studio.

## Points de vigilance

- Ne pas casser les gestes existants : `test/Helper.test.ts` est déjà très fourni ; ajouter
  des tests plutôt que réécrire les anciens.
- Alt + glisser ne doit pas modifier la caméra, plier une face ou tracer un pli ; Alt + clic
  sert uniquement à choisir la couche active.
- Le calcul du côté mobile reste en 2D (`xf,yf`), même pour un glisser en vue 3D.
- `.cp` et FOLD doivent avoir des limites documentées pour éviter les pertes silencieuses
  d'information lors des allers-retours.
- Performances négligeables pour des modèles de quelques centaines de faces.

## Prochaine action proposée

Valider à l’usage : vérifier les flèches sur deux ou trois étapes du livre, ouvrir dans Ori Studio
un `.cp` exporté par OriSim3D et ouvrir dans OriSim3D un petit `.cp` produit par Ori Studio.
