# Anime Hub

Addon para Nuvio TV (protocolo de addons de Stremio), alojado en Render.

Instalar en Nuvio TV: pega esta URL en Complementos:

https://anime-addon-q4e0.onrender.com/manifest.json

Catálogos: Capítulos de estreno (últimos 3 días, un solo botón Play),
En emisión (AniList, con género y búsqueda), Episodios Recientes,
Animes Recientes, Próximos estrenos, Populares, Finalizados, Películas,
OVAs, Por año y Géneros (Kitsu).

Reproducción: el recurso `stream` delega en AnimES mediante
`obtenerStreams(anilistId, episodio)` en `index.js`.

Arranque: `npm start` (Node 18+, sin dependencias, puerto en `PORT`).
