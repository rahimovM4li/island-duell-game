# Laufanimation – Überarbeitung vom 2. Oktober 2026

**Aktualisierung 5. Oktober:** Die nachfolgende Vorwärtsclip-Lösung wurde durch einen Blendspace mit eigenen Richtungsclips und Kontaktkorrektur erweitert. Der aktive Stand und die neuen Messwerte stehen in [DIRECTIONAL_ANIMATION_REVIEW.md](DIRECTIONAL_ANIMATION_REVIEW.md). Dieser Bericht dokumentiert den vorherigen Stand.

## Aktueller Stand: vollständige Animationsclips

Auch die nachfolgend dokumentierte zweite prozedurale Fassung wurde vom Nutzer abgelehnt. Sie ist deshalb nicht mehr die Bewegungsgrundlage im Spiel. `Entities` verwendet nun `SoldierMotion` mit den auf das vorhandene Rig übertragenen Idle-, Walk- und Run-Clips aus dem [offiziellen Three.js-/Mixamo-Beispiel](https://threejs.org/examples/webgl_animation_skinning_blending.html). Quellen und Reproduktion stehen in `art/source/locomotion/README.md`.

Der Transfer berücksichtigt die unterschiedliche A-/T-Pose, die lokalen Knochenachsen und die Handgelenkausrichtung. Hüfte, Oberkörper, Arme, Beine und Zehen stammen aus derselben Performance. Geschwindigkeitswechsel blenden phasengleiche Clips; das Abspieltempo orientiert sich am gemessenen Fußweg. Beine drehen zur Bewegungsrichtung, der Oberkörper gleicht den größten Teil der Drehung aus. Rückwärtsbewegung verwendet rückwärts abgespielte Clips. Das sind Anpassungen vorhandener Vorwärtsclips, keine separaten aufgenommenen Strafe-/Rückwärtsclips.

Die Waffen-IK wird nach der Körperanimation angewendet. Beim Wechsel in Schleichen, Bauchlage, Sieg oder Tod wird der Clipzustand vor der jeweiligen Pose zurückgesetzt. Die Sohlenkorrektur berücksichtigt echte deformierte Sohlenvertices, einschließlich der Zehengelenke, und erhält die Flugphase beim Laufen. Größe und Trefferkapsel bleiben unverändert.

Prüfung: 34 gezielte Tests für Clip-Nähte, endliche normierte Rotationen, gemeinsame Schrittphase, Charakterzustände, Hände, Eliminierung und Assets bestanden. Die aktuelle Browsermessung kontrolliert Fußsprünge und Sohlenpenetration; die früheren Zahlen zu perfekt feststehenden Kontaktpunkten gelten ausdrücklich nicht für diese Clipfassung. Bildfolgen zeigen sechs Bewegungsfälle. Die subjektive Qualität wird im direkten Vergleich beurteilt, nicht aus der Testanzahl abgeleitet.

Aktuelle Vorschau: `art/reviews/player-soldier-sketchfab/motion-comparison.html`; neues Video: `locomotion-clips-2026-10-02.webm`. Die untenstehenden Abschnitte sind Verlauf der abgelehnten prozeduralen Fassungen.

## Nachkorrektur: menschliche Gewichtsübernahme

Die erste Überarbeitung wurde vom Nutzer weiterhin als roboterhaft wahrgenommen. Die bisherigen Kontaktprüfungen erfassten das nicht: Eine über die gesamte Standphase gesperrte Knöchelposition verhindert ein natürliches Abrollen, obwohl sie numerisch perfekte Bodenhaftung ergibt.

- Referenz: [AnimSchool / Angelo Sta Catalina: The Key Poses of a Run Cycle](https://blog.animschool.edu/tag/body-mechanics/). Kontakt, Gewichtsübernahme, Abstoß und Flugphase wurden als unterschiedlich lange Bewegungsabschnitte umgesetzt.
- Die Ferse setzt beim Gehen zuerst auf; nach der flachen Standphase hebt sich die Ferse zum Abstoß. Der Drehpunkt liegt am gemessenen äußeren Sohlenrand des starren Stiefels (7 cm hinter bzw. 27,2 cm vor dem Knöchel). Eine anfängliche Platzierung innerhalb der Sohle verursachte sichtbare Bodenpenetration und wurde korrigiert. Dies ist eine Annäherung für einen starren Stiefel, keine Simulation flexibler Zehengelenke.
- Der Knöchel darf sich bewegen, während der jeweilige Kontaktpunkt steht. Auch die Rückholbewegung bereitet die Fußneigung für den folgenden Fersenkontakt vor.
- Das Becken verlagert sich seitlich über das Standbein und kippt leicht; die Wirbelsäule gleicht die Bewegung aus. Vier Höhenphasen ersetzen die gleichmäßige sinusförmige Körperbewegung. Die Grundhaltung ist aufrechter.
- Die Handziele bewegen sich auf räumlichen Bögen mit wechselnder Höhe. Die Ellbogen öffnen sich hinten und beugen sich vorn; beim Gehen sind die Arme tiefer als beim Sprint.
- Prüfung dieser Korrektur: 45 gezielte Tests bestanden, einschließlich drei neuer Fersen-/Zehenkontaktprüfungen bei 30/60/120 FPS. Typecheck und Produktionsbuild erfolgreich. GLB-Browserprüfung für Gehen, Laufen, Sprint, Rückwärts- und Seitwärtslauf bestanden; Kontaktabweichung unter 2 mm, tiefster Sohlenrand rund 5 mm unter der Prüfebene wie im neutralen Modell. Sechs Bildfolgen mit je acht Phasen wurden geprüft. Der Server-Test zeigt die aktive Animation eines anderen Spielers.
- Aktuelle Videovorschau: `art/reviews/player-soldier-sketchfab/locomotion-human-gait-2026-10-02.webm`. Die nachfolgenden Abschnitte dokumentieren die vorherige Iteration; deren feste Fußrotation wird durch das oben beschriebene Abrollen ersetzt. Technische Tests belegen Kontaktstabilität, nicht die subjektive Natürlichkeit der Bewegung.

## Ziel und Referenzen

Die vorhandene Soldier-Figur soll bei Gehen, Laufen, Sprinten, Rückwärts- und Seitwärtsbewegungen glaubwürdig auftreten. Anlaufen, Bremsen und Richtungswechsel gehören zur Bewegung. Körpergröße und Gameplay-Kapsel bleiben erhalten.

- [Epic: Pose Warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/pose-warping-in-unreal-engine): Geschwindigkeit, Schrittlänge und Bewegungsrichtung müssen zusammenpassen; Oberkörperausrichtung und Beine lassen sich getrennt führen. Die Dokumentation beschreibt außerdem Beckenanpassung zur Erreichbarkeit der Fußziele. Im Projekt werden diese Prinzipien auf das vorhandene Three.js-Rig übertragen; es werden keine Unreal-Nodes verwendet.
- [White Paper Games: A Layered Approach to AI Locomotion in The Occupation](https://www.unrealengine.com/tech-blog/a-layered-approach-to-ai-locomotion-in-the-occupation?lang=en-US): Eigene Schichten für Starts, Stopps und Kurven ergänzen den Laufzyklus. Abgeleitet wurden kontrollierte Übergänge und ein eigener Abschluss-/Wiederanlaufschritt. Die dortige ruhige Navigation wird nicht als Vorlage für das Kampftempo übernommen.
- [GDC: Fitting the World – A Biomechanical Approach to Foot IK](https://www.gdcvault.com/play/1023009/AI-Pathfinding-Techniques): Die öffentlich indexierte Vortragsbeschreibung betont vorausschauende Fußplatzierung. Hier wird das Landeziel vor dem Bodenkontakt festgelegt. Der vollständige Vortrag war nicht auswertbar.

## Festgestellte Ursachen

- Die alte Laufgeschwindigkeit von 2,65 vollständigen Zyklen pro Sekunde bedeutete 5,3 Schritte pro Sekunde. Zusammen mit flachen Füßen wirkte das hektisch.
- Die Schultern bewegten sich kaum relativ zur Hüfte; Armhaltung und Ellbogenrichtung wirkten starr.
- Die Euler-Reihenfolge richtete die Körperneigung teilweise an Weltachsen aus. Dieselbe Bewegung sah bei gedrehtem Spieler anders aus.
- Standfüße hatten zwar feste horizontale Kontaktpunkte, ihre Höhe folgte aber der Höhe des Spielers. Auf Hängen fehlten getrennte Fußhöhen.
- Ein angefangener Stoppschritt konnte beim Wiederanlaufen auf einen unpassenden Zyklus treffen. Der neue Regressionstest reproduzierte zunächst einen Fußsprung von über einem Meter.

## Umsetzung

- Geschwindigkeitsabhängige Kadenz: regulärer Lauf bei 6,3 m/s mit 2,25 Zyklen, Sprint bei 9 m/s mit 2,55 Zyklen pro Sekunde. Seitwärtsschritte behalten ihre kürzere, schnellere Schrittfolge.
- Früher Fersenhub in der Rückholphase, anschließende Beinstreckung und begrenzte Fußneigung. Rückwärtsbewegungen erhalten geringere Fußneigung, damit die Spitze den Boden nicht schneidet.
- Kubische horizontale Fußbahn mit ruhendem Endpunkt. Eine zwischenzeitlich geprüfte quintische Fußbahn wurde verworfen: Ihr höheres Spitzentempo verursachte zu große Ausfallschritte.
- Kleine Hüftrotation mit Gegenrotation über zwei Wirbelsäulenknochen; geglätteter Armschwung. Ellbogen bleiben näher am Körper.
- Beschleunigung beeinflusst die Neigung. Die Neigung wird in der Blickrichtung des Spielers angewendet.
- Zwei-Bein-IK berücksichtigt die wirklichen Segmentlängen des importierten Modells; erforderliche Beckenabsenkung verhindert abrutschende, unerreichbare Fußziele.
- Standfüße behalten Position und Rotation. Kurz vor Kontakt wird das Landeziel festgelegt.
- Beim Stoppen setzen die Füße nacheinander um. Beim sofortigen Wiederanlaufen wird der Zyklus anhand der vorhandenen Fußstellungen neu ausgerichtet und kurz eingeblendet.
- Im Spiel liefern nach unten gerichtete Rapier-Abfragen Höhe und Normale der Geometrie. Diese Abfragen verändern weder Bewegung noch Trefferkapsel. Die Fußanpassung ist auf nahe, begehbare Flächen begrenzt.

## Prüfung

- 42 gezielte Tests: Laufkontakte bei 30/60/120 FPS, beide Seitwärtsrichtungen, Hänge, Kurven mit fester Fußrotation, verschiedene Weltorientierungen, Stoppen, schneller Neustart, Teleport, Hände, Charakterzustände, Eliminierung und Assets.
- Im Browser wird das echte komprimierte Soldier-GLB durch `Entities` animiert. Fünf Bewegungsfälle werden über je 300 Bilder gemessen: Gehen, Lauf, Sprint, Rückwärts- und Seitwärtslauf. Kontaktabweichung und Standfußdrift müssen unter 2 mm liegen; Sohlenpenetration unter 12 mm.
- Sechs Bildfolgen zeigen acht Phasen pro Zyklus: Gehen, Lauf, Sprint, Seitwärtslauf sowie bergauf und bergab. Front- und Seitenbilder ergänzen die Prüfung.
- Die beschriftete Videovorschau enthält Starts, Wechsel der Geschwindigkeit, Stopps, beide Seitwärtsrichtungen, Rückwärts- und Diagonallauf, Kurven sowie schnelle Stopps mit Neustart.
- Typecheck und Produktionsbuild erfolgreich. Die abschließende Trainingsprüfung über den Server zeigt den neuen aktiven Laufzustand bei einem anderen Spieler (gemessene gerenderte Geschwindigkeit 8,12 m/s). Lauf, Schleichen, Rückwärtsbewegung, Zielen, Nachladen und Bauchlage wurden ohne Browserfehler erfasst.
- Ergebnis der fünf GLB-Messreihen: Standfußdrift und Kontaktfehler unter 0,001 mm auf der ebenen Prüffläche; niedrigster Sohlenpunkt zwischen −5,0 und −6,8 mm. Das schließt den vorhandenen etwa 5 mm tiefen Sohlenrand ein.
- Fertige Vorschau: `art/reviews/player-soldier-sketchfab/locomotion-polished-2026-10-02.webm`.

Artefakte: `art/reviews/player-soldier-sketchfab/`. Die mathematisch idealisierten Ebenen- und Hangprüfungen ersetzen keine vollständige Abdeckung jeder Gelände- oder Gebäudekante. In extremen Situationen fällt die begrenzte Bodenabfrage auf die vorhandene Platzierung zurück.
