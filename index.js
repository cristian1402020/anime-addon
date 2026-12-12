// Anime Hub v3 - addon para Nuvio TV (protocolo Stremio)
// Node 18+, sin dependencias: mismo protocolo que stremio-addon-sdk
// (manifest / catalog / meta / stream), sin paso de instalacion en Render.
// Catalogos conservados de la v2 (Kitsu) + En emision (AniList) +
// Capitulos de estreno (ultimos 3 dias, un solo boton Play).
const http = require('http');

const PORT = process.env.PORT || 7000;
const ANILIST = 'https://graphql.anilist.co';
const KITSU = 'https://kitsu.io/api/edge';
const ANIMES = 'https://pigamer37.alwaysdata.net';

const GENEROS_ANILIST_ES = {'Acción':'Action','Aventura':'Adventure','Comedia':'Comedy','Drama':'Drama','Ecchi':'Ecchi','Fantasía':'Fantasy','Horror':'Horror','Mahou Shoujo':'Mahou Shoujo','Mecha':'Mecha','Música':'Music','Misterio':'Mystery','Psicológico':'Psychological','Romance':'Romance','Ciencia Ficción':'Sci-Fi','Recuentos de la vida':'Slice of Life','Deportes':'Sports','Sobrenatural':'Supernatural','Suspenso':'Thriller'};
const GENEROS_ANILIST = Object.keys(GENEROS_ANILIST_ES);
const GENEROS_ES = ['Acción','Artes Marciales','Aventura','Ciencia Ficción','Comedia','Deportes','Detectives','Drama','Ecchi','Escolar','Espacio','Fantasía','Gore','Harem','Histórico','Horror','Isekai','Josei','Juegos','Mahou Shoujo','Mecha','Militar','Misterio','Mitológico','Música','Parodia','Psicológico','Recuentos de la vida','Romance','Samuráis','Seinen','Shoujo','Shoujo Ai','Shounen','Shounen Ai','Sobrenatural','Súper Poderes','Suspenso','Vampiros'];
const SLUG_KITSU = {'Acción':'action','Artes Marciales':'martial-arts','Aventura':'adventure','Ciencia Ficción':'sci-fi','Comedia':'comedy','Deportes':'sports','Detectives':'detective','Drama':'drama','Ecchi':'ecchi','Escolar':'school','Espacio':'space','Fantasía':'fantasy','Gore':'gore','Harem':'harem','Histórico':'historical','Horror':'horror','Isekai':'isekai','Josei':'josei','Juegos':'game','Mahou Shoujo':'magic','Mecha':'mecha','Militar':'military','Misterio':'mystery','Mitológico':'mythology','Música':'music','Parodia':'parody','Psicológico':'psychological','Recuentos de la vida':'slice-of-life','Romance':'romance','Samuráis':'samurai','Seinen':'seinen','Shoujo':'shoujo','Shoujo Ai':'shoujo-ai','Shounen':'shounen','Shounen Ai':'shounen-ai','Sobrenatural':'supernatural','Súper Poderes':'super-power','Suspenso':'thriller','Vampiros':'vampire'};
const ANIOS = Array.from({length: 37}, (_, i) => String(2026 - i));

const manifest = {
  id: 'community.anime.kitsu.es',
  version: '3.1.3',
  name: 'Anime Hub',
  description: 'Capítulos de estreno, en emisión, populares, géneros y más anime en español',
  resources: ['catalog', 'meta', 'stream'],
  types: ['series', 'movie'],
  idPrefixes: ['kitsu:', 'anilist:', 'animeep:'],
  behaviorHints: { configurable: false },
  catalogs: [
    { type: 'movie', id: 'anime-capitulos-estreno', name: 'Capítulos de estreno', extra: [{ name: 'skip' }] },
    { type: 'series', id: 'anime-emision', name: 'En emisión', extra: [{ name: 'search' }, { name: 'genre', options: GENEROS_ANILIST }, { name: 'skip' }] },
    { type: 'series', id: 'anime-nuevos-episodios', name: 'Episodios Recientes', extra: [{ name: 'skip' }] },
    { type: 'series', id: 'anime-recientes', name: 'Animes Recientes', extra: [{ name: 'skip' }] },
    { type: 'series', id: 'anime-estrenos', name: 'Próximos estrenos', extra: [{ name: 'skip' }] },
    { type: 'series', id: 'anime-populares', name: 'Populares', extra: [{ name: 'skip' }] },
    { type: 'series', id: 'anime-finalizados', name: 'Finalizados', extra: [{ name: 'skip' }] },
    { type: 'series', id: 'anime-peliculas', name: 'Películas', extra: [{ name: 'skip' }] },
    { type: 'series', id: 'anime-ovas', name: 'OVAs', extra: [{ name: 'skip' }] },
    { type: 'series', id: 'anime-anio', name: 'Por año', extra: [{ name: 'genre', options: ANIOS, isRequired: true }, { name: 'skip' }] },
    { type: 'series', id: 'anime-generos', name: 'Géneros', extra: [{ name: 'genre', options: GENEROS_ES, isRequired: true }, { name: 'skip' }] },
  ],
};

// ---------- utilidades ----------
const cache = new Map();
async function fetchJson(url, opts = {}, ttlMs = 10 * 60 * 1000) {
  const key = url + JSON.stringify(opts.body || '');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  let lastErr;
  for (let i = 0; i < 3; i++) {
    try {
      const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'AnimeHub/3.1', ...(opts.headers || {}) } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const v = await res.json();
      cache.set(key, { t: Date.now(), v });
      return v;
    } catch (e) {
      lastErr = e;
      if (i < 2) await new Promise(r => setTimeout(r, 800 * (i + 1)));
    }
  }
  // Si la fuente falla un momento, sirve la ultima respuesta buena
  // aunque este vencida, en vez de caer a datos de respaldo incorrectos.
  if (hit) return hit.v;
  throw lastErr;
}
async function anilist(query, variables) {
  const d = await fetchJson(ANILIST, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }) });
  return d.data;
}
const clean = s => (s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
// Todo en español: titulo original (romaji) antes que el titulo en ingles,
// generos traducidos y descripcion en español (AniList y Kitsu solo dan
// la sinopsis en ingles, asi que no se muestra esa).
const titulo = m => (m.title && (m.title.romaji || m.title.english)) || 'Sin título';
const GENERO_ES = { ...Object.fromEntries(Object.entries(GENEROS_ANILIST_ES).map(([es, en]) => [en, es])),
  'Suspense': 'Suspenso', 'Award Winning': 'Premiado', 'Gourmet': 'Gourmet' };
const generosEs = lista => (lista || []).map(g => GENERO_ES[g] || g);
function descripcionEs({ anio, generos, puntuacion, estado }) {
  const partes = [];
  if (estado) partes.push(estado + '.');
  if (anio) partes.push('Año: ' + anio + '.');
  if (generos && generos.length) partes.push('Géneros: ' + generos.join(', ') + '.');
  if (puntuacion) partes.push('Puntuación: ' + puntuacion + '/10.');
  return partes.length ? partes.join(' ') : 'Sinopsis no disponible en español.';
}

const duracion = min => !min ? undefined : (min >= 60 ? Math.floor(min / 60) + 'h ' + (min % 60 ? (min % 60) + 'm' : '') : min + 'm').trim();
const unicos = lista => [...new Set(lista.filter(Boolean))].slice(0, 3);
function personalAnilist(m, roles) {
  const edges = (m.staff && m.staff.edges) || [];
  return unicos(edges.filter(e => roles.includes(e.role)).map(e => e.node && e.node.name && e.node.name.full));
}
function metaAnilist(m) {
  const generos = generosEs(m.genres);
  const director = personalAnilist(m, ['Director', 'Chief Director']);
  const writer = personalAnilist(m, ['Script', 'Series Composition', 'Original Creator']);
  const estudios = unicos(((m.studios && m.studios.nodes) || []).map(n => n.name));
  return { id: 'anilist:' + m.id, type: 'series', name: titulo(m),
    poster: m.coverImage && (m.coverImage.extraLarge || m.coverImage.large),
    background: m.bannerImage || undefined,
    description: descripcionEs({ anio: m.seasonYear, generos, puntuacion: m.averageScore ? (m.averageScore / 10).toFixed(1) : null }),
    releaseInfo: m.seasonYear ? String(m.seasonYear) : undefined,
    runtime: duracion(m.duration),
    certification: m.isAdult ? '18+' : undefined,
    imdbRating: m.averageScore ? (m.averageScore / 10).toFixed(1) : undefined,
    genres: generos,
    ...(director.length ? { director } : {}),
    ...(writer.length ? { writer } : {}),
    ...(estudios.length ? { production_companies: estudios.map(name => ({ name })), studios: estudios } : {}) };
}
const ESTADO_ES = { current: 'En emisión', finished: 'Finalizado', upcoming: 'Próximamente', unreleased: 'Sin estrenar', tba: 'Fecha por anunciar' };
function metaKitsu(a) {
  const at = a.attributes || {};
  return { id: 'kitsu:' + a.id, type: 'series',
    name: (at.titles && (at.titles.es || at.titles.en_jp)) || at.canonicalTitle || (at.titles && at.titles.en) || 'Sin título',
    poster: at.posterImage && (at.posterImage.large || at.posterImage.original),
    background: at.coverImage && (at.coverImage.large || at.coverImage.original),
    description: descripcionEs({ anio: at.startDate ? at.startDate.slice(0, 4) : null, estado: ESTADO_ES[at.status], puntuacion: at.averageRating ? (at.averageRating / 10).toFixed(1) : null }),
    releaseInfo: at.startDate ? at.startDate.slice(0, 4) : undefined,
    runtime: duracion(at.subtype === 'movie' ? (at.totalLength || at.episodeLength) : at.episodeLength),
    certification: at.ageRating || undefined,
    imdbRating: at.averageRating ? (at.averageRating / 10).toFixed(1) : undefined };
}

// ---------- catalogos ----------
async function catalogoKitsu(params, skip) {
  const qs = new URLSearchParams({ 'page[limit]': '20', 'page[offset]': String(skip || 0), ...params });
  const d = await fetchJson(`${KITSU}/anime?${qs}`, { headers: { Accept: 'application/vnd.api+json' } });
  return (d.data || []).map(metaKitsu);
}
const KITSU_CATALOGOS = {
  'anime-recientes': () => ({ sort: '-startDate', 'filter[status]': 'current,finished' }),
  'anime-estrenos': () => ({ sort: 'startDate', 'filter[status]': 'upcoming' }),
  'anime-populares': () => ({ sort: '-userCount' }),
  'anime-finalizados': () => ({ sort: '-userCount', 'filter[status]': 'finished' }),
  'anime-peliculas': () => ({ sort: '-userCount', 'filter[subtype]': 'movie' }),
  'anime-ovas': () => ({ sort: '-userCount', 'filter[subtype]': 'OVA' }),
  'anime-anio': extra => ({ sort: '-userCount', 'filter[seasonYear]': extra.genre || '2026' }),
  'anime-generos': extra => ({ sort: '-userCount', 'filter[categories]': SLUG_KITSU[extra.genre] || 'action' }),
};


// Portadas de AniList en todos los catalogos (mejor calidad y fondo
// panoramico). Kitsu queda de respaldo si AniList no responde.
const TAG_ANILIST_ES = {'Artes Marciales':'Martial Arts','Detectives':'Detective','Escolar':'School','Espacio':'Space','Gore':'Gore','Harem':'Harem','Histórico':'Historical','Isekai':'Isekai','Josei':'Josei','Juegos':'Video Games','Militar':'Military','Mitológico':'Mythology','Parodia':'Parody','Samuráis':'Samurai','Seinen':'Seinen','Shoujo':'Shoujo','Shoujo Ai':'Shoujo Ai','Shounen':'Shounen','Shounen Ai':'Shounen Ai','Súper Poderes':'Super Power','Vampiros':'Vampire'};
async function catalogoAnilist(catalogId, extra) {
  const hoy = new Date();
  const hoyInt = hoy.getFullYear() * 10000 + (hoy.getMonth() + 1) * 100 + hoy.getDate();
  const variables = { page: Math.floor((extra.skip || 0) / 20) + 1, sort: ['POPULARITY_DESC'] };
  if (catalogId === 'anime-recientes') { variables.sort = ['START_DATE_DESC']; variables.statusIn = ['RELEASING', 'FINISHED']; variables.startLesser = hoyInt; }
  else if (catalogId === 'anime-estrenos') variables.status = 'NOT_YET_RELEASED';
  else if (catalogId === 'anime-finalizados') variables.status = 'FINISHED';
  else if (catalogId === 'anime-peliculas') variables.format = 'MOVIE';
  else if (catalogId === 'anime-ovas') variables.format = 'OVA';
  else if (catalogId === 'anime-anio') variables.seasonYear = Number(extra.genre) || hoy.getFullYear();
  else if (catalogId === 'anime-generos') {
    if (GENEROS_ANILIST_ES[extra.genre]) variables.genre = GENEROS_ANILIST_ES[extra.genre];
    else if (TAG_ANILIST_ES[extra.genre]) variables.tag = TAG_ANILIST_ES[extra.genre];
    else return [];
  }
  const query = `query($page:Int,$sort:[MediaSort],$status:MediaStatus,$statusIn:[MediaStatus],$format:MediaFormat,$genre:String,$tag:String,$seasonYear:Int,$startLesser:FuzzyDateInt){Page(page:$page,perPage:20){
    media(type:ANIME,isAdult:false,sort:$sort,status:$status,status_in:$statusIn,format:$format,genre:$genre,tag:$tag,seasonYear:$seasonYear,startDate_lesser:$startLesser){
      id title{romaji english} averageScore description genres seasonYear duration format isAdult bannerImage coverImage{large extraLarge}}}}`;
  const d = await anilist(query, variables);
  return (d.Page.media || []).map(metaAnilist);
}

async function catalogoEmision(extra) {
  try {
    const page = Math.floor((extra.skip || 0) / 20) + 1;
    const query = `query($page:Int,$search:String,$genre:String){Page(page:$page,perPage:20){
      media(type:ANIME,status:RELEASING,isAdult:false,sort:POPULARITY_DESC,search:$search,genre:$genre){
        id title{romaji english} averageScore description genres seasonYear duration format isAdult bannerImage coverImage{large extraLarge}}}}`;
    const d = await anilist(query, { page, search: extra.search || undefined, genre: GENEROS_ANILIST_ES[extra.genre] || extra.genre || undefined });
    return d.Page.media.map(metaAnilist);
  } catch (e) {
    // AniList bloquea algunas IP de servidor (403): respaldo con Kitsu
    console.error('AniList no disponible, usando Kitsu:', e.message);
    const params = { sort: '-userCount', 'filter[status]': 'current' };
    if (extra.search) params['filter[text]'] = extra.search;
    if (extra.genre) params['filter[categories]'] = SLUG_KITSU[extra.genre] || extra.genre.toLowerCase().replace(/ /g, '-');
    return catalogoKitsu(params, extra.skip);
  }
}

async function estrenosUltimos3Dias() {
  // Redondeado a la hora para que la cache si acierte entre peticiones
  // y pueda servir la ultima lista buena si AniList falla un momento.
  const hasta = Math.floor(Date.now() / 3600000) * 3600 + 3600;
  const desde = hasta - 3 * 24 * 3600;
  const query = `query($desde:Int,$hasta:Int){Page(page:1,perPage:50){
    airingSchedules(airingAt_greater:$desde,airingAt_lesser:$hasta,sort:TIME_DESC){
      episode airingAt media{id title{romaji english} averageScore description genres seasonYear duration format bannerImage isAdult coverImage{large extraLarge}}}}}`;
  const d = await anilist(query, { desde, hasta });
  return d.Page.airingSchedules.filter(s => s.media && !s.media.isAdult);
}
async function catalogoCapitulosEstreno(extra) {
  let lista;
  try { lista = await estrenosUltimos3Dias(); } catch (e) {
    // Respaldo si AniList bloquea la IP: en emision de Kitsu, capitulo mas reciente
    console.error('AniList no disponible, usando Kitsu:', e.message);
    const qs = new URLSearchParams({ 'page[limit]': '20', 'page[offset]': String(extra.skip || 0), sort: '-userCount', 'filter[status]': 'current' });
    const d = await fetchJson(`${KITSU}/anime?${qs}`, { headers: { Accept: 'application/vnd.api+json' } });
    // Sin episodeCount no se inventa "Cap. 1": esos se omiten.
    return (d.data || [])
      .filter(a => a.attributes && a.attributes.episodeCount)
      .map(a => {
        const ep = a.attributes.episodeCount;
        const m = metaKitsu(a);
        return { ...m, type: 'movie', id: `kitsu:${a.id}:${ep}`, name: `${m.name} - Cap. ${ep}`, defaultVideoId: `kitsu:${a.id}:${ep}` };
      });
  }
  return lista.slice(extra.skip || 0, (extra.skip || 0) + 20).map(s => ({
    ...metaAnilist(s.media), type: 'movie',
    id: `animeep:${s.media.id}:${s.episode}`,
    name: `${titulo(s.media)} - Cap. ${s.episode}`,
    defaultVideoId: `animeep:${s.media.id}:${s.episode}`,
    description: `Capítulo ${s.episode} estrenado el ${new Date(s.airingAt * 1000).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })}. ${metaAnilist(s.media).description}`,
  }));
}
async function catalogoEpisodiosRecientes(extra) {
  let lista;
  try { lista = await estrenosUltimos3Dias(); } catch (e) {
    return catalogoKitsu({ sort: '-userCount', 'filter[status]': 'current' }, extra.skip);
  }
  const vistos = new Set(), salida = [];
  for (const s of lista) {
    if (vistos.has(s.media.id)) continue;
    vistos.add(s.media.id);
    salida.push({ ...metaAnilist(s.media), description: `Último capítulo: ${s.episode}. ${metaAnilist(s.media).description}` });
  }
  return salida.slice(extra.skip || 0, (extra.skip || 0) + 20);
}

// ---------- meta ----------
async function mediaAnilist(id) {
  const query = `query($id:Int){Media(id:$id,type:ANIME){id title{romaji english} averageScore description genres seasonYear episodes duration format isAdult bannerImage coverImage{large extraLarge} nextAiringEpisode{episode} studios(isMain:true){nodes{name}} staff(perPage:25,sort:RELEVANCE){edges{role node{name{full}}}}}}`;
  try {
    const d = await anilist(query, { id: Number(id) });
    return d.Media;
  } catch (e) {
    const basica = `query($id:Int){Media(id:$id,type:ANIME){id title{romaji english} averageScore description genres seasonYear episodes duration format isAdult bannerImage coverImage{large extraLarge} nextAiringEpisode{episode}}}`;
    const d = await anilist(basica, { id: Number(id) });
    return d.Media;
  }
}
// Sinopsis en español desde AnimES (AniList solo la da en ingles).
// Si no responde, se queda la descripcion en español de metaAnilist.
async function sinopsisEs(anilistId) {
  try {
    const d = await fetchJson(`${ANIMES}/meta/series/${encodeURIComponent('anilist:' + anilistId)}.json`, {}, 24 * 60 * 60 * 1000);
    const texto = clean(d.meta && d.meta.description);
    return texto.length > 20 ? texto : null;
  } catch (e) { return null; }
}
// Director, guionista y generos en español para la ficha de Kitsu.
async function extraKitsu(kitsuId) {
  const extra = {};
  try {
    const [staff, cats] = await Promise.all([
      fetchJson(`${KITSU}/anime/${kitsuId}/staff?include=person&page%5Blimit%5D=20`, { headers: { Accept: 'application/vnd.api+json' } }, 24 * 60 * 60 * 1000).catch(() => null),
      fetchJson(`${KITSU}/anime/${kitsuId}/categories`, { headers: { Accept: 'application/vnd.api+json' } }, 24 * 60 * 60 * 1000).catch(() => null),
    ]);
    if (staff) {
      const personas = new Map((staff.included || []).map(p => [p.id, p.attributes && p.attributes.name]));
      const porRol = roles => unicos((staff.data || [])
        .filter(s => ((s.attributes && s.attributes.role) || '').split(', ').some(r => roles.includes(r)))
        .map(s => personas.get(s.relationships && s.relationships.person && s.relationships.person.data && s.relationships.person.data.id)));
      const director = porRol(['Director', 'Chief Director', 'Series Director']);
      const writer = porRol(['Script', 'Series Composition', 'Original Creator', 'Screenplay']);
      if (director.length) extra.director = director;
      if (writer.length) extra.writer = writer;
    }
    if (cats) {
      const slugEs = Object.fromEntries(Object.entries(SLUG_KITSU).map(([es, slug]) => [slug, es]));
      const generos = unicos((cats.data || []).map(c => slugEs[c.attributes && c.attributes.slug]).filter(Boolean));
      if (generos.length) extra.genres = generos;
    }
  } catch (e) { /* la ficha sale sin estos datos */ }
  return extra;
}
async function metaHandler(type, id) {
  if (id.startsWith('animeep:')) {
    const [, anilistId, ep] = id.split(':');
    const m = await mediaAnilist(anilistId);
    const sinopsis = await sinopsisEs(anilistId);
    return { ...metaAnilist(m), type: 'movie', id, name: `${titulo(m)} - Cap. ${ep}`,
      ...(sinopsis ? { description: sinopsis } : {}),
      defaultVideoId: id, videos: [{ id, title: `Capítulo ${ep}` }] };
  }
  if (id.startsWith('anilist:')) {
    const m = await mediaAnilist(id.split(':')[1]);
    const sinopsis = await sinopsisEs(m.id);
    const emitidos = m.nextAiringEpisode ? m.nextAiringEpisode.episode - 1 : (m.episodes || 0);
    const videos = Array.from({ length: Math.min(emitidos, 1000) }, (_, i) => ({
      id: `anilist:${m.id}:1:${i + 1}`, title: `Capítulo ${i + 1}`, season: 1, episode: i + 1 }));
    return { ...metaAnilist(m), ...(sinopsis ? { description: sinopsis } : {}), videos };
  }
  if (id.startsWith('kitsu:')) {
    const kitsuId = id.split(':')[1];
    const d = await fetchJson(`${KITSU}/anime/${kitsuId}`, { headers: { Accept: 'application/vnd.api+json' } });
    if (id.split(':').length === 3) { // capitulo de estreno (respaldo Kitsu): un solo Play
      const ep = id.split(':')[2];
      return { ...metaKitsu(d.data), type: 'movie', id, name: `${metaKitsu(d.data).name} - Cap. ${ep}`,
        defaultVideoId: id, videos: [{ id, title: `Capítulo ${ep}` }] };
    }
    const total = (d.data.attributes && d.data.attributes.episodeCount) || 0;
    const videos = Array.from({ length: Math.min(total, 1000) }, (_, i) => ({
      id: `kitsu:${kitsuId}:${i + 1}`, title: `Capítulo ${i + 1}`, season: 1, episode: i + 1,
      ...(d.data.attributes.startDate ? { released: new Date(d.data.attributes.startDate).toISOString() } : {}) }));
    return { ...metaKitsu(d.data), ...(await extraKitsu(kitsuId)), videos };
  }
  return null;
}

// ---------- streams ----------
// Reproductor: delega en AnimES (tu addon), que ya resuelve los enlaces
// con su Referer. Para conectar otra fuente, cambia solo esta funcion:
// debe devolver [{ name, title, url, behaviorHints }].
async function obtenerStreams(anilistId, episodio) {
  const d = await fetchJson(`${ANIMES}/stream/series/${encodeURIComponent(`anilist:${anilistId}:${episodio}`)}.json`, {}, 5 * 60 * 1000);
  return (d.streams || []).map(s => ({ name: s.name || 'AnimES', title: s.title || s.description || '', url: s.url, behaviorHints: s.behaviorHints }));
}
async function streamHandler(type, id) {
  const p = id.split(':');
  if (p[0] === 'animeep') return obtenerStreams(p[1], p[2]);
  if (p[0] === 'anilist') return obtenerStreams(p[1], p[p.length - 1]);
  if (p[0] === 'kitsu') {
    const d = await fetchJson(`${ANIMES}/stream/series/${encodeURIComponent(id)}.json`, {}, 5 * 60 * 1000);
    return (d.streams || []).map(s => ({ name: s.name || 'AnimES', title: s.title || s.description || '', url: s.url, behaviorHints: s.behaviorHints }));
  }
  return [];
}

// ---------- servidor ----------
function enviar(res, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Cache-Control': 'max-age=300' });
  res.end(body);
}
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const partes = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    if (partes.length === 0) return enviar(res, { name: 'Anime Hub', manifest: '/manifest.json' });
    if (partes[0] === 'manifest.json') return enviar(res, manifest);
    if (partes[0] === 'catalog') {
      const catalogId = partes[2].replace(/\.json$/, '');
      const extra = {};
      if (partes[3]) for (const par of partes[3].replace(/\.json$/, '').split('&')) {
        const [k, v] = par.split('='); extra[k] = decodeURIComponent(v || '');
      }
      extra.skip = Number(extra.skip || 0);
      let metas = [];
      if (catalogId === 'anime-emision') metas = await catalogoEmision(extra);
      else if (catalogId === 'anime-capitulos-estreno') metas = await catalogoCapitulosEstreno(extra);
      else if (catalogId === 'anime-nuevos-episodios') metas = await catalogoEpisodiosRecientes(extra);
      else if (KITSU_CATALOGOS[catalogId]) {
        try { metas = await catalogoAnilist(catalogId, extra); } catch (e) { console.error('AniList no disponible, usando Kitsu:', e.message); }
        if (!metas.length) metas = await catalogoKitsu(KITSU_CATALOGOS[catalogId](extra), extra.skip);
      }
      return enviar(res, { metas });
    }
    if (partes[0] === 'meta') {
      const meta = await metaHandler(partes[1], partes[2].replace(/\.json$/, ''));
      return enviar(res, meta ? { meta } : { meta: null });
    }
    if (partes[0] === 'stream') {
      const streams = await streamHandler(partes[1], partes[2].replace(/\.json$/, ''));
      return enviar(res, { streams });
    }
    res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }); res.end('{}');
  } catch (e) {
    console.error(e);
    // Nuvio/Stremio prefieren listas vacias a un error 500
    const ruta = req.url || '';
    enviar(res, ruta.startsWith('/catalog') ? { metas: [] } : ruta.startsWith('/stream') ? { streams: [] } : { meta: null });
  }
});
server.listen(PORT, () => console.log('Anime Hub escuchando en el puerto ' + PORT));
