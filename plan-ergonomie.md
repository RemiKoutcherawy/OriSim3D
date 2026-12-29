# Plan de développement — Ergonomie : du diagramme de livre au modèle 3D

## Objectif

Créer d'autres modèles **à partir de diagrammes d'origami tels qu'on les trouve dans les
livres**, de la manière la plus rapide et ergonomique possible. Privilégier la simplicité :
petits chantiers incrémentaux, chacun livrable en PR avec tests, sans nouveau format de
fichier, sans framework, sans solveur.

Workflow cible en une phrase :

> **Calquer** le diagramme (image de fond) → **tracer** les plis (gestes existants) →
> **cliquer l'axe, glisser la face** (côté mobile automatique, angle exact) →
> **m/v** au clavier → étape suivante.

---

## Ce qui existe déjà (ne pas réécrire)

- **Gestes 2D/3D** (`js/Helper.js`) : plis par glisser (point→point `by`, perpendiculaire,
  parallèle, bissectrice), axe armé par clic sur un segment puis glisser face/point pour
  plier, l'axe reste armé ensuite, sélection de piles de faces/points, double-clic point =
  `adjust`, découpage de segments en glissant à travers, tactile/stylet, pinch-to-zoom.
- **Timeline + undo/redo + snapshots** (`js/Command.js`, `js/Timeline.js`), lecture/pause.
- **Script texte + exports** instructions / SVG / FOLD / diagrammes SVG par étape
  (`js/ReadWrite.js`).
- **Templates de bases** dans `templates/` : square-base, triangle-base, petal-fold,
  rabbit-ear-fold, reverse-fold, all-folds.
- **Assignation M/V** en commandes (`mountain`/`valley`), rendu en pointillés en vue 2D.

## Les frictions qui bloquent la capture de diagrammes

1. **Côté mobile manuel** (`Helper.rotatePointIds`) : pour plier « la moitié du dessus »,
   il faut sélectionner chaque face (ou pile) ou chaque point, et la sélection est effacée
   après chaque pli (`foldAlong`). Les instructions générées par gestes contiennent des
   `a …` correctifs. Or dans un diagramme, **une étape = une ligne + un côté + un angle**.
2. **Angle seulement au glisser** (`Helper.rotationLabel`, arrondi à 10°, zone morte < 10°) :
   pas d'aimantation sur les angles de diagramme (45/90/180), pas de saisie exacte.
3. **Clavier quasi inutilisé** (`Helper.keydown` : seulement Ctrl+Z/Y) : pas de raccourci
   M/V alors que les diagrammes distinguent vallée/montagne. Et la vue 2D affiche toujours
   les numéros (`View2d` ne respecte pas `model.labels`, contrairement à `View3d`), ce qui
   surcharge l'écran quand on calque.
4. **Pas d'image de diagramme en fond de vue 2D** (`js/View2d.js`) : impossible de calquer
   une page scannée. Et le menu « Plis de base » est commenté dans `index.html` alors que
   les templates existent.

## Principe directeur

**1 étape de diagramme = 1 geste à l'écran.** La topologie papier 2D (`xf,yf`, permanente)
sert de source de vérité pour déterminer le côté mobile, **y compris quand le modèle est
déjà plié en 3D**. Pas de solveur, pas de keyframes, pas de nouveau format.

---

## Chantiers par priorité

### P1 — Côté mobile automatique (chantier principal)

- **Solution simple** : quand aucune face n'est sélectionnée explicitement, calculer les
  faces mobiles par **remplissage (flood fill) dans la topologie 2D** à partir de la face
  glissée, en traversant les arêtes partagées **sauf celles portées par la ligne de l'axe**.
  Points à tourner = points de ces faces (un point situé sur l'axe ne bouge de toute façon
  pas). Comme les faces sont découpées le long des plis, deux faces de côtés opposés ne
  partagent que des points sur la ligne de pli → **rotation rigide exacte, sans `adjust`
  correctif**.
- **Surbrillance pendant le glisser** : colorer les faces qui bougeront avant le
  relâchement, pour garder le contrôle visuel.
- **Surcharge manuelle conservée** : si des faces sont sélectionnées, elles définissent le
  côté mobile (comportement actuel inchangé).
- **Fichiers** : `js/Model.js` (nouvelle méthode, ex. `facesOnSide2d(faceDepart, axe)` +
  tests dans `test/Model.test.ts`), `js/Helper.js` (`rotatePointIds` + preview),
  `test/Helper.test.ts`.
- **Critère d'acceptation** : plier un avion ou une cocotte depuis la feuille plate sans
  sélectionner aucune face ni aucun point ; les instructions générées par gestes ne
  contiennent plus de `a` correctif pour les plis simples.
- **Estimation** : 2–4 jours.
- **Note couches** : en 3D déjà plié, le calcul 2D fait bouger toutes les épaisseurs du
  côté choisi — c'est le comportement « plier toute la pile », conforme à la plupart des
  étapes de diagrammes. À documenter dans le README.

### P2 — Angles exacts au glisser

- Aimantation à 0 / ±45 / ±90 / ±135 / ±180 à moins de ~7° pendant le glisser (le label
  d'angle existe déjà) ; **Shift** = angle libre au degré près (supprime l'arrondi à 10°).
- **Fichiers** : `js/Helper.js` (`rotationLabel`) + tests.
- **Estimation** : 0,5–1 jour.

### P3 — Raccourcis clavier et vue 2D épurée

- `m` / `v` sur le segment survolé = mountain / valley (commandes existantes), même touche
  à nouveau pour effacer l'assignation.
- Respecter `model.labels` dans `View2d` (masquer les numéros) pour une vue de calque propre.
- **Fichiers** : `js/Helper.js` (`keydown`), `js/View2d.js`.
- **Estimation** : 0,5–1 jour.

### P4 — Calque image de diagramme en vue 2D

- Menu Fichier > « Image de fond… » : charger une photo/scan du diagramme, réglages
  d'opacité, **calage simple par 2 points** (échelle + translation ; rotation et 4 coins en
  option si besoin), afficher/masquer.
- Ensuite, tracer les plis avec les gestes existants par-dessus l'image.
- **Fichiers** : `js/View2d.js` (dessiner l'image sous le modèle), `index.html` (entrée de
  menu + input file), `js/Helper.js` (gestes de calage, distincts des gestes de pli).
- **Critère d'acceptation** : calquer un diagramme papier et retracer ses plis sans taper
  une seule commande.
- **Estimation** : 2–3 jours.

### P5 — Réactiver le menu « Plis de base »

- Décommenter le menu dans `index.html` (templates déjà présents) et vérifier le
  chargement de chacun (certaines entrées référencées, comme squash-fold, n'ont pas de
  fichier dans `templates/`).
- **Estimation** : 0,5 jour.

### P6 — Confort 2D et guide utilisateur

- Zoom molette + déplacement (pan) dans la vue 2D pour travailler sur les détails d'un
  diagramme.
- README : section « Reproduire un diagramme de livre en 10 gestes » (calque → tracé →
  pli → m/v → pli-dépli pour marquer → retourner le modèle avec `ty 180`).
- **Estimation** : 1–2 jours.

---

## Jalons proposés (1 PR par jalon, tests Deno à l'appui)

| Jalon | Contenu | Démo |
|---|---|---|
| **A — Plier sans sélectionner** | P1 + P2 + P3 | Un modèle simple plié uniquement à la souris, angles exacts, M/V au clavier |
| **B — Calquer un diagramme** | P4 + P5 | Un diagramme papier calqué, retracé et plié |
| **C — Confort** | P6 | Navigation 2D + guide README |

## Hors scope volontaire (simplicité)

Solveur de collapse automatique, reverse-fold (déjà retiré), nouveau format de fichier,
keyframes, framework ou build step, export vidéo, gestion complète de l'ordre des calques.

## Points de vigilance

- **Ne pas casser les gestes existants** : `test/Helper.test.ts` est déjà très fourni ;
  ajouter des tests plutôt que modifier les existants.
- Le calcul de côté se fait **en 2D (`xf,yf`)**, même pour un glisser en vue 3D.
- Performances négligeables (quelques centaines de faces).

## Prochaine action proposée

Implémenter **P1** (côté mobile automatique + surbrillance + tests) sur une branche
dédiée, puis ouvrir une PR pour le Jalon A complet (P1 + P2 + P3).
