# Animationsqualität: Recherche und konkrete Folgerungen

Recherche: 6. Oktober 2026. Die folgenden Empfehlungen stammen aus aktuellen offiziellen Dokumentationen und der Prüfung des vorhandenen Codes. Sie sind eine technische Bewertung und kein Nachweis, dass die vorgeschlagenen Änderungen bereits umgesetzt oder visuell abgenommen sind.

## Warum die bisherigen Korrekturen nicht genügen

Der Bestand in `soldier-motion.ts` verbessert Kontaktfehler, hat aber noch keine zusammenhängende Darstellung der körperlichen Bewegung. Ein fast unbeweglicher Standfuß kann mit einem unnatürlichen Knie, überstreckten Bein oder fehlender Gewichtsverlagerung einhergehen. Die bisher gemessenen Millimeterwerte und bestandenen Tests belegen deshalb keine natürliche Animation.

Beim geprüften Stand fallen diese strukturellen Lücken auf:

| Stelle | Befund | Sichtbare Folge |
|---|---|---|
| `soldier-motion.ts` | Vorwärts-Walk/Run und seitliche/rückwärtige Schritte stammen aus unterschiedlichen Performances. Eine gemeinsame Phase allein vereinheitlicht ihre Kontaktabläufe nicht. | Unglaubwürdige Zwischenposen und Rhythmuswechsel. |
| `soldier-motion.ts` | Kontakte werden aus einem gemeinsamen festen Phasenbereich und Tempoformeln berechnet. Es gibt keine pro Clip gebackenen Aufsetz-/Abhebemarker. | Ein Fuß kann vor oder nach seinem tatsächlichen Bodenkontakt festgehalten werden. |
| `soldier-motion.ts` | Richtung, Geschwindigkeit, Walk/Run und Waffenmaske werden unabhängig gedämpft. | Mehrere verzögerte Signale beschreiben nicht unbedingt dieselbe Bewegung. |
| `soldier-motion.ts` | Brust und Schultern werden stark zur Restorientierung zurückgeführt. | Die Waffe bleibt ruhig, der Körper wirkt aber steif. |
| `soldier-motion.ts` | Fußplatzierung nutzt die Bodenhöhe, nicht die Bodennormale; die Beckenabsenkung wird unmittelbar angewandt. | Falscher Sohlenwinkel auf Hängen und vertikales Springen bei wechselnder Reichweite. |
| `character-animation.ts` | Luft ist eine feste Pose; Schleichen und Kriechen beruhen auf kleinen periodischen Euler-Ausschlägen. Start, Stop, Pivot und Drehen am Ort sind keine eigenen Bewegungsabläufe. | Dieselbe Qualitätslücke bleibt außerhalb der normalen Laufanimation bestehen. |
| `entities.ts` | Prozedurale Zustandsposen, Clipauswertung und Handkorrektur verändern nacheinander dasselbe Rig. | Übergänge brauchen eine ausdrücklich definierte Poseübergabe, sonst kann ein neuer Zustand die sichtbare vorherige Pose überschreiben. |

Diese Aussagen beschreiben den Ausgangsstand dieser Recherche. Spätere Implementierungen müssen gegen die tatsächliche endgültige Pose geprüft werden.

## Prioritäten für sichtbare Qualität

### 1. Passende Basisbewegung und echte Kontaktinformationen

Jeder Clip braucht eine kurze visuelle Abnahme ohne Laufzeit-IK: Kniebeugeebene, Fußrollen, Belastung und Schrittlänge müssen bereits am Zielmodell plausibel sein. Aus Quellbewegung plus Root-Geschwindigkeit pro Fuß Kontaktgeschwindigkeit und Sohlenhöhe bestimmen; daraus Kontaktkurven und die Marker `leftDown`, `leftUp`, `rightDown`, `rightUp` backen. Ein auf der Stelle exportierter Fuß hat während der Standphase eine rückwärtige Relativgeschwindigkeit: Die Kurvenerzeugung muss diese um die Root-Bewegung ergänzen.

Die Begründung ist konkret: Epic verwendet Geschwindigkeitskurven zum Erkennen der Standphasen und weist darauf hin, dass unterschiedliche Beinlängen und Stellungen beim Retargeting Fußrutschen erzeugen. Empfohlene Beugewinkel und Gelenkgrenzen sind Teil der Lösung. [Epic: Fix Foot Sliding with IK Retargeter](https://dev.epicgames.com/documentation/en-us/unreal-engine/fix-foot-sliding-with-ik-retargeter-in-unreal-engine)

Beim Mischen muss die gleiche Stelle *zwischen gleichen Ereignissen* übereinstimmen. Eine halbe Zykluslänge garantiert das bei verschiedenen Performances nicht. Übergänge anhand gemeinsamer Kontaktmarker ausrichten, inklusive Starts und Stops. [Epic: Animation Sync Groups](https://dev.epicgames.com/documentation/unreal-engine/animation-sync-groups-in-unreal-engine?lang=en-US)

### 2. IK begrenzen und Belastung sichtbar machen

Eine Fußkorrektur erhält eine weiche Kontaktgewichtung. Während der Schwungphase bleibt die Quellenbewegung maßgeblich; kein pauschales Herunterziehen. Am Boden werden Zielposition und Normale geglättet, dann das Becken, dann das Bein gelöst. Bei unrealistischer Korrekturdistanz wird der Kontakt freigegeben statt das Bein seitlich auseinanderzuziehen. Die gewählten Grenzen sind rig- und bewegungsspezifisch zu prüfen. [Khronos: Foot Placement on Uneven Terrain](https://github.khronos.org/Vulkan-Site/tutorial/latest/Advanced_glTF/Procedural_Animation_IK/04_foot_placement.html)

Richtungsanpassung darf Lücken einer passenden Performance schließen. Schrittanpassung braucht begrenzte Ausdehnung, Erhalt der ursprünglichen Beinform und eine geglättete, begrenzte Beckenreaktion. Für dieses Spiel bedeutet das: einen kurzen Seitwärtsschritt bei 9 m/s nicht allein durch Tempo und Reichweite in einen Sprint verwandeln. [Epic: Pose Warping](https://dev.epicgames.com/documentation/en-us/unreal-engine/pose-warping-in-unreal-engine)

### 3. Starten, Bremsen, Drehen und Landen als Bewegungen behandeln

Beim Anlaufen Gewicht auf den Stützfuß bringen, beim Stoppen einen Schritt auslaufen lassen, bei Umkehr aktiv umsetzen. Im Stand darf eine Änderung der Blickrichtung nicht beide Füße gleichzeitig über den Boden drehen. Eine begrenzte Unterkörper-Ausrichtung mit anschließendem Umsetzschritt ist hierfür geeigneter als weiteres Glätten des gesamten Actors. Lyra trennt diese Zustände, nutzt waffenspezifische Schichten und behandelt Drehen am Ort ausdrücklich. [Epic: Animation in Lyra](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-in-lyra-sample-game-in-unreal-engine)

Für Start-/Stop-/Landebewegungen kann die zurückgelegte bzw. verbleibende Distanz bestimmen, welche Clipphase passt. Das unterscheidet sich von bloßem `speed / stride`: Dafür wird eine echte Distanzkurve des Clips benötigt. Ohne entsprechendes Quellmaterial sollte die Umsetzung als begrenzte prozedurale Gewichtsverlagerung bezeichnet werden, nicht als vollständiges Distance Matching. [Epic: Distance Matching](https://dev.epicgames.com/documentation/en-us/unreal-engine/distance-matching-in-unreal-engine)

### 4. Oberkörper erhalten, Waffenhaltung gezielt ergänzen

Brustbewegung und Gewichtsverlagerung des Basiskörpers erhalten. Waffenhaltung als kalibrierte Trag-/Zielpose ergänzen, Aim-Pitch über Wirbelsäule und Kopf verteilen, Hände zuletzt an Waffenpunkte setzen. Extremes seitliches Zielen beim Laufen begrenzen. Aim Offsets arbeiten relativ zu einer passenden Basispose; komponentenbezogene additive Ausrichtung bleibt auch bei Körperneigung konsistent. [Epic: Aim Offset](https://dev.epicgames.com/documentation/en-us/unreal-engine/aim-offset-in-unreal-engine)

Für Übergänge die gerade sichtbare Pose und ihre Bewegung berücksichtigen. Kurze Inertialisierung kann einen abrupten Wechsel abfangen und wird vor finalen IK-Korrekturen angewandt. Sie ersetzt keine fehlende Brems-, Dreh- oder Landebewegung. Häufiges Neustarten der Übergänge vermeiden. [Epic: Blend Nodes — Inertialization](https://dev.epicgames.com/documentation/en-us/unreal-engine/animation-blueprint-blend-nodes-in-unreal-engine)

### 5. Laufzeitbudget bewusst einsetzen

Quellclips und gebackene Kontaktkurven gemeinsam verwenden; temporäre Vektoren, Quaternionen und Bone-Lookups vorhalten. Die vielen `new`, `clone` und `map` im aktuellen Waffen-Update sind vermeidbar. Animation, Matrixaktualisierung, Skinning und Rendering getrennt messen. Weiter entfernte Figuren können mit geringerer Korrekturfrequenz arbeiten, ihre Phase muss aber weiterlaufen. Das ist eine projektspezifische Optimierungsempfehlung, kein Three.js-Automatismus.

Three.js erlaubt wiederverwendbare Clips und entfernt mit `AnimationClip.optimize()` gleichwertige aufeinanderfolgende Keys. `SkeletonUtils.clone()` erzeugt unabhängige Knochen und verwendet Geometrie/Materialien weiter gemeinsam. Beides hilft, aber ersetzt weder Profiling noch eine passende Animation. [Three.js: AnimationClip](https://threejs.org/docs/pages/AnimationClip.html), [Three.js: SkeletonUtils](https://threejs.org/docs/pages/module-SkeletonUtils.html)

## Abnahme am tatsächlichen Spielcharakter

Eine Verbesserung muss in Bewegung sichtbar sein, nicht nur in einem Standbild. Jeweils Front, Rücken und beide Seiten bei normaler Geschwindigkeit und Zeitlupe aufnehmen. Vorher/Nachher müssen dieselben Eingaben, Phasen, Kamera und Geschwindigkeit verwenden.

- Alle acht Laufrichtungen, langsames Gehen, normales Laufen und Sprint; keine kreuzenden Stützbeine, seitlich kollabierenden Knöchel oder unmotivierten Sprünge.
- Anlaufen, Bremsen, 90°-/180°-Wechsel und Drehen am Ort; Gewicht und Füße müssen dem Richtungswechsel folgen.
- Hocken, Kriechen, Absprung, Fall und Landung sowie ihre Übergänge; eigene Prüfung statt Ableitung aus bestandenem Lauftest.
- Tragen, Zielen, Schießen, Nachladen und Messer mit allen Bewegungszuständen; Hände, Handgelenke, Ellbogen, Schultern und Waffenposition zusammen beurteilen.
- Ebener Boden, Steigung und Geländewechsel sowie der normale Remote-Player-Pfad; zusätzlich 30/60/120 FPS und Teleport/Respawn.

Messwerte wie Kontaktabweichung, maximale Gelenkverdrehung, Poseänderung und CPU-Zeit unterstützen die Sichtprüfung. Ein einzelner Grenzwert darf nie eine sichtbar schlechte Performance als „natürlich“ freigeben.
