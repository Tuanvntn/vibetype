/* Chế độ "Học từ": lượt 5 từ, 3 mức che chữ, lưu tiến độ.
   Nạp file này SAU đoạn <script> chính của app. */
(() => {
    // Dùng đúng danh sách 3000 từ trong words-data.js (bỏ danh sách cứng cũ trong index.html)
    if (Array.isArray(window.VOCAB_3000) && window.VOCAB_3000.length > 0) {
        VOCABULARY_DB.length = 0;
        VOCABULARY_DB.push(...window.VOCAB_3000.map(x => ({ w: x.w, ipa: x.ipa || '', m: x.m, c: x.c })));
    }
    const KEY = 'vibetype_history';
    let session = null;   // null = đang chơi "Luyện phím" như cũ
    let lastWords = [];
    console.log('learn-mode v4 đã nạp');

    // Thanh tiến độ: mỗi từ cần gõ đúng 3 lần (3 mức) mới tính là thuộc
    const bar = document.createElement('div');
    bar.className = 'fixed left-1/2 -translate-x-1/2 top-24 z-30 flex flex-wrap gap-2 justify-center pointer-events-none text-xs hidden';
    document.body.appendChild(bar);
    function renderBar() {
        const on = session && (gameState.status === 'playing' || gameState.status === 'paused');
        bar.classList.toggle('hidden', !on);
        if (!on) return;
        bar.innerHTML = session.map(i => {
            const done = Math.min(i.level - 1, 3);
            return `<span class="px-2 py-1 rounded-full bg-slate-900/90 border border-slate-700 text-slate-200">
                ${i.data.m.split(',')[0]} <span class="text-cyan-400">${'●'.repeat(done)}${'○'.repeat(3 - done)}</span></span>`;
        }).join('');
    }

    const readHistory = () => {
        try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
    };
    const saveWord = (item) => {
        const h = readHistory();
        h[item.data.w] = { muc: item.level, soLanSai: item.errors, ngayHoc: Date.now() };
        try { localStorage.setItem(KEY, JSON.stringify(h)); } catch (e) {}
    };

    // Chọn 5 từ: tối đa 2 từ cũ hay sai, còn lại là từ mới, ưu tiên từ ngắn
    function pickWords() {
        const h = readHistory();
        const inCat = VOCABULARY_DB.filter(x => /^[a-z]+$/i.test(x.w) &&
            (gameState.category === 'all' || x.c === gameState.category));
        const old = shuffleArray(inCat.filter(x => h[x.w] && h[x.w].soLanSai > 0)).slice(0, 2);
        const fresh = shuffleArray(inCat.filter(x => !h[x.w]));
        const short = fresh.filter(x => x.w.length <= 6);
        const withEx = fresh.filter(x => (window.EXAMPLES || {})[x.w]);
        const picked = [];
        for (const x of [...old, ...withEx, ...short, ...fresh, ...shuffleArray(inCat)]) {
            if (picked.length === 5) break;
            // Mỗi từ một chữ cái đầu khác nhau để khóa mục tiêu không nhầm
            if (!picked.some(p => p.w[0].toLowerCase() === x.w[0].toLowerCase())) picked.push(x);
        }
        return picked;
    }

    function startLearn(words) {
        baseStart();
        lastWords = words || pickWords();
        const h = readHistory();
        session = lastWords.map(data => ({
            data,
            level: 1,
            errors: 0,
            wrongNow: false,
            oldErrors: h[data.w] ? h[data.w].soLanSai : 0
        }));
        document.getElementById('learnEnd')?.remove();
    }

    const find = (word) => session && session.find(i => i.data.w === word);

    function levelDown(item) {
        item.level = Math.max(1, item.level - 1);
        item.errors++;
        item.wrongNow = false;
        saveWord(item);
    }

    // ---- Che chữ theo mức ----
    const baseRender = renderWordLettersHTML;
    renderWordLettersHTML = (word, typed) => {
        const item = find(word);
        if (!item || item.level === 1) return baseRender(word, typed);
        return [...word].map((ch, i) => {
            if (i < typed.length) return `<span class="text-cyan-400">${ch}</span>`;
            const show = item.level === 2 ? i % (item.hint ? 2 : 3) === 0 : item.hint && i === 0;
            return `<span class="text-slate-100">${show ? ch : '_'}</span>`;
        }).join(' ');
    };

    // ---- Sinh từ: tối đa 2 thẻ, xoay vòng trong 5 từ ----
    const baseSpawn = spawnWord;
    spawnWord = () => {
        if (!session) return baseSpawn();
        if (gameState.activeWords.length >= 2) return;
        const i = session.findIndex(it => it.level <= 3 &&
            !gameState.activeWords.some(a => a.data.w === it.data.w));
        if (i === -1) return;
        const [item] = session.splice(i, 1);
        session.push(item);

        const basePick = getNextWordFromPool;
        getNextWordFromPool = () => item.data;
        baseSpawn();
        getNextWordFromPool = basePick;

        gameState.activeWords[gameState.activeWords.length - 1].speed *= 0.6;
        item.wrongNow = false;
        item.hint = false;
        if (item.level === 1) soundEngine.speak(item.data);
    };

    // ---- Ghi nhận gõ sai ----
    const baseKey = handleKeyInput;
    handleKeyInput = (key) => {
        const locked = gameState.activeWords.find(a => a.id === gameState.lockedWordId);
        const wrong = gameState.totalKeystrokes - gameState.correctKeystrokes;
        baseKey(key);
        if (locked && gameState.totalKeystrokes - gameState.correctKeystrokes > wrong) {
            const item = find(locked.data.w);
            if (item) item.wrongNow = true;
        }
    };

    // ---- Lên mức / lùi mức ----
    const baseComplete = completeWord;
    completeWord = (wordObj) => {
        const item = find(wordObj.data.w);
        const before = item ? item.level : 0;
        if (item) {
            if (item.wrongNow && item.level > 1) levelDown(item);
            else {
                if (item.hint && item.level === 3) item.helped = true;   // thuộc nhưng cần gợi ý
                item.level++;              // 4 = đã thuộc
                saveWord(item);
            }
        }
        baseComplete(wordObj);
        const finished = item && session.every(it => it.level > 3);
        const first = item && before === 1 && item.level === 2 && !item.exShown;
        if (first) item.exShown = true;
        // true = hiện ví dụ sau MỖI lần gõ xong; false = chỉ lần đầu và khi đã thuộc
        const SHOW_EVERY_TIME = true;
        if (item && (SHOW_EVERY_TIME || first || item.level > 3)) showExample(item, () => { if (finished) showEnd(); });
        else if (finished) showEnd();
    };

    // ---- Câu ví dụ sau khi gõ xong một từ ----
    function speakSentence(text) {
        if (!('speechSynthesis' in window)) return;
        try {
            speechSynthesis.cancel();
            const u = new SpeechSynthesisUtterance(text);
            u.lang = 'en-US';
            u.rate = soundEngine.speechRate;
            const v = soundEngine.voices.find(x => x.voiceURI === soundEngine.selectedVoiceURI);
            if (v) u.voice = v;
            speechSynthesis.speak(u);
        } catch (e) {}
    }

    function showExample(item, done) {
        const ex = (window.EXAMPLES || {})[item.data.w];
        if (!ex) { done(); return; }
        const [en, vi] = ex;
        gameState.status = 'paused';
        gameState.lastPauseTime = performance.now();

        const box = document.createElement('div');
        box.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85';
        const marked = en.replace(new RegExp('\\b(' + item.data.w + '\\w*)', 'i'), '<b class="text-cyan-300">$1</b>');
        box.innerHTML = `
            <div class="glass-panel w-full max-w-md rounded-3xl p-6 text-center">
                <div class="text-xs uppercase tracking-wider text-slate-400 mb-1">Ví dụ</div>
                <div class="font-mono-code text-lg font-bold mb-3">${item.data.w} <span class="text-slate-400 text-sm">${item.data.ipa || ''}</span></div>
                <p class="text-lg leading-snug mb-2">${marked}</p>
                <p class="text-sm text-emerald-300 mb-5">${vi}</p>
                <button data-a="say" class="btn-vibe w-full py-2.5 mb-2 rounded-xl bg-slate-800">Nghe câu</button>
                <button data-a="go" class="btn-vibe w-full py-3 rounded-xl bg-cyan-600 font-bold">Tiếp tục (Enter)</button>
            </div>`;

        const timer = setTimeout(() => { if (soundEngine.ttsEnabled) speakSentence(en); }, 900);
        const onKey = (e) => {
            if (['Enter', ' ', 'Escape'].includes(e.key)) {
                e.preventDefault();
                e.stopPropagation();
                close();
            }
        };
        function close() {
            clearTimeout(timer);
            window.removeEventListener('keydown', onKey, true);
            box.remove();
            if ('speechSynthesis' in window) speechSynthesis.cancel();
            gameState.pausedDuration += performance.now() - gameState.lastPauseTime;
            gameState.lastFrameTime = performance.now();
            gameState.status = 'playing';
            done();
            focusMobileInput();
        }
        box.onclick = (e) => {
            if (e.target.dataset.a === 'say') speakSentence(en);
            if (e.target.dataset.a === 'go') close();
        };
        window.addEventListener('keydown', onKey, true);
        document.body.appendChild(box);
    }

    // Đang học thì chạm đáy không mất mạng
    const baseMissed = handleWordMissed;
    handleWordMissed = (wordObj) => {
        if (!session) return baseMissed(wordObj);
        levelDown(find(wordObj.data.w));
        soundEngine.playMissSound();
        if (gameState.lockedWordId === wordObj.id) {
            gameState.lockedWordId = null;
            gameState.typedBuffer = '';
            updateActiveTypingUI();
        }
        wordObj.el.remove();
        gameState.activeWords = gameState.activeWords.filter(a => a.id !== wordObj.id);
    };

    // ---- Gợi ý khi thẻ rơi quá nửa màn hình ----
    setInterval(() => {
        renderBar();
        if (!session || gameState.status !== 'playing') return;
        const half = document.getElementById('gameArena').clientHeight / 2;
        gameState.activeWords.forEach(card => {
            const item = find(card.data.w);
            if (!item || item.hint || item.level === 1 || card.y < half) return;
            item.hint = true;
            const typed = card.id === gameState.lockedWordId ? gameState.typedBuffer : '';
            card.el.querySelector('.word-letters').innerHTML = renderWordLettersHTML(card.data.w, typed);
        });
    }, 200);

    // ---- Tiến bộ: số từ đã thuộc và chuỗi ngày học ----
    const DAYS = 'vibetype_days';
    const readDays = () => {
        try { return JSON.parse(localStorage.getItem(DAYS)) || []; } catch (e) { return []; }
    };
    function markToday() {
        const days = readDays();
        const today = new Date().toDateString();
        if (days.includes(today)) return;
        try { localStorage.setItem(DAYS, JSON.stringify([...days, today])); } catch (e) {}
    }
    function showProgress() {
        const days = new Set(readDays());
        const d = new Date();
        if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
        let streak = 0;
        while (days.has(d.toDateString())) { streak++; d.setDate(d.getDate() - 1); }
        const learned = Object.values(readHistory()).filter(x => x.muc > 3).length;
        progress.textContent = `Đã thuộc ${learned} từ. Chuỗi ngày học: ${streak}. Hãy dùng bàn phím tiếng Anh.`;
    }

    // ---- Tổng kết ----
    function showEnd() {
        if (!session) return;
        gameState.status = 'gameover';
        document.getElementById('wordsContainer').innerHTML = '';
        gameState.activeWords = [];
        ['pauseScreen', 'pauseBtn'].forEach(id => document.getElementById(id).classList.add('hidden'));
        document.getElementById('pauseScreen').classList.remove('flex');

        const done = session.filter(i => i.level > 3).length;
        if (done) markToday();
        const rows = session.map(i => `
            <div class="flex justify-between gap-3 py-2 border-b border-slate-800">
                <span><b>${i.data.w}</b> <span class="text-slate-400">${i.data.m}</span></span>
                <span class="${i.errors ? 'text-amber-400' : 'text-emerald-400'} shrink-0">
                    ${i.level <= 3 ? 'Chưa thuộc' : i.errors ? `Sai ${i.errors} lần` : i.helped ? 'Cần gợi ý' : 'Thuộc ngay'}</span>
            </div>`).join('');

        const box = document.createElement('div');
        box.id = 'learnEnd';
        box.className = 'fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 overflow-y-auto';
        box.innerHTML = `
            <div class="glass-panel w-full max-w-md rounded-3xl p-6 my-auto text-sm">
                <h2 class="text-2xl font-extrabold mb-4">Bạn vừa thuộc ${done}/${session.length} từ</h2>
                ${rows}
                <button data-a="next" class="btn-vibe w-full mt-5 py-3 rounded-xl bg-cyan-600 font-bold">Học 5 từ tiếp</button>
                <button data-a="again" class="btn-vibe w-full mt-2 py-3 rounded-xl bg-slate-800">Ôn lại lượt này</button>
                <button data-a="home" class="btn-vibe w-full mt-2 py-2 text-slate-400">Về màn hình chính</button>
            </div>`;
        box.onclick = (e) => {
            const a = e.target.dataset.a;
            if (a === 'next') startLearn();
            if (a === 'again') startLearn(lastWords);
            if (a === 'home') returnToMenu();
        };
        document.body.appendChild(box);
    }

    // ---- Nối với các nút có sẵn ----
    const baseStart = startGame;
    startGame = () => { session = null; baseStart(); };

    const baseEnd = endGame;
    endGame = () => session ? showEnd() : baseEnd();

    const baseMenu = returnToMenu;
    returnToMenu = () => {
        session = null;
        document.getElementById('learnEnd')?.remove();
        baseMenu();
        showProgress();
    };

    const playBtn = document.querySelector('#startScreen button[onclick="startGame()"]');
    const learnBtn = document.createElement('button');
    learnBtn.type = 'button';
    learnBtn.className = 'btn-vibe w-full py-3.5 mb-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-base';
    learnBtn.textContent = 'HỌC TỪ (5 từ mỗi lượt)';
    learnBtn.onclick = () => startLearn();
    playBtn.before(learnBtn);
    const progress = document.createElement('p');
    progress.className = 'text-center text-xs text-slate-300 mb-3';
    learnBtn.before(progress);
    showProgress();

    // ---- Tránh bộ gõ tiếng Việt: ô nhập ẩn dùng kiểu mật khẩu nên hệ điều hành
    //      thường chuyển sang bàn phím tiếng Anh khi ô này đang được chọn ----
    const hidden = document.getElementById('mobileHiddenInput');
    hidden.type = 'password';
    hidden.setAttribute('autocomplete', 'new-password');
    hidden.setAttribute('lang', 'en');
    const desktop = window.matchMedia('(pointer: fine)').matches;
    const grab = () => {
        const a = document.activeElement;
        if (a && (a.tagName === 'SELECT' || (a.tagName === 'INPUT' && a !== hidden))) return;
        if (!desktop && gameState.status !== 'playing') return;
        hidden.focus({ preventScroll: true });
    };
    window.addEventListener('focus', grab);
    document.addEventListener('click', grab);
    grab();
})();
