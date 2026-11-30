# Dominio Estelar

Juego de estrategia espacial **por turnos** para móvil: un jugador contra una IA.
Es una web app (PWA): HTML + JavaScript sin dependencias ni compilación.

## Cómo jugar en el móvil

La partida se guarda en el propio navegador (`localStorage`) tras **cada acción y cada turno**,
y además se guarda una copia del turno anterior. Desde el menú ☰ puedes exportar o importar la partida como archivo.

**Opción A: publicarlo gratis (recomendado)**
1. Sube esta carpeta a un repositorio de GitHub y activa *GitHub Pages* (o arrástrala a netlify.com/drop).
2. Abre la URL en el móvil → menú del navegador → **"Añadir a pantalla de inicio"**.
   Se instala como una app y funciona sin conexión.

**Opción B: desde tu PC por la red local**
```
npx serve .          # o: python -m http.server 8080
```
Abre en el móvil `http://IP-DE-TU-PC:8080` (ambos en la misma wifi).

**Opción C: APK de Android**
Se puede empaquetar con Capacitor (`npx cap init`, `npx cap add android`) usando esta carpeta como `webDir`.

## Estructura

| Archivo | Contenido |
|---|---|
| `js/data.js` | Edificios, tecnologías, naves, defensas y dificultad (para equilibrar el juego, edita aquí) |
| `js/engine.js` | Reglas: producción, colas, flotas, combate, avance de turno |
| `js/ai.js` | IA rival (usa las mismas acciones que el jugador) |
| `js/ui.js` | Interfaz móvil, guardado, menú |
| `sw.js`, `manifest.webmanifest` | Instalación como app y modo sin conexión |
