/* Chế độ "Học từ": lượt 5 từ, 3 mức che chữ, lưu tiến độ.
   Nạp file này SAU đoạn <script> chính của app. */
(() => {
    const KEY = 'vibetype_history';
    let session = null;   // null = đang chơi "Luyện phím" như cũ
    let lastWords = [];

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
        const picked = [];
        for (const x of [...old, ...short, ...fresh, ...shuffleArray(inCat)]) {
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
            const show = item.level === 2 && i % 3 === 0;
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
        if (item) {
            if (item.wrongNow && item.level > 1) levelDown(item);
            else {
                item.level++;              // 4 = đã thuộc
                saveWord(item);
            }
        }
        baseComplete(wordObj);
        if (item && session.every(it => it.level > 3)) showEnd();
    };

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

    // ---- Tổng kết ----
    function showEnd() {
        if (!session) return;
        gameState.status = 'gameover';
        document.getElementById('wordsContainer').innerHTML = '';
        gameState.activeWords = [];
        ['pauseScreen', 'pauseBtn'].forEach(id => document.getElementById(id).classList.add('hidden'));
        document.getElementById('pauseScreen').classList.remove('flex');

        const done = session.filter(i => i.level > 3).length;
        const rows = session.map(i => `
            <div class="flex justify-between gap-3 py-2 border-b border-slate-800">
                <span><b>${i.data.w}</b> <span class="text-slate-400">${i.data.m}</span></span>
                <span class="${i.errors ? 'text-amber-400' : 'text-emerald-400'} shrink-0">
                    ${i.level <= 3 ? 'Chưa thuộc' : i.errors ? `Sai ${i.errors} lần` : 'Thuộc ngay'}</span>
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
    };

    const playBtn = document.querySelector('#startScreen button[onclick="startGame()"]');
    const learnBtn = document.createElement('button');
    learnBtn.type = 'button';
    learnBtn.className = 'btn-vibe w-full py-3.5 mb-3 rounded-2xl bg-emerald-600 text-white font-extrabold text-base';
    learnBtn.textContent = 'HỌC TỪ (5 từ mỗi lượt)';
    learnBtn.onclick = () => startLearn();
    playBtn.before(learnBtn);
})();
