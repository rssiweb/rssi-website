/* Shared by all blog pages: server requests, sign-in, header, messages and the article layout. */
'use strict';

const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const SERVER = LOCAL ? 'http://localhost:8082/' : 'https://login.rssi.in/';
const GOOGLE_ID = '880893711562-48c591om401pva696dnk9ffnqb9it4mm.apps.googleusercontent.com';

/* ---------- Small helpers ---------- */

/** Makes an element: h('a.btn', {href: '…', onclick: fn}, 'Text', child). Text is always added safely, never as HTML. */
function h(name, attrs, ...children) {
    const [tag, ...classes] = name.split('.');
    const el = document.createElement(tag || 'div');
    if (classes.length) el.className = classes.join(' ');
    for (const [k, v] of Object.entries(attrs || {})) {
        if (k.startsWith('on')) el[k] = v;
        else if (v === true) el.setAttribute(k, '');
        else if (v !== false && v != null) el.setAttribute(k, v);
    }
    el.append(...children.flat().filter(c => c != null && c !== false));
    return el;
}
const $ = (selector, root = document) => root.querySelector(selector);
const icon = name => h('i.bi.bi-' + name, { 'aria-hidden': 'true' });
const postUrl = slug => 'blog-detail.html?slug=' + encodeURIComponent(slug);
const authorUrl = id => 'index.html?author=' + encodeURIComponent(id);
const plural = (n, word) => `${Number(n).toLocaleString('en-IN')} ${word}${n == 1 ? '' : 's'}`;

function day(value, withTime) {
    const d = value && new Date(value.replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1').replace(/([+-]\d\d)$/, '$1:00'));
    if (!d || isNaN(d)) return '';
    return d.toLocaleString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', ...(withTime && { hour: 'numeric', minute: '2-digit' }) });
}

function face(name, photo, extra = '') {
    const letter = () => h('span.face' + extra, { 'aria-hidden': 'true' }, (name || '?').trim().charAt(0).toUpperCase());
    if (!photo) return letter();
    const img = h('img.face' + extra, { src: photo, alt: '', referrerpolicy: 'no-referrer' });
    img.onerror = () => img.replaceWith(letter());
    return img;
}

function picture(src, eager) {
    const box = h('span.pic');
    const blank = () => box.replaceChildren(icon('journal-richtext'));
    if (!src) { blank(); return box; }
    const img = h('img', { src, alt: '', loading: eager ? 'eager' : 'lazy' });
    img.onerror = blank;
    box.append(img);
    return box;
}

/** Name, photo and bio of an author. */
function authorCard(a, title = 'h2', ...more) {
    return h('div.author', {}, face(a.name, a.photo, '.big'), h('div', {}, h(title, {}, a.name || 'RSSI NGO'), a.bio && h('p', {}, a.bio), ...more));
}

function empty(name, title, text, action) {
    return h('div.empty', {}, icon(name), h('h2', {}, title), h('p.muted', {}, text), action);
}

/* ---------- Messages and dialogs ---------- */

function toast(text, bad) {
    let box = $('.toasts');
    if (!box) document.body.append(box = h('div.toasts', { role: 'status', 'aria-live': 'polite' }));
    const open = $('dialog[open]:last-of-type'); // an open dialog covers the page
    (open || document.body).append(box);
    const t = h(bad ? 'div.toast.bad' : 'div.toast', {}, icon(bad ? 'exclamation-circle' : 'check-circle'), h('span', {}, text));
    box.append(t);
    setTimeout(() => t.remove(), bad ? 6000 : 3500);
}

function dialog(title, ...content) {
    const box = h('dialog', { 'aria-label': title },
        h('button.close', { type: 'button', 'aria-label': 'Close', onclick: () => box.close() }, icon('x-lg')),
        h('h2', {}, title), ...content);
    box.onclick = e => { if (e.target === box) box.close(); };
    box.addEventListener('close', () => { const t = $('.toasts', box); if (t) document.body.append(t); box.remove(); });
    document.body.append(box);
    box.showModal();
    return box;
}

/** Asks a question. Gives the form values, or null when the person cancels. */
function ask(title, { text, fields = [], yes = 'OK', no = 'Cancel' } = {}) {
    return new Promise(done => {
        let answer = null;
        const form = h('form.stack', { method: 'dialog' }, text && h('p.muted', {}, text), ...fields,
            h('div.row', {}, h('button.btn.plain', { type: 'button', onclick: () => box.close() }, no), h('button.btn', {}, yes)));
        form.onsubmit = () => { answer = Object.fromEntries(new FormData(form)); };
        const box = dialog(title, form);
        box.addEventListener('close', () => done(answer));
        $('input, textarea, select', form)?.focus();
    });
}

/* ---------- Login ---------- */

const login = {
    get data() { try { return JSON.parse(localStorage.getItem('rssiBlogLogin')) || {}; } catch { return {}; } },
    get user() { return this.data.user || null; },
    save(data) {
        try { data ? localStorage.setItem('rssiBlogLogin', JSON.stringify(data)) : localStorage.removeItem('rssiBlogLogin'); } catch { /* private window */ }
        drawAccount();
        document.dispatchEvent(new Event('login'));
    },
};

/** Like fetch, but it also tells how much of the file has been sent (0 to 1). */
function sendFile(url, headers, body, onProgress) {
    return new Promise((ok, no) => {
        const x = new XMLHttpRequest();
        x.open('POST', url);
        for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
        x.upload.onprogress = e => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
        x.onload = () => ok({ status: x.status, ok: x.status >= 200 && x.status < 300, json: async () => JSON.parse(x.responseText) });
        x.onerror = x.onabort = no;
        x.send(body);
    });
}

/** Sends a request to the blog API and returns the answer, or throws an Error with a clear message. */
async function api(path, { data, file, query, quiet, onProgress } = {}) {
    const url = new URL(SERVER + 'blog-api/' + path);
    for (const [k, v] of Object.entries(query || {})) if (v !== '' && v != null) url.searchParams.set(k, v);
    const headers = {};
    const { token } = login.data;
    if (token) headers.Authorization = 'Bearer ' + token;
    let body;
    if (file) { body = new FormData(); body.append('file', file, file.name || 'photo.jpg'); }
    else if (data) { body = JSON.stringify(data); headers['Content-Type'] = 'application/json'; }

    let response, answer;
    try {
        response = await (onProgress ? sendFile(url, headers, body, onProgress) : fetch(url, { method: body ? 'POST' : 'GET', headers, body }));
    } catch {
        throw new Error('No connection to the server. Please check your internet.');
    }
    try { answer = await response.json(); } catch { answer = {}; }
    if (response.status === 401 && path !== 'google-auth/login.php') {
        if (token) login.save(null); // the login has ended
        if (!quiet && await signIn('Please sign in again to continue.')) return api(path, { data, file, query, quiet: true, onProgress });
    }
    if (!response.ok || !answer.success) {
        throw Object.assign(new Error(answer.message || 'The server did not answer. Please try again.'), { status: response.status, field: answer.field });
    }
    return answer;
}

let googleReady;
function loadGoogle() {
    googleReady ??= new Promise((ok, no) => {
        document.head.append(h('script', { src: 'https://accounts.google.com/gsi/client', onload: ok, onerror: () => { googleReady = null; no(); } }));
    });
    return googleReady;
}

/** Opens the sign-in window. Gives true after a successful sign-in. The page does not reload. */
function signIn(reason = 'Use your Google account to write, like and comment.') {
    if ($('#signin')) return Promise.resolve(false);
    return new Promise(done => {
        const place = h('div', { style: 'min-height:44px;display:flex;justify-content:center' });
        const note = h('p.hint', { role: 'alert', style: 'text-align:center' });
        const box = dialog('Sign in', h('div.stack', {}, h('p.muted', {}, reason), place, note));
        box.id = 'signin';
        let fine = false;
        box.addEventListener('close', () => done(fine));
        loadGoogle().then(() => {
            google.accounts.id.initialize({
                client_id: GOOGLE_ID,
                callback: async ({ credential }) => {
                    note.textContent = 'Signing you in…';
                    try {
                        const { token, user } = await api('google-auth/login.php', { data: { id_token: credential } });
                        fine = true;
                        login.save({ token, user });
                        box.close();
                        toast(`Welcome, ${user.name}.`);
                    } catch (e) { note.textContent = e.message; }
                },
            });
            google.accounts.id.renderButton(place, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 280 });
        }).catch(() => { note.textContent = 'Google sign-in could not load. Please check your internet or ad blocker, then try again.'; });
    });
}

async function needLogin(reason) { return !!login.user || signIn(reason); }

async function signOut() {
    try { await api('google-auth/logout.php', { data: {}, quiet: true }); } catch { /* the login is removed here anyway */ }
    login.save(null);
    if (document.body.dataset.private !== undefined) location.href = 'index.html';
}

/* ---------- Header and footer ---------- */

function drawAccount() {
    const place = $('#account');
    if (!place) return;
    const { user } = login;
    if (!user) { place.replaceChildren(h('button.btn.line', { type: 'button', onclick: () => signIn() }, 'Sign in')); return; }
    const menu = h('div.menu', { hidden: true },
        h('div', {}, h('strong', {}, user.name), h('span.small.muted', {}, user.email)),
        h('a', { href: 'user-portal.html#posts' }, icon('file-text'), 'My posts'),
        user.is_admin && h('a', { href: 'user-portal.html#review' }, icon('shield-check'), 'Admin panel'),
        h('a', { href: 'user-portal.html#profile' }, icon('person'), 'My profile'),
        h('button', { type: 'button', onclick: signOut }, icon('box-arrow-right'), 'Sign out'));
    const button = h('button', { type: 'button', 'aria-label': 'Your account', 'aria-expanded': 'false' }, face(user.name, user.picture));
    button.onclick = () => { menu.hidden = !menu.hidden; button.setAttribute('aria-expanded', !menu.hidden); };
    menu.addEventListener('click', () => { menu.hidden = true; });
    place.replaceChildren(h('div.me', {}, button, menu));
}
document.addEventListener('click', e => { const m = $('.me .menu'); if (m && !e.target.closest('.me')) m.hidden = true; });
document.addEventListener('keydown', e => { const m = $('.me .menu'); if (m && e.key === 'Escape') m.hidden = true; });

function drawFrame() {
    if (document.body.dataset.frame === 'none') return;
    const home = /\/blog\/?(index(\.html)?)?$/.test(location.pathname);
    document.body.prepend(h('header.top', {}, h('div.wrap', {},
        h('a.brand', { href: 'index.html' }, 'RSSI NGO', h('span', {}, '.'), h('em', {}, 'Blog')),
        h('nav', { 'aria-label': 'Main' },
            h('a', { href: 'index.html', 'aria-current': home && 'page' }, 'Stories'),
            h('a', { href: '/about-us' }, 'About RSSI'),
            h('a', { href: '/donation-portal' }, 'Donate')),
        h('a.btn', { href: 'create-blog.html' }, icon('pencil'), 'Write'),
        h('div', { id: 'account' }))));
    document.body.append(h('footer.foot', {}, h('div.wrap', {},
        h('span', {}, `© ${new Date().getFullYear()} Rina Shiksha Sahayak Foundation (RSSI)`),
        h('a', { href: '/' }, 'Main website'), h('a', { href: '/volunteering' }, 'Volunteer'), h('a', { href: '/contact-us' }, 'Contact'))));
    drawAccount();
}

/* ---------- The article, used by the post page and by the preview ---------- */

function article(post) {
    const design = post.design === 'cover' && !post.featured_image ? 'classic' : post.design || 'classic';
    const head = h('div.art-head', {},
        post.category_name && h('a.cat', { href: 'index.html?category=' + encodeURIComponent(post.category) }, post.category_name),
        h('h1', {}, post.title || 'Untitled'),
        post.excerpt && post.show_excerpt !== false && h('p.sum', {}, post.excerpt),
        h('div.by', {}, face(post.author_name, post.author_photo),
            h('span', {}, post.author_id && post.is_live ? h('a', { href: authorUrl(post.author_id) }, h('strong', {}, post.author_name || 'RSSI NGO')) : h('strong', {}, post.author_name || 'RSSI NGO'), h('br'),
                [day(post.published_at || post.created_at), `${post.reading_time} min read`, post.views > 0 && plural(post.views, 'view')].filter(Boolean).join(', '))));
    const cover = post.featured_image && h('div.art-cover', {}, h('img', { src: post.featured_image, alt: '', fetchpriority: 'high' }));
    const body = h('div.rb');
    body.innerHTML = post.content; // cleaned by the server (clean_html in _lib.php)
    finish(body);
    return h('article.design-' + design, {},
        design === 'cover' ? h('div.hero', {}, cover, head) : [head, cover], body);
}

/** Small fixes that also make older posts look right. */
function finish(body) {
    for (const f of body.querySelectorAll('iframe')) {
        f.loading = 'lazy';
        f.title ||= 'Video';
        f.removeAttribute('width'); f.removeAttribute('height');
        if (!f.closest('.rb-video')) { const box = h('div.rb-video'); f.replaceWith(box); box.append(f); }
    }
    for (const t of body.querySelectorAll('table')) { const box = h('div.scroll', { tabindex: 0 }); t.replaceWith(box); box.append(t); }
    for (const a of body.querySelectorAll('a[target]')) a.rel = 'noopener';
    for (const i of body.querySelectorAll('.rb-img img, .rb-video')) {
        if (!i.style.width) continue; // the writer's own size
        const box = i.closest('.rb-img, .rb-video');
        box.classList.add('rb-sized');
        box.style.setProperty('--w', i.style.width);
        i.style.width = '';
    }
    for (const i of body.querySelectorAll('img')) {
        i.loading = 'lazy';
        if (!i.closest('a')) i.onclick = () => {
            const box = h('dialog.zoom', { 'aria-label': 'Photo', onclick: () => box.close(), onclose: () => box.remove() },
                h('img', { src: i.src, alt: i.alt }), h('button.close', { 'aria-label': 'Close' }, icon('x-lg')));
            document.body.append(box); box.showModal();
        };
    }
    // The large first letter does not suit scripts such as Hindi, or very short openings.
    const first = body.querySelector(':scope > p');
    if (!first || !/^[A-Za-z]/.test(first.textContent.trim()) || first.textContent.length < 120 || first.firstElementChild?.tagName === 'IMG') body.classList.add('no-cap');
}

/** The "back to top" button, as on the main website. */
function drawScrollTop() {
    const button = h('button.scroll-top', { type: 'button', 'aria-label': 'Back to top', onclick: () => scrollTo({ top: 0 }) }, icon('arrow-up-short'));
    const show = () => button.classList.toggle('active', scrollY > 100);
    document.addEventListener('scroll', show, { passive: true });
    document.body.append(button);
    show();
}

drawFrame();
drawScrollTop();
// Read the account again, in case the name or the admin access changed.
if (login.user) api('profile.php', { quiet: true }).then(({ user }) => {
    if (JSON.stringify(user) !== JSON.stringify(login.user)) login.save({ ...login.data, user });
}).catch(() => { });
