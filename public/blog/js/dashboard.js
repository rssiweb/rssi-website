/* My posts, profile and, for admins, the admin panel. The part after # in the address chooses the view. */
'use strict';

const box = $('#dash');
const NAMES = { draft: 'Draft', pending: 'Waiting for review', published: 'Published' };
let area, find = { search: '', status: '', page: 1 }, waiting = 0, turn = 0;

const lastNote = text => ((text || '').split('Reason:').pop() || '').trim();
const btn = (text, onclick, kind = 'line') => h(`button.btn.${kind}.tiny`, { type: 'button', onclick }, text);
const badge = (text, kind = '') => h('span.badge' + (kind && '.' + kind), {}, text);
const head = (title, ...right) => h('div.dash-head', {}, h('h1', {}, title), ...right);

/** Sends one admin action, shows the answer and loads the list again. */
async function act(data) {
    try { toast((await api('admin.php', { data })).message); draw(); } catch (e) { toast(e.message, true); }
}

function searchBox(placeholder) {
    let timer;
    return h('div.search', {}, icon('search'), h('input.field', {
        type: 'search', placeholder, 'aria-label': placeholder, value: find.search,
        oninput: e => { const v = e.target.value; clearTimeout(timer); timer = setTimeout(() => { find.search = v.trim(); find.page = 1; fill(); }, 350); },
    }));
}

function pages(total, size) {
    const last = Math.ceil(total / size);
    if (last < 2) return '';
    const go = n => () => { find.page = n; fill(); scrollTo({ top: 0 }); };
    return h('div.row.pages', {}, h('button.btn.line.tiny', { type: 'button', disabled: find.page <= 1, onclick: go(find.page - 1) }, 'Back'),
        h('span.muted', {}, `Page ${find.page} of ${last}`), h('button.btn.line.tiny', { type: 'button', disabled: find.page >= last, onclick: go(find.page + 1) }, 'Next'));
}

async function removePost(p) {
    if (!await ask('Delete this post?', { text: `“${p.title}” is deleted with its comments and likes. This cannot be undone.`, yes: 'Delete' })) return;
    try { toast((await api('delete_post.php', { data: { post_id: Number(p.id) } })).message); draw(); } catch (e) { toast(e.message, true); }
}

/* ---------- My posts and profile ---------- */

async function posts() {
    const { posts } = await api('get_user_posts.php');
    const mine = posts.map(p => h('div.item', {}, picture(p.featured_image),
        h('div', {}, h('h3', {}, h('a', { href: p.status === 'published' ? postUrl(p.slug) : 'create-blog.html?id=' + p.id }, p.title)),
            h('div.info', {}, p.is_rejected && p.status === 'draft' ? badge('Changes needed', 'back') : badge(NAMES[p.status], p.status),
                h('span', {}, day(p.published_at || p.updated_at || p.created_at)),
                p.status === 'published' && h('span', {}, [plural(p.views, 'view'), plural(p.like_count, 'like'), plural(p.comment_count, 'comment')].join(', ')))),
        h('div.acts', {},
            h('a.btn.line.tiny', { href: 'create-blog.html?id=' + p.id }, 'Edit'),
            p.status === 'pending' && btn('Take back', async () => {
                try { toast((await api('update_post_status.php', { data: { post_id: Number(p.id) } })).message); draw(); } catch (e) { toast(e.message, true); }
            }),
            p.status === 'draft' && btn('Delete', () => removePost(p), 'plain')),
        p.is_rejected && p.status === 'draft' && h('div.feedback', {}, h('strong', {}, 'What to change: '), lastNote(p.rejection_reason))));
    return [head('My posts', h('a.btn', { href: 'create-blog.html' }, icon('pencil'), 'Write')),
        ...(mine.length ? mine : [empty('pencil-square', 'Write your first story', 'Share a moment from a class, an event or your community.', h('a.btn', { href: 'create-blog.html' }, 'Start writing'))])];
}

function profile() {
    const { user } = login;
    let picked = null, url = user.picture;
    const photo = h('span', {}, face(user.name, url, '.big'));
    const save = h('button.btn', {}, 'Save');
    const form = h('form.stack', { style: 'max-width:480px' },
        h('div.row', { style: 'gap:20px' }, photo, h('button.btn.line', {
            type: 'button', onclick: () => {
                const input = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
                input.onchange = () => { [picked] = input.files; if (picked) photo.replaceChildren(face(user.name, URL.createObjectURL(picked), '.big')); };
                input.click();
            }
        }, 'Change photo')),
        h('label', {}, 'Name', h('input.field', { name: 'name', value: user.name, required: true, maxlength: 100 }), h('p.hint', {}, 'Shown on your posts and comments.')),
        h('label', {}, 'About you', h('textarea.field', { name: 'bio', rows: 4, maxlength: 400, placeholder: 'I teach maths to Class 3 and love telling stories.' }, user.bio || ''), h('p.hint', {}, 'Shown under your posts and on your author page. 400 letters at most.')),
        h('label', {}, 'Email', h('input.field', { value: user.email, disabled: true }), h('p.hint', {}, 'From your Google account. Other people do not see it.')),
        save);
    form.onsubmit = async e => {
        e.preventDefault();
        save.disabled = true;
        save.textContent = picked ? 'Uploading photo…' : 'Saving…';
        try {
            if (picked) {
                const b = await createImageBitmap(picked), s = Math.min(b.width, b.height), c = h('canvas', { width: 400, height: 400 });
                c.getContext('2d').drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, 400, 400);
                const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .88));
                url = (await api('upload_blog_image.php', { file: new File([blob], 'me.jpg', { type: 'image/jpeg' }) })).url;
                picked = null;
            }
            const r = await api('profile.php', { data: { name: form.elements.name.value, bio: form.elements.bio.value, picture: url } });
            login.save({ ...login.data, user: r.user });
            toast('Profile saved.');
        } catch (err) { toast(err.message, true); }
        save.disabled = false;
        save.textContent = 'Save';
    };
    return [head('My profile', h('a.btn.line', { href: authorUrl(user.id) }, 'See my author page')), form, h('div.section', {}, h('h2', { style: 'font-size:19px;margin-bottom:8px' }, 'Signed in on another device?'),
        h('p.muted', { style: 'margin-bottom:14px' }, 'This ends your login on all phones and computers, this one too.'),
        h('button.btn.line', { type: 'button', onclick: async () => { try { await api('google-auth/logout.php', { data: { everywhere: true } }); login.save(null); location.href = 'index.html'; } catch (e) { toast(e.message, true); } } }, 'Sign out everywhere'))];
}

/* ---------- Admin ---------- */

function adminPost(p) {
    const flag = (name, text) => btn([icon(p[name] ? 'star-fill' : 'star'), text], () => act({ action: 'flag', id: +p.id, flag: name, value: !p[name] }));
    const publish = async () => {
        const r = await ask('Publish this post?', { text: `“${p.title}” goes on the blog now, or at the time you choose.`, fields: [h('label', {}, 'Publish later (optional)', h('input.field', { type: 'datetime-local', name: 'publish_date' }))], yes: 'Publish' });
        if (r) act({ action: 'publish', id: +p.id, publish_date: r.publish_date });
    };
    const reject = async () => {
        const r = await ask('Ask for changes', { text: `${p.author_name || 'The author'} gets the post back with your note.`, fields: [h('label', {}, 'What should be changed?', h('textarea.field', { name: 'reason', rows: 4, required: true, maxlength: 1000 }))], yes: 'Send back' });
        if (r) act({ action: 'reject', id: +p.id, reason: r.reason });
    };
    const unpublish = async () => { if (await ask('Take this post off the blog?', { text: 'It becomes a draft. Nothing is deleted.', yes: 'Take off' })) act({ action: 'unpublish', id: +p.id }); };
    return h('div.item', {}, picture(p.featured_image),
        h('div', {}, h('h3', {}, h('a', { href: postUrl(p.slug) }, p.title)),
            h('div.info', {}, badge(p.is_scheduled && p.status === 'published' ? 'Scheduled' : NAMES[p.status] || p.status, p.is_scheduled ? 'pending' : p.status),
                p.is_featured && badge('Featured', 'star'), p.is_success_story && badge('Story of Change', 'star'),
                h('span', { title: p.author_email }, p.author_name || 'Unknown'), p.category_name && h('span', {}, p.category_name),
                h('span', {}, day(p.published_at || p.updated_at || p.created_at, p.is_scheduled)), p.status === 'published' && h('span', {}, plural(p.views, 'view')))),
        h('div.acts', {},
            p.status !== 'published' && btn('Publish', publish, 'main'),
            p.status === 'pending' && btn('Ask for changes', reject),
            h('a.btn.line.tiny', { href: 'create-blog.html?id=' + p.id }, 'Edit'),
            p.status === 'published' && [flag('is_featured', 'Featured'), flag('is_success_story', 'Story of Change'), btn('Take off', unpublish)],
            btn('Delete', () => removePost(p), 'plain')));
}

/** Admin lists: the frame stays while only the list below the filters is loaded again. */
let fill = () => { };
async function adminList(title, placeholder, view, item, extra) {
    const list = h('div'), top = h('div'), filters = h('div');
    fill = async () => {
        const mine = ++turn;
        try {
            const r = await api('admin.php', { query: { view, ...find } });
            if (mine !== turn) return;
            const rows = r[view];
            if (extra) extra(r, top, filters);
            list.replaceChildren(...(rows.length ? rows.map(item) : [empty('check2-circle', find.search ? 'Nothing found' : 'All done', find.search ? 'Try another word.' : 'There is nothing here at the moment.')]), pages(r.total, r.size));
        } catch (e) { if (mine === turn) list.replaceChildren(empty('exclamation-circle', 'This did not load', e.message, h('button.btn', { type: 'button', onclick: fill }, 'Try again'))); }
    };
    await fill();
    return [head(title), top, h('div.filters', {}, filters, searchBox(placeholder)), list];
}

const review = () => adminList('All posts', 'Search title or author', 'posts', adminPost, (r, top, filters) => {
    const c = r.counts;
    if (waiting !== c.pending) { waiting = c.pending; menu(); }
    top.replaceChildren(h('div.nums', {}, [[c.pending, 'Waiting for review'], [c.published, 'Published'], [c.draft, 'Drafts'], [c.views, 'Views in total']].map(([n, t]) => h('div', {}, h('b', {}, n.toLocaleString('en-IN')), t))));
    filters.replaceChildren(h('div.chips', {}, [['', 'All'], ['pending', 'Waiting'], ['published', 'Published'], ['draft', 'Drafts']].map(([v, t]) =>
        h('button.chip', { type: 'button', 'aria-pressed': String(find.status === v), onclick: () => { find.status = v; find.page = 1; fill(); } }, t))));
});

const comments = () => adminList('Comments', 'Search comments', 'comments', c => h('div.item.flat', {}, face(c.user_name, c.user_photo),
    h('div', {}, h('p', { style: 'overflow-wrap:anywhere;white-space:pre-line' }, c.content),
        h('div.info', {}, c.status !== 'approved' && badge('Hidden'), h('span', { title: c.user_email }, c.user_name), h('span', {}, day(c.created_at, true)), h('span', {}, 'on ', h('a', { href: postUrl(c.slug) + '#comments' }, c.title)))),
    h('div.acts', {}, btn(c.status === 'approved' ? 'Hide' : 'Show', () => act({ action: 'comment', id: +c.id, show: c.status !== 'approved' })),
        btn('Delete', async () => {
            if (!await ask('Delete this comment?', { text: 'Its replies are deleted too. This cannot be undone.', yes: 'Delete' })) return;
            try { await api('handle_comment.php', { data: { delete: +c.id } }); toast('Comment deleted.'); fill(); } catch (e) { toast(e.message, true); }
        }, 'plain'))));

const people = () => adminList('People', 'Search name or email', 'people', u => h('div.item.flat', {}, face(u.name, u.picture),
    h('div', {}, h('h3', {}, u.name), h('div.info', {}, u.is_admin && badge('Admin', 'star'), h('span', {}, u.email), h('span', {}, plural(u.posts, 'published post')), u.last_login && h('span', {}, 'Last here ' + day(u.last_login)))),
    h('div.acts', {}, u.is_me ? h('span.small.muted', {}, 'This is you') : btn(u.is_admin ? 'Remove admin' : 'Make admin', async () => {
        const ok = await ask(u.is_admin ? `Remove admin access from ${u.name}?` : `Make ${u.name} an admin?`, { text: u.is_admin ? 'This person can still write posts.' : `${u.email} will be able to publish, change and delete all posts, comments and categories, and choose other admins.`, yes: u.is_admin ? 'Remove admin' : 'Make admin' });
        if (ok) act({ action: 'make_admin', id: +u.id, value: !u.is_admin });
    }))));

async function categories() {
    const { categories } = await api('admin.php', { query: { view: 'categories' } });
    const edit = async c => {
        const r = await ask(c ? 'Rename category' : 'New category', { fields: [h('label', {}, 'Name', h('input.field', { name: 'name', value: c?.name || '', required: true, maxlength: 60 }))], yes: 'Save' });
        if (r) act({ action: 'save_category', id: +(c?.id || 0), name: r.name });
    };
    return [head('Categories', h('button.btn', { type: 'button', onclick: () => edit() }, icon('plus-lg'), 'New category')),
        ...categories.map(c => h('div.item.bare', {}, h('div', {}, h('h3', {}, c.name), h('div.info', {}, plural(c.posts, 'post'))),
            h('div.acts', {}, btn('Rename', () => edit(c)), c.posts === 0 || c.posts === '0' ? btn('Delete', async () => { if (await ask(`Delete “${c.name}”?`, { yes: 'Delete' })) act({ action: 'delete_category', id: +c.id }); }, 'plain') : '')))];
}

/* ---------- Page ---------- */

const VIEWS = { posts: [posts, 'My posts', 'file-text'], profile: [profile, 'My profile', 'person'], review: [review, 'All posts', 'shield-check'], comments: [comments, 'Comments', 'chat'], categories: [categories, 'Categories', 'folder'], people: [people, 'People', 'people'] };
const ADMIN = ['review', 'comments', 'categories', 'people'];

function current() {
    const v = location.hash.slice(1);
    return VIEWS[v] && (!ADMIN.includes(v) || login.user?.is_admin) ? v : 'posts';
}

function menu() {
    const now = current();
    const link = v => h('a', { href: '#' + v, 'aria-current': v === now && 'page' }, icon(VIEWS[v][2]), VIEWS[v][1], v === 'review' && waiting > 0 && h('b', { title: 'Waiting for review' }, waiting));
    $('.side')?.replaceChildren(...['posts', 'profile'].map(link), ...(login.user?.is_admin ? [h('strong', {}, 'Admin panel'), ...ADMIN.map(link)] : []));
    const on = $('.side [aria-current]');
    if (on) on.parentNode.scrollLeft = on.offsetLeft - 60; // on phones the menu scrolls sideways
}

async function draw() {
    if (!login.user) {
        area = null;
        box.className = 'wrap';
        box.replaceChildren(h('div', { style: 'padding-top:50px' }, empty('person-circle', 'Your blog space', 'Sign in to see your posts.', h('button.btn', { type: 'button', onclick: () => signIn() }, 'Sign in'))));
        return;
    }
    if (!area) { box.className = 'wrap dash'; box.replaceChildren(h('nav.side', { 'aria-label': 'My blog' }), area = h('div')); }
    menu();
    const view = current(), mine = ++turn;
    try {
        const parts = await VIEWS[view][0]();
        if (view === current() && area) area.replaceChildren(...parts);
    } catch (e) {
        if (mine === turn && area) area.replaceChildren(empty('exclamation-circle', 'This did not load', e.message, h('button.btn', { type: 'button', onclick: draw }, 'Try again')));
    }
}

addEventListener('hashchange', () => { find = { search: '', status: '', page: 1 }; area?.replaceChildren(h('span.wait')); draw(); });
document.addEventListener('login', draw);
draw();
if (login.user?.is_admin && current() !== 'review') api('admin.php', { query: { view: 'posts', status: 'pending' }, quiet: true }).then(r => { waiting = r.counts.pending; menu(); }).catch(() => { });
