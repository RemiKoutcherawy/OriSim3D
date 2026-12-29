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
  exports SVG et diagrammes SVG par étape. **Le `.cp` n'est pas encore géré.**
- **Flèches actuelles** (`js/Helper.js`, `js/View2d.js`) : flèches droites utilitaires pour
  les previews et les segments ; pas encore de langage graphique de pliage proche d'Ori Studio.
- **Templates de bases** dans `templates/`, mais leur menu est commenté dans `index.html`.
- **Assignation M/V** en commandes (`mountain`/`valley`), avec pointillés en vue 2D.

## Les manques à traiter

1. **Côté mobile manuel** (`Helper.rotatePointIds`) : une étape de livre devrait être
   « une ligne + un côté + un angle », pas une sélection de toutes les faces.
2. **Angle et assignation peu directs** : angle seulement au glisser (`rotationLabel`),
   clavier limité à undo/redo, labels 2D toujours visibles.
3. **Superposition uniquement en console** : `order`/`offset` fonctionnent, mais la souris
   ne permet pas encore de réordonner une pile de faces.
4. **Pas d'import/export `.cp`** compatible Ori Studio dans `ReadWrite.js`.
5. **Flèches utilitaires** : les previews et les exports SVG n'ont pas encore le style
   courbe, lisible et homogène inspiré d'Ori Studio.
6. **Finitions** : menu des bases commenté, navigation 2D et guide utilisateur à compléter.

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
- Première version : flèche de pliage courante à l'écran et dans le SVG ; variante pli-dépli
  dans un incrément suivant si le besoin est confirmé.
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

Le Lot 3 passe en premier à ta demande. Les lots 4 et 5 restent indépendants et peuvent être
intervertis ensuite. Chaque lot fait l'objet d'une PR autonome avec tests ; je peux les prendre
en charge successivement sur ta demande.

## Hors scope volontaire

- **Calque image ou scan dans l'application** : supprimé du plan, le livre papier suffit.
- Solveur automatique de collapse, collisions ou ordre physique des calques.
- Reverse-fold, nouveau format maître, keyframes, framework ou build step, export vidéo.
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

L'implémentation commence par le **Lot 3** : Alt + clic pour choisir la couche, Alt + glisser
vertical pour la réordonner, commande `order` existante pour l'historique, tests Deno et PR
dédiée. Les flèches seront traitées ensemble à l'écran et dans le SVG ; l'interop `.cp`
utilisera des exemples publics Ori Studio / Oriedita comme références.
