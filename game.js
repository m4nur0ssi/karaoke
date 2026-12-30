// Mise à jour du salon : Firebase refuse les valeurs "undefined" (ex. pochette inconnue), on les remplace par null.
function roomUpdate(data) {
    if (!state.roomRef) return Promise.resolve();
    const clean = {};
    Object.keys(data || {}).forEach(key => { clean[key] = data[key] === undefined ? null : data[key]; });
    return state.roomRef.update(clean).catch(error => { console.error(error); });
}
/**
 * GAME LOGIC - STITCH 2026
 */
let soloOralFallbackTimeout = null;
let autoNextTimeout = null;
let autoNextInterval = null;

function startAutoNextCountdown() {
    if (autoNextTimeout) clearTimeout(autoNextTimeout);
    if (autoNextInterval) clearInterval(autoNextInterval);

    let timeLeft = 5;
    const originalText = "SUIVANT";
    btnNext.innerText = `${originalText} (${timeLeft}s)`;

    autoNextInterval = setInterval(() => {
        timeLeft--;
        if (timeLeft > 0) {
            btnNext.innerText = `${originalText} (${timeLeft}s)`;
            btnNext.style.boxShadow = "0 0 30px var(--secondary)";
        } else {
            btnNext.innerText = originalText;
            btnNext.style.boxShadow = "";
            clearInterval(autoNextInterval);
        }
    }, 1000);

    autoNextTimeout = setTimeout(() => {
        // Double safety check: revealCard must be visible
        if (!revealCard.classList.contains('hidden')) {
            console.log("Auto-chaining to next song...");
            nextSong();
        }
    }, 5100);
}

// Game Logic
const handleThemeSelection = (card) => {
    const theme = card.getAttribute('data-theme');
    startTheme(theme);
};

let isDraggingTheme = false;
let startY = 0;

themeCards.forEach(card => {
    card.addEventListener('touchstart', (e) => {
        isDraggingTheme = false;
        startY = e.touches[0].clientY;
    }, { passive: true });

    card.addEventListener('touchmove', (e) => {
        if (Math.abs(e.touches[0].clientY - startY) > 10) {
            isDraggingTheme = true;
        }
    }, { passive: true });

    card.addEventListener('mousedown', () => isDraggingTheme = false);
    card.addEventListener('mousemove', () => isDraggingTheme = true);

    card.addEventListener('click', (e) => {
        if (isDraggingTheme) {
            e.preventDefault();
            return;
        }
        handleThemeSelection(card);
    });
});

async function startTheme(theme) {
    if (state.preparingAudio) return;
    state.sessionGeneration = (state.sessionGeneration || 0) + 1;
    const generation = state.sessionGeneration;
    state.preparedSongs = null;
    if (window.syncSongs) window.syncSongs();

    // Anti-blocage mobile : geste utilisateur ici pour débloquer le player
    if (typeof audioPlayer !== 'undefined') {
        audioPlayer.play().then(() => audioPlayer.pause()).catch(() => { });
    }

    state.currentTheme = theme;

    const themeSongs = state.songs && state.songs[theme];
    if (themeSongs) {
        state.maxRounds = Math.min(15, themeSongs.length);
    } else {
        state.maxRounds = 15;
    }
    state.round = 0;

    if (document.getElementById('check-prepare-audio').checked) {
        state.preparingAudio = true;
        try { await prepareThemeAudio(theme, generation); }
        finally { if (generation === state.sessionGeneration) state.preparingAudio = false; }
        if (generation !== state.sessionGeneration || !state.preparedSongs?.length) return;
        state.maxRounds = Math.min(15, state.preparedSongs.length);
    }
    showScreen('game');
    nextSong();
}

// Audio Management
const audioPlayer = new Audio();
// STITCH 2026: Anti-reset speed protection
audioPlayer.addEventListener('play', () => {
    audioPlayer.playbackRate = state.mysteryRate;
});
audioPlayer.addEventListener('playing', () => {
    audioPlayer.playbackRate = state.mysteryRate;
});


// --- Correspondance stricte entre le titre demandé et l'extrait trouvé ---
const NON_ARTIST_THEMES = ['series', 'clubdorothee', 'disney', 'cartoons', 'movies'];
// Le « - suffixe » n'est ignoré que s'il s'agit d'une mention technique (« - Remastered 2011 », « - From "Titanic" »…)
const TECH_SUFFIX_RE = /\s[-–—]\s(?=[^-–—]*\b(remaster|version|edit|mix|mono|stereo|from|bande originale|soundtrack|g[ée]n[ée]rique|extrait|single|radio|live)\w*)[^]*$/i;
const normMatch = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\(\[].*?[\)\]]/g, ' ').replace(TECH_SUFFIX_RE, '').replace(/\b(?:part|partie|pt)\b\.?/g, 'pt').replace(/&/g, ' and ')
    .replace(/[^a-z0-9]/g, '');
const mainArtistName = (v) => String(v || '').split(/\s+(?:ft\.?|feat\.?|featuring|x|avec|with)\s+|\s*[&,\/+]\s*/i)[0];
// Versions à refuser si le titre demandé ne les mentionne pas
const VARIANT_RE = /\b(instrumental|karaok[eé]|remix|rmx|live|acoustic|acoustique|unplugged|cover|reprise|playback|a cappella|acapella|slowed|sped up|nightcore|edit radio|version (?:longue|courte|pour|piano)|piano|berceuse|lullaby|medley|8d)\b/i;
function isUnwantedVariant(resultTitle, expectedTitle) {
    const r = String(resultTitle || '').toLowerCase();
    const m = r.match(VARIANT_RE);
    return !!m && !String(expectedTitle || '').toLowerCase().includes(m[1]);
}
function titleMatchesStrict(resultTitle, expectedTitle) {
    if (isUnwantedVariant(resultTitle, expectedTitle)) return false;
    const a = normMatch(resultTitle), b = normMatch(expectedTitle);
    return !!a && !!b && a === b;
}
function artistMatchesStrict(resultArtist, expectedArtist, aliases = []) {
    const res = normMatch(resultArtist);
    const resMain = normMatch(mainArtistName(resultArtist));
    return [expectedArtist, ...aliases].some(name => {
        const exp = normMatch(mainArtistName(name));
        if (!exp || !res) return false;
        // Égalité de l'artiste principal, ou artiste attendu présent dans la liste des interprètes
        return resMain === exp || (exp.length >= 3 && res.includes(exp)) || (resMain.length >= 4 && exp.includes(resMain) && exp.startsWith(resMain));
    });
}
function brandMatches(item, brand) {
    const b = normMatch(brand);
    if (!b) return false;
    // On regarde l'album (bande originale), pas le titre du morceau : « (La Reine des neiges) (version piano) » ne compte pas
    return [item.collectionName, item.albumTitle].filter(Boolean)
        .some(n => normMatch(n.replace(/[\(\)\[\]]/g, ' ')).includes(b));
}
// Deezer n'autorise pas fetch() depuis le navigateur (CORS) : on passe par JSONP.
function deezerSearch(q) {
    return new Promise(resolve => {
        const cb = '__dz' + Math.random().toString(36).slice(2);
        const script = document.createElement('script');
        const done = (data) => { clearTimeout(timer); delete window[cb]; script.remove(); resolve(data && data.data ? data.data : []); };
        const timer = setTimeout(() => done(null), 4500);
        window[cb] = done;
        script.onerror = () => done(null);
        script.src = `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=15&output=jsonp&callback=${cb}`;
        document.head.appendChild(script);
    });
}

async function fetchPreviewFromNetwork(artist, title, theme, brand, aliases = []) {
    const isNonArtistTheme = NON_ARTIST_THEMES.includes(theme);
    // Thèmes « artiste » : titre ET artiste doivent correspondre exactement.
    // Séries/films/Club Dorothée : titre exact ET bon interprète (pas de reprise).
    // Disney : titre exact, bon interprète ou album du bon film (doublages crédités différemment).
    // score : 0 = refusé, 1 = bon titre issu de l'album du bon film/dessin animé, 2 = bon titre + bon artiste
    const genericArtist = /^(g[ée]n[ée]rique|soundtrack|various artists?|inconnu)$/i.test(String(artist || '').trim());
    const genericTitle = /\b(theme|title|titles|g[ée]n[ée]rique|opening|ouverture|main)\b/i.test(title);
    const score = (trackName, artistName, item) => {
        if (isUnwantedVariant(trackName, title)) return 0;
        const titleOk = titleMatchesStrict(trackName, title);
        const artistOk = artistMatchesStrict(artistName, artist, aliases);
        if (!isNonArtistTheme) return titleOk && artistOk ? 2 : 0;
        const fromBrand = !!brand && brandMatches(item, brand);
        // Titre générique (« Main Theme ») : le film/la série doit apparaître dans l'album ou le titre complet
        const brandAnywhere = fromBrand || (!!brand && normMatch(String(trackName || '').replace(/[\(\)\[\]]/g, ' ')).includes(normMatch(brand)));
        if (genericTitle && !brandAnywhere) return 0;
        if (titleOk && artistOk) return 2;
        // Artiste « Générique » : le morceau doit venir de l'album du bon film / de la bonne série
        if (titleOk && genericArtist && fromBrand) return 1;
        // Disney : les voix françaises sont créditées différemment selon les catalogues,
        // on accepte le bon titre s'il vient de l'album du bon film. Ailleurs : bon interprète obligatoire.
        if (theme === 'disney' && titleOk && fromBrand) return 1;
        if (genericTitle && brandAnywhere && (artistOk || genericArtist)) return 1;
        return 0;
    };
    const pickBest = (items, nameOf, artistOf) => {
        let best = null, bestScore = 0;
        for (const it of items) {
            const sc = score(nameOf(it), artistOf(it), it);
            if (sc > bestScore) { best = it; bestScore = sc; if (sc === 2) break; }
        }
        return best;
    };

    let queryStr = `${artist} ${title}`;
    if (artist === "Générique" || artist === "Soundtrack" || artist === "Mark Snow" || artist === "The Rembrandts") queryStr = brand ? `${brand} ${title}` : title;
    if (theme === 'clubdorothee') queryStr += " French";
    if (theme === 'disney') queryStr += " French Disney";
    if (brand && theme === 'series') queryStr = `${brand} theme TV`;
    const query = queryStr.replace(/['"]/g, "");

    try {
        const itunesQueries = [...new Set([`${artist} ${title}`, `${mainArtistName(artist)} ${title}`, query].map(q => q.replace(/['"]/g, '')))];
        itunesQueries.push((isNonArtistTheme && brand ? `${title} ${brand}` : title).replace(/['"]/g, ''));
        if (theme === 'movies' && brand) itunesQueries.push(`${brand} soundtrack`);
        let matched = null;
        for (const q of itunesQueries) {
            const response = await boundedFetch(`https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=25&country=FR`);
            const data = await response.json();
            const results = (data.results || []).filter(r => r.previewUrl);
            // Bon titre + bon artiste en priorité, puis bon titre issu de l'album du bon film
            matched = pickBest(results, r => r.trackName, r => r.artistName);
            if (matched) break;
        }

            if (matched) {
                let coverUrl = matched.artworkUrl100.replace('100x100bb', '1000x1000bb');
                let audioUrl = matched.previewUrl;

                // Override cover for Series / Movies / Cartoons, but only when the
                // returned artwork clearly matches the requested brand.
                if (['series', 'clubdorothee', 'disney', 'cartoons', 'movies'].includes(theme) && brand) {
                    try {
                        const normalizeCoverName = (value) => value.toLowerCase()
                            .normalize('NFD')
                            .replace(/[\u0300-\u036f]/g, '')
                            .replace(/[^a-z0-9]/g, '');
                        const disneyAliases = {
                            'La Reine des Neiges': ['Frozen'],
                            'La Reine des Neiges 2': ['Frozen II', 'Frozen 2'],
                            'Vaiana': ['Moana'],
                            'Vaiana 2': ['Moana 2'],
                            'La Belle au bois dormant': ['Sleeping Beauty'],
                            'Alice au pays des merveilles': ['Alice in Wonderland'],
                            'Rox et Rouky': ['The Fox and the Hound'],
                            'Oliver et Compagnie': ['Oliver and Company'],
                            'Rebelle': ['Brave'],
                            'Les 101 Dalmatiens': ['101 Dalmatians'],
                            'La Planète au Trésor': ['Treasure Planet'],
                            'Atlantide, l\'empire perdu': ['Atlantis The Lost Empire'],
                            'Le Monde de Nemo': ['Finding Nemo'],
                            'Le Bossu de Notre-Dame': ['The Hunchback of Notre Dame'],
                            'La Princesse et la Grenouille': ['The Princess and the Frog']
                        };
                        const acceptedNames = [brand, ...(theme === 'disney' ? (disneyAliases[brand] || []) : [])]
                            .map(normalizeCoverName);
                        const matchesBrand = (item) => {
                            const itemNames = [item.trackName, item.collectionName]
                                .filter(Boolean)
                                .map(normalizeCoverName);
                            return acceptedNames.some(name => name && itemNames.some(itemName =>
                                itemName === name ||
                                itemName.startsWith(name) ||
                                itemName.includes(name + 'disney') ||
                                itemName.includes(name + 'pixar')
                            ));
                        };
                        const searchTerms = theme === 'disney'
                            ? [`${brand} Disney`, `${brand} Pixar`, brand, ...(disneyAliases[brand] || [])]
                            : [brand];

                        const secController = window.AbortController ? new AbortController() : null;
                        const secTimeout = secController ? setTimeout(() => secController.abort(), 3000) : null;

                        for (const searchBrand of searchTerms) {
                            let foundCover = false;
                            for (const entity of ['movie', 'tvSeason']) {
                                let coverResponse = await boundedFetch(`https://itunes.apple.com/search?term=${encodeURIComponent(searchBrand)}&entity=${entity}&limit=3&country=FR`, {
                                    signal: secController ? secController.signal : undefined
                                });
                                let coverData = await coverResponse.json();
                                const coverMatch = coverData.results && coverData.results.find(matchesBrand);
                                if (coverMatch) {
                                    coverUrl = coverMatch.artworkUrl100.replace('100x100bb', '1000x1000bb');
                                    foundCover = true;
                                    break;
                                }
                            }
                            if (foundCover) break;
                        }
                        if (secTimeout) clearTimeout(secTimeout);
                    } catch (e) { }
                }

                return { audio: audioUrl, cover: coverUrl, matchedTitle: matched.trackName, matchedArtist: matched.artistName, source: 'itunes' };
            }
    } catch (e) {
        console.warn("iTunes indisponible pour", artist, title, e);
    }

    // Deezer : recherche précise artiste + titre, puis recherche libre
    try {
        const dzQueries = [...new Set([`artist:"${mainArtistName(artist)}" track:"${title}"`, `${mainArtistName(artist)} ${title}`, query, ...(isNonArtistTheme ? [title] : [])])];
        for (const q of dzQueries) {
            const items = await deezerSearch(q);
            const withPreview = items.filter(dz => dz.preview).map(dz => ({ ...dz, albumTitle: dz.album?.title }));
            const best = pickBest(withPreview, dz => dz.title, dz => dz.artist?.name);
            if (best) return { audio: best.preview, cover: best.album?.cover_xl || '', matchedTitle: best.title, matchedArtist: best.artist?.name, source: 'deezer' };
        }
    } catch (e) { }
    return null;
}

const previewCacheKey = 'quiz-preview-cache-v3';
let previewCache = {};
try { previewCache = JSON.parse(localStorage.getItem(previewCacheKey) || '{}') || {}; } catch {}
const previewKey = (artist, title, theme, brand) => JSON.stringify([artist, title, theme, brand || '']);
async function boundedFetch(url, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    const abort = () => controller.abort();
    options.signal?.addEventListener('abort', abort, { once: true });
    if (options.signal?.aborted) controller.abort();
    try {
        const response = await fetch(url, { ...options, signal: controller.signal });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const data = await response.json();
        return { json: async () => data };
    } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); }
}
async function fetchPreview(artist, title, theme, brand, aliases = []) {
    const key = previewKey(artist, title, theme, brand);
    const cached = previewCache[key];
    if (cached && Date.now() - cached.savedAt < 7 * 86400000 && cached.audio?.startsWith('https://')) return cached;
    const result = await fetchPreviewFromNetwork(artist, title, theme, brand, aliases);
    if (result) {
        previewCache[key] = { ...result, savedAt: Date.now() };
        try { localStorage.setItem(previewCacheKey, JSON.stringify(previewCache)); } catch {}
    }
    return result;
}
function checkAudioUrl(url) {
    return new Promise(resolve => {
        const probe = new Audio();
        const finish = ok => { clearTimeout(timer); probe.onloadeddata = probe.onerror = null; probe.removeAttribute('src'); probe.load(); resolve(ok); };
        const timer = setTimeout(() => finish(false), 5000);
        probe.preload = 'auto';
        probe.onloadeddata = () => finish(true);
        probe.onerror = () => finish(false);
        probe.src = url;
        probe.load();
    });
}
async function prepareThemeAudio(theme, generation) {
    const status = document.getElementById('preparation-status');
    const pool = theme === 'random' ? Object.entries(state.songs).filter(([key]) => key !== 'random')
        .flatMap(([key, songs]) => songs.map(song => ({ ...song, sourceTheme: key }))) :
        (state.songs[theme] || []).map(song => ({ ...song, sourceTheme: theme }));
    const lyricsKind = !!window.LyricsMode?.isLyrics();
    const wanted = lyricsKind ? 10 : 15; // le mode paroles écarte les chansons sans paroles vérifiées
    const candidates = shuffle(pool).slice(0, lyricsKind ? 40 : 20);
    status.textContent = lyricsKind ? 'Recherche des extraits et des paroles…' : 'Vérification des extraits en cours…';
    const ready = [];
    let checked = 0;
    // Two workers limit API pressure while warming and validating the playlist.
    await Promise.all([0, 1].map(async () => {
        while (candidates.length && ready.length < wanted && generation === state.sessionGeneration) {
            const song = candidates.pop();
            const result = await fetchPreview(song.artist, song.title, song.sourceTheme, song.brand, song.aliases || []);
            // Mode « paroles » : on ne garde que les chansons dont les paroles vérifiées existent
            if (result && await checkAudioUrl(result.audio) && (!lyricsKind || await window.LyricsMode.puzzleQueued(song))) ready.push(song);
            else delete previewCache[previewKey(song.artist, song.title, song.sourceTheme, song.brand)];
            checked++;
            if (generation === state.sessionGeneration) status.textContent = `${checked} extraits vérifiés · ${Math.min(wanted, ready.length)} prêts`;
        }
    }));
    if (generation !== state.sessionGeneration) return;
    state.preparedSongs = ready.slice(0, wanted);
    status.textContent = ready.length ? `${state.preparedSongs.length} extraits prêts.` : (lyricsKind ? 'Aucune chanson avec paroles vérifiées dans ce thème. Essayez un autre thème.' : 'Aucun extrait accessible. Vérifiez Internet, puis choisissez à nouveau le thème.');
}

async function nextSong() {
    state.roundId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const roundId = state.roundId;
    state.answerPending = false;
    lastBuzzedTeam = null;
    window.LyricsMode?.hide();
    hideHostReview();
    stopVoiceRecognition();
    // Check if game is over
    if (state.round >= state.maxRounds) {
        showResults();
        return;
    }
    state.round++;

    if (soloOralFallbackTimeout) { clearTimeout(soloOralFallbackTimeout); soloOralFallbackTimeout = null; }
    if (autoNextTimeout) { clearTimeout(autoNextTimeout); autoNextTimeout = null; }
    if (autoNextInterval) { clearInterval(autoNextInterval); autoNextInterval = null; }

    initAudio();
    if (window.audioContext) window.audioContext.resume();

    const lyricsKind = !!window.LyricsMode?.isLyrics();
    try {
        state.isPlaying = false;
        audioPlayer.pause();
        if (state.interval) clearInterval(state.interval);

        // Initial UI elements
        const vocalDisplay = document.getElementById('vocal-answer-display');
        const teamsActionArea = document.getElementById('teams-action');
        const soloBuzzContainer = document.getElementById('solo-buzz-container');

        // UI states - SHOW LOADING STATUS
        if (countdownEl) {
            countdownEl.innerText = "...";
            countdownEl.classList.remove('hidden');
            countdownEl.style.fontSize = "4rem";
        }

        const songCounter = document.getElementById('song-counter');
        if (songCounter) {
            songCounter.innerText = `${state.round} / ${state.maxRounds}`;
            songCounter.classList.remove('hidden');
        }
        if (hintsEl) hintsEl.classList.add('hidden');
        if (revealCard) revealCard.classList.add('hidden');
        if (btnNext) btnNext.classList.add('hidden');
        if (bravoContainer) bravoContainer.innerHTML = '';

        if (vocalDisplay) {
            vocalDisplay.innerText = '';
            vocalDisplay.classList.add('hidden');
        }

        if (soloBuzzContainer) soloBuzzContainer.classList.add('hidden');

        // Unhide visualizer and show animation at start of song
        const viz = document.querySelector('.visualizer');
        if (viz) viz.classList.remove('hidden');

        if (state.soloMode) {
            // In solo mode, hide the teams action area (Team 1 button is redundant with huge BUZZ)
            if (teamsActionArea) teamsActionArea.classList.add('hidden');
        }

        // Sync loading status to players & Reset states
        const jokerAvailable = Math.random() < 0.20; // 20% chance
        if (state.roomRef) {
            roomUpdate({
                status: 'loading',
                roundId: state.roundId,
                clock: null,
                buzzerTeam: null,
                vocalAnswer: null,
                buzz: null,
                answer: null,
                activeJoker: null,
                lyrics: null,
                showHintsToPlayer: state.gameMode === 'buttons',
                jokerAvailableThisRound: jokerAvailable
            });
        }

        // Sécurité : Si le chargement prend trop de temps (timeout réseau), on affiche un moyen de passer
        // Sécurité chargement (pas de message moche)
        const loadingSafetyTimeout = setTimeout(() => {
            if (state.roundId === roundId && !state.isPlaying) {
                btnNext.innerText = "PASSER CE TITRE";
                btnNext.classList.remove('hidden');
            }
        }, 8000);

        // Clear bravo UI and vocal UI (Already done above, keeping for safety or re-checking)
        if (bravoContainer) bravoContainer.innerHTML = '';
        if (vocalDisplay) {
            vocalDisplay.innerHTML = '';
            vocalDisplay.classList.add('hidden');
        }

        // Reset Modifier for the new song (Challenges only last 1 song)
        state.currentModifier = 'normal';
        state.speedBonusActive = false;
        state.activeJoker = null;
        state.mysteryRate = 1.0;
        audioPlayer.defaultPlaybackRate = 1.0;
        audioPlayer.playbackRate = 1.0;

        // Modifiers last 1 song
        state.currentModifier = 'normal';
        if (modifierBadge) modifierBadge.classList.add('hidden');

        // Randomize Joker availability (50% chance)
        const isJokerAvailable = Math.random() > 0.5;
        document.querySelectorAll('.joker-btn').forEach((btn) => {
            btn.classList.remove('active');
            if (isJokerAvailable) {
                btn.classList.remove('hidden');
            } else {
                btn.classList.add('hidden');
            }
        });

        let activeTheme = state.currentTheme;
        let themeSongs = state.songs ? state.songs[activeTheme] : null;

        // Safety check
        if (!Array.isArray(themeSongs) && activeTheme !== 'random') {
            if (countdownEl) {
                countdownEl.innerText = "Base de données non chargée";
                countdownEl.style.fontSize = "2rem";
                countdownEl.classList.remove('hidden');
            }
            btnNext.classList.remove('hidden');
            return;
        }

        // If Random is selected, pick a random theme for this specific song
        if (activeTheme === 'random') {
            const themes = Object.keys(state.songs).filter(t => t !== 'random');
            const randomTheme = themes[Math.floor(Math.random() * themes.length)];
            themeSongs = state.songs[randomTheme];
            activeTheme = randomTheme;
        }

        if (state.preparedSongs) themeSongs = state.preparedSongs;
        let result = null;
        let attempts = 0;
        const maxAttempts = 5;

        // Filter out already played OR blacklisted songs
        let availableSongs = themeSongs.filter(s => !state.playedSongs.includes(s.title) && !state.failedSongs.includes(s.title));

        // Si toutes les chansons de CE theme ont ete jouees : reset uniquement celles-ci
        // (permet des chansons differentes a chaque session sur la meme playlist)
        if (availableSongs.length === 0) {
            const themesTitles = new Set(themeSongs.map(s => s.title));
            state.playedSongs = state.playedSongs.filter(t => !themesTitles.has(t));
            availableSongs = themeSongs.filter(s => !state.failedSongs.includes(s.title));
        }

        // Si vraiment plus rien (toutes failed), fin de partie
        if (availableSongs.length === 0) {
            showResults();
            return;
        }

        while (!result && attempts < 10) { // Increased to 10 attempts
            let candidate = availableSongs[Math.floor(Math.random() * availableSongs.length)];
            if (!candidate) break;
            activeTheme = candidate.sourceTheme || activeTheme;
            // Copie en mode paroles : la question y est attachée sans toucher aux données du catalogue
            state.currentSong = lyricsKind ? { ...candidate } : candidate;
            delete state.currentSong.lyricsPuzzle;

            let searchArtist = state.currentSong.artist;
            if (searchArtist === "Générique" || searchArtist === "Soundtrack") searchArtist = "";
            result = await fetchPreview(state.currentSong.artist, state.currentSong.title, activeTheme, state.currentSong.brand, state.currentSong.aliases || []);
            if (state.roundId !== roundId || state.screen !== 'game') return;
            if (result && result.audio && lyricsKind) {
                const puzzle = await window.LyricsMode.puzzleQueued(state.currentSong);
                if (state.roundId !== roundId || state.screen !== 'game') return;
                if (puzzle) state.currentSong.lyricsPuzzle = puzzle; else result = null;
            }

            if (!result || !result.audio) {
                attempts++;
                console.warn(`Song unavailable: ${state.currentSong.title}. Retrying...`);
                // Blacklist this song for this session
                if (!state.failedSongs.includes(state.currentSong.title)) {
                    state.failedSongs.push(state.currentSong.title);
                }
                // Update available list for the next attempt in the loop
                availableSongs = availableSongs.filter(s => s.title !== candidate.title);
                if (availableSongs.length === 0) break;
                result = null;
            }
        }

        if (result && result.audio) {
            state.playedSongs.push(state.currentSong.title);
            state.wrongChoices = new Set();

            // Gérer les 4 propositions proprement
            const getDisplayTarget = (s) => s.brand || (s.artist === "Générique" || s.artist === "Soundtrack" ? s.title : s.artist);
            const lyricsPuzzle = state.currentSong.lyricsPuzzle || null;
            let correctChoice = lyricsPuzzle ? lyricsPuzzle.target : getDisplayTarget(state.currentSong);

            // Helper : deux labels sont-ils trop similaires ? (ex: "Aya" vs "Aya Nakamura")
            const tooSimilar = (a, b) => {
                if (!a || !b) return false;
                const norm = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, '');
                const na = norm(a), nb = norm(b);
                if (na === nb) return true;
                // If one contains the other and they are long enough (to avoid "The" matching everything)
                if (na.length >= 3 && nb.length >= 3) {
                    if (na.includes(nb) || nb.includes(na)) return true;
                }
                return false;
            };

            // Les fausses propositions viennent du même thème que la chanson (même en mode aléatoire),
            // ne ressemblent pas à la bonne réponse et ne doivent jamais être elles aussi "justes".
            const songTheme = state.currentSong.sourceTheme || activeTheme;
            const sameThemeSongs = (state.songs && state.songs[songTheme]) || themeSongs;
            const isWrongLabel = c => c && !tooSimilar(c, correctChoice) && !isCorrectAnswer(c, state.currentSong);
            let choices = [correctChoice];
            const addChoices = list => list.forEach(c => {
                if (choices.length < 4 && isWrongLabel(c) && !choices.some(x => tooSimilar(x, c))) choices.push(c);
            });
            if (lyricsPuzzle) {
                // Mode paroles : la bonne suite de mots + 3 fausses suites tirées de la même chanson
                choices = [lyricsPuzzle.target, ...lyricsPuzzle.decoys.slice(0, 3)];
            } else {
                addChoices([...(state.currentSong.hints || [])]);
                addChoices(shuffle(Array.from(new Set(sameThemeSongs.map(getDisplayTarget)))));
            }
            state.currentSong.hints = shuffle(choices);
            window.LyricsMode?.hide();
            if (lyricsPuzzle) window.LyricsMode.showQuestion(lyricsPuzzle);
            document.getElementById('hints')?.classList.toggle('lyrics-hints', !!lyricsPuzzle);

            audioPlayer.src = result.audio;
            audioPlayer.load();

            // Sync loading status to players & Reset states
            if (state.roomRef) {
                roomUpdate({
                    status: 'loading',
                    audioUrl: result.audio,
                    mysteryRate: state.mysteryRate,
                    currentModifier: state.currentModifier,
                    buzzerTeam: null,
                    buzzerName: null,
                    answer: null,
                    buzz: null,
                    mode: state.gameMode,
                    round: state.round,
                    theme: activeTheme,
                    timer: (state.currentModifier === 'fast') ? 10 : 30,
                    choices: shuffle([...state.currentSong.hints]),
                    lyrics: window.LyricsMode?.publicData(lyricsPuzzle) || null,
                    jokers: state.jokers,
                    activeJoker: null,
                    showHintsToPlayer: state.gameMode === 'buttons',
                    timestamp: serverNow()
                });
            }

            // Apply mystery rate AFTER loading
            audioPlayer.defaultPlaybackRate = state.mysteryRate;
            audioPlayer.playbackRate = state.mysteryRate;

            // --- Host / Solo UI Logic ---
            const soloBuzz = document.getElementById('solo-buzz-container');
            const hints = document.getElementById('hints');
            const teamsActionArea = document.getElementById('teams-action');

            if (state.gameMode === 'buttons') {
                if (soloBuzz) soloBuzz.classList.add('hidden');
                if (teamsActionArea) teamsActionArea.classList.add('hidden');
                showHints(); // Populates and unhides
            } else {
                // ORAL MODE
                if (state.soloMode) {
                    if (soloBuzz) soloBuzz.classList.remove('hidden');
                    if (teamsActionArea) teamsActionArea.classList.add('hidden');
                } else {
                    if (soloBuzz) soloBuzz.classList.add('hidden');
                    if (teamsActionArea) teamsActionArea.classList.remove('hidden');
                }
                if (hints) hints.classList.add('hidden');
            }

            // Unhide Timer HUD normally
            if (countdownEl) {
                state.timer = (state.currentModifier === 'fast') ? 10 : 30;
                countdownEl.innerText = state.timer;
                countdownEl.style.fontSize = "8rem"; // Restore huge size
                countdownEl.classList.remove('hidden');
            }

            audioPlayer.play().then(() => {
                clearTimeout(loadingSafetyTimeout);
                if (state.roundId !== roundId || state.screen !== 'game') return;
                // Double check rate on actual playback start
                audioPlayer.playbackRate = state.mysteryRate;
                state.isPlaying = true;
                startTimer();
            }).catch(e => {
                clearTimeout(loadingSafetyTimeout);
                console.warn("Auto-play blocked:", e);
                if (countdownEl) {
                    countdownEl.innerText = "PRÊT ? CLIQUEZ !";
                    countdownEl.style.fontSize = "2.5rem";
                }
                btnNext.innerText = "LANCER LE SON";
                btnNext.classList.remove('hidden');
                state.isPlaying = false;
            });

            const miniCover = revealCard.querySelector('.mini-cover');
            if (miniCover && result.cover) {
                miniCover.style.backgroundImage = `url(${result.cover})`;
            }
        } else {
            clearTimeout(loadingSafetyTimeout);
            if (countdownEl) {
                countdownEl.innerText = "Indisponible";
                countdownEl.style.fontSize = "2.5rem";
                countdownEl.classList.remove('hidden');
            }
            btnNext.innerText = "TITRE SUIVANT";
            btnNext.classList.remove('hidden');
            displayFeedback("TITRE INDISPONIBLE... DÉSOLÉ ! 😓", "feedback-dommage");
        }


    } catch (err) {
        console.error("Critical error in nextSong:", err);
        if (countdownEl) {
            countdownEl.innerText = "Erreur: " + err.message.substring(0, 30);
            countdownEl.style.fontSize = "1.5rem";
            countdownEl.classList.remove('hidden');
        }
        if (btnNext) {
            btnNext.innerText = "RÉESSAYER";
            btnNext.classList.remove('hidden');
        }
    }
}

// Mode « À plusieurs sur cet écran » (arbitré, sans salon) : propositions à 5 s de la fin.
function isLocalRefereeMode() {
    return !state.soloMode && !state.roomRef && state.gameMode === 'host';
}
function hintThreshold() {
    return isLocalRefereeMode() ? 5 : 10;
}

function startTimer() {
    clearInterval(state.interval);
    const clock = { startedAt: serverNow(), duration: state.timer };
    state.clock = clock;
    if (state.roomRef) roomUpdate({ clock, status: 'playing', audioPosition: audioPlayer.currentTime, timestamp: clock.startedAt }).catch(reportConnectionError);
    let previous = state.timer;
    state.interval = setInterval(() => {
        state.timer = QuizUtils.remaining(clock, serverNow());
        countdownEl.innerText = state.timer;
        if (previous > hintThreshold() && state.timer <= hintThreshold()) showHints();
        previous = state.timer;
        if (state.timer <= 0) { clearInterval(state.interval); handleTimeout(); }
    }, 200);
}

function handleRemoteBuzz(teamIdx) {
    if (state.role !== 'host' || !state.isPlaying || lastBuzzedTeam !== null || !Number.isInteger(teamIdx) || !state.teams[teamIdx] || teamIdx >= state.teamCount) return;
    state.answerPending = false;
    // Local buzz handling logic
    audioPlayer.pause();
    state.isPlaying = false;
    clearInterval(state.interval);

    const vocalDisplay = document.getElementById('vocal-answer-display');
    if (vocalDisplay) {
        vocalDisplay.innerHTML = '';
        vocalDisplay.classList.add('hidden');
    }

    lastBuzzedTeam = teamIdx;

    if (state.roomRef) {
        roomUpdate({
            status: 'buzzed',
            buzzerTeam: teamIdx,
            buzzerName: state.teams[teamIdx].name
        });
    }

    playTone(440, 'triangle', 0.3);

    showHostReview(state.gameMode === 'host' ? `${state.teams[teamIdx].name} : répondez à voix haute. L’hôte valide.` : 'En attente de la réponse. Vous pouvez aussi valider à la main.');

    // In Oral mode, we wait the 5s before showing validation and card
    if (state.gameMode === 'oral' || !state.gameMode) {
        // Hide the card, hints and countdown while listening
        revealCard.classList.add('hidden');
        revealCard.classList.remove('stitch-reveal-anim'); // Reset anim
        hintsEl.classList.add('hidden');
        countdownEl.classList.add('hidden');
        validationControls.classList.add('hidden');
        btnNext.classList.add('hidden');

        displayFeedback("ÉCOUTE EN COURS...", "feedback-bravo", true);

        // Clean UI for better visibility while listening
        const modifierBadge = document.getElementById('modifier-badge');
        if (modifierBadge) modifierBadge.classList.add('hidden');
        const viz = document.getElementById('player-viz'); // Visualization element on host too? Usually it's in CSS
        if (viz) viz.classList.add('hidden');
    } else {
        // In Buttons mode, we wait for handleRemoteAnswer
        displayFeedback("ATTENTE DE LA RÉPONSE...", "feedback-bravo");
    }
}

function isCorrectAnswer(choice, song) {
    return QuizUtils.correct(choice, song, song?.sourceTheme || state.currentTheme);
}

function handleRemoteAnswer(data) {
    if (state.role !== 'host' || state.answerPending || state.gameMode === 'host' || data.roundId !== state.roundId) return;
    if (lastBuzzedTeam === null && state.isPlaying) handleRemoteBuzz(data.teamIdx);
    if (lastBuzzedTeam !== data.teamIdx) return;
    if (isCorrectAnswer(data.choice, state.currentSong)) btnCorrect.click();
    else btnWrong.click();
}

function applyWrongPenalty(teamIdx) {
    const scoreBefore = state.teams[teamIdx].score;
    state.streakTeam = null;
    state.streakCount = 0;

    if (state.activeJoker === teamIdx) {
        state.teams[teamIdx].score = Math.max(0, state.teams[teamIdx].score - 2);
        launchBonusParticles("-2 PTS 💀");
        const jokerBtn = document.getElementById(`joker-${teamIdx + 1}`);
        if (jokerBtn) jokerBtn.classList.add('used');
        state.activeJoker = null;
    } else if (state.currentModifier === 'bomb') {
        state.teams[teamIdx].score = Math.max(0, state.teams[teamIdx].score - 3);
        launchBonusParticles("-3 PTS 💣");
    } else {
        state.teams[teamIdx].score = state.teams[teamIdx].score - 1;
    }
    updateScores();
    return scoreBefore - state.teams[teamIdx].score;
}

function handleRemoteVocal(data) {
    if (state.role !== 'host' || state.answerPending || state.gameMode === 'host' || lastBuzzedTeam !== data.teamIdx || state.isPlaying) return;
    if (!state.currentSong || !data.text) return;
    const vocalDisplay = document.getElementById('vocal-answer-display');
    vocalDisplay.innerText = `J’ai entendu : « ${data.text} »`;
    vocalDisplay.classList.remove('hidden');
    if (!data.isFinal) return;
    const alternatives = Array.isArray(data.alternatives) ? data.alternatives : [{ text: data.text, confidence: 0 }];
    // iOS/Safari reports confidence 0 (unknown): accept the match; only reject a clearly low confidence.
    const isVoiceMatch = item => QuizUtils.voiceCorrect(item.text, state.currentSong, state.currentSong?.sourceTheme || state.currentTheme);
    const matched = alternatives.find(item => isVoiceMatch(item) && (!item.confidence || item.confidence >= 0.3));
    if (matched) btnCorrect.click();
    else {
        stopVoiceRecognition();
        showHostReview(`J’ai entendu : « ${data.text} ». ${alternatives.some(isVoiceMatch) ? 'Confiance insuffisante.' : 'Réponse non reconnue.'} Confirmez la réponse ou réessayez.`);
    }
}
window.handleRemoteVocal = handleRemoteVocal;

function shuffle(array) {
    return array.sort(() => Math.random() - 0.5);
}

function handleTimeout() {
    state.isPlaying = false;
    audioPlayer.pause();

    displayFeedback("C'ÉTAIT PAS SI DUR POURTANT 😉", "feedback-dommage");
    playTone(220, 'sawtooth', 0.5);

    lastBuzzedTeam = null;
    victory();

    // Auto-next after 5s
    startAutoNextCountdown();
}

function showHints() {
    if (state.gameMode === 'host' && !isLocalRefereeMode()) return;
    if (!state.currentSong || !state.currentSong.hints) return;

    const hints = document.getElementById('hints');
    if (!hints) return;
    const btns = hints.querySelectorAll('.hint-btn');
    const labels = state.currentSong.hints;

    btns.forEach((btn, idx) => {
        if (labels[idx]) {
            btn.innerText = labels[idx];
            btn.classList.remove('hidden');
            // Re-bind click (en mode arbitre local, les propositions sont une aide : on répond en buzzant)
            btn.onclick = isLocalRefereeMode() ? null : () => selectArtist(labels[idx], btn);
            const alreadyWrong = !!(state.wrongChoices && state.wrongChoices.has(labels[idx]));
            btn.disabled = alreadyWrong;
            btn.classList.toggle('hint-wrong', alreadyWrong);
            btn.classList.toggle('hint-info', isLocalRefereeMode());
        } else {
            btn.classList.add('hidden');
        }
    });

    if (state.gameMode === 'buttons' || isLocalRefereeMode()) {
        hints.classList.remove('hidden');
    } else if (state.gameMode === 'oral') {
        if (state.roomRef) {
            roomUpdate({
                showHintsToPlayer: true,
                choices: state.currentSong.hints
            });
        }
        // En mode oral (Flash Quizz), on affiche les propositions (en local) à 10s ou sur buzz
        hints.classList.remove('hidden');

        // Hide solo buzz when hints appear at 10s
        if (state.soloMode) {
            const soloBuzz = document.getElementById('solo-buzz-container');
            if (soloBuzz) soloBuzz.classList.add('hidden');
        }
    }
}

function selectArtist(name, btn) {
    if (state.answerPending || (state.wrongChoices && state.wrongChoices.has(name))) return;
    if (isCorrectAnswer(name, state.currentSong)) {
        lastBuzzedTeam = 0; // Forced for solo/arcade feedback rewards
        btnCorrect.click();
    } else {
        if (!state.wrongChoices) state.wrongChoices = new Set();
        state.wrongChoices.add(name);
        if (btn) { btn.disabled = true; btn.classList.add('hint-wrong'); }
        lastBuzzedTeam = 0;
        btnWrong.click();
    }
}

// Solo Arcade : mauvaise proposition = message visible, -1 point, -5 s au chrono, la chanson continue.
function handleArcadeWrong() {
    state.answerPending = true;
    const roundId = state.roundId;
    hideHostReview();
    const penalty = applyWrongPenalty(0);
    state.soloErrors++;
    clearInterval(state.interval);
    state.timer = Math.max(0, state.timer - 5);
    countdownEl.innerText = state.timer;
    launchBonusParticles(`MAUVAISE RÉPONSE · -${penalty} PT · -5 S`);
    lastBuzzedTeam = null;
    if (state.timer <= 0) { state.answerPending = false; handleTimeout(); return; }
    startTimer();
    setTimeout(() => { if (state.roundId === roundId) state.answerPending = false; }, 400);
}

function victory(keepPlaying = false) {
    state.isPlaying = false;
    clearInterval(state.interval);
    if (!keepPlaying) audioPlayer.pause();

    if (!state.currentSong) {
        logDebug("Victory called but no song loaded!");
        return;
    }

    revealArtist.innerText = state.currentSong.brand ? state.currentSong.brand : state.currentSong.artist;
    revealTitle.innerText = state.currentSong.brand ? `${state.currentSong.artist} - ${state.currentSong.title}` : state.currentSong.title;

    if (state.roomRef) {
        const updateData = {
            status: 'finished_song',
            winnerTeam: lastBuzzedTeam,
            winnerName: lastBuzzedTeam !== null ? state.teams[lastBuzzedTeam].name : null,
            revealedArtist: state.currentSong.brand ? state.currentSong.brand : state.currentSong.artist,
            revealedTitle: state.currentSong.title,
            revealedCover: state.currentSong.cover
        };
        // Optionnellement, passer le message de feedback au player
        const bravoText = document.querySelector('.feedback-text');
        if (bravoText) updateData.feedbackMsg = bravoText.innerText;

        roomUpdate(updateData);
    }

    revealCard.classList.remove('hidden');
    document.getElementById('lyrics-play')?.classList.add('hidden');
    if (state.currentSong.lyricsPuzzle) window.LyricsMode?.showAnswer(state.currentSong.lyricsPuzzle);
    hintsEl.classList.add('hidden');
    countdownEl.classList.add('hidden');

    // Always show Next button on reveal card, alongside validation if needed
    btnNext.classList.remove('hidden');

    if (lastBuzzedTeam !== null) {
        validationControls.classList.remove('hidden');
    } else {
        validationControls.classList.add('hidden');
    }
}

btnCorrect.addEventListener('click', () => {
    if (lastBuzzedTeam === null || state.answerPending) return;
    state.answerPending = true;
    vocalHasResult = true;
    hideHostReview();
    stopVoiceRecognition();
    if (lastBuzzedTeam === null && !revealCard.classList.contains('hidden')) return; // Guard against redundant calls

    if (lastBuzzedTeam !== null) {
        if (state.streakTeam === lastBuzzedTeam) {
            state.streakCount++;
        } else {
            state.streakTeam = lastBuzzedTeam;
            state.streakCount = 1;
        }

        let basePoints = 1;
        let isSpecialStreak = false;

        if (state.streakCount >= 7) {
            basePoints = 5;
            isSpecialStreak = true;
        } else if (state.streakCount >= 3) {
            basePoints = 3;
            isSpecialStreak = true;
        }

        let points = basePoints;

        if (state.currentModifier === 'bonus1') points += 1;
        if (state.currentModifier === 'bonus3') points += 3;
        if (state.currentModifier === 'double') points *= 2;
        if (state.currentModifier === 'steal') points += 2;
        if (state.currentModifier === 'mystery') points += 1;

        if (state.activeJoker === lastBuzzedTeam) {
            points *= 2;
            state.jokers[lastBuzzedTeam] = false;
            const jokerBtn = document.getElementById(`joker-${lastBuzzedTeam + 1}`);
            if (jokerBtn) jokerBtn.classList.add('used');

            if (state.roomRef) {
                roomUpdate({ jokers: state.jokers });
            }
            state.activeJoker = null;
        }

        state.teams[lastBuzzedTeam].score += points;
        // Compteur de bonnes réponses en solo (1 par chanson, indépendant des bonus)
        if (state.soloMode) state.soloCorrect++;

        if (state.currentModifier === 'steal') {
            state.teams.forEach((team, idx) => {
                if (idx !== lastBuzzedTeam && idx < state.teamCount) {
                    team.score = Math.max(0, team.score - 1);
                }
            });
            launchBonusParticles("PIRATE ! 🏴‍☠️");
        }
        updateScores();

        let feedbackMsg = `BONNE RÉPONSE ! (+${points} PTS)`;

        if (isSpecialStreak) {
            feedbackMsg = `QUEL TALENT ! 😉 (+${points} PTS)`;
            launchBonusParticles("QUEL TALENT !");
        } else {
            launchBonusParticles(`+${points} PTS`);
        }
        displayFeedback(feedbackMsg, 'feedback-bravo');

        victory(true);
        audioPlayer.play();

        lastBuzzedTeam = null;
        validationControls.classList.add('hidden');
        btnNext.classList.remove('hidden');
        playTone(660, 'sine', 0.2);

        // Auto-next after 5s
        startAutoNextCountdown();
    }
});

btnWrong.addEventListener('click', () => {
    if (lastBuzzedTeam === null || state.answerPending) return;
    if (state.soloMode && state.gameMode === 'buttons' && state.isPlaying) { handleArcadeWrong(); return; }
    state.answerPending = true;
    const roundId = state.roundId;
    vocalHasResult = true;
    hideHostReview();
    stopVoiceRecognition();
    if (lastBuzzedTeam === null && !revealCard.classList.contains('hidden')) return; // Guard against redundant calls

    const soloOralMode = state.soloMode && (state.gameMode === 'oral' || !state.gameMode);
    if (soloOralFallbackTimeout) {
        clearTimeout(soloOralFallbackTimeout);
        soloOralFallbackTimeout = null;
    }

    const teamIdx = lastBuzzedTeam;
    let penalty = 1;
    if (state.currentModifier === 'bomb') penalty = 3;

    if (teamIdx !== null) {
        penalty = applyWrongPenalty(teamIdx);
    }
    if (state.soloMode) state.soloErrors++;

    displayFeedback(`MAUVAISE RÉPONSE ! -${penalty} PTS ❌`, "feedback-dommage");
    playTone(220, 'sawtooth', 0.2);

    validationControls.classList.add('hidden');
    revealCard.classList.add('hidden');
    if (soloOralMode && hintsEl) hintsEl.classList.add('hidden');
    const vocalDisplay = document.getElementById('vocal-answer-display');
    if (vocalDisplay) vocalDisplay.classList.add('hidden');

    // Restore UI for retry
    const viz = document.querySelector('.visualizer');
    if (viz) viz.classList.remove('hidden');

    setTimeout(() => {
        if (state.roundId !== roundId || state.screen !== 'game') return;
        state.answerPending = false;
        if (state.roomRef) {
            roomUpdate({
                status: 'playing',
                buzzerTeam: null,
                buzzerName: null,
                answer: null,
                vocalAnswer: null,
                buzz: null,
                showHintsToPlayer: state.gameMode === 'buttons' || state.timer <= hintThreshold()
            });
        }
        lastBuzzedTeam = null;
        bravoContainer.innerHTML = ''; // Effacer le message de feedback

        // SOLO oral: always return to the BUZZ state after a wrong vocal answer.
        if (soloOralMode && hintsEl) {
            hintsEl.classList.add('hidden');
        }

        audioPlayer.play().then(() => {
            state.isPlaying = true;

            // Restore host UI elements hidden during buzz
            countdownEl.classList.remove('hidden');
            if (!soloOralMode && (state.timer <= hintThreshold() || state.gameMode === 'buttons')) {
                showHints(); // This will unhide hintsEl or update Firebase for players
            }
            // Plusieurs équipes sur cet écran : toutes les équipes peuvent rebuzzer.
            if (!state.soloMode && state.gameMode !== 'buttons') {
                const teamsArea = document.getElementById('teams-action');
                if (teamsArea) teamsArea.classList.remove('hidden');
            }

            // Re-show solo buzz if it was hidden
            if (soloOralMode) {
                const soloBuzz = document.getElementById('solo-buzz-container');
                if (soloBuzz) soloBuzz.classList.remove('hidden');
            }

            if (modifierBadge && state.currentModifier !== 'normal') modifierBadge.classList.remove('hidden');
            startTimer();
        });
    }, 2000);
});

function launchBonusParticles(text) {
    const overlay = document.createElement('div');
    const isPenalty = text.includes("-");
    overlay.className = `stitch-huge-bonus ${isPenalty ? 'penalty' : 'bonus'}`;

    overlay.innerHTML = `
        <div class="huge-bonus-content">
            <span class="bonus-icon">${isPenalty ? '💣' : '🚨'}</span>
            <span class="bonus-text">${text}</span>
        </div>
    `;

    document.body.appendChild(overlay);

    if (isPenalty) {
        playTone(300, 'sawtooth', 0.8, 0.2);
    } else {
        playTone(600, 'sine', 0.5, 0.2);
        setTimeout(() => playTone(800, 'sine', 0.5, 0.2), 150);
    }

    setTimeout(() => {
        overlay.classList.add('fade-out');
        setTimeout(() => overlay.remove(), 600);
    }, 2500);
}

function displayFeedback(text, className, keepBuzzer = false) {
    bravoContainer.innerHTML = '';
    const feedback = document.createElement('div');
    feedback.className = `feedback-text ${className}`;
    feedback.innerText = text;
    bravoContainer.appendChild(feedback);

    if (state.roomRef) {
        const updateData = {
            status: 'feedback',
            feedbackMsg: text
        };
        if (keepBuzzer && lastBuzzedTeam !== null) {
            updateData.buzzerTeam = lastBuzzedTeam;
            updateData.buzzerName = state.teams[lastBuzzedTeam].name;
        }
        roomUpdate(updateData);
    }
}
window.displayFeedback = displayFeedback;

// Team Buzzers Delegation
const teamsAction = document.getElementById('teams-action');
const handleBuzz = async (idx) => {
    if (!state.soloMode && state.roomRef) {
        try { await claimBuzz(idx); } catch (error) { reportConnectionError(error); }
        return;
    }
    try {
        if (!state.isPlaying) return;
        state.isPlaying = false;
        audioPlayer.pause();
        clearInterval(state.interval);

        // UI CLEANUP IMMEDIATE
        const containers = ['solo-buzz-container', 'teams-action', 'hints'];
        containers.forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
        });
        const viz = document.querySelector('.visualizer');
        if (viz) viz.classList.add('hidden');

        lastBuzzedTeam = idx;
        if (state.timer > 25) state.speedBonusActive = true;

        if (state.soloMode && (state.gameMode === 'oral' || !state.gameMode)) {
            displayFeedback("JE VOUS ÉCOUTE... 🎤", "feedback-bravo", true);

            if (!window.startVoiceRecognition?.()) {
                showHostReview('Micro indisponible. Choisissez une proposition ou validez votre réponse.');
                showHints();
            }
            // Fallback: Show hints after a delay in oral mode in solo
            if (hintsEl) {
                if (soloOralFallbackTimeout) clearTimeout(soloOralFallbackTimeout);
                soloOralFallbackTimeout = setTimeout(() => {
                    if (!state.isPlaying && lastBuzzedTeam !== null) {
                        showHints();
                    }
                    soloOralFallbackTimeout = null;
                }, 5000);
            }
        } else {
            // Mode normal ou remote
            if (state.gameMode === 'oral' || !state.gameMode) {
                // En mode oral remote, on attend 5s avant de montrer les propositions au joueur
                if (state.roomRef) {
                    roomUpdate({ showHintsToPlayer: false });
                    setTimeout(() => {
                        // Si on est toujours en train d'attendre la réponse du buzzer
                        if (!state.isPlaying && lastBuzzedTeam !== null) {
                            roomUpdate({ showHintsToPlayer: true });
                        }
                    }, 5000);
                }
            }
            setTimeout(() => {
                victory();
            }, 1200);
        }
        playTone(440, 'triangle', 0.3);
    } catch (err) {
        console.error("Buzz Error:", err);
        state.isPlaying = false;
        displayFeedback("ERREUR BUZZ: " + err.message, "feedback-dommage");
        // victory(); // Fallback to at least show the answer
    }
};

if (teamsAction) {
    if (typeof btnSoloBuzz !== 'undefined' && btnSoloBuzz) {
        btnSoloBuzz.onclick = () => handleBuzz(0);
        btnSoloBuzz.ontouchstart = (e) => {
            e.preventDefault();
            handleBuzz(0);
        };
    }

    teamsAction.addEventListener('click', (e) => {
        const btn = e.target.closest('.team-btn');
        if (btn) {
            const idx = parseInt(btn.getAttribute('data-team'));
            handleBuzz(idx);
        }
    });

    teamsAction.addEventListener('touchstart', (e) => {
        const btn = e.target.closest('.team-btn');
        if (btn) {
            e.preventDefault();
            const idx = parseInt(btn.getAttribute('data-team'));
            handleBuzz(idx);
        }
    }, { passive: false });
}

function activateJoker(teamIdx) {
    if (!state.isPlaying) return;
    const btn = document.getElementById(`joker-${teamIdx + 1}`);
    if (!btn || btn.classList.contains('hidden') || btn.classList.contains('used')) return;

    let newVal = null;
    if (state.activeJoker === teamIdx) {
        newVal = null;
        btn.classList.remove('active');
        playTone(330, 'sine', 0.1);
    } else if (state.activeJoker === null) {
        newVal = teamIdx;
        btn.classList.add('active');
        playTone(880, 'sine', 0.1);
    }

    if (state.role === 'player' && state.roomRef) {
        roomUpdate({ activeJoker: newVal });
    }
}

function handlePlayerJoker() {
    if (!state.roomRef || state.remoteStatus !== 'playing') return;
    state.roomRef.child('activeJoker').transaction(value => value === null ? state.myTeamIdx : undefined, undefined, false).catch(reportConnectionError);
}

const handleNextOrPlay = () => {
    if (btnNext.innerText === "LANCER LE SON") {
        btnNext.classList.add('hidden');
        countdownEl.innerText = state.timer;
        countdownEl.style.fontSize = "8rem"; // Reset size

        // Restore visualizer
        const viz = document.querySelector('.visualizer');
        if (viz) viz.classList.remove('hidden');

        // Ensure solo UI is shown when sound is manually started
        if (state.soloMode) {
            const soloBuzz = document.getElementById('solo-buzz-container');
            if (soloBuzz && (state.gameMode === 'oral' || !state.gameMode)) {
                soloBuzz.classList.remove('hidden');
            }
            showHints();
        }

        audioPlayer.play().then(() => {
            state.isPlaying = true;
            startTimer();
        }).catch(err => console.error("Still blocked:", err));
        return;
    }
    nextSong();
};

btnNext.addEventListener('click', handleNextOrPlay);
btnNext.addEventListener('touchstart', (e) => { e.preventDefault(); handleNextOrPlay(); }, { passive: false });

function stopGame() {
    state.isPlaying = false;
    audioPlayer.pause();
    if (state.interval) clearInterval(state.interval);
}

function playTone(freq, type, duration, volume = 0.1) {
    if (!window.audioContext) initAudio();
    const osc = window.audioContext.createOscillator();
    const gain = window.audioContext.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, window.audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, window.audioContext.currentTime + duration);
    osc.connect(gain);
    gain.connect(window.audioContext.destination);
    osc.start();
    osc.stop(window.audioContext.currentTime + duration);
}

async function launchWheelOfFate(modifier) {
    return new Promise(resolve => {
        const modal = document.getElementById('modal-wheel');
        const reel = document.getElementById('slot-reel');
        const teamZone = document.getElementById('wheel-team-zone');
        const teamNameEl = document.getElementById('wheel-team-name');
        const spinBtn = document.getElementById('btn-spin-wheel');
        const slotWindow = document.getElementById('slot-window');

        const luckyTeamIdx = Math.floor(Math.random() * state.teamCount);
        const luckyTeamName = state.teams[luckyTeamIdx].name;
        teamNameEl.innerText = luckyTeamName.toUpperCase();

        const items = [
            { id: 'bonus1', label: 'Surprise +1 🎁' },
            { id: 'bonus3', label: 'Ultra +3 💎' },
            { id: 'double', label: 'Doubles 🔥' },
            { id: 'mystery', label: 'Mystère 🌀' },
            { id: 'fast', label: 'Chrono ⏱️' },
            { id: 'steal', label: 'Pirate 🏴‍☠️' },
            { id: 'bomb', label: 'Bombe 💣' }
        ];

        let strip = [];
        for (let i = 0; i < 20; i++) {
            const randItem = items[Math.floor(Math.random() * items.length)];
            strip.push(randItem);
        }
        const target = items.find(i => i.id === modifier);
        strip.push(target);

        reel.innerHTML = strip.map(i => `<div class="slot-item ${i.id}">${i.label}</div>`).join('');
        reel.style.transition = 'none';
        reel.style.transform = 'translateY(0)';

        slotWindow.classList.add('hidden');
        teamZone.classList.remove('hidden');
        spinBtn.classList.add('hidden');
        modal.classList.remove('hidden');

        playTone(440, 'sine', 0.2);

        const wheelExplanation = document.getElementById('wheel-explanation');
        if (wheelExplanation) wheelExplanation.classList.add('hidden');

        if (state.roomRef) {
            roomUpdate({
                status: 'wheel_waiting',
                wheelTeamIdx: luckyTeamIdx,
                wheelTeamName: luckyTeamName,
                wheelSpin: null
            });
        }

        const doSpin = () => {
            if (state.roomRef) roomUpdate({ status: 'wheel_spinning' });
            playTone(880, 'sine', 0.1);
            teamZone.classList.add('hidden');
            slotWindow.classList.remove('hidden');

            spinBtn.classList.remove('hidden');

            setTimeout(() => {
                reel.style.transition = 'transform 2.5s cubic-bezier(0.1, 0, 0.1, 1)';
                const offset = (strip.length - 1) * 120;
                reel.style.transform = `translateY(-${offset}px)`;

                // Son caractéristique de la roue (tics décélérés)
                const playWheelTics = () => {
                    let tics = 0;
                    const totalTics = 35;
                    const startTime = Date.now();

                    const nextTic = () => {
                        if (tics >= totalTics) return;

                        // Déclenchement d'un son court
                        playTone(700 + (tics * 10), 'sine', 0.03, 0.04);
                        tics++;

                        // Calcul du délai suivant (plus lent à la fin)
                        let delay = 30 + Math.pow(tics / totalTics, 3) * 350;
                        setTimeout(nextTic, delay);
                    };
                    nextTic();
                };
                playWheelTics();
            }, 50);

            setTimeout(() => {
                playTone(880, 'sine', 0.5, 0.15);

                if (wheelExplanation) {
                    const modifierData = {
                        bonus1: { emoji: '🎁', title: '+1 POINT BONUS', desc: 'Le gagnant de cette manche reçoit 1 point supplémentaire !', cls: 'wheel-expl-bonus1' },
                        bonus3: { emoji: '💎', title: 'ULTRA BONUS +3 PTS', desc: 'INCROYABLE ! Le vainqueur remporte 3 points en prime !', cls: 'wheel-expl-bonus3' },
                        double: { emoji: '🔥', title: 'POINTS DOUBLÉS', desc: 'Les points de cette manche sont multipliés par 2 !', cls: 'wheel-expl-double' },
                        mystery: { emoji: '🌀', title: 'MYSTÈRE SONORE', desc: 'La chanson sera jouée à vitesse modifiée… Bonne chance !', cls: 'wheel-expl-mystery' },
                        fast: { emoji: '⏱️', title: 'CHRONO DE LA MORT', desc: 'Seulement 10 secondes pour trouver ! Réfléchissez vite !', cls: 'wheel-expl-fast' },
                        steal: { emoji: '🏴‍☠️', title: 'MODE PIRATE', desc: 'Le gagnant vole 1 point à chaque autre équipe !', cls: 'wheel-expl-steal' },
                        bomb: { emoji: '💣', title: 'LA BOMBE', desc: 'Danger ! Une mauvaise réponse fait perdre 3 points !', cls: 'wheel-expl-bomb' }
                    };
                    const md = modifierData[modifier] || { emoji: '🎲', title: modifier.toUpperCase(), desc: '', cls: '' };
                    wheelExplanation.className = `wheel-explanation-text ${md.cls}`;
                    wheelExplanation.innerHTML = `
                        <div class="wheel-expl-emoji">${md.emoji}</div>
                        <div class="wheel-expl-title">${md.title}</div>
                        <div class="wheel-expl-desc">${md.desc}</div>
                    `;
                    wheelExplanation.classList.remove('hidden');
                }

                setTimeout(() => {
                    modal.classList.add('hidden');
                    if (wheelExplanation) wheelExplanation.classList.add('hidden');
                    if (state.roomRef) {
                        roomUpdate({ status: 'loading', wheelTeamIdx: null, wheelTeamName: null, wheelSpin: null });
                    }
                    if (state.roomRef) state.roomRef.child('wheelSpin').off('value', wheelSpinListener);
                    resolve();
                }, 4000);
            }, 2700);
        };

        const wheelSpinListener = (snap) => {
            if (snap.val() === true) {
                state.roomRef.child('wheelSpin').off('value', wheelSpinListener);
                doSpin();
            }
        };
        if (state.roomRef) {
            state.roomRef.child('wheelSpin').on('value', wheelSpinListener);
        } else {
            spinBtn.classList.remove('hidden');
            spinBtn.onclick = () => {
                state.roomRef && state.roomRef.child('wheelSpin').off('value', wheelSpinListener);
                doSpin();
            };
        }
    });
}

function showResults() {
    showScreen('results');
    audioPlayer.pause();
    if (state.interval) clearInterval(state.interval);

    revealCard.classList.add('hidden');

    // Hide song counter
    const songCounter = document.getElementById('song-counter');
    if (songCounter) songCounter.classList.add('hidden');

    const winnerLabelEl = document.querySelector('.winner-label');
    const winnerNameEl = document.getElementById('winner-name');
    const winnerMsgEl = document.getElementById('winner-message');
    const comfortMsgEl = document.getElementById('comfort-message');
    const podiumContainer = document.getElementById('final-podium');

    podiumContainer.innerHTML = '';

    if (state.soloMode) {
        // ---- SOLO MODE RECAP ----
        const sessionCount = state.round; // Use round count for this specific session
        const correct = state.soloCorrect;
        const errors = state.soloErrors || 0;
        const finalScore = state.teams[0] ? state.teams[0].score : 0;
        const percent = sessionCount > 0 ? Math.min(100, Math.round((correct / sessionCount) * 100)) : 0;
        const appreciation = percent >= 85 ? 'EXCELLENT'
            : percent >= 60 ? 'BIEN JOUE'
                : percent >= 30 ? 'PAS MAL'
                    : 'A REJOUER';


        let trophySVG = '<svg viewBox="0 0 576 512" style="width:120px;height:120px;fill:gold;filter:drop-shadow(0 0 20px rgba(255,215,0,0.6));"><path d="M400 0H176c-26.5 0-48 21.5-48 48v48H48c-26.5 0-48 21.5-48 48v80c0 53 43 96 96 96h27.1c11.1 43.1 41.2 78.4 80.9 92.6V448h-16c-17.7 0-32 14.3-32 32s14.3 32 32 32h144c17.7 0 32-14.3 32-32s-14.3-32-32-32h-16v-35.4c39.7-14.2 69.8-49.5 80.9-92.6H480c53 0 96-43 96-96v-80c0-26.5-21.5-48-48-48h-80V48c0-26.5-21.5-48-48-48zM96 224c-17.7 0-32-14.3-32-32v-48h64v113.1c-18.7-8.8-32-28-32-53.1zm384-32c0 17.7-14.3 32-32 32-18.7 25-32 44.3-32 53.1V144h64v48z"/></svg>';
        if (percent < 30) trophySVG = '<span style="font-size:8rem;">🎵</span>';
        else if (percent < 60) trophySVG = '<span style="font-size:8rem;">🎤</span>';
        else if (percent < 85) trophySVG = '<span style="font-size:8rem;">🔥</span>';
        else if (percent < 100) trophySVG = '<span style="font-size:8rem;">⭐</span>';

        if (winnerLabelEl) winnerLabelEl.textContent = 'RESULTATS';
        winnerNameEl.style.display = 'none';
        ['solo-trophy-el', 'solo-appre-el'].forEach(function (id) {
            var el = document.getElementById(id); if (el) el.remove();
        });
        var tEl = document.createElement('div');
        tEl.id = 'solo-trophy-el';
        tEl.className = 'solo-trophy';
        tEl.innerHTML = trophySVG;
        winnerNameEl.parentNode.insertBefore(tEl, winnerNameEl);

        var aEl = document.createElement('div');
        aEl.id = 'solo-appre-el';
        aEl.style.cssText = 'font-size:3.2rem;font-weight:950;background:linear-gradient(to bottom, #fff, var(--primary));-webkit-background-clip:text;-webkit-text-fill-color:transparent;letter-spacing:4px;text-align:center;text-shadow:0 0 30px rgba(244,37,175,0.3);margin-bottom:15px;text-transform:uppercase;animation:apprePulse 2s infinite ease-in-out;';
        aEl.textContent = appreciation;
        winnerNameEl.parentNode.insertBefore(aEl, winnerNameEl);

        var msgCorrect = correct > 1 ? correct + ' bonnes réponses' : correct + ' bonne réponse';
        var msgErrors = errors > 1 ? errors + ' erreurs' : errors + ' erreur';
        var msgTotal = sessionCount > 1 ? sessionCount + ' chansons' : sessionCount + ' chanson';
        winnerMsgEl.innerHTML = '<div style="font-size:1.8rem;font-weight:700;color:white;text-align:center;">' + msgCorrect + ' sur ' + msgTotal + '</div>'
            + '<div style="font-size:1.4rem;color:var(--secondary);font-weight:800;margin-top:10px;text-align:center;text-shadow:0 0 10px rgba(0,242,254,0.3);">SCORE FINAL : ' + finalScore + ' PTS (' + percent + '%)</div>'
            + '<div style="font-size:1.1rem;color:rgba(255,255,255,0.82);font-weight:700;margin-top:8px;text-align:center;">' + msgErrors + '</div>';

        // Progress bar
        const progressItem = document.createElement('div');
        progressItem.style.cssText = 'width:100%; margin:10px 0; background:rgba(255,255,255,0.1); border-radius:20px; height:16px; overflow:hidden;';
        progressItem.innerHTML = `<div style="width:0%; height:100%; background:linear-gradient(90deg, var(--primary), var(--secondary)); border-radius:20px; transition:width 1.2s ease;"></div>`;
        podiumContainer.appendChild(progressItem);
        // Animate bar after a tick
        setTimeout(() => { const bar = progressItem.querySelector('div'); if (bar) bar.style.width = percent + '%'; }, 100);

        if (comfortMsgEl) {
            if (percent === 100) {
                comfortMsgEl.innerText = '🎉 Score parfait ! Tu es incollable !';
            } else if (percent >= 70) {
                comfortMsgEl.innerText = '💪 Belle performance ! Tu maîtrises bien tes classiques.';
            } else {
                comfortMsgEl.innerText = '🎵 L’entraînement paie ! Rejoue pour améliorer ton score.';
            }
        }
    } else {
        // ---- MULTI-JOUEUR ----
        // Restaurer le h1
        winnerNameEl.style.display = '';
        ['solo-trophy-el', 'solo-appre-el'].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) el.remove();
        });
        const activeTeams = state.teams.slice(0, state.teamCount);
        const sorted = [...activeTeams].sort((a, b) => b.score - a.score);
        const winner = sorted[0];

        if (winnerLabelEl) winnerLabelEl.textContent = 'VICTOIRE';
        winnerNameEl.innerHTML = `
            <div class="results-stitch-tag">QUIZZY 2026</div>
            <div class="results-round-info">FIN DE SESSION</div>
            <h2 style="font-size: 4rem; color: white; margin-top: 20px;">${QuizUtils.escapeHTML(winner.name.toUpperCase())}</h2>
        `;
        winnerMsgEl.innerHTML = `<div style="font-size: 2.5rem; font-weight: 900; color: white;">FÉLICITATIONS !</div>`;

        sorted.forEach((team, index) => {
            const podiumItem = document.createElement('div');
            podiumItem.className = `podium-item rank-${index + 1}`;
            podiumItem.innerHTML = `
                <div class="podium-rank">#${index + 1}</div>
                <div class="podium-bar">
                    <div class="podium-name">${QuizUtils.escapeHTML(team.name)}</div>
                    <div class="podium-pts">${team.score} PTS</div>
                </div>
            `;
            podiumContainer.appendChild(podiumItem);
        });

        const losers = sorted.slice(1);
        if (losers.length > 0 && comfortMsgEl) {
            comfortMsgEl.innerText = `Pas de panique ${losers[losers.length - 1].name}, la prochaine fois sera la bonne ! 😉`;
        } else if (comfortMsgEl) {
            comfortMsgEl.innerText = '';
        }

        if (state.roomRef) {
            roomUpdate({
                status: 'finished',
                scores: activeTeams.map(t => ({ name: t.name, score: t.score }))
            });
        }
    }
}

function restartGame() {
    state.teams.forEach(t => t.score = 0);
    state.round = 0;
    state.soloCorrect = 0;     // Reset compteur de bonnes reponses
    state.soloErrors = 0;
    state.failedSongs = [];    // Reset les chansons qui ont echoue
    // NE PAS reset playedSongs : on garde la liste des chansons dejà jouees
    // pour avoir des chansons differentes a chaque session sur la meme playlist.
    // Elles se resetteront automatiquement dans nextSong quand la playlist est epuisee.
    state.jokers = [true, true, true, true];
    document.querySelectorAll('.joker-btn').forEach(btn => btn.classList.remove('used', 'active'));
    updateScores();
    if (state.soloMode || state.role === 'host') {
        showScreen('themes');
    } else {
        showScreen('role'); // Use 'role' which is the correct screen ID for the landing page
    }
}

window.restartGame = restartGame;
window.handlePlayerJoker = handlePlayerJoker;
window.activateJoker = activateJoker;
