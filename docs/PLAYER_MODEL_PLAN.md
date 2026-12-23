# Spielermodell: Low Poly Soldiers Rigged Free

## Ziel und Umsetzung

Die Third-Person-Figur verwendet jetzt den Helm-Soldaten aus [Low Poly Soldiers Rigged Free von MadTrollStudio](https://sketchfab.com/3d-models/low-poly-soldiers-rigged-free-8474871344b041b690d9c91d983cc214). Der Spieler erkennt den Plattenträger, die Taschen, das Funkgerät, die Stiefel und die fingerlosen Handschuhe des Originalmodells. Der Hautton der freien Finger wurde an die vorhandene Ego-Hand angepasst.

Für das Spiel wurden die zweite Figur und die mitgelieferte Waffe entfernt. Das ursprüngliche Steuer-Rig mit 156 Knochen wurde durch ein Rig mit 51 Deformationsknochen ersetzt. Der Helm bleibt separat und wird nur bei ausgerüstetem Schutzhelm angezeigt. Der Soldat hat ohne Helm nun kurzes, mattes Haar, das der Kopfform bis zum Nacken folgt. Die darunterliegenden Kopfsegmente tragen dieselbe dunkle Haarfarbe, damit beim Animieren keine hellen Lücken sichtbar werden. Mit Helm wird die Frisur ausgeblendet. Waffen sitzen am rechten Handknochen. Dezente Farbvarianten kennzeichnen die fünf Spielerskins.

Das ausgelieferte Modell hat 12.550 Dreiecke, acht skinned Meshes und eine 256-Pixel-Palettentextur. `character.glb` ist mit Meshopt/WebP auf etwa 265 KB komprimiert. Für mehrere Spieler werden Geometrie und Textur geteilt; die Skelette werden pro Figur geklont.

## Bewegungsüberarbeitung

Die Importausrichtung liegt auf einem eigenen Modellknoten. Der vom Spiel gesetzte Blickwinkel überschreibt sie dadurch nicht mehr. Die Vorwärtsrichtung des Soldiers stimmt nun mit der Bewegungsrichtung der Spielfigur überein; Rückwärtslaufen hat eine eigene umgekehrte Schrittfolge.

Gehen und Sprinten nutzen verschiedene Schrittlängen und Kadenzen. Oberschenkel, Knie und Fuß bewegen sich gemeinsam: Das Knie klappt im Schwung ein, der Stiefel richtet sich zur Landung aus. Die Laufphase bleibt beim Wechsel zwischen Gehen, Sprinten und Schleichen erhalten. Der tiefere Schleichgang entsteht durch gebeugte Beine statt durch das Zusammendrücken des ganzen Modells. Der niedrigste Stiefel wird in Stand- und Gehposen an die Bodenhöhe angepasst. Zielen hebt die Hände auf Brusthöhe und hält die Ellenbogen näher am Körper; die Bauchlage hat schmalere, vorwärts gerichtete Armpositionen.

Die aktuelle Überarbeitung glättet zusätzlich Geschwindigkeit und Bodenkorrektur, damit wechselnde Netzwerksnapshots weder die Schrittweite noch die Stiefel ruckartig versetzen. Beim Schleichen beugen sich die Knie nun in die richtige Richtung; die Stiefel bleiben nahe am Boden. In Bauchlage stützen angewinkelte Unterarme den Oberkörper, statt seitlich oder weit nach vorne zu stehen. Die Waffenhaltung und ihre Handziele blenden beim Ausrüsten, Zielen und Nachladen ein und aus. Die Siegesanimation führt nach einer kurzen Rückkehr aus der letzten Kampfpose einen einmaligen Gruß mit dem rechten Arm aus; beide Stiefel bleiben am Boden. Bei reduzierter Bewegung ist der Gruß kleiner und ohne Nachschwingen.

Die Umsetzung orientiert sich an [Unreals Stride Warping](https://dev.epicgames.com/documentation/unreal-engine/pose-warping-in-unreal-engine) für das Verhältnis von Geschwindigkeit und Schrittlänge sowie an [Unitys Root Motion und Feet-Ausrichtung](https://docs.unity3d.com/Manual/RootMotion.html) für den Bodenkontakt während Poseübergängen. Die laufende Spielfigur verwendet weiterhin die serverseitige Bewegung; die Animation bewegt das Modell relativ dazu.

## Größe und Trefferfläche

Das alte sichtbare Modell reicht in der Ruhepose von −0,005 bis 1,9623 Spieleinheiten. Der importierte Soldier reichte zunächst nur von −0,0171 bis 1,7891. Der reproduzierbare Blender-Export skaliert den Soldier daher einheitlich um 1,08919278 und hebt ihn um 0,01362520 an. Die Stiefelsohle und der höchste Punkt liegen anschließend exakt auf den alten Höhen. Die Lobby verwendet für beide Modelle denselben zusätzlichen Aufstellungsmaßstab.

Die spielrelevante Kollisionskapsel bleibt wie beim alten Avatar: 1,8 Einheiten Höhe, 0,4 Einheiten Radius. Damit bleiben Treffer, Bewegung, Kamerahöhe und Kollisionen identisch; die sichtbare Figur war schon zuvor etwas höher als die Kapsel. Die Handziele beim Zielen folgen der neuen Skalierung, damit die Waffe an den skalierten Armen sitzt.

## Beispiel und Abnahme

- [Lobby](../art/reviews/player-soldier-sketchfab/after-lobby.png), [Spielansicht](../art/reviews/player-soldier-sketchfab/after-game-idle.png), [Vorwärtslauf](../art/reviews/player-soldier-sketchfab/after-game-run.png), [Schleichen](../art/reviews/player-soldier-sketchfab/after-game-sneak.png), [Rückwärtslauf](../art/reviews/player-soldier-sketchfab/after-game-retreat.png), [Zielen](../art/reviews/player-soldier-sketchfab/after-game-aim.png), [Helm](../art/reviews/player-soldier-sketchfab/after-game-helmet.png), [vier Spieler](../art/reviews/player-soldier-sketchfab/after-game-group.png)
- [Modell von vorn](../art/concepts/player-soldier-sketchfab/player-soldier-front.png), [hinten](../art/concepts/player-soldier-sketchfab/player-soldier-back.png), [seitlich](../art/concepts/player-soldier-sketchfab/player-soldier-side.png)
- [Siegesgruß](../art/reviews/player-soldier-sketchfab/victory-hold.png), [reduzierte Bewegung](../art/reviews/player-soldier-sketchfab/victory-reduced.png)
- [Kopf von vorn](../art/reviews/player-soldier-sketchfab/head-front.png), [seitlich](../art/reviews/player-soldier-sketchfab/head-side.png), [Hinterkopf](../art/reviews/player-soldier-sketchfab/head-back.png), [mit Helm](../art/reviews/player-soldier-sketchfab/head-back-helmet.png)
- [Schleichhaltung seitlich](../art/reviews/player-soldier-sketchfab/motion-sneak-side.png), [Bauchlage](../art/reviews/player-soldier-sketchfab/motion-prone.png), [Bauchlage seitlich](../art/reviews/player-soldier-sketchfab/motion-prone-side.png)
- Editierbar: [`player-soldier.blend`](../art/concepts/player-soldier-sketchfab/player-soldier.blend). Spielformat: [`character.glb`](../client/public/assets/character.glb).

## Reproduzierbarer Export

Die unveränderte Quelldatei liegt unter `art/source/low-poly-soldiers-rigged-free/original.blend`. Sie enthält ein eingebettetes Python-Skript; den Export daher mit deaktivierter automatischer Skriptausführung starten:

```powershell
& 'C:\Program Files\Blender Foundation\Blender 5.2\blender.exe' --background --factory-startup --disable-autoexec art/source/low-poly-soldiers-rigged-free/original.blend --python scripts/blender/build_player_from_soldiers.py -- --game
npm run assets:build
npm run typecheck
npx vitest run tests/game-assets.test.ts
```

Für Spielaufnahmen erst `npm run build`, dann `node scripts/capture-player-review.mjs after` ausführen. Mit `REVIEW_BOTS=4` werden vier Figuren geprüft.
`npm run assets:build` setzt die Haarfarbe auf den primären glTF-Farbkanal; ohne diesen Schritt erscheint die Kopfhaut im Spiel wieder hell. Nahansichten lassen sich mit `node scripts/capture-head-preview.mjs` erzeugen.

## Lizenz und Änderungen

**Low Poly Soldiers Rigged Free**, © MadTrollStudio, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Quelle: [Sketchfab](https://sketchfab.com/3d-models/low-poly-soldiers-rigged-free-8474871344b041b690d9c91d983cc214). Änderungen: ein Soldat ausgewählt, Waffen und zweiter Soldat entfernt, Steuer-Rig ersetzt, Textur und Farben angepasst, Export für Three.js komprimiert. Die Attribution ist auch im Einstellungsdialog des Spiels sichtbar.
