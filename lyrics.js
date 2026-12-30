/**
 * MANCHE PAROLES - paroles à trous affichées sur l'écran de révélation.
 * Source : LRCLIB (gratuit, sans clé, CORS ouvert). Les paroles ne sont gardées
 * que si le titre ET l'artiste renvoyés correspondent exactement à la chanson jouée.
 */
(function () {
    const CACHE_KEY = 'quiz-lyrics-cache-v1';
    const GUESS_MS = 5000;   // temps pour trouver les mots
    const REVEAL_MS = 3500;  // temps d'affichage de la réponse

    let cache = {};
    try { cache = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch { }
    const saveCache = () => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { } };
    const keyOf = (song) => JSON.stringify([song.artist, song.title]);
    const pending = {};

    // Le « - suffixe » n'est ignoré que s'il s'agit d'une mention technique (Remastered, From…)
    const TECH_SUFFIX = /\s[-–—]\s(?=[^-–—]*\b(remaster|version|edit|mix|mono|stereo|from|bande originale|soundtrack|g[ée]n[ée]rique|extrait|single|radio|live)\w*)[^]*$/i;
    const norm = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[\(\[].*?[\)\]]/g, ' ').replace(TECH_SUFFIX, '').replace(/&/g, ' and ').replace(/[^a-z0-9]/g, '');
    const mainArtist = (v) => String(v || '').split(/\s+(?:ft\.?|feat\.?|featuring|x|avec|with)\s+|\s*[&,\/+]\s*/i)[0];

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
        if (pending[key]) return pending[key];
        pending[key] = (async () => {
            const enc = encodeURIComponent;
            const tries = [
                `artist_name=${enc(mainArtist(song.artist))}&track_name=${enc(song.title)}`,
                `q=${enc(song.artist + ' ' + song.title)}`
            ];
            let lines = null;
            for (const params of tries) {
                let list = [];
                try { list = await lrclib(params); } catch { list = []; }
                const hit = list.find(x => !x.instrumental && x.plainLyrics &&
                    titleOk(x.trackName, song.title) && artistOk(x.artistName, song.artist, song.aliases));
                if (hit) { lines = cleanLines(hit.plainLyrics); break; }
            }
            cache[key] = { lines, savedAt: Date.now() };
            saveCache();
            delete pending[key];
            return lines;
        })();
        return pending[key];
    }

    // Choisit 4 lignes consécutives du même couplet. La 4e (celle à trous) doit faire
    // 4 à 12 mots, sans chiffre. On privilégie le refrain (ligne répétée), plus souvent dans l'extrait.
    function pickBlock(lines) {
        if (!lines) return null;
        const counts = {};
        lines.forEach(l => { if (l) counts[norm(l)] = (counts[norm(l)] || 0) + 1; });
        const wordsOf = (l) => l.split(/\s+/).filter(Boolean);
        const good = [];
        for (let i = 0; i + 3 < lines.length; i++) {
            const block = lines.slice(i, i + 4);
            if (block.some(l => !l || wordsOf(l).length < 2)) continue;
            const last = wordsOf(block[3]);
            if (last.length < 4 || last.length > 12 || /\d/.test(block[3])) continue;
            if (new Set(block.map(norm)).size < 3) continue; // évite 4 fois la même ligne
            good.push({ block, chorus: counts[norm(block[3])] >= 2 });
        }
        if (!good.length) return null;
        const pool = good.some(g => g.chorus) ? good.filter(g => g.chorus) : good;
        return pool[Math.floor(Math.random() * pool.length)].block;
    }

    let queue = Promise.resolve();
    let timers = [];
    let activeUntil = 0;
    const el = () => document.getElementById('lyrics-bonus');
    const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

    function hide() {
        timers.forEach(clearTimeout); timers = [];
        activeUntil = 0;
        const box = el();
        if (box) { box.classList.add('hidden'); box.innerHTML = ''; box.closest('#reveal-card')?.classList.remove('with-lyrics'); }
    }

    function render(block) {
        const box = el();
        if (!box) return false;
        const words = block[3].split(/\s+/).filter(Boolean);
        const first = words[0], last = words[words.length - 1], middle = words.slice(1, -1);
        const gaps = middle.map(w => `<span class="lyr-gap" style="min-width:${Math.max(2, w.length) * 0.55}em"></span>`).join(' ');
        box.innerHTML = `
            <div class="lyr-head"><span class="lyr-badge">MANCHE PAROLES</span><span class="lyr-count">${middle.length} mot${middle.length > 1 ? 's' : ''} à trouver</span></div>
            ${block.slice(0, 3).map(l => `<div class="lyr-line">${esc(l)}</div>`).join('')}
            <div class="lyr-line lyr-target">${esc(first)} ${gaps} ${esc(last)}</div>
            <div class="lyr-bar"><i></i></div>`;
        box.classList.remove('hidden');
        box.closest('#reveal-card')?.classList.add('with-lyrics');
        const bar = box.querySelector('.lyr-bar i');
        requestAnimationFrame(() => { bar.style.transition = `width ${GUESS_MS}ms linear`; bar.style.width = '0%'; });
        timers.push(setTimeout(() => {
            const target = box.querySelector('.lyr-target');
            if (target) target.innerHTML = `${esc(first)} <span class="lyr-answer">${middle.map(esc).join(' ')}</span> ${esc(last)}`;
            box.querySelector('.lyr-count').textContent = 'Réponse';
            box.querySelector('.lyr-bar')?.remove();
        }, GUESS_MS));
        activeUntil = Date.now() + GUESS_MS + REVEAL_MS;
        return true;
    }

    // Case à cocher « Manche paroles » sur l'écran des thèmes
    document.addEventListener('DOMContentLoaded', () => {
        const box = document.getElementById('check-lyrics-bonus');
        if (!box) return;
        box.checked = localStorage.getItem('quiz-lyrics-bonus') !== 'off';
        box.addEventListener('change', () => localStorage.setItem('quiz-lyrics-bonus', box.checked ? 'on' : 'off'));
    });

    window.LyricsBonus = {
        enabled() { return localStorage.getItem('quiz-lyrics-bonus') !== 'off'; },
        // Préchargement en file (une requête à la fois) pour ne pas saturer LRCLIB
        prefetch(song) {
            if (!song || !this.enabled()) return;
            queue = queue.then(() => fetchLyrics(song)).catch(() => { });
        },
        // N'affiche la manche que si les paroles vérifiées sont déjà disponibles (aucune attente réseau).
        show(song) {
            hide();
            if (!song || !this.enabled()) return false;
            const entry = cache[keyOf(song)];
            const block = entry && pickBlock(entry.lines);
            return block ? render(block) : false;
        },
        hide,
        remainingMs() { return Math.max(0, activeUntil - Date.now()); },
        _internals: { fetchLyrics, pickBlock, cleanLines, titleOk, artistOk }
    };
})();
