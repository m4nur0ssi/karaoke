/**
 * MODE « TROUVER LES PAROLES »
 * Pendant l'extrait, on affiche 3 lignes de paroles complètes et une 4e ligne dont seuls
 * le premier et le dernier mot sont visibles. Il faut retrouver les mots manquants.
 * Source : LRCLIB (gratuit, sans clé). Les paroles ne sont gardées que si le titre ET
 * l'artiste renvoyés correspondent exactement à la chanson jouée.
 */
(function () {
    const CACHE_KEY = 'quiz-lyrics-cache-v1';
    const KIND_KEY = 'quiz-kind';
    const MIN_MISSING = 3, MAX_MISSING = 8;

    let cache = {};
    try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch { }
    const saveCache = () => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { } };
    const keyOf = (song) => JSON.stringify([song.artist, song.title]);
    const pendingLyrics = {};
    const puzzles = new Map();

    // Le « - suffixe » n'est ignoré que s'il s'agit d'une mention technique (Remastered, From…)
    const TECH_SUFFIX = /\s[-–—]\s(?=[^-–—]*\b(remaster|version|edit|mix|mono|stereo|from|bande originale|soundtrack|g[ée]n[ée]rique|extrait|single|radio|live)\w*)[^]*$/i;
    const norm = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[\(\[].*?[\)\]]/g, ' ').replace(TECH_SUFFIX, '').replace(/\b(?:part|partie|pt)\b\.?/g, 'pt')
        .replace(/&/g, ' and ').replace(/[^a-z0-9]/g, '');
    const mainArtist = (v) => String(v || '').split(/\s+(?:ft\.?|feat\.?|featuring|x|avec|with)\s+|\s*[&,\/+]\s*/i)[0];
    const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const wordsOf = (l) => l.split(/\s+/).filter(Boolean);

    function titleOk(res, exp) { const a = norm(res), b = norm(exp); return !!a && !!b && a === b; }
    function artistOk(res, exp, aliases) {
        const r = norm(res), rMain = norm(mainArtist(res));
        return [exp, ...(aliases || [])].some(name => {
            const e = norm(mainArtist(name));
            return !!e && !!r && (rMain === e || (e.length >= 3 && r.includes(e)));
        });
    }

    // Nettoyage : retire balises [Refrain], ad-libs entre parenthèses, espaces en trop.
    function cleanLines(text) {
        return String(text || '').split('\n').map(line => line
            .replace(/\[[^\]]*\]/g, '')
            .replace(/\([^)]*\)/g, '')
            .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
            .replace(/\s+([,.!?;:])/g, '$1')
            .replace(/\s{2,}/g, ' ')
            .replace(/^[\s,.;:-]+|[\s,;:-]+$/g, '')
            .trim());
    }

    async function lrclib(params) {
        for (let i = 0; i < 3; i++) {
            const res = await fetch(`https://lrclib.net/api/search?${params}`);
            if (res.status === 429) { await new Promise(r => setTimeout(r, 2000 * (i + 1))); continue; }
            if (!res.ok) return [];
            const data = await res.json();
            return Array.isArray(data) ? data : [];
        }
        return [];
    }

    async function fetchLyrics(song) {
        const key = keyOf(song);
        if (cache[key] !== undefined && Date.now() - (cache[key].savedAt || 0) < 30 * 86400000) return cache[key].lines;
        if (pendingLyrics[key]) return pendingLyrics[key];
        pendingLyrics[key] = (async () => {
            const enc = encodeURIComponent;
            const tries = [
                `artist_name=${enc(mainArtist(song.artist))}&track_name=${enc(song.title)}`,
                `q=${enc(song.artist + ' ' + song.title)}`
            ];
            let lines = null, networkFailed = false;
            for (const params of tries) {
                let list = [];
                try { list = await lrclib(params); } catch { networkFailed = true; }
                const hit = list.find(x => !x.instrumental && x.plainLyrics &&
                    titleOk(x.trackName, song.title) && artistOk(x.artistName, song.artist, song.aliases));
                if (hit) { lines = cleanLines(hit.plainLyrics); break; }
            }
            // Une panne réseau ne doit pas être mémorisée comme « pas de paroles »
            if (lines || !networkFailed) { cache[key] = { lines, savedAt: Date.now() }; saveCache(); }
            delete pendingLyrics[key];
            return lines;
        })();
        return pendingLyrics[key];
    }

    // Construit une question : 3 lignes complètes + 1 ligne à trous, et 3 fausses propositions
    // prises ailleurs dans la même chanson (même nombre de mots, à ±1).
    function buildPuzzle(lines) {
        if (!lines) return null;
        const counts = {};
        lines.forEach(l => { if (l) counts[norm(l)] = (counts[norm(l)] || 0) + 1; });
        const good = [];
        for (let i = 0; i + 3 < lines.length; i++) {
            const block = lines.slice(i, i + 4);
            if (block.some(l => !l || wordsOf(l).length < 2)) continue;
            const w = wordsOf(block[3]);
            const missing = w.length - 2;
            if (missing < MIN_MISSING || missing > MAX_MISSING || /\d/.test(block[3])) continue;
            if (new Set(block.map(norm)).size < 4) continue; // pas de ligne répétée dans le bloc
            good.push({ i, block, chorus: counts[norm(block[3])] >= 2 });
        }
        if (!good.length) return null;
        // On essaie d'abord les refrains (plus de chances de coïncider avec l'extrait)
        const shuffled = (a) => a.sort(() => Math.random() - 0.5);
        const ordered = [...shuffled(good.filter(g => g.chorus)), ...shuffled(good.filter(g => !g.chorus))];
        for (const g of ordered) {
            const w = wordsOf(g.block[3]);
            const missing = w.slice(1, -1);
            const target = missing.join(' ');
            const taken = new Set([norm(target)]);
            const pool = [];
            lines.forEach((l, idx) => {
                if (!l || (idx >= g.i && idx < g.i + 4)) return;
                const lw = wordsOf(l);
                if (lw.length - 2 < MIN_MISSING || lw.length - 2 > MAX_MISSING || /\d/.test(l)) return;
                pool.push(lw.slice(1, -1));
            });
            const pick = (tolerance) => {
                const out = [];
                for (const cand of shuffled(pool)) {
                    if (out.length >= 3) break;
                    if (Math.abs(cand.length - missing.length) > tolerance) continue;
                    const key = norm(cand.join(' '));
                    if (!key || taken.has(key)) continue;
                    taken.add(key); out.push(cand.join(' '));
                }
                return out;
            };
            let decoys = pick(1);
            if (decoys.length < 3) decoys = decoys.concat(pick(3)).slice(0, 3);
            if (decoys.length < 3) continue;
            return { lines: g.block.slice(0, 3), first: w[0], last: w[w.length - 1], missing, target, decoys };
        }
        return null;
    }

    function renderLines(puzzle, revealed) {
        const gaps = revealed
            ? `<span class="lyr-answer">${puzzle.missing.map(esc).join(' ')}</span>`
            : puzzle.missing.map(w => `<span class="lyr-gap" style="min-width:${Math.max(2, w.length) * 0.55}em"></span>`).join(' ');
        return `${puzzle.lines.map(l => `<div class="lyr-line">${esc(l)}</div>`).join('')}
            <div class="lyr-line lyr-target">${esc(puzzle.first)} ${gaps} ${esc(puzzle.last)}</div>`;
    }

    function render(el, puzzle, revealed) {
        if (!el || !puzzle) return;
        const n = puzzle.missing.length;
        el.innerHTML = `
            <div class="lyr-head"><span class="lyr-badge">TROUVEZ LES PAROLES</span><span class="lyr-count">${revealed ? 'Réponse' : `${n} mots manquants`}</span></div>
            ${renderLines(puzzle, revealed)}`;
        el.classList.remove('hidden');
    }

    let queue = Promise.resolve();

    window.LyricsMode = {
        isLyrics() { return localStorage.getItem(KIND_KEY) === 'lyrics'; },
        setKind(kind) { try { localStorage.setItem(KIND_KEY, kind === 'lyrics' ? 'lyrics' : 'artist'); } catch { } },
        // Retourne la question (ou null si aucune parole vérifiée n'existe pour cette chanson)
        async puzzle(song) {
            const key = keyOf(song);
            if (puzzles.has(key)) return puzzles.get(key);
            const lines = await fetchLyrics(song);
            const p = buildPuzzle(lines);
            puzzles.set(key, p);
            return p;
        },
        // File d'attente : une requête LRCLIB à la fois pour ne pas être bloqué (erreur 429)
        puzzleQueued(song) {
            const run = queue.then(() => this.puzzle(song));
            queue = run.catch(() => { });
            return run;
        },
        // Données allégées envoyées aux téléphones (jamais la réponse)
        publicData(puzzle) {
            return puzzle ? { lines: puzzle.lines, first: puzzle.first, last: puzzle.last, n: puzzle.missing.length } : null;
        },
        showQuestion(puzzle) {
            render(document.getElementById('lyrics-play'), puzzle, false);
            document.getElementById('screen-game')?.classList.add('lyrics-on');
        },
        showAnswer(puzzle) {
            const box = document.getElementById('lyrics-bonus');
            if (!box || !puzzle) return;
            render(box, puzzle, true);
            box.closest('#reveal-card')?.classList.add('with-lyrics');
        },
        hide() {
            ['lyrics-play', 'lyrics-bonus'].forEach(id => {
                const el = document.getElementById(id);
                if (el) { el.classList.add('hidden'); el.innerHTML = ''; }
            });
            document.getElementById('reveal-card')?.classList.remove('with-lyrics');
            document.getElementById('screen-game')?.classList.remove('lyrics-on');
        },
        _internals: { buildPuzzle, cleanLines, titleOk, artistOk, norm }
    };

    // Sélecteur « Que cherche-t-on ? » sur l'écran des thèmes
    document.addEventListener('DOMContentLoaded', () => {
        const buttons = document.querySelectorAll('.kind-btn');
        const apply = () => {
            const kind = window.LyricsMode.isLyrics() ? 'lyrics' : 'artist';
            buttons.forEach(b => {
                const on = b.getAttribute('data-kind') === kind;
                b.classList.toggle('active', on);
                b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            const info = document.getElementById('kind-info');
            if (info) info.textContent = kind === 'lyrics' ? '📝 Jeu : trouver les paroles' : '🎵 Jeu : trouver l\'artiste';
        };
        buttons.forEach(b => b.addEventListener('click', () => { window.LyricsMode.setKind(b.getAttribute('data-kind')); apply(); }));
        apply();
    });
})();
