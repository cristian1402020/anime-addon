// Anime Hub - addon para Nuvio TV (protocolo Stremio).
// Fuentes: AniList (En emision + Capitulos de estreno) y Kitsu (resto de catalogos).
// Requiere Node 18+  ->  npm install && npm start
const { addonBuilder, serveHTTP } = require("stremio-addon-sdk");

const KITSU = "https://kitsu.io/api/edge";
const ANILIST = "https://graphql.anilist.co";
const PAGE = 20;

// Generos de Kitsu en espanol -> categoria de Kitsu (catalogo "Generos")
const GENEROS_KITSU = {
  "Acción": "action",
  "Artes Marciales": "martial-arts",
  "Aventura": "adventure",
  "Ciencia Ficción": "science-fiction",
  "Comedia": "comedy",
  "Deportes": "sports",
  "Detectives": "detective",
  "Drama": "drama",
  "Ecchi": "ecchi",
  "Escolar": "school",
  "Espacio": "space",
  "Fantasía": "fantasy",
  "Gore": "gore",
  "Harem": "harem",
  "Histórico": "historical",
  "Horror": "horror",
  "Isekai": "isekai",
  "Josei": "josei",
  "Juegos": "game",
  "Mahou Shoujo": "magical-girl",
  "Mecha": "mecha",
  "Militar": "military",
  "Misterio": "mystery",
  "Mitológico": "mythology",
  "Música": "music",
  "Parodia": "parody",
  "Psicológico": "psychological",
  "Recuentos de la vida": "slice-of-life",
  "Romance": "romance",
  "Samuráis": "samurai",
  "Seinen": "seinen",
  "Shoujo": "shoujo",
  "Shoujo Ai": "shoujo-ai",
  "Shounen": "shounen",
  "Shounen Ai": "shounen-ai",
  "Sobrenatural": "supernatural",
  "Súper Poderes": "super-power",
  "Suspenso": "thriller",
  "Vampiros": "vampire",
};

// Todos los generos de AniList en espanol -> genero de AniList (filtro de "En emision")
const GENEROS_ANILIST = {
  "Acción": "Action",
  "Aventura": "Adventure",
  "Ciencia Ficción": "Sci-Fi",
  "Comedia": "Comedy",
  "Deportes": "Sports",
  "Drama": "Drama",
  "Ecchi": "Ecchi",
  "Fantasía": "Fantasy",
  "Horror": "Horror",
  "Mahou Shoujo": "Mahou Shoujo",
  "Mecha": "Mecha",
  "Misterio": "Mystery",
  "Música": "Music",
  "Psicológico": "Psychological",
  "Recuentos de la vida": "Slice of Life",
  "Romance": "Romance",
  "Sobrenatural": "Supernatural",
  "Suspenso": "Thriller",
};

const ANIOS = Array.from({ length: 2026 - 1990 + 1 }, (_, i) => String(2026 - i));

// Catalogos de Kitsu que se conservan tal cual
const CATALOGOS_KITSU = {
  "anime-recientes": { "filter[status]": "current", sort: "-startDate" },
  "anime-estrenos": { "filter[status]": "upcoming", sort: "-userCount" },
  "anime-populares": { sort: "popularityRank" },
  "anime-finalizados": { "filter[status]": "finished", sort: "popularityRank" },
  "anime-peliculas": { "filter[subtype]": "movie", sort: "popularityRank" },
  "anime-ovas": { "filter[subtype]": "OVA", sort: "popularityRank" },
};

const skipExtra = [{ name: "skip" }];

const manifest = {
  id: "community.anime.kitsu.es",
  version: "3.0.0",
  name: "Anime Hub",
  description: "Capítulos de estreno, en emisión, géneros y filtros de anime",
  resources: ["catalog", "meta", "stream"],
  types: ["series", "movie"],
  idPrefixes: ["kitsu", "anilist", "animeep"],
  catalogs: [
    { type: "movie", id: "anime-capitulos-estreno", name: "Capítulos de estreno", extra: skipExtra },
    {
      type: "series",
      id: "anime-emision",
      name: "En emisión",
      extra: [
        { name: "genre", options: Object.keys(GENEROS_ANILIST) },
        { name: "search" },
        ...skipExtra,
      ],
    },
    { type: "series", id: "anime-recientes", name: "Animes Recientes", extra: skipExtra },
    { type: "series", id: "anime-estrenos", name: "Próximos estrenos", extra: skipExtra },
    { type: "series", id: "anime-populares", name: "Populares", extra: skipExtra },
    { type: "series", id: "anime-finalizados", name: "Finalizados", extra: skipExtra },
    { type: "series", id: "anime-peliculas", name: "Películas", extra: skipExtra },
    { type: "series", id: "anime-ovas", name: "OVAs", extra: skipExtra },
    {
      type: "series",
      id: "anime-anio",
      name: "Por año",
      extra: [{ name: "genre", options: ANIOS, isRequired: true }, ...skipExtra],
    },
    {
      type: "series",
      id: "anime-generos",
      name: "Géneros",
      extra: [{ name: "genre", options: Object.keys(GENEROS_KITSU), isRequired: true }, ...skipExtra],
    },
  ],
};

const builder = new addonBuilder(manifest);

// ---------------------------------------------------------------- helpers

function stripHtml(text) {
  if (!text) return undefined;
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function tituloAnilist(media) {
  return media.title?.english || media.title?.romaji || media.title?.native || "Sin título";
}

async function anilist(query, variables) {
  let ultimoError;
  for (let intento = 0; intento < 2; intento++) {
    try {
      const res = await fetch(ANILIST, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "AnimeHubAddon/3.0.0",
        },
        body: JSON.stringify({ query, variables }),
      });
      if (res.status === 429 || res.status >= 500) {
        ultimoError = new Error(`AniList ${res.status}`);
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      if (!res.ok) throw new Error(`AniList ${res.status}`);
      const json = await res.json();
      if (json.errors?.length) throw new Error(json.errors[0].message);
      return json.data;
    } catch (e) {
      ultimoError = e;
    }
  }
  throw ultimoError;
}

async function kitsu(path, params = {}) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${KITSU}${path}?${qs}`, {
    headers: { Accept: "application/vnd.api+json" },
  });
  if (!res.ok) throw new Error(`Kitsu ${res.status}`);
  return res.json();
}

function metaKitsu(item) {
  const a = item.attributes;
  return {
    id: `kitsu:${item.id}`,
    type: "series",
    name: a.titles?.es || a.titles?.en || a.titles?.en_jp || a.canonicalTitle,
    poster: a.posterImage?.large || a.posterImage?.medium,
    background: a.coverImage?.large || a.coverImage?.original,
    description: a.synopsis,
    releaseInfo: a.startDate ? a.startDate.slice(0, 4) : undefined,
    imdbRating: a.averageRating ? (Number(a.averageRating) / 10).toFixed(1) : undefined,
  };
}

function metaAnilist(media) {
  return {
    id: `anilist:${media.id}`,
    type: "series",
    name: tituloAnilist(media),
    poster: media.coverImage?.extraLarge || media.coverImage?.large,
    background: media.bannerImage || media.coverImage?.extraLarge,
    description: stripHtml(media.description),
    releaseInfo: media.seasonYear ? String(media.seasonYear) : undefined,
    imdbRating: media.averageScore ? (media.averageScore / 10).toFixed(1) : undefined,
    genres: media.genres?.length ? media.genres : undefined,
  };
}

// ---------------------------------------------------------------- catalogos AniList

const QUERY_EN_EMISION = `
query ($page: Int, $perPage: Int, $genre: String, $search: String) {
  Page(page: $page, perPage: $perPage) {
    media(type: ANIME, status: RELEASING, isAdult: false, genre: $genre, search: $search, sort: POPULARITY_DESC) {
      id
      title { romaji english native }
      coverImage { extraLarge large }
      bannerImage
      description
      averageScore
      seasonYear
      genres
      episodes
      nextAiringEpisode { episode airingAt }
    }
  }
}`;

async function catalogoEnEmision(extra, skip) {
  const variables = { page: Math.floor(skip / PAGE) + 1, perPage: PAGE };
  const genero = GENEROS_ANILIST[extra?.genre] || (extra?.genre ? extra.genre : null);
  if (genero) variables.genre = genero;
  if (extra?.search) variables.search = extra.search;
  try {
    const data = await anilist(QUERY_EN_EMISION, variables);
    return (data.Page.media || []).map(metaAnilist);
  } catch (e) {
    // AniList a veces bloquea IPs de servidores (403). Para que la fila no
    // quede vacia en Nuvio, se usa Kitsu como respaldo (IDs kitsu:).
    console.error("En emision: AniList fallo, usando Kitsu de respaldo", e.message);
    const params = {
      "page[limit]": PAGE,
      "page[offset]": skip,
      "filter[status]": "current",
      sort: "popularityRank",
    };
    if (extra?.search) {
      params["filter[text]"] = extra.search;
      delete params["filter[status]"];
    }
    const slug = GENEROS_KITSU[extra?.genre];
    if (slug) params["filter[categories]"] = slug;
    return listarKitsu(params);
  }
}

const QUERY_ESTRENOS = `
query ($from: Int, $to: Int, $page: Int) {
  Page(page: $page, perPage: 50) {
    airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME_DESC) {
      episode
      airingAt
      media {
        id
        isAdult
        title { romaji english native }
        coverImage { extraLarge large }
        bannerImage
        description
        averageScore
        seasonYear
        genres
      }
    }
  }
}`;

let estrenosCache = { at: 0, metas: [] };

async function catalogoCapitulosEstreno() {
  if (Date.now() - estrenosCache.at < 30 * 60 * 1000 && estrenosCache.metas.length) {
    return estrenosCache.metas;
  }
  const now = Math.floor(Date.now() / 1000);
  const from = now - 3 * 24 * 3600;
  const pages = await Promise.all(
    [1, 2, 3].map((page) =>
      anilist(QUERY_ESTRENOS, { from, to: now, page })
        .then((d) => d.Page.airingSchedules || [])
        .catch(() => [])
    )
  );
  const vistos = new Set();
  const metas = [];
  for (const s of pages.flat()) {
    const media = s.media;
    if (!media?.id || media.isAdult) continue;
    const id = `animeep:${media.id}:${s.episode}`;
    if (vistos.has(id)) continue;
    vistos.add(id);
    metas.push({
      id,
      type: "movie",
      name: `${tituloAnilist(media)} - Cap. ${s.episode}`,
      poster: media.coverImage?.extraLarge || media.coverImage?.large,
      background: media.bannerImage || media.coverImage?.extraLarge,
      description: stripHtml(media.description),
      releaseInfo: media.seasonYear ? String(media.seasonYear) : undefined,
      imdbRating: media.averageScore ? (media.averageScore / 10).toFixed(1) : undefined,
      genres: media.genres?.length ? media.genres : undefined,
    });
  }
  if (metas.length) estrenosCache = { at: Date.now(), metas };
  return metas;
}

// ---------------------------------------------------------------- catalog handler

async function listarKitsu(params) {
  const data = await kitsu("/anime", params);
  return data.data.map(metaKitsu);
}

builder.defineCatalogHandler(async ({ id, extra }) => {
  const skip = Number(extra?.skip || 0);
  const base = { "page[limit]": PAGE, "page[offset]": skip };
  try {
    if (id === "anime-capitulos-estreno") {
      const todos = await catalogoCapitulosEstreno();
      return { metas: todos.slice(skip, skip + PAGE) };
    }
    if (id === "anime-emision") {
      return { metas: await catalogoEnEmision(extra, skip) };
    }
    if (CATALOGOS_KITSU[id]) {
      return { metas: await listarKitsu({ ...base, ...CATALOGOS_KITSU[id] }) };
    }
    if (id === "anime-anio") {
      if (!extra?.genre) return { metas: [] };
      return { metas: await listarKitsu({ ...base, "filter[year]": extra.genre, sort: "popularityRank" }) };
    }
    if (id === "anime-generos") {
      const slug = GENEROS_KITSU[extra?.genre];
      if (!slug) return { metas: [] };
      let metas = await listarKitsu({ ...base, "filter[categories]": slug, sort: "popularityRank" }).catch(() => []);
      if (!metas.length) {
        metas = await listarKitsu({ ...base, "filter[genres]": slug, sort: "popularityRank" }).catch(() => []);
      }
      return { metas };
    }
  } catch (e) {
    console.error(e);
  }
  return { metas: [] };
});

// ---------------------------------------------------------------- meta handler

const QUERY_MEDIA = `
query ($id: Int) {
  Media(id: $id, type: ANIME) {
    id
    title { romaji english native }
    coverImage { extraLarge large }
    bannerImage
    description
    averageScore
    seasonYear
    genres
    episodes
    status
    nextAiringEpisode { episode airingAt }
  }
}`;

async function metaAnimeep(anilistId, episodio) {
  const data = await anilist(QUERY_MEDIA, { id: Number(anilistId) });
  const media = data.Media;
  if (!media) return null;
  return {
    id: `animeep:${media.id}:${episodio}`,
    type: "movie",
    name: `${tituloAnilist(media)} - Cap. ${episodio}`,
    poster: media.coverImage?.extraLarge || media.coverImage?.large,
    background: media.bannerImage || media.coverImage?.extraLarge,
    description: stripHtml(media.description),
    releaseInfo: media.seasonYear ? String(media.seasonYear) : undefined,
    imdbRating: media.averageScore ? (media.averageScore / 10).toFixed(1) : undefined,
    genres: media.genres?.length ? media.genres : undefined,
  };
}

async function metaAnilistSerie(anilistId) {
  const data = await anilist(QUERY_MEDIA, { id: Number(anilistId) });
  const media = data.Media;
  if (!media) return null;
  const meta = metaAnilist(media);
  const ultimoEmitido = media.nextAiringEpisode
    ? media.nextAiringEpisode.episode - 1
    : media.episodes || 0;
  const total = Math.max(0, Math.min(ultimoEmitido, 2000));
  meta.videos = Array.from({ length: total }, (_, i) => ({
    id: `anilist:${media.id}:1:${i + 1}`,
    title: `Episodio ${i + 1}`,
    season: 1,
    episode: i + 1,
    thumbnail: meta.poster,
  }));
  return meta;
}

async function metaKitsuSerie(kid) {
  const { data } = await kitsu(`/anime/${kid}`);
  const meta = metaKitsu(data);
  const total = data.attributes?.episodeCount;
  if (total) {
    meta.videos = Array.from({ length: Math.min(total, 2000) }, (_, i) => ({
      id: `kitsu:${kid}:${i + 1}`,
      title: `Episodio ${i + 1}`,
      season: 1,
      episode: i + 1,
      thumbnail: meta.poster,
    }));
    return meta;
  }
  const pages = await Promise.all(
    [0, 20, 40, 60, 80].map((o) =>
      kitsu(`/anime/${kid}/episodes`, { "page[limit]": 20, "page[offset]": o, sort: "number" }).catch(
        () => ({ data: [] })
      )
    )
  );
  meta.videos = pages
    .flatMap((p) => p.data)
    .map((ep) => ({
      id: `kitsu:${kid}:${ep.attributes.number}`,
      title:
        ep.attributes.titles?.en_us ||
        ep.attributes.canonicalTitle ||
        `Episodio ${ep.attributes.number}`,
      season: 1,
      episode: ep.attributes.number,
      released: ep.attributes.airdate ? new Date(ep.attributes.airdate).toISOString() : undefined,
      thumbnail: ep.attributes.thumbnail?.original,
    }));
  return meta;
}

builder.defineMetaHandler(async ({ id }) => {
  try {
    const partes = String(id).split(":");
    if (partes[0] === "animeep") {
      return { meta: await metaAnimeep(partes[1], partes[2]) };
    }
    if (partes[0] === "anilist") {
      return { meta: await metaAnilistSerie(partes[1]) };
    }
    if (partes[0] === "kitsu") {
      return { meta: await metaKitsuSerie(partes[1]) };
    }
  } catch (e) {
    console.error(e);
  }
  return { meta: null };
});

// ---------------------------------------------------------------- stream handler

// Placeholder: Cristian conecta aqui su propia forma de reproducir.
// Debe devolver una lista de streams: [{ name, title, url }]
// Ejemplo:
//   return [{ name: "Mi fuente", title: `Capitulo ${episodio}`, url: "https://..." }];
async function obtenerStreams(anilistId, episodio) {
  return [];
}

builder.defineStreamHandler(async ({ id }) => {
  try {
    const partes = String(id).split(":");
    if (partes[0] === "animeep") {
      // animeep:<anilistId>:<episodio>
      return { streams: await obtenerStreams(partes[1], Number(partes[2])) };
    }
    if (partes[0] === "anilist") {
      // anilist:<anilistId>:1:<episodio>
      return { streams: await obtenerStreams(partes[1], Number(partes[3])) };
    }
  } catch (e) {
    console.error(e);
  }
  return { streams: [] };
});

serveHTTP(builder.getInterface(), { port: process.env.PORT || 7000 });
