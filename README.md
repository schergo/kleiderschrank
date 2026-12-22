# Kleiderschrank

Digitaler Kleiderschrank als Web-App (PWA) fürs Handy.

- Fotos von Kleidungsstücken hochladen, auch mehrere auf einmal (T-Shirt, Pullover, Jacke, Hose, Schuhe, Mütze, Accessoire)
- Eine schwarze Schaufensterpuppe trägt das Outfit; direkt auf den Teilen wischen, um sie zu wechseln
- Vorschläge nach Farbe, Wetter und danach, was lange nicht getragen wurde; einzelne Teile lassen sich festhalten
- Eintragen, was heute angezogen wurde; Teile in die Wäsche geben
- Outfits speichern, für die Woche planen und als Bild teilen
- Schrank durchsuchen und sortieren
- Hintergrund automatisch entfernen (KI läuft direkt im Browser), Farbe wird erkannt
- Sicherung als Datei erstellen und wiederherstellen

Die Hintergrund-Entfernung nutzt [@imgly/background-removal](https://github.com/imgly/background-removal-js)
(AGPL-3.0, Lizenz in `vendor/`) mit dem Modell „small“ und onnxruntime-web, gebündelt in `vendor/bgr.js`;
die Modell- und WASM-Dateien liegen in `bgr-data/`.

Alles bleibt lokal im Browser (IndexedDB). Nur wer das automatische Wetter einschaltet, schickt einen auf etwa 10 km
gerundeten Standort an [Open-Meteo](https://open-meteo.com). Fotos werden beim Hochladen auf max. 1000 px verkleinert.
Reines HTML, CSS und JavaScript, kein Build-Schritt.

Lokal starten: `python3 -m http.server` im Ordner, dann http://localhost:8000 öffnen.

Schrift: Archivo (SIL Open Font License, Lizenz in `fonts/`).
