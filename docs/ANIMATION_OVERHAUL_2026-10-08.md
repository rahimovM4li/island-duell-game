# Charakteranimationen – Umsetzung und Prüfung

Stand: 8. Oktober 2026. Die Änderungen laufen im normalen `Entities`-Pfad für andere Spieler. Die Vorschau unter `/animation-review.html` verwendet dasselbe Modell und dieselben Controller.

## Was geändert wurde

- **Laufen und Gewicht:** Die Richtungsclips bleiben die Basis. Die Oberkörpermaske kompensiert die Bewegungsrichtung, erhält aber Neigung und Gewichtsverlagerung. Begrenzte Beschleunigungs- und Bremsneigung ergänzt die Bewegung. Der langsame Rückwärtsgang bekommt seinen Bodenkontakt erst beim tatsächlich gemessenen Aufsetzen.
- **Stand und Drehen:** Ein kompakter Stand ersetzt die lange gespreizte Idle-Pose. Kleine Blickänderungen lassen die Füße stehen. Größere Drehungen setzen jeweils einen Fuß um, höchstens 60° pro Schritt. Der Fuß auf der Drehseite beginnt, damit die Stiefel nicht ineinander drehen. Die Knie folgen der Fußrichtung. Bei einer abrupten Umkehr wartet die visuelle Oberkörperausrichtung auf das Umsetzen; der Actor wird dadurch nicht versetzt.
- **Waffen:** Die komplette Haltung dreht sich um die Schultern. Tragebewegung, Zielbewegung und Rückstoß werden getrennt angewandt. Beide Arme berücksichtigen ihre Reichweite; Handgelenke werden begrenzt, ohne den Handkontakt aufzugeben. Beim Nachladen folgt die Stützhand dem bewegten Magazin beziehungsweise Verschluss samt passender Orientierung. Die Ellbogen stützen die Bauchlage seitlich ab.
- **Hocken:** Ein eigener Controller setzt kurze wechselnde Schritte. Stützfüße bleiben während ihrer Kontaktphase an einem Punkt in der Welt; die Schwungfüße heben ab. Seitwärts wird der Stand breiter und die Schrittlänge kleiner, damit sich die Beine nicht kreuzen.
- **Luft und Landung:** Die vertikale Geschwindigkeit steuert das Anziehen und Strecken der Beine. Ein tatsächlicher Fall löst eine kurze, begrenzte Landekompression aus.
- **Haltungswechsel:** Übergänge beginnen bei der zuletzt dargestellten Skelettpose. Prozedurale Zielposen werden jedes Bild frisch aufgebaut, damit alte Wirbelsäulen- und Zehendrehungen nicht erhalten bleiben. Blickrichtung, Knöchelstellung und Bodenabstand in Bauchlage sind korrigiert.
- **Neustart:** Rundenwechsel und Wiederbelebung löschen alte Aktionen und Controllerzustände. Eine abgebrochene Standdrehung hinterlässt keinen angehobenen Fuß.

## Quellen und Entscheidung

Die ausführliche Recherche mit elf offiziellen Quellen steht in [ANIMATION_BEST_PRACTICES_2026-10-06.md](ANIMATION_BEST_PRACTICES_2026-10-06.md). Maßgeblich waren die getrennten Bewegungsschichten und Standdrehungen in [Epics Lyra](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-in-lyra-sample-game-in-unreal-engine), begrenzte Korrekturen in [Pose Warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/pose-warping-in-unreal-engine) und eine passende Basispose für [Aim Offsets](https://dev.epicgames.com/documentation/en-us/unreal-engine/aim-offset-in-unreal-engine).

Die Umsetzung kombiniert vorhandene retargetete Bewegungsclips mit begrenzten prozeduralen Ergänzungen und finaler Hand-IK. Sie ist kein Motion-Matching-System und verwendet keine neuen Start-/Stop-Mocap-Clips. Messwerte ergänzen die Prüfung der gerenderten Bewegungsabläufe; sie ersetzen die Sichtprüfung nicht.

## Überprüft

| Prüfung | Ergebnis |
|---|---|
| Vollständige Vitest-Suite | 345 Tests in 61 Dateien bestanden; danach betroffene Animationstests nach den letzten Korrekturen erneut bestanden |
| TypeScript und Produktionsbuild | Bestanden; bestehende Warnung zur Größe des Rapier-Chunks |
| Richtungen | 96 Fälle: acht Richtungen, vier Geschwindigkeiten, 30/60/120 FPS; zusätzlich Waffenwechsel und Übergänge |
| Seitliche Fußarbeit | 48 Fälle mit zwei Körperausrichtungen; maximale seitliche Knöchelneigung 20,1° |
| Standdrehungen | ±90°, ±180° und Übergang über die Winkelgrenze; kein Überlappen der Sohlen, maximal 6,4° seitliche Knöchelneigung bei den großen Drehungen |
| Hocken | 48 Fälle: acht Richtungen, zwei Körperausrichtungen, 30/60/120 FPS; Kontaktabweichung unter 0,03 mm und keine kreuzenden Fußpositionen |
| Waffen | 96 Posen und 9.448 kontinuierliche Frames mit Blickbewegung, Nachladen, Rückstoß und Haltungswechseln; Kontaktabweichung unter 0,04 mm, Handgelenkwinkel unter 45° |
| Haltungswechsel | Stehen, Hocken, Kriechen, Aufstehen, Aufstieg, Fall und Landung bei drei Bildraten und zwei Ausrichtungen |
| Multiplayer | Playwright-Test über echten Server und dessen Snapshots bestanden; acht Richtungen mit Ansichten von vorne, hinten und seitlich |
| CPU-Aufwand | 16 animierte Figuren: Mittel 2,58 ms, 95. Perzentil 2,90 ms für `Entities.update` allein; Rendering/GPU nicht enthalten |

Die detaillierten JSON-Messungen und Bildfolgen liegen in `art/reviews/turn-motion`, `character-states`, `upper-body-overhaul`, `strafe-feet` und `directional-2026-10-05`. Die letzte Waffenprüfung trägt das Präfix `final-oct8`. Screenshots aus dem echten Spiel liegen im Playwright-Ergebnisordner.

Die automatischen Kontaktprüfungen verwenden eine ebene Fläche. Der Multiplayer-Test prüft die Darstellung im Spielgelände; eine vollständige Prüfung jeder Hang- und Treppenkonstellation ist damit nicht abgedeckt.

## Vorschau

`npm run dev -w client`, dann `http://localhost:5173/animation-review.html` öffnen. Richtungen, Tempo, Waffen, Haltungen, Blickhöhe, Schuss und Nachladen sind bedienbar. „90° im Stand“ zeigt das Umsetzen bei feststehender Kamera. Zeitlupe hilft beim Prüfen der Füße; die Steuerung lässt sich einklappen. Sprunggeschwindigkeit und Schwerkraft stammen aus den Spielkonstanten.

Reproduzierbare Prüfskripte: `review-directional-motion.mjs --verify`, `review-strafe-feet.mjs final --verify`, `review-turn-motion.mjs final --verify`, `review-crouch-motion.mjs`, `review-state-transitions.mjs`, `review-upper-body-overhaul.mjs final-oct8 --verify`. Alle liegen unter `scripts/` und benötigen den laufenden Vorschau-Server.
