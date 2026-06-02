/* ─────────────────────────────────────────
   StreamVault – app.js
   Lightweight vanilla JS. No framework.
   APIs: VidSrc embed + TMDB (key in localStorage)
───────────────────────────────────────── */

const VIDSRC    = 'https://vidsrc-embed.ru';
const TMDB      = 'https://api.themoviedb.org/3';
const IMG_BASE  = 'https://image.tmdb.org/t/p/w342';
const POSTER_PH = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="342" height="513" viewBox="0 0 342 513"%3E%3Crect width="342" height="513" fill="%2318181f"/%3E%3Ctext x="171" y="256" font-family="sans-serif" font-size="14" fill="%23888899" text-anchor="middle"%3ENo Poster%3C/text%3E%3C/svg%3E';
const LS_KEY    = 'sv_tmdb_key';

let TMDB_KEY    = localStorage.getItem(LS_KEY) || '';
let currentTab  = 'movies';
let currentPage = 1;
let currentItem = null;
let isSearchMode= false;

/* ══════════════════════════════════════════
   HELPERS
══════════════════════════════════════════ */
const $  = id  => document.getElementById(id);
const el = tag => document.createElement(tag);

function showToast(msg, ms = 2800) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  t.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => t.classList.remove('show'), ms);
}

function setHidden(id, hide) {
  $(id).classList.toggle('hidden', hide);
}

async function fetchJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

function posterUrl(path) {
  return path ? IMG_BASE + path : POSTER_PH;
}

/* ══════════════════════════════════════════
   API KEY MODAL
══════════════════════════════════════════ */
function openSettings() {
  $('key-input').value  = TMDB_KEY;
  $('key-status').textContent = '';
  $('key-status').className = 'key-status';
  setHidden('modal-overlay', false);
  setTimeout(() => $('key-input').focus(), 120);
}

function closeSettings() {
  setHidden('modal-overlay', true);
}

function overlayClose(e) {
  if (e.target === $('modal-overlay')) closeSettings();
}

async function saveKey() {
  const raw = $('key-input').value.trim();
  if (!raw) {
    setStatus('Please paste your TMDB API key.', 'err');
    return;
  }

  const btn = $('modal-save-btn');
  btn.textContent = 'Verifying…';
  btn.disabled    = true;
  setStatus('', '');

  try {
    // Quick validation: hit a lightweight TMDB endpoint
    const test = await fetchJSON(`${TMDB}/configuration?api_key=${raw}`);
    if (!test.images) throw new Error('Unexpected response');

    TMDB_KEY = raw;
    localStorage.setItem(LS_KEY, raw);
    setStatus('✓ Key saved! Search is now enabled.', 'ok');
    setTimeout(closeSettings, 1200);
    // Reload grid with enriched posters now that key works
    loadGrid();
  } catch(e) {
    setStatus('✗ Invalid key. Double-check and try again.', 'err');
  } finally {
    btn.textContent = 'Save & Continue';
    btn.disabled    = false;
  }
}

function setStatus(msg, cls) {
  const s = $('key-status');
  s.textContent = msg;
  s.className   = `key-status${cls ? ' '+cls : ''}`;
}

/* ══════════════════════════════════════════
   PAGE VISIBILITY
══════════════════════════════════════════ */
function showBrowse() {
  setHidden('page-browse',  false);
  setHidden('page-search',  true);
  setHidden('page-player',  true);
  setHidden('hero',         false);
}

function showHome() {
  isSearchMode = false;
  showBrowse();
}

function showSearchPage() {
  setHidden('page-browse',  true);
  setHidden('page-search',  false);
  setHidden('page-player',  true);
  setHidden('hero',         true);
}

function showPlayerPage() {
  setHidden('page-browse',  true);
  setHidden('page-search',  true);
  setHidden('page-player',  false);
  setHidden('hero',         true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ══════════════════════════════════════════
   TAB SWITCHING
══════════════════════════════════════════ */
function switchTab(tab) {
  currentTab  = tab;
  currentPage = 1;
  $('tab-movies').classList.toggle('active', tab === 'movies');
  $('tab-tv').classList.toggle('active',     tab === 'tv');
  $('section-title').textContent = tab === 'movies' ? 'Latest Movies' : 'Latest TV Shows';
  showBrowse();
  loadGrid();
}

/* ══════════════════════════════════════════
   PAGINATION
══════════════════════════════════════════ */
function changePage(dir) {
  currentPage = Math.max(1, currentPage + dir);
  $('page-indicator').textContent = `Page ${currentPage}`;
  $('prev-btn').disabled = currentPage === 1;
  window.scrollTo({ top: 0, behavior: 'smooth' });
  loadGrid();
}

/* ══════════════════════════════════════════
   GRID LOADER
══════════════════════════════════════════ */
async function loadGrid() {
  const grid = $('grid');
  grid.innerHTML = '';
  setHidden('loader', false);

  try {
    const endpoint = currentTab === 'movies'
      ? `${VIDSRC}/movies/latest/page-${currentPage}.json`
      : `${VIDSRC}/tvshows/latest/page-${currentPage}.json`;

    const data  = await fetchJSON(endpoint);
    const items = Array.isArray(data) ? data : (data.result || []);
    if (!items.length) { grid.innerHTML = '<p style="color:var(--muted)">No results.</p>'; return; }

    const cards = await Promise.allSettled(items.map(item => enrichCard(item)));
    cards.forEach(p => { if (p.status === 'fulfilled' && p.value) grid.appendChild(p.value); });
  } catch(e) {
    grid.innerHTML = `<p style="color:var(--muted)">Failed to load content. Check your connection.</p>`;
    console.error(e);
  } finally {
    setHidden('loader', true);
  }
}

/* ══════════════════════════════════════════
   CARD BUILDER
══════════════════════════════════════════ */
async function enrichCard(item) {
  let tmdb = null;
  const isMovie = currentTab === 'movies';

  if (TMDB_KEY) {
    try {
      const tid  = item.tmdb_id || item.tmdb;
      const iid  = item.imdb_id || item.imdb;
      const type = isMovie ? 'movie' : 'tv';

      if (tid) {
        tmdb = await fetchJSON(`${TMDB}/${type}/${tid}?api_key=${TMDB_KEY}`);
      } else if (iid) {
        const find = await fetchJSON(`${TMDB}/find/${iid}?api_key=${TMDB_KEY}&external_source=imdb_id`);
        tmdb = isMovie ? (find.movie_results||[])[0] : (find.tv_results||[])[0];
      }
    } catch(_) { /* fall through to raw item */ }
  }

  const title   = tmdb?.title || tmdb?.name || item.title || 'Unknown Title';
  const poster  = posterUrl(tmdb?.poster_path || null);
  const year    = (tmdb?.release_date || tmdb?.first_air_date || '').slice(0,4);
  const rating  = tmdb?.vote_average ? tmdb.vote_average.toFixed(1) : null;
  const overview= tmdb?.overview || '';
  const tmdb_id = tmdb?.id   || item.tmdb_id || item.tmdb;
  const imdb_id = tmdb?.imdb_id || item.imdb_id || item.imdb;

  const card = el('div');
  card.className = 'card';
  card.innerHTML = `
    <div class="card-overlay">
      <div class="play-icon">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff"><polygon points="5 3 19 12 5 21 5 3"/></svg>
      </div>
    </div>
    <img src="${poster}" alt="${title}" loading="lazy" />
    <div class="card-info">
      <div class="card-title">${title}</div>
      <div class="card-meta">
        ${year   ? `<span>${year}</span>` : ''}
        ${rating ? `<span class="card-rating">★ ${rating}</span>` : ''}
      </div>
    </div>`;

  card.addEventListener('click', () => openDetail({
    title, poster, year, rating, overview, tmdb_id, imdb_id,
    type: isMovie ? 'movie' : 'tv',
    tmdbFull: tmdb
  }));

  return card;
}

/* ══════════════════════════════════════════
   SEARCH
══════════════════════════════════════════ */
function heroSearch() {
  const q = $('hero-input').value.trim();
  if (!q) return;
  $('search-input').value = q;
  runSearch(q);
}

function handleSearch() {
  const q = $('search-input').value.trim();
  if (!q) return;
  $('hero-input').value = q;
  runSearch(q);
}

async function runSearch(query) {
  // Guard: need key for search
  if (!TMDB_KEY) {
    openSettings();
    showToast('Add your free TMDB API key to enable search ⚙️', 4000);
    return;
  }

  isSearchMode = true;
  showSearchPage();
  $('search-title').textContent = `Results for "${query}"`;
  const grid = $('search-grid');
  grid.innerHTML = '';
  setHidden('search-loader', false);

  try {
    const [movies, tvs] = await Promise.all([
      fetchJSON(`${TMDB}/search/movie?api_key=${TMDB_KEY}&query=${encodeURIComponent(query)}&page=1`),
      fetchJSON(`${TMDB}/search/tv?api_key=${TMDB_KEY}&query=${encodeURIComponent(query)}&page=1`)
    ]);

    const combined = [
      ...(movies.results || []).map(m => ({...m, _type:'movie'})),
      ...(tvs.results    || []).map(t => ({...t, _type:'tv'}))
    ].sort((a,b) => b.popularity - a.popularity).slice(0,30);

    if (!combined.length) {
      grid.innerHTML = '<p style="color:var(--muted)">No results found.</p>';
      return;
    }

    combined.forEach(item => {
      const title   = item.title || item.name;
      const poster  = posterUrl(item.poster_path);
      const year    = (item.release_date || item.first_air_date || '').slice(0,4);
      const rating  = item.vote_average ? item.vote_average.toFixed(1) : null;

      const card = el('div');
      card.className = 'card';
      card.innerHTML = `
        <div class="card-overlay">
          <div class="play-icon">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff"><polygon points="5 3 19 12 5 21 5 3"/></svg>
          </div>
        </div>
        <img src="${poster}" alt="${title}" loading="lazy" />
        <div class="card-info">
          <div class="card-title">${title}</div>
          <div class="card-meta">
            ${year   ? `<span>${year}</span>` : ''}
            ${rating ? `<span class="card-rating">★ ${rating}</span>` : ''}
          </div>
        </div>`;

      card.addEventListener('click', () => openDetail({
        title, poster, year, rating,
        overview: item.overview || '',
        tmdb_id : item.id,
        imdb_id : null,
        type    : item._type,
        tmdbFull: item
      }));

      grid.appendChild(card);
    });
  } catch(e) {
    grid.innerHTML = '<p style="color:var(--muted)">Search failed. Check your API key in settings ⚙️</p>';
    console.error(e);
  } finally {
    setHidden('search-loader', true);
  }
}

/* ══════════════════════════════════════════
   KEYBOARD SUPPORT
══════════════════════════════════════════ */
document.addEventListener('DOMContentLoaded', () => {
  $('search-input').addEventListener('keydown', e => { if (e.key === 'Enter') handleSearch(); });
  $('hero-input').addEventListener('keydown',   e => { if (e.key === 'Enter') heroSearch(); });
  $('key-input').addEventListener('keydown',    e => { if (e.key === 'Enter') saveKey(); });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSettings();
  });

  // Prompt for key on first visit
  if (!TMDB_KEY) {
    setTimeout(openSettings, 800);
  }

  loadGrid();
});

/* ══════════════════════════════════════════
   DETAIL / PLAYER
══════════════════════════════════════════ */
async function openDetail(data) {
  currentItem = data;
  showPlayerPage();

  setHidden('embed-wrap', true);
  $('embed-frame').src = '';

  $('player-title').textContent   = data.title;
  $('player-poster').src          = data.poster;
  $('player-poster').alt          = data.title;
  $('player-year').textContent    = data.year || '—';
  $('player-type').textContent    = data.type === 'movie' ? '🎬 Movie' : '📺 TV Show';
  $('player-rating').textContent  = data.rating ? `★ ${data.rating}` : '';
  $('player-overview').textContent= data.overview || 'No description available.';

  if (data.type === 'tv') {
    setHidden('tv-picker', false);
    await loadSeasons(data.tmdb_id);
  } else {
    setHidden('tv-picker', true);
  }
}

/* ══════════════════════════════════════════
   TV SEASON / EPISODE PICKERS
══════════════════════════════════════════ */
async function loadSeasons(tmdb_id) {
  const sel = $('season-select');
  sel.innerHTML = '<option>Loading…</option>';
  $('episode-select').innerHTML = '';

  if (!TMDB_KEY) {
    sel.innerHTML = '<option value="1">Season 1</option>';
    buildEpisodeOptions(12);
    return;
  }

  try {
    const detail = await fetchJSON(`${TMDB}/tv/${tmdb_id}?api_key=${TMDB_KEY}`);
    sel.innerHTML = '';
    (detail.seasons || []).forEach(s => {
      if (s.episode_count === 0) return;
      const opt = el('option');
      opt.value       = s.season_number;
      opt.textContent = `Season ${s.season_number} (${s.episode_count} eps)`;
      sel.appendChild(opt);
    });
    currentItem._seasons = detail.seasons;
    await loadEpisodes(tmdb_id, sel.value);
  } catch(_) {
    sel.innerHTML = '<option value="1">Season 1</option>';
    buildEpisodeOptions(12);
  }
}

async function loadEpisodes(tmdb_id, season) {
  const sel = $('episode-select');
  sel.innerHTML = '<option>Loading…</option>';

  if (!TMDB_KEY) { buildEpisodeOptions(12); return; }

  try {
    const data = await fetchJSON(`${TMDB}/tv/${tmdb_id}/season/${season}?api_key=${TMDB_KEY}`);
    sel.innerHTML = '';
    (data.episodes || []).forEach(ep => {
      const opt = el('option');
      opt.value       = ep.episode_number;
      opt.textContent = `Ep ${ep.episode_number}: ${ep.name}`;
      sel.appendChild(opt);
    });
  } catch(_) {
    buildEpisodeOptions(12);
  }
}

function buildEpisodeOptions(count) {
  const sel = $('episode-select');
  sel.innerHTML = '';
  for (let i = 1; i <= count; i++) {
    const opt = el('option');
    opt.value       = i;
    opt.textContent = `Episode ${i}`;
    sel.appendChild(opt);
  }
}

async function onSeasonChange() {
  if (!currentItem) return;
  const season = $('season-select').value;
  await loadEpisodes(currentItem.tmdb_id, season);
  if (!$('embed-wrap').classList.contains('hidden')) loadEmbed();
}

function onEpisodeChange() {
  if (!$('embed-wrap').classList.contains('hidden')) loadEmbed();
}

/* ══════════════════════════════════════════
   EMBED LOADER
══════════════════════════════════════════ */
function buildEmbedUrl() {
  if (!currentItem) return '';
  const id   = currentItem.tmdb_id;
  const lang = $('lang-select') ? $('lang-select').value : 'en';
  const langParam = lang ? `&ds_lang=${lang}` : '';

  if (currentItem.type === 'movie') {
    return `${VIDSRC}/embed/movie?tmdb=${id}&autoplay=1${langParam}`;
  } else {
    const season  = $('season-select').value  || 1;
    const episode = $('episode-select').value || 1;
    return `${VIDSRC}/embed/tv?tmdb=${id}&season=${season}&episode=${episode}&autoplay=1&autonext=1${langParam}`;
  }
}

function loadEmbed() {
  if (!currentItem) return;
  const url = buildEmbedUrl();
  $('embed-frame').src    = url;
  $('embed-title-bar').textContent = currentItem.title || '';
  setHidden('embed-wrap', false);
  $('embed-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
  showToast('Loading stream… please wait a moment.');
}

function reloadEmbed() {
  // Only reload if player is already visible
  if (!$('embed-wrap').classList.contains('hidden')) loadEmbed();
}

function goFullscreen() {
  const frame = $('embed-frame');
  const req   = frame.requestFullscreen
             || frame.webkitRequestFullscreen
             || frame.mozRequestFullScreen
             || frame.msRequestFullscreen;
  if (req) req.call(frame);
}

function closePlayer() {
  $('embed-frame').src = '';
  setHidden('embed-wrap', true);
  if (isSearchMode) showSearchPage();
  else showBrowse();
}
