/*
 * Posts on the public website: the same posts, reactions and comments as the portal home page.
 * Reading is open to everyone; reacting and commenting need a Google sign-in (the same login as the blog,
 * kept in localStorage "rssiBlogLogin", so someone signed in to the blog is signed in here too).
 *
 *   RSSIPosts.feed(el, {filters: true, limit: 5})   full feed with "Show more" (announcements)
 *   RSSIPosts.event(el, eventId)                    the posts about one calendar event (academic calendar)
 *   RSSIPosts.cards(el, {limit: 3})                 newest posts as cards; opening one shows the full post (home page)
 *
 * Needs css/rssi-posts.css. No other library is needed.
 */
(function () {
    'use strict';
    const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
    const SERVER = window.RSSI_SERVER || (LOCAL ? 'http://localhost:8082/' : 'https://login.rssi.in/');
    const API = SERVER + 'blog-api/posts.php';
    const GOOGLE_ID = '880893711562-48c591om401pva696dnk9ffnqb9it4mm.apps.googleusercontent.com';
    const EMO = { like: '👍', clap: '👏', love: '❤️', celebrate: '🎉' };
    const LBL = { like: 'Like', clap: 'Clap', love: 'Love', celebrate: 'Celebrate' };
    const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    const $ = (s, el = document) => el.querySelector(s);
    const $$ = (s, el = document) => [...el.querySelectorAll(s)];
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const posts = new Map();   // every post on the page, by id, so all widgets share one copy

    /* ---------------------------------------------------------------- sign-in (same as the blog) */
    const login = {
        get data() { try { return JSON.parse(localStorage.getItem('rssiBlogLogin')) || {}; } catch (e) { return {}; } },
        get user() { return this.data.user || null; },
        save(d) {
            try { d ? localStorage.setItem('rssiBlogLogin', JSON.stringify(d)) : localStorage.removeItem('rssiBlogLogin'); } catch (e) { /* private window */ }
            document.dispatchEvent(new Event('rssi-login'));
        },
    };
    let googleReady = null;
    const loadGoogle = () => googleReady || (googleReady = new Promise((ok, no) => {
        const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => { googleReady = null; no(); };
        document.head.appendChild(s);
    }));
    function signIn(reason) {
        if ($('.rp-ov.si')) return Promise.resolve(false);
        return new Promise((done) => {
            let ok = false;
            const ov = overlay(`<div class="box sm rp-signin"><button type="button" class="x" aria-label="Close">✕</button>
                <h4>Sign in to join in</h4><p>${esc(reason || 'Use your Google account to react and comment. It is the same sign-in as our blog.')}</p>
                <div class="g" style="min-height:44px;display:flex;justify-content:center"></div><p class="note small text-center mb-0" role="alert"></p></div>`, 'si', () => done(ok));
            const note = $('.note', ov);
            loadGoogle().then(() => {
                google.accounts.id.initialize({
                    client_id: GOOGLE_ID,
                    callback: async ({ credential }) => {
                        note.textContent = 'Signing you in…';
                        try {
                            const r = await fetch(SERVER + 'blog-api/google-auth/login.php', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id_token: credential }) });
                            const d = await r.json();
                            if (!d.success) throw new Error(d.message || 'Sign-in failed.');
                            ok = true; login.save({ token: d.token, user: d.user }); closeOv(ov); toast(`Welcome, ${d.user.name}!`);
                        } catch (e) { note.textContent = e.message || 'Sign-in failed. Please try again.'; }
                    },
                });
                google.accounts.id.renderButton($('.g', ov), { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 280 });
            }).catch(() => { note.textContent = 'Google sign-in could not load. Please check your internet or ad blocker, then try again.'; });
        });
    }
    function signOut() {
        const { token } = login.data;
        if (token) fetch(SERVER + 'blog-api/google-auth/logout.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: '{}' }).catch(() => { });
        login.save(null); toast('Signed out');
    }

    /* ---------------------------------------------------------------- server */
    async function api(query, body, retried) {
        const headers = {};
        const { token } = login.data;
        if (token) headers.Authorization = 'Bearer ' + token;
        let url = API;
        if (body) headers['Content-Type'] = 'application/json'; else url += '?' + new URLSearchParams(query);
        let r, d = {};
        try { r = await fetch(url, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined }); }
        catch (e) { throw new Error('No connection to the server. Please check your internet.'); }
        try { d = await r.json(); } catch (e) { }
        if (r.status === 401 && body && !retried) {
            if (token) login.save(null);   // the login has ended
            if (await signIn(token ? 'Please sign in again to continue.' : '')) return api(query, body, true);
            throw Object.assign(new Error('Please sign in to continue.'), { quiet: true });
        }
        if (!r.ok || !d.success) throw new Error(d.message || 'Something went wrong. Please try again.');
        return d;
    }

    /* ---------------------------------------------------------------- small helpers */
    function toast(msg) {
        let t = $('.rp-toast'); if (!t) { t = document.createElement('div'); t.className = 'rp-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
        t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 3000);
    }
    const fail = (e) => { if (!e.quiet) toast(e.message); };
    function overlay(html, cls, onClose) {
        const ov = document.createElement('div'); ov.className = 'rp-ov ' + (cls || ''); ov.innerHTML = html; ov._close = onClose;
        ov.addEventListener('click', (e) => { if (e.target === ov || e.target.closest('.x')) closeOv(ov); });
        // inside an open Bootstrap pop-up (academic calendar) so its focus trap does not steal the keyboard
        (document.querySelector('.modal.show') || document.body).appendChild(ov); document.body.style.overflow = 'hidden';
        return ov;
    }
    function closeOv(ov) { if (!ov.isConnected) return; ov.remove(); if (!$('.rp-ov') && !document.querySelector('.modal.show')) document.body.style.overflow = ''; if (ov._close) ov._close(); }
    // Escape closes the top pop-up only (caught first, so an open Bootstrap pop-up underneath stays open)
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const all = $$('.rp-ov'); if (!all.length) return;
        e.stopPropagation(); e.preventDefault(); closeOv(all[all.length - 1]);
    }, true);
    // photos in posts: a shimmer until each one has loaded, then it fades in
    const PHOTO = '.rp-pg img, .rp-mini .ph img';
    const markLoaded = (img) => {
        img.classList.add('ok'); img.parentElement && img.parentElement.classList.add('ok');
        // the first photo's shape picks the collage layout: landscape = big on top, otherwise big on the left
        const g = img.closest('.rp-pg');
        if (g && img.naturalWidth && img.parentElement === g.firstElementChild) g.classList.toggle('land', img.naturalWidth > img.naturalHeight * 1.15);
    };
    document.addEventListener('load', (e) => { if (e.target.matches && e.target.matches(PHOTO)) markLoaded(e.target); }, true);
    document.addEventListener('error', (e) => { if (e.target.matches && e.target.matches(PHOTO)) markLoaded(e.target); }, true);
    const markCached = (root) => $$(PHOTO, root).forEach(img => { if (img.complete && img.naturalWidth) markLoaded(img); });
    document.addEventListener('error', (e) => {   // a profile photo that does not load falls back to initials
        const img = e.target; if (!(img instanceof HTMLImageElement) || !img.classList.contains('rp-av')) return;
        const s = document.createElement('span'); s.className = img.className; s.style.cssText = img.style.cssText; s.textContent = img.dataset.i || '?'; img.replaceWith(s);
    }, true);
    const avatar = (p, size = 36) => p && p.photo
        ? `<img class="rp-av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .38)}px" src="${esc(p.photo)}" alt="" loading="lazy" data-i="${esc(p.initials)}">`
        : `<span class="rp-av" style="width:${size}px;height:${size}px;font-size:${Math.round(size * .38)}px">${esc(p ? p.initials : '?')}</span>`;
    const meAv = () => { const u = login.user; const n = u ? u.name || '' : ''; const parts = n.trim().split(/\s+/); return { photo: u && (u.picture || u.photo), initials: ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase() }; };
    const badge = (a) => a.staff ? '<span class="rp-badge">RSSI</span>' : '';
    function ago(ts) {
        const d = new Date(String(ts).replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')), s = (Date.now() - d) / 1000;
        if (s < 60) return 'Just now';
        if (s < 3600) return Math.floor(s / 60) + ' min ago';
        if (s < 86400) return Math.floor(s / 3600) + ' h ago';
        if (s < 7 * 86400) { const n = Math.floor(s / 86400); return n === 1 ? 'Yesterday' : n + ' days ago'; }
        return `${d.getDate()} ${MON[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}`;
    }
    const full = (ts) => new Date(String(ts).replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

    /* ---------------------------------------------------------------- a post */
    function gallery(list) {
        if (!list || !list.length) return '';
        const n = list.length;
        return `<div class="rp-pg n${Math.min(n, 4)}">${list.slice(0, 4).map((ph, i) => `<button type="button" data-act="photo" data-i="${i}" aria-label="Open photo ${i + 1} of ${n}">
            <img src="${esc(ph.src)}" alt="" loading="lazy">${i === 3 && n > 4 ? `<span class="plus">+${n - 4}</span>` : ''}</button>`).join('')}</div>`;
    }
    const video = (src) => src ? `<div class="rp-vid"><div class="rp-vbox"><iframe src="${esc(src)}" loading="lazy" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen title="Video"></iframe></div></div>` : '';
    function summary(p) {
        const tot = Object.values(p.reactions || {}).reduce((a, b) => a + b, 0);
        const kinds = Object.keys(EMO).filter(k => (p.reactions || {})[k]).sort((a, b) => p.reactions[b] - p.reactions[a]).slice(0, 3);
        let who = '';
        if (tot) {
            const names = (p.reactor_names || []).map((n, i) => i === 0 && p.my_reaction ? 'You' : n);
            const rest = tot - names.length;
            who = names.join(', ') + (rest > 0 ? ` and ${rest} other${rest === 1 ? '' : 's'}` : '');
        }
        return `${tot ? `<span class="emo">${kinds.map(k => `<span>${EMO[k]}</span>`).join('')}</span><button type="button" data-act="reactors">${esc(who)}</button>` : ''}
            ${p.comments ? `<button type="button" class="cc" data-act="comments">${p.comments} comment${p.comments === 1 ? '' : 's'}</button>` : ''}`;
    }
    const reactBtn = (r) => `<button type="button" class="rp-act ${r ? 'r-' + r : ''}" data-act="react" aria-label="React"><span class="e">${r ? EMO[r] : '<i class="bi bi-hand-thumbs-up"></i>'}</span><span class="l">${r ? LBL[r] : 'Like'}</span></button>`;
    const picker = (attr) => `<div class="rp-pick" role="menu">${Object.keys(EMO).map(k => `<button type="button" ${attr}="${k}" title="${LBL[k]}" aria-label="${LBL[k]}">${EMO[k]}</button>`).join('')}</div>`;
    const actions = (p) => `<div class="rp-acts"><div class="rp-rx">${reactBtn(p.my_reaction)}${picker('data-react')}</div>
        <div><button type="button" class="rp-act" data-act="comment"><i class="bi bi-chat"></i><span class="l">Comment</span></button></div></div>`;
    function card(p) {
        return `<article class="rp-card" data-id="${p.id}">
            <div class="rp-head">${avatar(p.author, 42)}
              <div><div class="nm">${esc(p.author.name)}</div><div class="meta"><span title="${esc(full(p.created_at))}">${esc(ago(p.created_at))}</span></div></div>
              ${p.pinned ? '<span class="rp-pin">📌 Pinned</span>' : ''}</div>
            ${p.html ? `<div class="rp-body">${p.html}</div>` : ''}
            ${video(p.video)}${gallery(p.photos)}
            <div class="rp-sum">${summary(p)}</div>${actions(p)}
            <div class="rp-cm"></div></article>`;
    }
    function settle(el) {   // after a card is on the page
        markCached(el);
        const b = $('.rp-body', el);
        if (b) {
            if (b.scrollHeight > 260) { b.classList.add('clamp'); b.insertAdjacentHTML('afterend', '<button type="button" class="rp-more" data-act="more">Show more</button>'); }
            $$('a', b).forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
        }
        drawComments(el, posts.get(+el.dataset.id));
    }

    /* ---------------------------------------------------------------- comments */
    function comment(c, isReply) {
        const r = c.my_reaction;
        return `<div class="rp-ci ${isReply ? 'reply' : ''}" data-cid="${c.id}">${avatar(c.author, isReply ? 26 : 32)}<div style="min-width:0">
            <div class="rp-bub"><div class="n">${esc(c.author.name)}${badge(c.author)}</div><div class="t">${c.html}</div>${cBadge(c.reactions)}</div>
            <div class="rp-csub"><span title="${esc(full(c.created_at))}">${esc(ago(c.created_at))}</span>
              <span class="rp-crx"><button type="button" class="lk ${r ? 'r-' + r : ''}" data-act="clike">${r ? LBL[r] : 'Like'}</button>${picker('data-creact')}</span>
              <button type="button" data-act="reply">Reply</button>${c.can_delete ? '<button type="button" class="del" data-act="delc">Delete</button>' : ''}</div></div></div>`;
    }
    function cBadge(rx) {
        rx = rx || {};
        const tot = Object.values(rx).reduce((a, b) => a + b, 0);
        if (!tot) return '';
        const kinds = Object.keys(EMO).filter(k => rx[k]).sort((a, b) => rx[b] - rx[a]).slice(0, 3);
        return `<span class="rp-cl" title="${esc(Object.keys(EMO).filter(k => rx[k]).map(k => `${EMO[k]} ${rx[k]}`).join('  '))}" data-rx='${esc(JSON.stringify(rx))}'>${kinds.map(k => EMO[k]).join('')}${tot > 1 ? ' ' + tot : ''}</span>`;
    }
    function thread(c, kids, collapsed) {
        return `<div class="rp-th" data-tid="${c.id}">${comment(c)}<div class="rp-reps">${(kids || []).map(r => comment(r, true)).join('')}</div>
            ${collapsed && c.replies ? `<button type="button" class="rp-vr" data-act="replies">↳ View ${c.replies} repl${c.replies === 1 ? 'y' : 'ies'}</button>` : ''}</div>`;
    }
    function drawThreads(box, list, collapsed) {
        const kids = {};
        list.filter(c => c.parent_id).forEach(c => (kids[c.parent_id] = kids[c.parent_id] || []).push(c));
        $('.rp-list', box).innerHTML = list.filter(c => !c.parent_id).map(c => thread(c, kids[c.id], collapsed)).join('');
    }
    const boxHtml = (ph, size = 32) => login.user
        ? `${avatar(meAv(), size)}<div class="rp-in"><textarea rows="1" placeholder="${esc(ph)}" maxlength="1000" aria-label="${esc(ph)}"></textarea><button type="submit" disabled aria-label="Send"><i class="bi bi-send-fill"></i></button></div>`
        : `<button type="button" class="rp-join" data-act="signin"><i class="bi bi-google me-1"></i> Sign in with Google to comment</button>`;
    function wireForm(form, onSend) {
        const ta = $('textarea', form); if (!ta) return;
        const btn = $('.rp-in button', form);
        ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(120, ta.scrollHeight) + 'px'; btn.disabled = !ta.value.trim(); });
        ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (ta.value.trim()) form.requestSubmit(); } });
        form.addEventListener('submit', (e) => { e.preventDefault(); const b = ta.value.trim(); if (b) onSend(b, ta, btn); });
    }
    function drawComments(el, p) {
        const box = $('.rp-cm', el); if (!box || !p) return;
        const recent = p._all || p.recent_comments || [];
        box.innerHTML = `${!p._all && p.comments > recent.length ? `<button type="button" class="rp-all" data-act="all">View all ${p.comments} comments</button>` : ''}
            <div class="rp-list"></div><form class="rp-form">${boxHtml('Write a comment…')}</form>`;
        drawThreads(box, recent, !p._all);
        wireForm($('.rp-form', box), (b, ta, btn) => send(el, p, b, null, ta, btn));
    }
    async function send(el, p, body, parentId, ta, btn) {
        btn.disabled = true; ta.disabled = true;
        try {
            const d = await api(null, { action: 'comment', event_id: p.id, body, parent_id: parentId || undefined });
            p.comments = d.count;
            if (p._all) p._all.push(d.comment); else if (!d.comment.parent_id) (p.recent_comments = p.recent_comments || []).push(d.comment);
            if (d.comment.parent_id) {
                const th = $(`.rp-th[data-tid="${d.comment.parent_id}"]`, el);
                if (th) $('.rp-reps', th).insertAdjacentHTML('beforeend', comment(d.comment, true));
                ta.closest('form').remove();
            } else {
                $('.rp-list', el).insertAdjacentHTML('beforeend', thread(d.comment, [], false));
                ta.value = ''; ta.style.height = 'auto';
            }
            refreshEverywhere(p, el);
        } catch (e) { fail(e); }
        finally { if (ta.isConnected) { ta.disabled = false; ta.focus(); btn.disabled = !ta.value.trim(); } }
    }
    async function loadAll(el, p) {
        const btn = $('.rp-all', el); if (btn) { btn.disabled = true; btn.textContent = 'Loading comments…'; }
        try { const d = await api({ action: 'comments', event_id: p.id }); p._all = d.comments; drawComments(el, p); }
        catch (e) { fail(e); if (btn) { btn.disabled = false; btn.textContent = `View all ${p.comments} comments`; } }
    }
    function replyBox(el, p, item) {
        if (!login.user) { signIn(); return; }
        const th = item.closest('.rp-th'); if (!th) return;
        const name = $('.rp-bub .n', item).firstChild.textContent;
        let form = $('.rp-rform', th);
        if (!form) {
            th.insertAdjacentHTML('beforeend', `<form class="rp-form rp-rform">${boxHtml('Reply to ' + name + '…', 26)}</form>`);
            form = $('.rp-rform', th);
            wireForm(form, (b, ta, btn) => send(el, p, b, th.dataset.tid, ta, btn));
            $('textarea', form).addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); form.remove(); } });
        }
        $('textarea', form).focus();
    }
    async function reactComment(item, kind) {
        if (!login.user && !(await signIn())) return;
        const bub = $('.rp-bub', item), lk = $('.lk', item);
        const was = (lk.className.match(/r-(\w+)/) || [])[1] || null;
        let rx = {}; try { rx = JSON.parse($('.rp-cl', bub)?.dataset.rx || '{}'); } catch (e) { }
        const before = { ...rx };
        const paint = (mine, counts) => {
            lk.className = 'lk' + (mine ? ' r-' + mine : ''); lk.textContent = mine ? LBL[mine] : 'Like';
            $('.rp-cl', bub)?.remove(); bub.insertAdjacentHTML('beforeend', cBadge(counts));
        };
        if (was) rx[was] = Math.max(0, (rx[was] || 1) - 1);
        const now = was === kind ? null : kind; if (now) rx[now] = (rx[now] || 0) + 1;
        paint(now, rx); item.querySelector('.rp-crx').classList.remove('show');
        try { const d = await api(null, { action: 'like_comment', id: item.dataset.cid, reaction: kind }); paint(d.my_reaction, d.reactions); }
        catch (e) { paint(was, before); fail(e); }
    }

    /* ---------------------------------------------------------------- reactions on posts */
    async function react(p, kind) {
        if (!login.user && !(await signIn())) return;
        const prev = { m: p.my_reaction, r: { ...(p.reactions || {}) }, n: p.reactor_names };
        p.reactions = { ...(p.reactions || {}) };
        if (p.my_reaction) p.reactions[p.my_reaction] = Math.max(0, (p.reactions[p.my_reaction] || 1) - 1);
        p.my_reaction = p.my_reaction === kind ? null : kind;
        if (p.my_reaction) p.reactions[p.my_reaction] = (p.reactions[p.my_reaction] || 0) + 1;
        refreshEverywhere(p);
        try { const d = await api(null, { action: 'react', event_id: p.id, reaction: kind }); p.my_reaction = d.my_reaction; p.reactions = d.reactions || {}; p.reactor_names = d.reactor_names || []; }
        catch (e) { p.my_reaction = prev.m; p.reactions = prev.r; p.reactor_names = prev.n; fail(e); }
        refreshEverywhere(p);
    }
    // the same post can be on the page twice (a home card and its open pop-up): keep both up to date
    function refreshEverywhere(p, skip) {
        $$(`[data-id="${p.id}"]`).forEach(el => {
            const s = $('.rp-sum', el); if (s) s.innerHTML = summary(p);
            const b = $('.rp-rx [data-act="react"]', el); if (b) b.outerHTML = reactBtn(p.my_reaction);
        });
    }
    async function showReactors(p) {
        const ov = overlay(`<div class="box sm"><button type="button" class="x" aria-label="Close">✕</button><h4>Reactions</h4><div class="b"><div class="rp-sk" style="height:14px"></div></div></div>`);
        try {
            const d = await api({ action: 'reactors', event_id: p.id });
            $('.b', ov).innerHTML = d.people.map(x => `<div class="rp-person">${avatar(x, 34)}<span class="n">${esc(x.name)}${badge(x)}</span><span style="font-size:18px">${EMO[x.reaction] || '👍'}</span></div>`).join('') || '<p class="text-muted">No reactions yet.</p>';
        } catch (e) { $('.b', ov).textContent = e.message; }
    }

    /* ---------------------------------------------------------------- photo viewer */
    // full-size photos that are already in the browser, so going back to one is instant
    const bigCache = new Set();
    const preload = (u) => !u || bigCache.has(u) ? Promise.resolve(true) : new Promise(res => { const im = new Image(); im.onload = () => { bigCache.add(u); res(im.naturalWidth > 1); }; im.onerror = () => res(false); im.src = u; });
    function viewer(list, i) {
        const ov = overlay(`<span class="c"></span><button type="button" class="x" aria-label="Close">✕</button>
            ${list.length > 1 ? '<button type="button" class="nav prev" aria-label="Previous photo">‹</button><button type="button" class="nav next" aria-label="Next photo">›</button>' : ''}
            <div class="stage"><img class="lo" alt=""><img class="hi" alt="Photo"><span class="spin" aria-hidden="true"></span></div>`, 'pv');
        const lo = $('.lo', ov), hi = $('.hi', ov), spin = $('.spin', ov);
        let tok = 0;
        // the photo from the post shows at once, clear; a sharper copy swaps in quietly (small spinner in the corner)
        const show = () => {
            const ph = list[i], big = ph.large || ph.src, t = ++tok;
            const setSpin = (k) => { spin.className = 'spin' + (k === 'big' ? ' on' : k === 'mini' ? ' on mini' : ''); };
            $('.c', ov).textContent = list.length > 1 ? `${i + 1} / ${list.length}` : '';
            hi.classList.remove('on'); lo.classList.remove('ready');
            let loReady = false, waiting = false;
            const shown = () => { if (t !== tok) return; loReady = true; lo.classList.add('ready'); if (waiting) setSpin('mini'); };
            lo.onload = lo.onerror = shown;
            lo.src = ph.src;
            if (lo.complete && lo.naturalWidth) shown();
            if (bigCache.has(big)) { hi.src = big; hi.classList.add('on'); setSpin(''); }
            else {
                waiting = true; setSpin(loReady ? 'mini' : 'big');
                preload(big).then((ok) => {
                    if (t !== tok || !ov.isConnected) return;
                    waiting = false; setSpin('');
                    if (ok) { hi.src = big; requestAnimationFrame(() => hi.classList.add('on')); }   // else: the clear photo stays
                });
            }
            [1, -1].forEach(d => { const n = list[(i + d + list.length) % list.length]; if (n) { preload(n.large || n.src); preload(n.src); } });   // next and previous ready
        };
        const step = (d) => { i = (i + d + list.length) % list.length; show(); };
        ov.addEventListener('click', (e) => { if (e.target.closest('.prev')) step(-1); if (e.target.closest('.next')) step(1); if (e.target.classList.contains('stage')) closeOv(ov); });
        const key = (e) => { if (!ov.isConnected) return document.removeEventListener('keydown', key); if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); };
        document.addEventListener('keydown', key);
        let x0 = null;
        ov.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
        ov.addEventListener('touchend', (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1); x0 = null; });
        show();
    }

    /* ---------------------------------------------------------------- the full post in a pop-up (home cards) */
    async function openPost(id, focusComment) {
        const ov = overlay(`<div class="box"><button type="button" class="x" aria-label="Close">✕</button><div class="b rp"><div class="rp-wait"><span class="rp-ring"></span>Loading the post…</div></div></div>`);
        try {
            let p = posts.get(id);   // the feed already sent the whole post, so it shows at once
            if (!p) { const d = await api({ action: 'post', id }); p = d.post; posts.set(id, p); }
            $('.b', ov).innerHTML = card(p); settle($('.rp-card', ov));
            if (focusComment) $('.rp-form textarea', ov)?.focus();
        } catch (e) { $('.b', ov).innerHTML = `<p class="rp-empty">${esc(e.message)}</p>`; }
    }

    /* ---------------------------------------------------------------- clicks (one handler for every widget) */
    document.addEventListener('click', async (e) => {
        const t = e.target;
        if (t.closest('[data-act="signin"]')) { e.preventDefault(); signIn(); return; }
        if (t.closest('[data-act="signout"]')) { signOut(); return; }
        const el = t.closest('[data-id]'); if (!el || !el.closest('.rp, .rp-ov')) return;
        const p = posts.get(+el.dataset.id); if (!p) return;
        const cpick = t.closest('[data-creact]'); if (cpick) return reactComment(cpick.closest('.rp-ci'), cpick.dataset.creact);
        const pick = t.closest('[data-react]'); if (pick) { pick.closest('.rp-rx').classList.remove('show'); return react(p, pick.dataset.react); }
        const a = t.closest('[data-act]'); if (!a) { if (el.classList.contains('rp-mini') && t.closest('.txt')) openPost(p.id); return; }
        const act = a.dataset.act;
        if (act === 'react') return react(p, p.my_reaction || 'like');
        if (act === 'open') return openPost(p.id);
        if (act === 'comment') {
            if (el.classList.contains('rp-mini')) return openPost(p.id, true);
            if (!login.user) return signIn();
            const ta = $('.rp-form textarea', el); if (ta) { ta.focus(); ta.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
            return;
        }
        if (act === 'comments') return el.classList.contains('rp-mini') ? openPost(p.id) : (p._all ? $('.rp-form textarea', el)?.focus() : loadAll(el, p));
        if (act === 'all' || act === 'replies') return loadAll(el, p);
        if (act === 'reactors') return showReactors(p);
        if (act === 'more') { $('.rp-body', el).classList.remove('clamp'); a.remove(); return; }
        if (act === 'photo') return viewer(p.photos || [], +a.dataset.i || 0);
        if (act === 'clike') { const it = a.closest('.rp-ci'); return reactComment(it, (a.className.match(/r-(\w+)/) || [])[1] || 'like'); }
        if (act === 'reply') return replyBox(el, p, a.closest('.rp-ci'));
        if (act === 'delc') {
            if (!confirm('Delete this comment?')) return;
            const item = a.closest('.rp-ci');
            try {
                const d = await api(null, { action: 'delete_comment', id: item.dataset.cid });
                (item.classList.contains('reply') ? item : item.closest('.rp-th') || item).remove();
                p.comments = d.count; const cid = +item.dataset.cid;
                if (p._all) p._all = p._all.filter(c => c.id !== cid && c.parent_id !== cid);
                p.recent_comments = (p.recent_comments || []).filter(c => c.id !== cid);
                refreshEverywhere(p);
            } catch (err) { fail(err); }
        }
    });
    // reaction pickers: hover on a computer, long-press on a phone
    let hoverT = null, pressT = null, pressed = false;
    const rxOf = (t) => t.closest && t.closest('.rp-rx, .rp-crx');
    document.addEventListener('mouseover', (e) => { const rx = rxOf(e.target); if (!rx) return; clearTimeout(hoverT); hoverT = setTimeout(() => rx.classList.add('show'), 350); });
    document.addEventListener('mouseout', (e) => { const rx = rxOf(e.target); if (!rx || rx.contains(e.relatedTarget)) return; clearTimeout(hoverT); setTimeout(() => { if (!rx.matches(':hover')) rx.classList.remove('show'); }, 250); });
    document.addEventListener('touchstart', (e) => { const b = e.target.closest && e.target.closest('.rp-rx [data-act="react"], .rp-crx .lk'); if (!b) return; pressed = false; pressT = setTimeout(() => { pressed = true; rxOf(b).classList.add('show'); }, 450); }, { passive: true });
    document.addEventListener('touchend', (e) => { clearTimeout(pressT); if (pressed) { e.preventDefault(); pressed = false; } });
    document.addEventListener('click', (e) => { if (!rxOf(e.target)) $$('.rp-rx.show, .rp-crx.show').forEach(x => x.classList.remove('show')); });

    /* ---------------------------------------------------------------- widgets */
    const widgets = [];
    document.addEventListener('rssi-login', () => { posts.forEach(p => { delete p._all; delete p._full; }); widgets.forEach(w => w.reload()); $$('.rp-ov').forEach(o => { if (!o.classList.contains('si')) closeOv(o); }); });
    const acct = () => login.user
        ? `<span>Signed in as <b>${esc(login.user.name)}</b></span><button type="button" data-act="signout">Sign out</button>`
        : `<button type="button" class="rp-btn rp-gbtn" data-act="signin"><i class="bi bi-google"></i> Sign in to react and comment</button>`;
    const skeleton = (n) => Array.from({ length: n }, () => `<div class="rp-card"><div class="rp-head"><span class="rp-sk" style="width:42px;height:42px;border-radius:50%"></span><div style="flex:1"><div class="rp-sk" style="width:40%;height:12px"></div><div class="rp-sk mt-2" style="width:25%;height:10px"></div></div></div><div class="rp-sk mt-3" style="height:12px"></div><div class="rp-sk mt-2 mb-3" style="height:12px;width:70%"></div></div>`).join('');

    function feed(root, opts = {}) {
        const limit = opts.limit || 5;
        const st = { filter: 'all', offset: 0, more: false, busy: false };
        root.classList.add('rp');
        root.innerHTML = `<div class="rp-top">${opts.filters === false ? '' : `<div class="rp-filters" role="tablist">
              <button type="button" class="on" data-f="all">All</button><button type="button" data-f="events">Events</button><button type="button" data-f="updates">Updates</button></div>`}
            <div class="rp-acct"></div></div><div class="rp-feed"></div><div class="rp-loadmore"><button type="button" class="rp-btn" hidden>Show more posts</button></div>`;
        const list = $('.rp-feed', root), more = $('.rp-loadmore button', root);
        const drawAcct = () => { $('.rp-acct', root).innerHTML = acct(); };
        async function load(reset) {
            if (st.busy) return; st.busy = true;
            if (reset) { st.offset = 0; list.innerHTML = skeleton(2); }
            more.disabled = true;
            try {
                const d = await api({ action: 'feed', filter: st.filter, offset: st.offset, limit });
                if (reset) list.innerHTML = '';
                [...(d.pinned || []), ...d.posts].forEach(p => {
                    posts.set(p.id, Object.assign(posts.get(p.id) || {}, p));
                    list.insertAdjacentHTML('beforeend', card(posts.get(p.id))); settle(list.lastElementChild);
                });
                st.offset += d.posts.length; st.more = d.more;
                if (!list.children.length) list.innerHTML = '<div class="rp-card rp-empty">No posts yet.</div>';
            } catch (e) { if (reset) list.innerHTML = `<div class="rp-card rp-empty">${esc(e.message)}</div>`; else fail(e); }
            finally { st.busy = false; more.disabled = false; more.hidden = !st.more; }
        }
        $$('.rp-filters button', root).forEach(b => b.addEventListener('click', () => { st.filter = b.dataset.f; $$('.rp-filters button', root).forEach(x => x.classList.toggle('on', x === b)); load(true); }));
        more.addEventListener('click', () => load(false));
        widgets.push({ reload: () => { drawAcct(); load(true); } });
        drawAcct(); load(true);
    }

    function event(root, eventId) {
        root.classList.add('rp');
        root._eid = eventId;
        const load = async () => {
            const id = root._eid;
            root.innerHTML = `<div class="rp-top"><div class="rp-acct"></div></div><div class="rp-feed">${skeleton(1)}</div>`;
            $('.rp-acct', root).innerHTML = acct();
            try {
                const d = await api({ action: 'event_posts', event: id });
                if (root._eid !== id) return;   // another event was opened meanwhile
                const list = $('.rp-feed', root); list.innerHTML = '';
                d.posts.forEach(p => { posts.set(p.id, Object.assign(posts.get(p.id) || {}, p)); list.insertAdjacentHTML('beforeend', card(posts.get(p.id))); settle(list.lastElementChild); });
                if (!d.posts.length) list.innerHTML = '<p class="rp-empty">No posts for this event yet.</p>';
            } catch (e) { $('.rp-feed', root).innerHTML = `<p class="rp-empty">${esc(e.message)}</p>`; }
        };
        // one widget per box: the calendar re-uses its pop-up for every event
        if (!root._rpw) { root._rpw = { reload: () => { if (root.isConnected) root._rpw.load(); } }; widgets.push(root._rpw); }
        root._rpw.load = load;
        load();
    }

    function cards(root, opts = {}) {
        const limit = opts.limit || 3;
        root.classList.add('rp');
        const mini = (p) => {
            const ph = (p.photos || [])[0];
            const top = ph ? `<button type="button" class="ph" data-act="photo" data-i="0" aria-label="Open the photos"><img src="${esc(ph.src)}" alt="" loading="lazy">${p.photos.length > 1 ? `<span class="cnt"><i class="bi bi-images"></i> ${p.photos.length}</span>` : ''}${p.video ? '<span class="play">▶</span>' : ''}</button>`
                : p.video ? `<div class="rp-vbox" style="border-radius:0"><iframe src="${esc(p.video)}" loading="lazy" allowfullscreen title="Video"></iframe></div>` : '<div class="ph noimg"></div>';
            return `<article class="rp-mini" data-id="${p.id}">${top}<div class="in">
                <div class="rp-head">${avatar(p.author, 34)}<div><div class="nm">${esc(p.author.name)}</div><div class="meta">${esc(ago(p.created_at))}</div></div></div>
                <div class="txt" title="Read more">${p.html || ''}</div>
                <div class="rp-sum">${summary(p)}</div></div>${actions(p)}</article>`;
        };
        const load = async () => {
            root.innerHTML = `<div class="rp-cards">${Array.from({ length: limit }, () => '<div class="rp-mini"><div class="ph rp-sk" style="border-radius:0"></div><div class="in"><div class="rp-sk" style="height:12px;width:60%"></div><div class="rp-sk mt-2 mb-3" style="height:40px"></div></div></div>').join('')}</div>`;
            try {
                const d = await api({ action: 'feed', filter: 'all', offset: 0, limit, no_pins: 1 });
                const list = d.posts;
                list.forEach(p => posts.set(p.id, Object.assign(posts.get(p.id) || {}, p)));
                root.innerHTML = list.length ? `<div class="rp-cards">${list.map(p => mini(posts.get(p.id))).join('')}</div>` : '<p class="rp-empty">No updates yet.</p>';
                $$('.txt a', root).forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
                markCached(root);
            } catch (e) { root.innerHTML = `<p class="rp-empty">${esc(e.message)}</p>`; }
        };
        widgets.push({ reload: load }); load();
    }

    window.RSSIPosts = { feed, event, cards, signIn, signOut, openPost };
})();
