/* Blog home: search, topics and the list of posts. The choices are kept in the address, so a view can be shared. */
'use strict';

const PAGE = 9;
const intro = [...$('#intro').children];
let filter = {}, shown = 0, request = 0;

function byline(p) {
    return h('div.by', {}, face(p.author_name, p.author_photo),
        h('span', {}, h('strong', {}, p.author_name || 'RSSI NGO'), ', ' + day(p.published_at || p.created_at)));
}

function card(p, lead) {
    return h(lead ? 'a.story.lead' : 'a.story', { href: postUrl(p.slug) }, picture(p.featured_image, lead),
        h('div.body', {}, h('span.cat', {}, p.category_name || ''), h(lead ? 'h2' : 'h3', {}, p.title), h('p', {}, p.excerpt), byline(p)));
}

function go(change) {
    filter = { ...filter, ...change };
    const q = new URLSearchParams(Object.entries(filter).filter(([, v]) => v));
    history.pushState(null, '', q.size ? '?' + q : location.pathname);
    load();
}

function readAddress() {
    const q = new URLSearchParams(location.search);
    filter = Object.fromEntries(['category', 'tag', 'search', 'author'].map(k => [k, q.get(k) || '']));
    $('#search').value = filter.search;
}

const chip = (text, on, change) => h('button.chip', { type: 'button', 'aria-pressed': String(on), onclick: () => go(change) }, text);

async function load(more) {
    const mine = ++request;
    const filtered = Object.values(filter).some(Boolean);
    if (!more) { shown = 0; $('#lead').replaceChildren(); $('#list').replaceChildren(h('span.wait', { style: 'grid-column:1/-1' })); $('#more').hidden = true; }
    try {
        const limit = !more && !filtered ? PAGE + 1 : PAGE; // the first post is shown large
        const r = await api('get_blogs.php', { query: { ...filter, limit, offset: shown } });
        if (mine !== request) return;
        const posts = [...r.posts];
        if (!more) {
            $('#list').replaceChildren();
            if (r.categories.length) $('#cats').replaceChildren(
                chip('All stories', !filtered, { category: '', tag: '', search: '', author: '' }),
                ...r.categories.map(c => chip(c.name, filter.category === c.slug, { category: c.slug, tag: '', author: '' })));
            $('#tags').replaceChildren(...r.tags.map(t => chip('#' + t.name, filter.tag.toLowerCase() === t.name, { tag: t.name, category: '' })));
            $('#topics').hidden = !r.tags.length;
            if (!filtered && posts.length) $('#lead').append(card(posts.shift(), true));
            $('#intro').replaceChildren(...(r.author ? [authorCard(r.author, 'h1', h('p.small', {}, r.author.posts === 1 ? '1 story' : `${r.author.posts} stories`))] : intro));
            document.title = r.author ? `${r.author.name} | RSSI NGO Blog` : 'Blog | RSSI NGO';
            $('#found').hidden = !(filter.search || filter.tag);
            $('#found').textContent = plural(r.total, 'story').replace('storys', 'stories') + ' found'
                + (filter.search ? ` for “${filter.search}”` : '') + (filter.tag ? ` in #${filter.tag}` : '');
            if (!r.total) $('#list').append(h('div', { style: 'grid-column:1/-1' }, filtered
                ? empty('search', 'No stories found', 'Try another word or topic.', h('button.btn', { type: 'button', onclick: () => { $('#search').value = ''; go({ category: '', tag: '', search: '', author: '' }); } }, 'Show all stories'))
                : empty('pencil-square', 'The first story could be yours', 'Nothing is published yet.', h('a.btn', { href: 'create-blog.html' }, 'Write a story'))));
        }
        $('#list').append(...posts.map(p => card(p)));
        shown += r.posts.length;
        $('#more').hidden = !r.has_more;
    } catch (e) {
        if (mine === request) $('#list').replaceChildren(h('div', { style: 'grid-column:1/-1' },
            empty('wifi-off', 'The stories did not load', e.message, h('button.btn', { type: 'button', onclick: () => load() }, 'Try again'))));
    }
}

let typing;
$('#search').oninput = e => { clearTimeout(typing); typing = setTimeout(() => go({ search: e.target.value.trim() }), 400); };
$('#more button').onclick = async e => { e.currentTarget.disabled = true; await load(true); $('#more button').disabled = false; };
addEventListener('popstate', () => { readAddress(); load(); });
readAddress();
load();
