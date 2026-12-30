# Fixtures `.cp`

Fichiers publics utilisés comme références de compatibilité :

- `square.cp` : <https://github.com/oriedita/oriedita/blob/master/oriedita-data/src/test/resources/square.cp>
- `faceless.cp` : <https://github.com/oriedita/oriedita/blob/master/oriedita-data/src/test/resources/faceless.cp>
- `birdbase.cp` : <https://github.com/oriedita/oriedita/blob/master/oriedita-data/src/test/resources/birdbase.cp>

- `crane.cp` : grue classique (cou, queue, bec, ailes), construite pour les tests à partir de `birdbase.cp`,
  elle ne vient pas d'un fichier publié.

Le format est documenté par ORIPA et par la bibliothèque publique `oriedita/fold` :

- <https://mitani.cs.tsukuba.ac.jp/oripa/>
- <https://github.com/oriedita/fold/blob/main/src/main/java/fold/io/CreasePatternReader.java>
- <https://github.com/oriedita/fold/blob/main/src/main/java/fold/io/CreasePatternWriter.java>

Mapping utilisé : `1` bord, `2` montagne, `3` vallée, `4` ou autre code auxiliaire.
