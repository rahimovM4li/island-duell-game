# Waffenhaltung anderer Spieler

**Aktualisierung 5. Oktober:** Die nachfolgende Griffbindung wurde um eigene Waffen-Ellenbogenpole, Beugereserve und eine getrennte Oberkörperschicht ergänzt. Der Armfreiheitstest reproduzierte zuvor Ellenbogen innerhalb der Weste trotz korrekter Griffabstände. Aktueller Stand: [DIRECTIONAL_ANIMATION_REVIEW.md](DIRECTIONAL_ANIMATION_REVIEW.md).

## Ursache und Änderung

Die bisherigen Armziele waren fest im Spielerraum definiert. Die Waffe wurde anschließend unabhängig von den Handgelenken zur Blickrichtung gedreht. Dadurch bewegten sich Hände und Waffe gegeneinander. In der Modellprüfung lag der definierte rechte Handflächenpunkt rund 14 cm vom Hauptgriff entfernt; links betrug die Abweichung je nach Waffe bis zu 38 cm.

`SoldierGunHold` verwendet die vorhandenen `weapon-primary-grip`- und `weapon-support-grip`-Sockets. Eine gemeinsame Waffenpose bestimmt Position und Orientierung beider Hände. Handflächenoffsets und Knochenachsen werden explizit berücksichtigt. Die Waffenpose wird in den gemeinsamen erreichbaren Bereich beider Arme verschoben, bevor die Arme gelöst werden. Das verhindert eine vom Vorderschaft gelöste Stützhand bei längeren Waffen.

Die Pose folgt einem gedämpften Anteil der Brustbewegung. Beim Laufen liegt die Waffe vor dem Körper, beim Sprint tiefer und mit abgesenkter Mündung; beim Zielen wird sie angehoben. Beim Nachladen kann die linke Hand zu den vorhandenen Magazin- und Verschlusssockets wechseln. Die rechte Hand bleibt am Hauptgriff. Diese Schicht läuft nach der Ganzkörperanimation und Fingerhaltung. Messer, Bauchlage, Sieg und Tod verwenden ihre vorhandenen Abläufe.

Referenz für Waffenrahmen und nachgeschaltete Arm-IK: [Epic – Hand IK Retargeting](https://dev.epicgames.com/documentation/unreal-engine/animation-blueprint-hand-ik-retargeting-in-unreal-engine?lang=en-US). Die Umsetzung erfolgt auf dem vorhandenen Three.js-Rig.

## Prüfung und Vorschau

- `tests/soldier-gun-hold.test.ts`: beide Griffkontakte für alle vier Schusswaffen über wechselnde Weltposition, Blickrichtung, Brustbewegung, Sprint und Zielen.
- `scripts/capture-gun-motion.mjs after --stills`: echtes Soldier-GLB mit Gehen, Laufen, Sprint und Zielen aus zwei Perspektiven. Messung der Handflächenpunkte gegen die Griff-Sockets, einschließlich des importierten Maßstabs.
- Gemessene Griffabweichung nach der Korrektur: unter 0,001 mm an den definierten Handflächenpunkten. Das beschreibt die Socket-Bindung, nicht eine Simulation der einzelnen Fingerkontakte.
- `scripts/capture-gun-motion.mjs after`: zusätzliche Videovorschau der vier Waffen.
- Vergleich: `art/reviews/player-soldier-sketchfab/gun-comparison.html`.
