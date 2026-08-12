// DoRaiDee Film - script.js
// TMDB configuration
const TMDB_KEY = '662104ca774d748fe91e4582ddc76d37';
const TMDB_BASE = 'https://api.themoviedb.org/3';
const IMG_BASE = 'https://image.tmdb.org/t/p/w500';

// DOM elements
const genreSelect = document.getElementById('genre-select');
const similarInput = document.getElementById('similar-to');
const yearFrom = document.getElementById('year-from');
const yearTo = document.getElementById('year-to');
const searchBtn = document.getElementById('search-btn');
const resultsDiv = document.getElementById('results');
const pagination = document.getElementById('pagination');
const prevBtn = document.createElement('button');
const nextBtn = document.createElement('button');
const pageInfo = document.createElement('span');

prevBtn.textContent = '← ก่อนหน้า';
nextBtn.textContent = 'ถัดไป →';
prevBtn.className = 'page-btn';
nextBtn.className = 'page-btn';
pageInfo.id = 'page-info';
pagination.appendChild(prevBtn);
pagination.appendChild(pageInfo);
pagination.appendChild(nextBtn);

let currentPage = 1;
let totalPages = 1;



async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Network error');
  return await res.json();
}

async function loadGenres() {
  try {
    const data = await fetchJSON(`${TMDB_BASE}/genre/movie/list?api_key=${TMDB_KEY}&language=th`);
    data.genres.forEach(g => {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.name;
      genreSelect.appendChild(opt);
    });
  } catch (e) {
    console.error('Failed to load genres', e);
  }
}

function buildEndpoint(page = 1) {
  const genre = genreSelect.value;
  const type = 'movie';
  const similar = similarInput.value.trim();
  const fromYear = yearFrom.value.trim();
  const toYear = yearTo.value.trim();

  let params = `api_key=${TMDB_KEY}&language=th&page=${page}`;
  if (similar) {
    // Search for the reference title first
    return (async () => {
      const search = await fetchJSON(`${TMDB_BASE}/search/${type}?${params}&query=${encodeURIComponent(similar)}`);
      if (!search.results.length) return null;
      const id = search.results[0].id;
      return `${TMDB_BASE}/${type}/${id}/similar?${params}`;
    })();
  }
  let endpoint = `${TMDB_BASE}/discover/${type}?${params}`;
  if (genre) endpoint += `&with_genres=${genre}`;
  if (fromYear) endpoint += `&primary_release_date.gte=${fromYear}-01-01`;
  if (toYear) endpoint += `&primary_release_date.lte=${toYear}-12-31`;
  endpoint += '&sort_by=popularity.desc';
  return endpoint;
}

async function search(page = 1) {
  const similar = similarInput.value.trim();
  const mediaType = 'movie';
  const baseParams = `api_key=${TMDB_KEY}&language=th&page=${page}`;

  if (similar) {
    // ── 1. Find reference movie ──────────────────────────────────────────
    const searchRes = await fetchJSON(`${TMDB_BASE}/search/${mediaType}?${baseParams}&query=${encodeURIComponent(similar)}`);
    if (!searchRes.results.length) {
      resultsDiv.innerHTML = '<p class="no-results">ไม่มีหนังที่ตรงกับเกณฑ์</p>';
      pagination.classList.add('hidden');
      return;
    }
    const ref = searchRes.results[0];

    // Fetch detail + keywords in parallel
    const [detail, keywordsData] = await Promise.all([
      fetchJSON(`${TMDB_BASE}/${mediaType}/${ref.id}?api_key=${TMDB_KEY}&language=th`),
      fetchJSON(`${TMDB_BASE}/${mediaType}/${ref.id}/keywords?api_key=${TMDB_KEY}`)
    ]);

    // ── 2. Collection / sequels ─────────────────────────────────────────
    let collectionMovies = [];
    if (detail.belongs_to_collection?.id) {
      const coll = await fetchJSON(`${TMDB_BASE}/collection/${detail.belongs_to_collection.id}?api_key=${TMDB_KEY}&language=th`);
      collectionMovies = coll.parts || [];
      collectionMovies.sort((a, b) => (a.release_date || '') > (b.release_date || '') ? 1 : -1);
    } else {
      collectionMovies = [ref];
    }

    // ── 3. Same studio / universe (keywords + production companies) ──────
    const usedIds = new Set(collectionMovies.map(m => m.id));
    let universeMovies = [];

    // Keywords that hint at a shared universe (e.g. "marvel cinematic universe")
    const keywords = (keywordsData.keywords || keywordsData.results || []);
    const universeKeyword = keywords.find(k =>
      /universe|shared|world|franchise|cinematic/i.test(k.name)
    ) || keywords[0]; // fallback: first keyword

    // Production companies from detail
    const companies = (detail.production_companies || []).slice(0, 2).map(c => c.id);

    // Fetch by keyword and by company simultaneously
    const discovers = await Promise.all([
      universeKeyword
        ? fetchJSON(`${TMDB_BASE}/discover/${mediaType}?api_key=${TMDB_KEY}&language=th&sort_by=release_date.desc&with_keywords=${universeKeyword.id}`)
        : Promise.resolve({ results: [] }),
      companies.length
        ? fetchJSON(`${TMDB_BASE}/discover/${mediaType}?api_key=${TMDB_KEY}&language=th&sort_by=release_date.desc&with_companies=${companies.join('|')}`)
        : Promise.resolve({ results: [] })
    ]);

    for (const d of discovers) {
      for (const m of (d.results || [])) {
        if (!usedIds.has(m.id)) {
          universeMovies.push(m);
          usedIds.add(m.id);
        }
      }
    }
    // Sort universe movies by release date ascending
    universeMovies.sort((a, b) => (a.release_date || '') > (b.release_date || '') ? 1 : -1);

    // ── 4. Similar movies ───────────────────────────────────────────────
    const similarData = await fetchJSON(`${TMDB_BASE}/${mediaType}/${ref.id}/similar?${baseParams}`);
    const similarMovies = (similarData.results || []).filter(m => !usedIds.has(m.id));

    // ── 5. Combine: collection → universe → similar ─────────────────────
    const combined = [...collectionMovies, ...universeMovies, ...similarMovies];

    totalPages = 1;
    currentPage = page;
    renderResults(combined);
    updatePagination();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }

  // Regular discovery / filter flow
  const endpoint = await buildEndpoint(page);
  if (!endpoint) {
    resultsDiv.innerHTML = '<p class="no-results">ไม่มีหนังที่ตรงกับเกณฑ์</p>';
    pagination.classList.add('hidden');
    return;
  }
  const data = await fetchJSON(endpoint);
  totalPages = data.total_pages;
  currentPage = page;
  renderResults(data.results);
  updatePagination();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderResults(movies) {
  resultsDiv.innerHTML = '';
  if (!movies.length) {
    resultsDiv.innerHTML = '<p class="no-results">ไม่มีหนังที่ตรงกับเกณฑ์</p>';
    pagination.classList.add('hidden');
    return;
  }
  // Updated renderResults to include data attributes and click handler
movies.forEach(m => {
  const card = document.createElement('div');
  card.className = 'card';
  // Store movie ID and type for later use
  card.dataset.id = m.id;
  card.dataset.type = 'movie';
  const img = m.poster_path ? `${IMG_BASE}${m.poster_path}` : 'https://via.placeholder.com/500x750?text=No+Image';
  card.innerHTML = `
    <img src="${img}" alt="${m.title}" />
    <div class="info">
      <h3>${m.title}</h3>
      <p>${m.release_date ? m.release_date.split('-')[0] : ''}</p>
      <p>${m.overview?.substring(0, 100) || ''}…</p>
    </div>`;
  // Click opens modal with detailed info
  card.addEventListener('click', () => openModal(m.id, 'movie'));
  resultsDiv.appendChild(card);
});

// Modal handling
const modal = document.getElementById('movie-modal');
const modalBody = document.getElementById('modal-body');
const modalClose = document.querySelector('.modal-close');
modalClose.addEventListener('click', () => modal.classList.add('hidden'));
modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });

async function openModal(id, mediaType) {
  try {
    const detail = await fetchJSON(`${TMDB_BASE}/${mediaType}/${id}?api_key=${TMDB_KEY}&language=th`);
    const img = detail.poster_path ? `${IMG_BASE}${detail.poster_path}` : 'https://via.placeholder.com/500x750?text=No+Image';
    const genres = detail.genres?.map(g => g.name).join(', ') || '';
    const runtime = detail.runtime ? `${detail.runtime} นาที` : (detail.episode_run_time ? `${detail.episode_run_time[0]} นาที` : '');
    modalBody.innerHTML = `
      <div class="modal-layout">
        <div class="modal-poster">
          <img src="${img}" alt="${detail.title || detail.name}" />
        </div>
        <div class="modal-info">
          <h2>${detail.title || detail.name}</h2>
          <div class="modal-meta">
            <span class="meta-badge">📅 ${detail.release_date || detail.first_air_date || 'ไม่ระบุ'}</span>
            <span class="meta-badge">⏱ ${runtime || 'ไม่ระบุ'}</span>
            <span class="meta-badge rating">⭐ ${detail.vote_average ? detail.vote_average.toFixed(1) : 'N/A'} / 10</span>
          </div>
          <p class="modal-genre"><strong>ประเภท:</strong> ${genres || 'ไม่ระบุ'}</p>
          <p class="modal-overview">${detail.overview || 'ไม่มีรายละเอียด'}</p>
        </div>
      </div>
    `;
    modal.classList.remove('hidden');
  } catch (e) {
    console.error('Failed to load movie details', e);
  }
}

}

function updatePagination() {
  pagination.classList.toggle('hidden', totalPages <= 1);
  pageInfo.textContent = `หน้า ${currentPage} / ${totalPages}`;
  prevBtn.disabled = currentPage === 1;
  nextBtn.disabled = currentPage === totalPages;
}

searchBtn.addEventListener('click', () => search(1));
prevBtn.addEventListener('click', () => search(currentPage - 1));
nextBtn.addEventListener('click', () => search(currentPage + 1));

// Initialise
loadGenres();
// Auto-load first page of results on initial load
search(1);
