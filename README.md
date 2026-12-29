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
* Visualisation 3D en temps réel
* Flèches courbes avec pointes triangulaires à l’écran et dans l’export SVG, dans un style
  simplifié inspiré d’Ori Studio ; variantes vallée, montagne et pli-dépli dans le module partagé
* Export des diagrammes avec une flèche par pli, dessinée comme dans un livre sur l’étape qui précède
* Import et export de patrons à plat au format `.cp`, compatible avec les fichiers Ori Studio /
  Oriedita de référence

## Format `.cp`

Le menu **Fichier** permet d’importer un `.cp` et d’exporter le patron courant avec **Exporter CP**.
Les codes lus sont `1` pour un bord, `2` pour une montagne, `3` pour une vallée et `4` (ou tout
autre code) pour une ligne auxiliaire. À l’import, le patron est recentré et mis à l’échelle dans
la vue 2D.

Le `.cp` est uniquement un format d’échange du **patron à plat** : il ne conserve ni l’état 3D
plié, ni la superposition des faces, ni la timeline, ni les flèches. Le script texte natif reste
le format maître pour enregistrer l’ensemble du modèle et de ses instructions.

## Autres simulateurs

[Origami Simulator](https://origamisimulator.org/) 

[Oriedita](https://oriedita.github.io/) 

[ORIPA](https://github.com/oripa/oripa) 

[Origami Editor 3D](https://sourceforge.net/projects/origamieditor3d/)

