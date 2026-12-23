# Richtungsanimation und Waffenhaltung – 5. Oktober 2026

Die aktive `SoldierMotion`-Schicht verwendet eigene Seitwärts- und Rückwärtsanimationen. Nach der visuellen Rückmeldung wurden Waffenarme und Diagonalen erneut korrigiert: Diagonalen behalten nun einen vollständigen Vorwärts- bzw. Rückwärtszyklus mit höchstens 45° Hüftdrehung. Seitliche Bewegungen verwenden weiterhin eigene Clips; Rückwärtsbewegungen laufen nicht durch rückwärts abgespielte Vorwärtsclips.

## Nachgewiesene Ursachen

- Die bisherige Richtungsanpassung verdrehte Becken und Beine vollständig zur Laufrichtung; erst die Brust kompensierte 80 % dieser Drehung. Übergänge über die Rückwärtsgrenze änderten zugleich Richtung und Abspielvorzeichen.
- Der Waffenlöser verwendete einen Ellenbogenpol für laufende Arme. Beim tatsächlichen GLB lag der linke Ellenbogen mit Gewehr teilweise in der Körpermitte. Die bisherigen Griffabstandstests bestanden trotzdem: Sie prüften Hände, nicht die dazwischenliegenden Arme.
- Eine reine Geschwindigkeitsglättung verhindert keinen sprunghaften Wechsel normalisierter Richtungsgewichte beim Richtungswechsel durch Null.
- Die erste Überarbeitung mischte auf einer 45°-Diagonale einen Vorwärtslauf und einen andersartigen Seitwärtsschritt zu gleichen Teilen. Die lokalen Gelenkrotationen ergaben dadurch unpassende Zwischenposen. Nun bleibt auf den vier Diagonalen jeweils eine zusammenhängende Performance erhalten.
- Die festen Handbasen richteten beide Hände längs des Laufs aus. Am echten Modell war das rechte Handgelenk dabei um 85–86° geknickt. Die zu mittige Waffenposition und der weit seitliche Ellbogenpol verstärkten das Problem. Der reine Griffabstandstest erkannte dies nicht.
- Der bisherige IK-Löser richtete nur die Knochenspitzen aus. Er korrigierte die Beugeebene des Ellbogens nicht, sodass die Ärmel trotz korrekter Gelenkpositionen seitlich verdreht wurden.
- Beim schnellen reinen Seitwärtslaufen wurde der kurze Autoren-Schritt bis zum Faktor 2,4 seitlich gestreckt. Zusammen mit einer unverändert langen Standphase ergaben sich fast waagerechte Unterschenkel (bis 88° Seitenneigung), während die Stiefel aufrecht blieben. Dies war die Ursache des anschließend gemeldeten seitlichen Abknickens.

## Umsetzung

- Kontinuierliche Richtungssteuerung aus lokaler Vorwärts- und Seitwärtsgeschwindigkeit. Bis zur Diagonale wird ein vollständiger Vorwärts-/Rückwärtszyklus an der Hüfte gedreht; zwischen Diagonale und reiner Seitenbewegung wird in den jeweiligen Seitwärtsschritt überblendet. Gewichte und Winkel werden geglättet.
- Einheitliche Schrittphase für alle Clips. Links/Rechts wurden anhand der tatsächlichen Standfußbewegung zugeordnet; die Namen der importierten Clips allein waren nach der Achsenkonvertierung nicht zuverlässig.
- Geschwindigkeit steuert Abspieltempo, Walk-/Run-Mischung, Schrittlänge und Stützzeit. Seitwärtsbewegungen werden nicht mehr künstlich verbreitert. Ihre Standphase endet spätestens nach 40 cm Körperverschiebung; die zusätzliche Fußfreiheit beträgt 3,5 statt 8,5 cm. Diese Anpassungen blenden mit dem Seitenanteil ein.
- Bei Seitwärtsschritten orientiert sich die Kniebeugung an der Zehenrichtung. Der zuvor verwendete Hüft-Knie-Vektor enthielt überwiegend die vertikale Beinlänge und ließ die Knie nach seitlich verschobenen oder angehobenen Fußzielen ausweichen.
- Getrennte Oberkörperschicht verteilt die Blickstabilisierung auf Wirbelsäule, Brust, Schlüsselbeine und Kopf. Die Hände folgen anschließend einem gemeinsamen Waffenrahmen.
- Analytische Two-Bone-IK mit Ellbogen-Beugeebene, nach unten orientierten Gelenkpolen und kleiner Beugereserve. Der Stützarm darf vor der Weste verlaufen. Die Langwaffe sitzt näher an der rechten Schulter. Unterschiedliche Handbasen für Stützhand, Pistole und Abzughand vermeiden stark abgeknickte Handgelenke; die Abzughand passt sich zwischen Tragen und Zielen an.
- Standfüße halten ihre Weltposition und Orientierung. Beim Abheben wird die Kontaktkorrektur über eine glatte Kurve freigegeben. Die Beckenabsenkung hält Fußziele erreichbar. Teleports und Zustandswechsel löschen alte Kontaktkorrekturen.
- Pro Frame werden nur acht ausgewählte Sohlenpunkte statt der vorherigen Menge an Sohlenvertices CPU-seitig deformiert. Der wiederverwendbare IK-Löser allokiert während des Lösens keine temporären Vektoren.

Spielerposition, Trefferkapsel, Netzwerkprotokoll und First-Person-Waffen bleiben außerhalb dieser Schicht. Schleichen, Bauchlage, Luft-, Todes- und Siegzustände nutzen weiterhin ihre bestehenden Zustandsabläufe.

## Referenzen und Ableitung

- [Epic: Animation in Lyra](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-in-lyra-sample-game-in-unreal-engine) beschreibt eine von Fortnite und Paragon inspirierte Architektur: kardinale Strafe-Animationen, getrennte Körperbereiche, waffenspezifische Schichten und Distanz-/Schrittlängenanpassung. Übernommen wurden diese Prinzipien, keine Unreal-Assets oder Blueprint-Abhängigkeiten.
- [Epic: Blend Spaces](https://dev.epicgames.com/documentation/en-us/unreal-engine/blend-spaces-in-unreal-engine) begründet die kontinuierliche Mischung anhand zweier Eingangsachsen.
- [Epic: Pose Warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/pose-warping-in-unreal-engine) beschreibt die Anpassung von Richtung, Schrittlänge und Becken zur Erreichbarkeit. Hier bleiben die eigentlichen Seitwärtsbewegungen eigene Clips.
- [Epic: Two Bone IK](https://dev.epicgames.com/documentation/unreal-engine/two-bone-ik?application_version=4.27) zeigt Waffenhaltung mit separaten Hand- und Gelenkzielen. Hier wird dafür ein kleiner analytischer Three.js-Löser verwendet.
- [Mesh2Motion-Quelldateien](https://github.com/Mesh2Motion/mesh2motion-assets) liefern die drei zusätzlich verwendeten, unter CC0 veröffentlichten Animationen. Herkunft, Commit, Lizenz und Reproduktion stehen in `art/source/locomotion/directional/README.md`.

## Prüfung

`node scripts/review-directional-motion.mjs --verify` lädt das echte GLB über den produktiven `Entities`-Pfad. Die Prüfungen enthalten:

- 96 Kombinationen: acht Richtungen × vier Geschwindigkeiten (2 / 4 / 6,3 / 9 m/s) × drei Bildraten (30 / 60 / 120 FPS).
- Start, Walk/Run/Sprint, Richtungswechsel, Gegenbewegung und Stoppen mit Messer und allen vier Schusswaffen.
- 20 Kombinationen aus Waffen und Blickneigung von −1,2 bis +1,2 rad bei gedrehtem Charakter.
- Maximale horizontale Standfußdrift innerhalb aufeinanderfolgender Kontaktbilder: **unter 0,01 mm**. Gemessen wird die Fußposition; Fingerkontakt oder flexible Sohlen werden nicht physikalisch simuliert.
- Maximale Griffabweichung während der geprüften Übergänge: **2,02 mm**; im eingeschwungenen Zustand deutlich unter 0,01 mm.
- Die vollständige deformierte Stiefelgeometrie reicht im ungünstigsten Messbild **11,9 mm** unter die Ebene. Die sparsame Sohlenkorrektur ist daher eine Annäherung, kein perfekter Mesh-Kollisionslöser.
- Neuer Handgelenktest am echten Modell: maximal **28°** zwischen Unterarm und Handlängsachse in den 96 Bewegungsfällen mit Gewehr bei horizontalem Blick. Im ruhigen Tragen beträgt der rechte Winkel etwa **5°**, beim Zielen **12°**, zuvor etwa **85° / 86°**. Diese Werte ersetzen keine Finger- oder Kollisionssimulation.
- In den geprüften Vorwärtsdiagonalen bleibt die seitliche Fußreihenfolge erhalten; kleinster Abstand quer zur Laufrichtung **4,0 cm**. Die Ellbogenfreiheit wird nun gegen einen ovalen Rumpfquerschnitt geprüft, statt beide Ellbogen künstlich breiter als die Schultern zu erzwingen.

`tests/browser/remote-animation.spec.ts` prüft zusätzlich die Gegnerdarstellung aus einem beobachtenden Spielclient über echte Server-Snapshots: alle acht Richtungen, vier Waffen, Front-/Rück-/Seitenansichten. Die inszenierte Figur ist ein Server-Bot im normalen Remote-Player-Renderpfad. Es handelt sich nicht um zwei manuell gesteuerte menschliche Clients.

`node scripts/benchmark-character-animation.mjs`: 300 warme Messbilder je Laststufe, nur CPU-Zeit von `Entities.update`, ohne Rendering und Diagnosemessungen. Letzter Lauf auf diesem Rechner: 1 Figur Ø 0,15 ms; 8 Figuren Ø 1,00 ms; 16 Figuren Ø 2,60 ms, P95 5,40 ms. Dabei liefen weitere Browserprüfungen parallel; der Wert ist keine isolierte Vorher-/Nachher-Messung und keine FPS-Garantie.

Unit-Tests prüfen zusätzlich Clip-Nähte, Quaternionen, Phasenzuordnung, Richtungsgewichte, Armfreiheit und Griffbindung. Der vollständige Testlauf muss wegen zweier bestehender Server-Tests mit demselben Port 3187 seriell ausgeführt werden: `npm test -- --no-file-parallelism`.

Abschluss nach der visuellen Korrektur: **326 Tests in 59 Dateien bestanden**, der zusätzliche Remote-Browsertest bestanden, Typecheck und Produktionsbuild erfolgreich. Der Build meldet weiterhin die bestehende Größenwarnung für das Rapier-Bundle.

Nach der anschließenden Korrektur des seitlichen Abknickens wurden die 41 betroffenen Unit-Tests, Typecheck, Build, der vollständige Richtungsprüflauf und der Remote-Gegner-Browsertest erneut erfolgreich ausgeführt. Der neue Test `node scripts/review-strafe-feet.mjs final --verify` untersucht zusätzlich 48 Fälle: links/rechts, 2/4/6,3/9 m/s, 30/60/120 FPS und zwei Charakterausrichtungen. Maximale seitliche Unterschenkelneigung: **26,9°**, seitlicher Knöchelwinkel relativ zur Fußebene: **20,1°**, Sohlenneigung: **12,7°**. Das sind Messwerte auf der ebenen Prüffläche, keine allgemeinen anatomischen Garantien. Vorher-/Nachher-Nahaufnahmen liegen unter `art/reviews/strafe-feet/before.png` und `final.png`.

## Vorschau und Grenzen

Mit laufendem Vite: [Interaktive Vorschau](http://localhost:5173/animation-review.html). Tempo, Richtung, Waffe, Zielen, Blickhöhe, Pause und Kamera sind verstellbar. Die Seite ist ein separates Entwicklungswerkzeug und wird nicht als Spieleinstieg ausgeliefert.

Bildfolgen, Messwerte und Benchmark: `art/reviews/directional-2026-10-05/`. `node scripts/review-directional-motion.mjs --video` erzeugt zusätzlich ein Video. Während der Aufnahme keine Quelldateien ändern, da Vite die Seite sonst neu lädt.

Nahaufnahmen der Waffenarme aus vier Blickrichtungen: `art/reviews/arm-silhouette/before.png` und `final.png`. Reproduktion: `node scripts/review-arm-silhouette.mjs final`. Die Waffenübersichten der Korrektur heißen `art/reviews/player-soldier-sketchfab/gun-revised-hold-*.png`.

Die Kontakte sind auf der ebenen Prüffläche quantitativ untersucht; die Spielprüfung ergänzt echtes Terrain. Scharfe Gebäudekanten, große Höhenstufen und alle möglichen Netzwerkaussetzer sind dadurch nicht vollständig abgedeckt. Die Zahlen belegen Kontakt- und Übergangsstabilität; die visuelle Bewertung erfolgt zusätzlich anhand der Vorschau und der Gegneransichten.
