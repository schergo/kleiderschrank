# Kleiderschrank

Digitaler Kleiderschrank als Web-App (PWA) fürs Handy.

- Fotos von Kleidungsstücken hochladen (T-Shirt, Pullover, Hose, Schuhe, Jacke), optional mit Name und Farbe
- Outfit-Ansicht: pro Kategorie eine Reihe zum seitlichen Wischen
- Outfits speichern und wieder aufrufen
- Zufalls-Outfit
- Teile bearbeiten und löschen
- Sicherung als Datei herunterladen und wiederherstellen
- Hintergrund automatisch entfernen (KI läuft direkt im Browser)
- Outfit als ein Bild zusammenstellen und teilen

Die Hintergrund-Entfernung nutzt [@imgly/background-removal](https://github.com/imgly/background-removal-js)
(AGPL-3.0, Lizenz in `vendor/`) mit dem Modell „small“ und onnxruntime-web, gebündelt in `vendor/bgr.js`;
die Modell- und WASM-Dateien liegen in `bgr-data/`.

Alles bleibt lokal im Browser (IndexedDB). Fotos werden beim Hochladen auf max. 1000 px verkleinert.
Reines HTML, CSS und JavaScript, kein Build-Schritt.

Lokal starten: `python3 -m http.server` im Ordner, dann http://localhost:8000 öffnen.
