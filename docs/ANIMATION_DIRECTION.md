# Hand- und Waffenanimationen

## Referenzen und konkrete Ableitung

Recherche: 28. September 2026. Die Umsetzung verwendet eigene Kurven und das vorhandene Rig.

| Referenz | Aussage der Quelle | Umsetzung im Spiel |
| --- | --- | --- |
| [VALORANT – How the Arsenal was built, Sean Marino](https://playvalorant.com/en-gb/news/dev/how-the-valorant-arsenal-was-built/) | Waffenhandling soll Absicht und Präzision vermitteln; Animationen erhalten erkennbare, erlernbare Phasen. | Eine klare Inspektionsfolge mit Vorbereitung, Schließen, Öffnen, Betrachtung und Rückkehr. Kurze Impulse und längeres Ausschwingen bei Schuss und Nahkampf. |
| [VALORANT – The Craft and Fantasy of Weapon Skins](https://playvalorant.com/en-gb/news/dev/the-craft-and-fantasy-of-valorant-weapon-skins/) | Kosmetische Animationen müssen Spielbarkeit erhalten; wichtige Zeitpunkte und der Rhythmus der Basiswaffe bleiben lesbar. | Trefferzeitpunkt und Cooldown unverändert. Angriffe unterbrechen die Inspektion; Fadenkreuzfreiheit und Griffkontakt werden über den ganzen Ablauf geprüft. |
| [VALORANT – The Story of Reaver](https://playvalorant.com/en-us/news/dev/true-to-form-the-story-of-reaver/) | Die Entwickler beschreiben bewusst langsame, methodische Bewegungen als gestalterische Grundlage. | Kurze Betrachtungsphase und kontrollierte Handgelenksdrehung statt pausenloser Drehungen. Diese Interpretation übernimmt keine Reaver-Bewegungsdaten. |
| [Overwatch – The First Person Animation, Matthew Boehm / Blizzard, GDC](https://www.gdcvault.com/play/1024319/Animation-Bootcamp-The-First-Person) | Die öffentlich zugängliche Vortragsbeschreibung behandelt Persönlichkeit in der Egoanimation unter festgelegten Gameplay-Zeiten. | Ein konsistenter, kontrollierter Charakter: ruhige Waffenhaltung, kleine Nebenbewegungen, markanter aber begrenzter Messerablauf. Die Beschreibung wurde gelesen; der vollständige Vortrag wurde nicht ausgewertet. |

## Bestätigte Ursachen im vorhandenen Code

1. Die Finger des Soldier-Rigs blieben in ihrer geöffneten Ausgangspose.
2. Die Waffe wurde gegen die Handrotation auf die Ausrichtung des Körpers zurückgedreht. Beim Messer wirkte das wie ein gleitender Griff.
3. Der Armsolver übernahm jeweils die bereits animierte Ausgangsrotation. Dadurch beeinflusste der alte Armschwung die Verdrehung des neuen IK-Ergebnisses.
4. Die Messerinterpolation bremste an jedem Schlüsselbild vollständig ab, auch mitten in einer durchgehenden Drehung.
5. Laufbewegung, Sprintneigung und Inspektion/Nachladen überlagerten sich mit voller Stärke.

## Änderungen

- Absolute, geglättete Fingerposen für freie Hand, Waffenhand und Siegesgeste; keine sich aufaddierende Rotation.
- Stabile Ausgangsrotationen und feste Ellbogenrichtung für Lauf- und Waffenhaltung.
- Das Messer bleibt an einem definierten Griffpunkt in der Hand und folgt ihrer Rotation.
- Quintische Hermite-Interpolation erhält die Geschwindigkeit durch Zwischenposen und verbindet die Beschleunigung an den Schlüsselbildern stetig. Richtungswechsel und Haltephasen bremsen bis zum Stillstand.
- Inspektion: 2,35 Sekunden. Der Daumen-/Zeigefingerkontakt bleibt erhalten; der vorhandene Release-Morph öffnet die unteren Finger vor der Mechanikbewegung.
- Betrachtungsdrehung um den Handansatz statt um das Messerscharnier; leichte Bogenbewegung und langsamer Wechsel des Betrachtungswinkels.
- Weniger überlagerter Laufversatz während Inspektion/Nachladen; geglättetes Anlaufen und Abheben in der Egoansicht.
- Schneller Rückstoßimpuls mit längerer Erholung; zügiger Nahkampfausschlag mit längerer Rückkehr. Gameplay-Zeiten bleiben identisch.

## Prüfung und Artefakte

- 30 gezielte Unit-Tests für Hände, Griffe, Kurven, Unterbrechungen, Laufkontakte, Charakteranimation und Eliminierung.
- Typecheck und Produktionsbuild.
- Browserprüfung mit echten Eingaben: Ziehen, vollständige Inspektion, mehrfacher Neustart, Abbruch durch Angriff, Waffenwechsel, Schuss, Zielen und Nachladen.
- GLB-Vorschauen für Stand, Lauf, Sprint, Rückwärtslauf, Schleichen, Bauchlage, Waffenhaltung und Sieg.
- `art/reviews/butterfly/hand-animation-review.webm`: Egoabläufe aus dem echten Trainingsspiel.
- `art/reviews/player-soldier-sketchfab/locomotion-review.webm`: Anlaufen, Sprinten und Anhalten aus mehreren Blickwinkeln.

Die Ego-Finger verwenden weiterhin die vorhandenen Morph-Posen. Es gibt keine dynamische Kollisionserkennung zwischen jedem einzelnen Finger und den Messerteilen; Kontaktmessungen und ausgewählte Extrembilder ergänzen sich bei der Prüfung.

## Nachkorrektur: Seitwärtsschritt, Silhouette und Handgelenk (1. Oktober 2026)

- Seitliches Laufen erhält eine eigene Mischung aus Schrittfrequenz, kürzerer Standphase, maximal 8,5 cm Fußhub und reduziertem Armschwung. Die Fußbahnen werden während der Flugphase nach innen und außen begrenzt; die Korrektur blendet vor Bodenkontakt aus. Das verhindert Scherenbewegungen und übertriebene Spreizung, ohne Standfüße über den Boden zu ziehen.
- Weniger Absenken der Hüfte beim Laufen. Kürzere Schritte lassen die Figur aufrechter erscheinen.
- Die Silhouette ist im Blender-Modell 18 % breiter und 12 % tiefer. Geometrie und Bindeskelett werden gemeinsam angepasst, ohne nichtuniforme Laufzeit-Skalierung. Die bisherige Höhe (Sohle −0,005 m, Scheitel 1,9623 m) und die Gameplay-Kapsel bleiben erhalten.
- Die Ego-Hand erhält zwei Hautknochen mit weichem Übergang am Handgelenk. Der Unterarm bleibt stabil, die Hand kann unabhängig abknicken und sich drehen. Die vorhandenen Finger-Morphs werden vor der Hautverformung angewendet. Das Messer folgt exakt derselben Handgelenktransformation.
- Größere, gezielte Handimpulse vor dem Schließen und Öffnen; anschließende Drehung zur Betrachtung. Neustart, Angriff und Rückkehr verwenden dieselben Pose-Übergänge.

### Zusätzliche Spielreferenz

[VALORANT Recon Balisong – Gameplayaufnahme](https://www.youtube.com/watch?v=Ck8wx_kSqgw): Im Browser wurden unter anderem die Handstellungen um 0:23 und 0:28 verglichen. Die Hand dreht sich mit dem Griff und öffnet die Finger während der Mechanikbewegung. Übernommen wird dieses Bewegungsprinzip, keine Animationsdatei oder exakte Choreografie. Der zusätzlich geöffnete [CS:GO-Zeitlupenausschnitt](https://makeagif.com/gif/csgo-butterfly-knife-inspect-animation-in-slow-motion-q7t8Mg) lieferte hier nur zuverlässig auswertbare Standbilder und wird deshalb nicht als vollständige Bewegungsanalyse gewertet.

### Prüfung dieser Nachkorrektur

- 44 gezielte Tests einschließlich unabhängiger Hand-/Unterarmverformung, Griffkontakt über die gesamte Inspektion und Seitwärtsschritte in beiden Richtungen.
- Fußkontakt bei 30/60/120 Bildern pro Sekunde; Prüfung des importierten GLB im Browser für Gehen, Rennen, Sprint, Rückwärts- und Seitwärtslauf.
- 27 Ego-Screenshots: Griffkontakt und freies Fadenkreuz während Ziehen, Inspektion und Angriff geprüft.
- Neue Videos unter den oben genannten Pfaden. Die Laufaufnahme enthält nun beide Seitwärtsrichtungen, Richtungswechsel, Vorwärtslauf und Anhalten.
- Lokale Ego-Aufnahme: Median 16,7 ms, 95. Perzentil 16,8 ms über 120 Messbilder; keine Browserfehler. Dies ist eine lokale Stichprobe, keine allgemeine Hardwaregarantie.

### Erneute F-Korrektur

Die Zwei-Knochen-Fassung wurde über echte F-Eingabe reproduziert: Die Handgelenkrotation erreichte etwa 0,5 rad, der Unterarm blieb vollständig starr. Die bisherigen Kontaktprüfungen erkannten diese gestalterische Schwäche nicht.

Die neue Fassung besitzt eine durchgehende Kette aus Oberarm, Ellbogen, Unterarmdrehung und Handgelenk. Die Ellbogenposition wurde aus dem Blender-Quellrig und der bestehenden Backtransformation gemessen. Hautgewichte verteilen die Unterarmdrehung entlang des Arms; Flexion bleibt am Handgelenk. Das Messer folgt der vollständigen Transformation einschließlich der Verschiebung des Handgelenks.

Der Ablauf wurde neu gesetzt: Ausholen, kurzer Schließimpuls, Gegenimpuls vor dem Öffnen, Auffangen mit nachgebendem Handgelenk und anschließende Betrachtung. Finger schließen zwischen 56 und 65 % der Inspektion. Eigene Kurven für Handgelenk, Unterarmdrehung und Ellbogen ersetzen die bisher gekoppelte Drehung.

Die Browserprüfung fordert nun zusätzlich zur tatsächlichen F-Eingabe ein geladenes Hautmodell, mindestens 0,60 rad Handgelenkbewegung und 0,95 rad Unterarmdrehung. Der Gelenktest prüft bewegten Unterarm, stabilen Oberarm, durchgängigen Griffkontakt und genaue Rückkehr in die Ruhepose. Diese technischen Prüfungen ergänzen die Prüfung der einzelnen Handstellungen und ersetzen keine subjektive Beurteilung des Bewegungsstils.

### Feinabstimmung (2. Oktober 2026)

- Drei separat exportierte Fingerposen lassen den kleinen Finger zuerst loslassen und den Mittelfinger zuerst wieder zugreifen. Daumen und Zeigefinger halten den Kontakt. Der gemeinsame Release-Morph wird dabei deaktiviert, damit sich Verformungen nicht doppelt addieren.
- Die Unterarmdrehung folgt der gemessenen Ellbogen-Handgelenk-Achse. Das vermeidet eine schiefe Drehung um die globale Handachse.
- Die Bewegungskurven verbinden die Beschleunigung an den Schlüsselbildern stetig. Fangbewegung und Betrachtungsphase laufen dadurch ohne Beschleunigungssprung ineinander.
- Erneutes Drücken des Messerslots während F übernimmt die sichtbare Pose für den Übergang zum Ziehen. Ein versehentliches Zurücksetzen dieser Übergangspose wurde entfernt.
- 28 gezielte Tests bestanden: Kurven, Unterbrechungen, Hautverformung, Fingerstaffelung, Griffkontakt und komprimierte Assets. Typecheck und Produktionsbuild erfolgreich.
- Abschließender Playwright-Spieltest bestanden (2,2 Minuten): wiederholtes F, vollständige Inspektion, Abbruch durch Angriff, Schießen, Zielen, Nachladen und Waffenwechsel über echte Eingaben.
- 27 aktuelle Spielbilder über tatsächliche Eingaben geprüft: Hautmodell aktiv, Handgelenk und Unterarm bewegt, Griffabweichung unter 0,001 und kein verdecktes Fadenkreuz. Ausgewählte Schließ-, Öffnungs- und Betrachtungsposen visuell geprüft.
- `art/reviews/butterfly/f-inspect-polished.webm` zeigt vollständiges F, erneutes F, erneutes Ziehen desselben Messers, Angriffsabbruch sowie Waffenwechsel und Nachladen. Keine Browserfehler; lokale Stichprobe vor der Aufnahme: Median 16,7 ms, 95. Perzentil 17,0 ms über 120 Bilder.
