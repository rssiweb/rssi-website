/* One blog post: article, likes, sharing, comments and related stories. */
'use strict';

const page = $('#post');
const query = new URLSearchParams(location.search);
let post;

function commentBox(parent, done) {
    const field = h('textarea.field', { rows: parent ? 2 : 3, maxlength: 2000, placeholder: parent ? 'Write a reply' : 'What do you think?', 'aria-label': parent ? 'Your reply' : 'Your comment' });
    const button = h('button.btn', {}, parent ? 'Reply' : 'Comment');
    const form = h('form', {}, field, h('div.row', { style: 'margin-top:10px' }, button));
    form.onsubmit = async e => {
        e.preventDefault();
        if (!field.value.trim() || !await needLogin('Sign in to comment.')) return;
        button.disabled = true;
        try {
            const { comment } = await api('handle_comment.php', { data: { post_id: post.id, parent_id: parent, content: field.value } });
            field.value = '';
            done(comment);
        } catch (err) { toast(err.message, true); }
        button.disabled = false;
    };
    return form;
}

function drawComment(c, isReply) {
    const replies = h('div', {}, (c.replies || []).map(r => drawComment(r, true)));
    const place = h('div');
    const el = h('div.comment', {}, face(c.user_name, c.user_photo), h('div', {},
        h('strong', {}, c.user_name || 'Guest'), ' ', h('span.small.muted', {}, day(c.created_at)),
        h('p', {}, c.content),
        !isReply && h('button.link', {
            type: 'button', onclick: () => {
                if (place.firstChild) { place.replaceChildren(); return; }
                place.append(commentBox(c.id, r => { replies.append(drawComment(r, true)); place.replaceChildren(); }));
                $('textarea', place).focus();
            }
        }, 'Reply'),
        c.can_delete && h('button.link', {
            type: 'button', onclick: async () => {
                if (!await ask('Delete this comment?', { text: isReply ? '' : 'Its replies are deleted too.', yes: 'Delete' })) return;
                try { await api('handle_comment.php', { data: { delete: Number(c.id) } }); el.remove(); toast('Comment deleted.'); } catch (e) { toast(e.message, true); }
            }
        }, 'Delete'),
        place, replies));
    return el;
}

function shareBar(likes) {
    const link = `${SERVER}blog-detail.php?slug=${encodeURIComponent(post.slug)}`; // shows the photo and title in WhatsApp and Facebook
    const text = encodeURIComponent(post.title), url = encodeURIComponent(link);
    const out = (name, label, href) => h('a.icon', { href, target: '_blank', rel: 'noopener', 'aria-label': label, title: label }, icon(name));
    const label = h('span');
    const like = h('button.btn.line.like', { type: 'button' }, icon('heart'), label);
    const draw = () => {
        like.setAttribute('aria-pressed', String(likes.mine));
        like.firstChild.className = 'bi bi-heart' + (likes.mine ? '-fill' : '');
        label.textContent = likes.count ? plural(likes.count, 'like') : 'Like';
    };
    like.onclick = async () => {
        if (!await needLogin('Sign in to like this story.')) return;
        like.disabled = true;
        try { likes = await api('handle_like.php', { data: { post_id: post.id, like: !likes.mine } }); draw(); } catch (e) { toast(e.message, true); }
        like.disabled = false;
    };
    draw();
    return h('div.bar', {}, like,
        out('whatsapp', 'Share on WhatsApp', `https://wa.me/?text=${text}%20${url}`),
        out('facebook', 'Share on Facebook', `https://www.facebook.com/sharer/sharer.php?u=${url}`),
        out('linkedin', 'Share on LinkedIn', `https://www.linkedin.com/sharing/share-offsite/?url=${url}`),
        h('button.icon', {
            type: 'button', 'aria-label': 'Copy link', title: 'Copy link', onclick: async () => {
                try { await navigator.clipboard.writeText(link); toast('Link copied.'); } catch { ask('Copy this link', { fields: [h('input.field', { value: link, readonly: true })], yes: 'Done' }); }
            }
        }, icon('link-45deg')));
}

function moreStories(title, posts, link) {
    return posts.length ? h('section.wrap.section', {}, h('h2', {}, title), h('div.grid', {}, posts.map(p =>
        h('a.story', { href: postUrl(p.slug) }, picture(p.featured_image), h('div.body', {}, h('span.cat', {}, p.category_name || ''), h('h3', {}, p.title), h('div.small.muted', {}, day(p.published_at)))))),
        link && h('div.more', {}, link)) : '';
}

async function load() {
    if (!query.get('slug') && !query.get('id')) { location.replace('index.html'); return; }
    let r;
    try {
        r = await api('get_blog_detail.php', { query: { slug: query.get('slug'), id: query.get('id') }, quiet: true });
    } catch (e) {
        document.title = 'Story not found | RSSI NGO';
        page.replaceChildren(h('div.wrap', { style: 'padding-top:50px' }, e.status === 404
            ? empty('signpost-split', 'Story not found', e.message, h('a.btn', { href: 'index.html' }, 'See all stories'))
            : empty('wifi-off', 'The story did not load', e.message, h('button.btn', { onclick: load }, 'Try again'))));
        return;
    }
    post = r.post;
    document.title = `${post.title} | RSSI NGO`;
    for (const [sel, value] of [['[name=description]', post.excerpt], ['[property="og:title"]', post.title], ['[property="og:description"]', post.excerpt], ['[property="og:image"]', post.featured_image]]) {
        if (value) $('meta' + sel).content = value;
    }
    const list = h('div', {}, r.comments.map(c => drawComment(c)));
    page.replaceChildren(
        !post.is_live ? h('div.notice', {}, post.status === 'published' ? `This post will be published on ${day(post.published_at, true)}. ` : 'Only you and the admins can see this post. ', h('a', { href: 'create-blog.html?id=' + post.id }, 'Edit it')) : '',
        article(post),
        h('div.art-end', {},
            post.tags.length > 0 && h('div.chips', {}, post.tags.map(t => h('a.chip', { href: 'index.html?tag=' + encodeURIComponent(t) }, '#' + t))),
            post.is_live && shareBar(r.likes),
            post.is_live && post.can_edit && h('p', { style: 'margin-top:14px' }, h('a', { href: 'create-blog.html?id=' + post.id }, icon('pencil'), ' Edit this post')),
            post.is_live && r.author && h('section.about', { 'aria-label': 'About the author' }, authorCard(r.author, 'h2',
                r.author.posts > 1 && h('a', { href: authorUrl(r.author.id) }, `See all ${r.author.posts} stories`),
                login.user?.id === r.author.id && !r.author.bio && h('a', { href: 'user-portal.html#profile' }, 'Add a few words about yourself'))),
            post.is_live && h('section.section', { id: 'comments' }, h('h2', {}, 'Comments'), commentBox(null, c => list.prepend(drawComment(c))), list)),
        moreStories(`More from ${r.author?.name || 'this author'}`, r.author_posts || [], r.author?.posts > 4 && h('a.btn.line', { href: authorUrl(r.author.id) }, `See all ${r.author.posts} stories`)),
        moreStories('More stories', r.related_posts));
}
load();
