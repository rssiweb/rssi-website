/* The writing page: editor, photos, videos, page styles, saving and publishing. */
'use strict';

const T = Tiptap;
const FONTS = [['', 'Standard font'], ['Lora, serif', 'Book font'], ['Kalam, cursive', 'Handwriting']];
const COLOURS = ['#ce1212', '#b45309', '#2b6b35', '#1f5a96', '#6b3fa0', '#a32468', '#696975', '#24242b'];
const MIN_WIDTH = 15; // the smallest photo, in % of the text
const MARKERS = ['#ffeb99', '#ffd9b8', '#d3f0d6', '#d3e6fb', '#f9d3e2'];
const DESIGNS = [
    ['classic', 'Classic', '<rect x="8" y="7" width="44" height="6" rx="2" fill="#37373f"/><rect x="8" y="17" width="44" height="17" rx="3" fill="#e9b4b4"/><path d="M8 39h44M8 44h34" stroke="#b5b4bd" stroke-width="2"/>'],
    ['cover', 'Big photo', '<rect width="60" height="32" fill="#e9b4b4"/><rect y="14" width="60" height="18" fill="#37373f" opacity=".55"/><rect x="8" y="21" width="34" height="6" rx="2" fill="#fff"/><path d="M8 39h44M8 44h34" stroke="#b5b4bd" stroke-width="2"/>'],
    ['story', 'Story', '<rect x="13" y="7" width="34" height="6" rx="2" fill="#37373f"/><rect x="8" y="17" width="44" height="12" rx="3" fill="#e9b4b4"/><text x="7" y="46" font-family="Georgia" font-size="15" fill="#ce1212">A</text><path d="M20 37h32M20 43h32" stroke="#b5b4bd" stroke-width="2"/>'],
];
const isWeb = url => /^https?:\/\/[^\s]+\.[^\s]+/i.test(url);

/* ---------- Special parts of a post ---------- */

const Photo = T.Node.create({
    name: 'photo', group: 'block', content: 'inline*', marks: '', isolating: true, draggable: true, selectable: true,
    addAttributes: () => ({ src: { default: '' }, alt: { default: '' }, size: { default: '' }, width: { default: null } }), // width: % of the text, null = the size's own width
    parseHTML: () => [
        {
            tag: 'figure', getAttrs: el => {
                const img = el.querySelector('img');
                return img ? { src: img.src, alt: img.alt, size: (el.className.match(/rb-(wide|small|left|right)/) || [])[1] || '', width: ownWidth(img) } : false;
            }, contentElement: el => el.querySelector('figcaption') || document.createElement('p'),
        },
        { tag: 'img[src]', getAttrs: el => (/^https?:|^data:image\//.test(el.src) ? { src: el.src, alt: el.alt, width: ownWidth(el) } : false) },
    ],
    renderHTML: ({ node: { attrs: a } }) => ['figure', { class: 'rb-img' + (a.size ? ' rb-' + a.size : '') }, ['img', { src: a.src, alt: a.alt, style: a.width ? `width:${a.width}%` : null }], ['figcaption', 0]],
    addNodeView: () => mediaView,
    addKeyboardShortcuts() {
        return {
            Enter: () => {
                const { $from } = this.editor.state.selection;
                return $from.parent.type.name === 'photo' && this.editor.chain().insertContentAt($from.after(), { type: 'paragraph' }).focus($from.after() + 1).run();
            },
        };
    },
});

/** The width of a saved photo or video in % of the text. Photos from the old editor can have a width in pixels. */
function ownWidth(img) {
    const w = img.style.width;
    const n = Math.round(w.endsWith('%') ? parseFloat(w) : w.endsWith('px') ? parseFloat(w) / 7.2 : 0);
    return n && n < 100 ? Math.max(MIN_WIDTH, n) : null;
}

/** A photo or video in the editor, with handles on its corners and sides to change its size, as in Word. */
function mediaView({ node, getPos, editor }) {
    const kind = node.type.name, isPhoto = kind === 'photo';
    const img = isPhoto ? h('img', { draggable: 'false' }) : h('iframe', { title: 'Video', tabindex: -1 }), label = h('span.rz-label', { hidden: true });
    const frame = h('div.rz', { contenteditable: 'false' }, img, label, ['nw', 'ne', 'sw', 'se', 'w', 'e'].map(side => h('span.rz-handle.rz-' + side, { 'data-side': side })));
    const contentDOM = isPhoto ? h('figcaption') : null, dom = h(isPhoto ? 'figure' : 'div', {}, frame, contentDOM);
    const draw = () => {
        const a = node.attrs;
        if (img.getAttribute('src') !== a.src) img.src = a.src;
        if (isPhoto) img.alt = a.alt || '';
        const selected = dom.classList.contains('ProseMirror-selectednode');
        dom.className = (isPhoto ? 'rb-img' : 'rb-video') + (a.size ? ' rb-' + a.size : '') + (a.width ? ' rb-sized' : '') + (selected ? ' ProseMirror-selectednode' : '');
        dom.style.setProperty('--w', a.width ? a.width + '%' : '');
    };
    frame.onclick = e => { if (!e.target.dataset?.side) editor.commands.setNodeSelection(getPos()); };
    frame.onpointerdown = e => {
        const side = e.target.dataset?.side;
        if (!side || e.button) return;
        e.preventDefault();
        e.target.setPointerCapture(e.pointerId);
        const full = editor.view.dom.clientWidth, start = dom.getBoundingClientRect().width, x = e.clientX;
        const beside = /left|right/.test(node.attrs.size);
        const speed = (side.includes('w') ? -1 : 1) * (beside ? 1 : 2); // a photo or video in the middle grows on both sides
        let now = null;
        const move = ev => {
            const raw = (start + (ev.clientX - x) * speed) / full * 100;
            now = Math.min(100, Math.max(MIN_WIDTH, Math.round(raw)));
            if (Math.abs(now - 50) < 2) now = 50;
            const wide = !beside && raw > 104;
            dom.classList.remove('rb-small');
            dom.classList.toggle('rb-wide', wide);
            dom.classList.toggle('rb-sized', !wide);
            dom.style.setProperty('--w', now + '%');
            label.hidden = false;
            label.textContent = wide ? 'Wide' : now + '%';
            now = wide ? 'wide' : now;
        };
        const done = ev => {
            e.target.onpointermove = e.target.onpointerup = e.target.onpointercancel = null;
            label.hidden = true;
            if (now === null || ev.type === 'pointercancel') { draw(); return; }
            editor.chain().setNodeSelection(getPos()).updateAttributes(kind, resized(node.attrs, now)).run();
        };
        e.target.onpointermove = move;
        e.target.onpointerup = e.target.onpointercancel = done;
    };
    draw();
    return {
        dom, ...(contentDOM && { contentDOM }),
        update(next) { if (next.type !== node.type) return false; node = next; draw(); return true; },
        stopEvent: e => !!e.target.dataset?.side,
        ignoreMutation: m => m.type !== 'selection' && !contentDOM?.contains(m.target),
    };
}

/** The new attributes for a width in %, or 'wide'. */
function resized(a, width) {
    if (width === 'wide') return { size: 'wide', width: null };
    return { size: /left|right/.test(a.size) ? a.size : '', width: width >= 100 && !/left|right/.test(a.size) ? null : width };
}

const Gallery = T.Node.create({
    name: 'gallery', group: 'block', atom: true, draggable: true,
    addAttributes: () => ({ photos: { default: [], rendered: false } }),
    parseHTML: () => [{ tag: 'div.rb-gallery', priority: 60, getAttrs: el => ({ photos: [...el.querySelectorAll('img')].map(i => ({ src: i.src, alt: i.alt })) }) }],
    renderHTML: ({ node }) => ['div', { class: 'rb-gallery' }, ...node.attrs.photos.map(p => ['img', { src: p.src, alt: p.alt || '' }])],
});

const Video = T.Node.create({
    name: 'video', group: 'block', atom: true, draggable: true,
    addAttributes: () => ({ src: { default: '' }, size: { default: '', rendered: false }, width: { default: null, rendered: false } }),
    parseHTML: () => [
        { tag: 'div.rb-video', priority: 60, getAttrs: el => { const src = videoLink(el.querySelector('iframe')?.src || ''); return src ? { src, size: (el.className.match(/rb-(wide|small|left|right)/) || [])[1] || '', width: ownWidth(el) } : false; } },
        { tag: 'iframe', getAttrs: el => { const src = videoLink(el.src); return src ? { src } : false; } },
    ],
    renderHTML: ({ node: { attrs: a } }) => ['div', { class: 'rb-video' + (a.size ? ' rb-' + a.size : ''), style: a.width ? `width:${a.width}%` : null }, ['iframe', { src: a.src, allowfullscreen: '' }]],
    addNodeView: () => mediaView,
});

const Note = T.Node.create({
    name: 'note', group: 'block', content: 'block+', defining: true,
    addAttributes: () => ({ kind: { default: 'info', rendered: false } }),
    parseHTML: () => [{ tag: 'div.rb-note', priority: 60, getAttrs: el => ({ kind: (el.className.match(/rb-note-(\w+)/) || [])[1] || 'info' }) }],
    renderHTML: ({ node }) => ['div', { class: 'rb-note rb-note-' + node.attrs.kind }, 0],
});

const LinkButton = T.Node.create({
    name: 'linkButton', group: 'block', atom: true, draggable: true,
    addAttributes: () => ({ href: { default: '', rendered: false }, text: { default: '', rendered: false } }),
    parseHTML: () => [{ tag: 'p.rb-button', priority: 60, getAttrs: el => { const a = el.querySelector('a'); return a ? { href: a.href, text: a.textContent } : false; } }],
    renderHTML: ({ node: { attrs: a } }) => ['p', { class: 'rb-button' }, ['a', { href: a.href, target: '_blank' }, a.text]],
});

const Quote = T.Blockquote.extend({
    addAttributes: () => ({ big: { default: false, parseHTML: el => el.classList.contains('rb-pull'), renderHTML: a => (a.big ? { class: 'rb-pull' } : {}) } }),
});

/** The player address for a YouTube, Vimeo or Google Drive link, or ''. */
function videoLink(url) {
    let m = url.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/);
    if (m) return `https://www.youtube-nocookie.com/embed/${m[1]}`;
    m = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (m) return `https://player.vimeo.com/video/${m[1]}`;
    m = url.match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]{10,})/);
    return m ? `https://drive.google.com/file/d/${m[1]}/preview` : '';
}

/* ---------- State ---------- */

const post = { id: 0, title: '', excerpt: '', featured_image: '', category: '', tags: [], design: 'classic', slug: '', status: 'draft', content: '' };
let editor, changed = false, saving = null, timer, uploads = 0, categories = [], ready = false;
const ui = {};
const backupKey = () => 'rssiBlogBackup-' + (post.id || 'new');
const isAdmin = () => !!login.user?.is_admin;

function collect() {
    const { id, title, excerpt, featured_image, category, tags, design, slug } = post;
    return { id, title: title.trim(), excerpt: excerpt.trim(), featured_image, category, tags, design, slug, content: editor.getHTML() };
}

function state(text) { ui.state.textContent = text; }

function touch() {
    if (!ready) return;
    changed = true;
    drawChecks();
    try { localStorage.setItem(backupKey(), JSON.stringify({ at: Date.now(), ...collect() })); } catch { /* storage is full or off */ }
    clearTimeout(timer);
    if (post.status !== 'draft') state('Changes not saved yet');
    else if (!post.title.trim()) state('Add a title to save your draft');
    else { state('Writing…'); timer = setTimeout(() => save('draft', { autosave: true }), 2500); }
}

/* ---------- Saving ---------- */

async function save(status, extra = {}) {
    clearTimeout(timer);
    while (saving) await saving; // never two saves at once, or a new post could be created twice
    let finished;
    saving = new Promise(r => { finished = r; });
    changed = false;
    state('Saving…');
    try {
        const oldKey = backupKey();
        const r = await api('save_blog.php', { data: { ...collect(), status, ...extra }, quiet: extra.autosave });
        post.slug = r.slug;
        post.status = r.status;
        if (!post.id) { post.id = r.post_id; history.replaceState(null, '', '?id=' + post.id); }
        ui.slug.value = r.slug;
        if (!changed) { try { localStorage.removeItem(oldKey); localStorage.removeItem(backupKey()); } catch { /* storage is off */ } }
        state((changed ? 'Writing…' : 'Saved at ' + new Date().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })));
        drawActions();
        return r;
    } catch (e) {
        changed = true;
        state(e.status === 401 ? 'Not saved. Please sign in again.' : 'Not saved');
        if (!extra.autosave) {
            toast(e.message, true);
            if (e.field === 'title') ui.title.focus();
            if (e.field === 'category') { ui.side.classList.add('open'); ui.category.focus(); }
        }
        return null;
    } finally {
        saving = null;
        finished();
        if (changed && extra.autosave && post.title.trim()) timer = setTimeout(() => save('draft', { autosave: true }), 8000);
    }
}

const problems = () => checks().filter(c => c.needed && !c.done);

function readyToSend() {
    if (uploads) { toast('Please wait until the upload is finished.', true); return false; }
    const [first] = problems();
    if (first) { toast(first.fix, true); ui.side.classList.add('open'); return false; }
    return true;
}

async function sendForReview() {
    if (!readyToSend()) return;
    const live = post.status === 'published';
    if (!await ask('Send this post for review?', {
        text: live ? 'This post is on the blog now. It goes off the blog until an admin approves your changes.' : 'An admin reads it and then publishes it. You will see the answer in My posts.',
        yes: 'Send for review',
    })) return;
    if (await save('pending')) finish('Your post is with the admins', 'You can follow it in My posts.');
}

async function publish() {
    if (!readyToSend()) return;
    if (post.status === 'published') { if (await save('published')) toast('Post updated.'); return; }
    const r = await ask('Publish this post?', {
        text: 'It goes on the blog now, or at the time you choose.',
        fields: [h('label', {}, 'Publish later (optional)', h('input.field', { type: 'datetime-local', name: 'publish_date' }))], yes: 'Publish',
    });
    if (!r) return;
    if (await save('published', { publish_date: r.publish_date })) {
        const later = r.publish_date && new Date(r.publish_date) > new Date();
        finish(later ? 'Your post is scheduled' : 'Your post is published', later ? `It goes on the blog on ${day(r.publish_date, true)}.` : 'Share it with your friends and partners.');
    }
}

function finish(title, text) {
    dialog(title, h('p.muted', {}, text), h('div.row', {}, h('a.btn.plain', { href: 'user-portal.html#posts' }, 'My posts'), h('a.btn', { href: postUrl(post.slug) }, 'View post')));
}

/* ---------- Photos and videos ---------- */

/** Makes a large photo smaller before it is sent. GIFs stay as they are, so they keep moving. */
async function shrink(file) {
    if (file.type === 'image/gif' || (file.size < 400e3 && /jpeg|png|webp/.test(file.type))) return file;
    let bitmap;
    try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('This photo cannot be opened. Please use a JPG or PNG photo.'); }
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const c = h('canvas', { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bitmap, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .85));
    return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}

/** A box that shows the chosen photo or video while it is being sent, so nobody chooses it a second time. */
function uploadBox(files) {
    const first = files[0], url = URL.createObjectURL(first), isVideo = first.type.startsWith('video/');
    const media = isVideo ? h('video', { src: url + '#t=0.1', preload: 'metadata', playsinline: true }) : h('img', { src: url, alt: '' });
    media.muted = true;
    media.onerror = () => media.remove(); // some phones' photo and video types cannot be shown here
    const fill = h('span'), label = h('strong');
    const el = h('div.uploading', { contenteditable: 'false', role: 'status' }, media, h('div', {}, h('span.wait'), label, h('span.meter', {}, fill)));
    const what = isVideo ? 'video' : 'photo';
    return {
        el,
        show(n, part) {
            const many = files.length > 1 ? `${what} ${n + 1} of ${files.length}` : what;
            label.textContent = part === undefined ? `Preparing ${many}…` : part < 1 ? `Uploading ${many}… ${Math.round(part * 100)}%` : `Almost ready, please wait…`;
            fill.style.width = Math.round((n + (part || 0)) / files.length * 100) + '%';
        },
        end() { URL.revokeObjectURL(url); el.remove(); },
    };
}

/** Waits until the browser has the finished photo, so it replaces the preview without a blank moment. */
function loaded(src) {
    return new Promise(done => { const i = new Image(); i.onload = i.onerror = done; i.src = src; setTimeout(done, 15000); });
}

async function upload(files, box) {
    const done = [];
    uploads++;
    try {
        for (const [i, f] of [...files].entries()) {
            const isVideo = f.type.startsWith('video/');
            box.show(i);
            state(`Uploading ${isVideo ? 'video' : 'photo'}…`);
            try {
                if (isVideo && f.size > 25 * 1024 * 1024) throw new Error('This video is larger than 25 MB. Please put it on YouTube and paste the link.');
                const r = await api('upload_blog_image.php', { file: isVideo ? f : await shrink(f), onProgress: part => box.show(i, part) });
                if (!isVideo) await loaded(r.url);
                done.push(r);
            } catch (e) { toast(`${f.name}: ${e.message}`, true); }
        }
    } finally { uploads--; state(done.length ? 'Uploaded' : 'Not uploaded'); }
    return done;
}

/** Keeps the upload boxes at their place in the text while the writer goes on writing. They are never saved with the post. */
const uploadKey = new T.PluginKey('uploads');
const Uploads = T.Extension.create({
    name: 'uploads',
    addProseMirrorPlugins: () => [new T.Plugin({
        key: uploadKey,
        state: {
            init: () => T.DecorationSet.empty,
            apply(tr, set) {
                set = set.map(tr.mapping, tr.doc);
                const { add, remove } = tr.getMeta(uploadKey) || {};
                if (add) set = set.add(tr.doc, [T.Decoration.widget(add.pos, add.box.el, { key: 'upload' + add.id, id: add.id, side: -1, stopEvent: () => true, ignoreSelection: true })]);
                if (remove) set = set.remove(set.find(undefined, undefined, spec => spec.id === remove));
                return set;
            },
        },
        props: { decorations: s => uploadKey.getState(s) },
    })],
});

/** Shows the upload box in the text at once and sends the files. Then finish(results, position, cursorMoved) puts them in. */
let uploadId = 0;
async function uploadInText(files, at, finish, writeBelow = true) {
    const id = ++uploadId, box = uploadBox(files), { doc } = editor.state;
    const $at = doc.resolve(Math.min(at, doc.content.size));
    const isBlank = $at.depth && $at.node(1).type.name === 'paragraph' && !$at.node(1).content.size;
    const pos = !$at.depth ? $at.pos : isBlank ? $at.before(1) : $at.after(1);
    box.show(0);
    const { tr } = editor.state;
    if (writeBelow && doc.nodeAt(pos)?.type.name !== 'paragraph') tr.insert(pos, editor.schema.nodes.paragraph.create());
    editor.view.dispatch(tr.setMeta(uploadKey, { add: { id, pos, box } }));
    if (writeBelow) editor.chain().setTextSelection(pos + 1).focus().run(); // the writer can go on below the photo
    box.el.scrollIntoView({ block: 'nearest' });
    const before = editor.state;
    const results = await upload(files, box);
    const place = uploadKey.getState(editor.state)?.find(undefined, undefined, spec => spec.id === id)[0];
    editor.view.dispatch(editor.state.tr.setMeta(uploadKey, { remove: id }));
    box.end();
    if (results.length) finish(results, place ? place.from : editor.state.doc.content.size, !before.doc.eq(editor.state.doc) || !before.selection.eq(editor.state.selection));
}

function pick(accept, multiple) {
    return new Promise(done => {
        const input = h('input', { type: 'file', accept, multiple });
        input.onchange = () => done([...input.files]);
        input.oncancel = () => done([]);
        input.click();
    });
}

async function addPhotos(files, pos) {
    files = files || await pick('image/*', true);
    if (!files.length) return;
    const together = files.length > 1 && await ask(`${files.length} photos`, { text: 'Show them together as a gallery?', yes: 'Gallery', no: 'One below the other' });
    await uploadInText(files, pos ?? editor.state.selection.to, (photos, at, moved) => insert(together && photos.length > 1
        ? { type: 'gallery', attrs: { photos: photos.map(p => ({ src: p.url, alt: '' })) } }
        : photos.map(p => ({ type: 'photo', attrs: { src: p.url } })), at, moved));
}

/** Puts blocks after the paragraph where the cursor is. The cursor then goes below them, so the next words do not replace them.
    With keepCursor it stays where the writer is writing now. */
function insert(blocks, at = editor.state.selection.to, keepCursor = false) {
    const { doc } = editor.state;
    const $at = doc.resolve(Math.min(at, doc.content.size));
    const block = $at.depth ? $at.node(1) : null;
    const to = block ? $at.after(1) : $at.pos;
    const from = block && block.type.name === 'paragraph' && !block.content.size ? $at.before(1) : to;
    const nodes = [].concat(blocks).map(b => editor.schema.nodeFromJSON(b));
    const next = doc.nodeAt(to);
    if (!next || next.type.name !== 'paragraph') nodes.push(editor.schema.nodes.paragraph.create());
    const inside = nodes[0].type.name === 'note'; // write in the note first
    const below = from + nodes.slice(0, next?.type.name === 'paragraph' ? undefined : -1).reduce((n, x) => n + x.nodeSize, 0);
    const chain = editor.chain().command(({ tr }) => { tr.replaceWith(from, to, nodes); return true; });
    (keepCursor ? chain : chain.focus(inside ? from + 2 : below + 1)).run();
}

async function addVideo() {
    const link = h('input.field', { name: 'url', type: 'text', inputmode: 'url', placeholder: 'https://youtu.be/…' });
    let fromFile = false;
    const file = h('button.btn.line', { type: 'button', onclick: e => { fromFile = true; e.target.closest('dialog').close(); } }, icon('upload'), 'Upload a short video (25 MB at most)');
    const r = await ask('Add a video', { fields: [h('label', {}, 'YouTube, Vimeo or Google Drive link', link), file], yes: 'Add video' });
    if (fromFile) {
        const [f] = await pick('video/mp4,video/webm,video/quicktime');
        if (f) await uploadInText([f], editor.state.selection.to, ([v], at, moved) => {
            insert({ type: 'video', attrs: { src: v.url } }, at, moved);
            toast('Video added. Google needs a few minutes before it plays.');
        });
        return;
    }
    if (!r) return;
    const src = videoLink(r.url);
    if (src) insert({ type: 'video', attrs: { src } }); else toast('This is not a YouTube, Vimeo or Google Drive video link.', true);
}

async function setCover() {
    const [f] = await pick('image/*');
    if (!f) return;
    const box = uploadBox([f]);
    ui.cover.replaceChildren(box.el);
    const [p] = await upload([f], box);
    box.end();
    if (p) post.featured_image = p.url;
    drawCover();
    if (p) touch();
}

/* ---------- Toolbar ---------- */

const run = change => () => { change(editor.chain().focus()).run(); };

async function setLink() {
    const old = editor.getAttributes('link').href || '';
    if (editor.state.selection.empty && !old) { toast('Select the words for the link first.', true); return; }
    const r = await ask('Link', { fields: [h('label', {}, 'Web address', h('input.field', { name: 'url', value: old, placeholder: 'https://', inputmode: 'url' }), h('p.hint', {}, 'Leave it empty to remove the link.'))], yes: 'Save' });
    if (!r) return;
    let url = r.url.trim();
    if (!url) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return; }
    if (!/^(https?:|mailto:|tel:)/i.test(url)) url = 'https://' + url;
    if (!isWeb(url) && !/^(mailto|tel):/i.test(url)) { toast('Please write a full web address.', true); return; }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url, target: '_blank' }).run();
}

async function addButton(old = {}) {
    const r = await ask('Button', {
        fields: [h('label', {}, 'Text on the button', h('input.field', { name: 'text', value: old.text || '', required: true, maxlength: 60, placeholder: 'Donate now' })),
            h('label', {}, 'Web address', h('input.field', { name: 'href', value: old.href || '', required: true, placeholder: 'https://', inputmode: 'url' }))], yes: 'Save',
    });
    if (!r) return;
    const href = /^https?:/i.test(r.href) ? r.href.trim() : 'https://' + r.href.trim();
    if (!isWeb(href)) { toast('Please write a full web address.', true); return; }
    if (old.href) editor.chain().focus().updateAttributes('linkButton', { text: r.text, href }).run();
    else insert({ type: 'linkButton', attrs: { text: r.text, href } });
}

function colourMenu(button, colours, choose) {
    if ($('.pop')) { $('.pop').remove(); return; }
    const shut = () => { pop.remove(); document.removeEventListener('pointerdown', outside); };
    const outside = e => { if (!pop.contains(e.target) && !button.contains(e.target)) shut(); };
    const pop = h('div.pop', { role: 'menu' }, h('button', { type: 'button', title: 'Remove colour', 'aria-label': 'Remove colour', onclick: () => { choose(null); shut(); } }, icon('slash-circle')),
        colours.map(c => h('button', { type: 'button', style: 'background:' + c, 'aria-label': 'Colour ' + c, onclick: () => { choose(c); shut(); } })));
    document.body.append(pop);
    const b = button.getBoundingClientRect();
    pop.style.top = b.bottom + 6 + 'px';
    pop.style.left = Math.max(8, Math.min(b.left, innerWidth - pop.offsetWidth - 8)) + 'px';
    document.addEventListener('pointerdown', outside);
}

function toolbar() {
    const watch = [];
    const b = (name, label, action, on) => {
        const el = h('button', { type: 'button', title: label, 'aria-label': label, onmousedown: e => e.preventDefault(), onclick: action }, icon(name));
        if (on) watch.push(() => el.setAttribute('aria-pressed', String(on())));
        return el;
    };
    const add = (name, text, action) => h('button.add', { type: 'button', onmousedown: e => e.preventDefault(), onclick: action }, icon(name), text);
    const line = () => h('hr', { 'aria-hidden': 'true' });
    const is = (...a) => () => editor.isActive(...a);

    const kind = h('select', { 'aria-label': 'Text type' }, [['0', 'Text'], ['2', 'Heading'], ['3', 'Small heading']].map(([v, t]) => h('option', { value: v }, t)));
    kind.onchange = () => { const l = +kind.value; const c = editor.chain().focus(); (l ? c.setHeading({ level: l }) : c.setParagraph()).run(); };
    watch.push(() => { kind.value = editor.isActive('heading') ? (editor.getAttributes('heading').level > 2 ? '3' : '2') : '0'; });
    const font = h('select', { 'aria-label': 'Font' }, FONTS.map(([v, t]) => h('option', { value: v }, t)));
    font.onchange = () => { const c = editor.chain().focus(); (font.value ? c.setFontFamily(font.value) : c.unsetFontFamily()).run(); };
    watch.push(() => { const f = editor.getAttributes('textStyle').fontFamily || ''; font.value = FONTS.find(([v]) => v && f.includes(v.split(',')[0]))?.[0] ?? ''; });

    const align = (v, name, label) => b(name, label, run(c => c.setTextAlign(v)), () => editor.isActive({ textAlign: v }));
    const main = h('div.tools', { role: 'toolbar', 'aria-label': 'Formatting' },
        kind, font,
        b('type-bold', 'Bold', run(c => c.toggleBold()), is('bold')),
        b('type-italic', 'Italic', run(c => c.toggleItalic()), is('italic')),
        b('type-underline', 'Underline', run(c => c.toggleUnderline()), is('underline')),
        b('palette', 'Text colour', e => colourMenu(e.currentTarget, COLOURS, c => (c ? editor.chain().focus().setColor(c) : editor.chain().focus().unsetColor()).run())),
        b('highlighter', 'Highlight', e => colourMenu(e.currentTarget, MARKERS, c => (c ? editor.chain().focus().setHighlight({ color: c }) : editor.chain().focus().unsetHighlight()).run()), is('highlight')),
        b('link-45deg', 'Link', setLink, is('link')),
        line(),
        align('left', 'text-left', 'Left'), align('center', 'text-center', 'Centre'),
        b('list-ul', 'List', run(c => c.toggleBulletList()), is('bulletList')),
        b('list-ol', 'Numbered list', run(c => c.toggleOrderedList()), is('orderedList')),
        b('quote', 'Quote', run(c => c.toggleBlockquote()), is('blockquote')),
        line(),
        add('image', 'Photo', () => addPhotos()), add('play-btn', 'Video', addVideo),
        add('lightbulb', 'Note', () => insert({ type: 'note', content: [{ type: 'paragraph' }] })),
        add('hand-index', 'Button', () => addButton()),
        add('table', 'Table', () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()),
        b('dash-lg', 'Dividing line', () => insert({ type: 'horizontalRule' })),
        line(),
        b('arrow-counterclockwise', 'Undo', run(c => c.undo())), b('arrow-clockwise', 'Redo', run(c => c.redo())),
        b('eraser', 'Clear formatting', run(c => c.unsetAllMarks().clearNodes())));

    // A second row appears for the part where the cursor is.
    const sub = h('div.tools.sub', { hidden: true });
    const say = (text, action, on) => h('button', { type: 'button', onmousedown: e => e.preventDefault(), onclick: action, 'aria-pressed': on === undefined ? null : String(on) }, text);
    const remove = type => say('Remove', () => {
        const { selection } = editor.state;
        if (selection.node) editor.chain().focus().deleteSelection().run(); else editor.chain().focus().deleteNode(type).run();
    });
    let last;
    const drawSub = () => {
        const at = ['photo', 'gallery', 'video', 'linkButton', 'table', 'note', 'blockquote'].find(n => editor.isActive(n));
        const a = at ? editor.getAttributes(at) : {};
        const key = at + JSON.stringify(a);
        if (key === last) return;
        last = key;
        sub.hidden = !at;
        const set = v => run(c => c.updateAttributes(at, v));
        const widthNow = () => a.width || { small: 55, left: 45, right: 45 }[a.size] || 100;
        const step = by => set(resized(a, Math.min(100, Math.max(MIN_WIDTH, widthNow() + by))))();
        // The same size buttons for photos and videos
        const sizes = () => [...[['', 'Normal'], ['wide', 'Wide'], ['small', 'Small'], ['left', 'Text on right'], ['right', 'Text on left']].map(([v, t]) => say(t, set({ size: v, width: null }), a.size === v && (!!v || !a.width))),
            say('−', () => step(-5)), h('span', { title: 'Size' }, `${widthNow()}%`), say('+', () => step(5))];
        sub.replaceChildren(...({
            photo: () => [h('span', {}, 'Photo'), ...sizes(),
                say('Describe', async () => {
                    const r = await ask('Describe the photo', { text: 'People who cannot see the photo hear these words.', fields: [h('input.field', { name: 'alt', value: a.alt, maxlength: 200, 'aria-label': 'Description', placeholder: 'Children painting a wall' })], yes: 'Save' });
                    if (r) set({ alt: r.alt })();
                }), remove(at)],
            gallery: () => [h('span', {}, `Gallery, ${plural(a.photos.length, 'photo')}`), say('Add photos', async () => {
                const files = await pick('image/*', true);
                const { from, node } = editor.state.selection;
                if (files.length && node) await uploadInText(files, from + node.nodeSize, (more, at) => {
                    const $at = editor.state.doc.resolve(at), g = $at.nodeBefore; // the gallery is just above the upload box
                    const photos = more.map(p => ({ src: p.url, alt: '' }));
                    if (g?.type.name === 'gallery') editor.chain().setNodeSelection(at - g.nodeSize).updateAttributes('gallery', { photos: [...g.attrs.photos, ...photos] }).run();
                    else insert({ type: 'gallery', attrs: { photos } }, at, true);
                }, false);
            }), say('Remove last photo', () => (a.photos.length > 1 ? set({ photos: a.photos.slice(0, -1) })() : editor.commands.deleteSelection())), remove(at)],
            video: () => [h('span', {}, 'Video'), ...sizes(), remove(at)],
            linkButton: () => [h('span', {}, 'Button'), say('Change', () => addButton(a)), remove(at)],
            note: () => [h('span', {}, 'Note'), ...[['info', 'Good to know'], ['tip', 'Tip'], ['warning', 'Please note']].map(([v, t]) => say(t, set({ kind: v }), a.kind === v)), remove(at)],
            blockquote: () => [h('span', {}, 'Quote'), say('Normal', set({ big: false }), !a.big), say('Large', set({ big: true }), a.big)],
            table: () => [h('span', {}, 'Table'), say('Add row', run(c => c.addRowAfter())), say('Add column', run(c => c.addColumnAfter())), say('Delete row', run(c => c.deleteRow())), say('Delete column', run(c => c.deleteColumn())), say('Delete table', run(c => c.deleteTable()))],
        }[at] || (() => []))());
    };
    ui.watch = () => { watch.forEach(f => f()); drawSub(); };
    return h('div', {}, main, sub);
}

/* ---------- Page ---------- */

function drawCover() {
    ui.cover.replaceChildren(post.featured_image
        ? h('div', {}, h('img', { src: post.featured_image, alt: 'Cover photo' }), h('div.row', {},
            h('button.btn.line.tiny', { type: 'button', onclick: setCover }, 'Change'),
            h('button.btn.line.tiny', { type: 'button', onclick: () => { post.featured_image = ''; drawCover(); touch(); } }, 'Remove')))
        : h('button.pickup', { type: 'button', onclick: setCover }, icon('image'), ' Add a cover photo', h('span.hint', {}, 'A wide photo works best')));
}

function drawActions() {
    const mainText = isAdmin() ? (post.status === 'published' ? 'Update' : 'Publish') : 'Send for review';
    ui.actions.replaceChildren(
        h('button.btn.plain.only-small', { type: 'button', 'aria-label': 'Post settings', onclick: () => ui.side.classList.add('open') }, icon('sliders')),
        h('button.btn.plain', { type: 'button', 'aria-label': 'Preview', onclick: preview }, icon('eye')),
        post.status === 'published' ? '' : h('button.btn.line', { type: 'button', onclick: async () => { if (await save(post.status)) toast('Saved.'); } }, 'Save'),
        h('button.btn', { type: 'button', onclick: isAdmin() ? publish : sendForReview }, mainText));
}

function checks() {
    const words = (editor.getText().match(/[\p{L}\p{M}\p{N}]+/gu) || []).length;
    return [
        { done: !!post.title.trim(), text: 'Title', needed: true, fix: 'Please add a title.' },
        { done: words >= 20, text: `Story text (${plural(words, 'word')})`, needed: true, fix: 'Please write a little more.' },
        { done: !!post.category, text: 'Category', needed: true, fix: 'Please choose a category.' },
        { done: !!post.featured_image, text: 'Cover photo' },
        { done: !!post.excerpt.trim(), text: 'Summary' },
    ];
}
function drawChecks() {
    ui.checks.replaceChildren(...checks().map(c => h(c.done ? 'li.done' : 'li', {}, icon(c.done ? 'check-circle-fill' : 'circle'), h('span', {}, c.text, !c.needed && !c.done && ' (optional)'))));
}

function drawDesigns() {
    ui.designs.replaceChildren(...DESIGNS.map(([key, name, art]) => {
        const b = h('button', { type: 'button', 'aria-pressed': String(post.design === key), onclick: () => { post.design = key; drawDesigns(); touch(); } });
        b.innerHTML = `<svg viewBox="0 0 60 50" aria-hidden="true">${art}</svg>`; // fixed drawings from this file
        b.append(name);
        return b;
    }));
    ui.page.className = 'w-page design-' + post.design;
}

function drawTags() {
    ui.tags.replaceChildren(...post.tags.map(t => h('span', {}, t, h('button', { type: 'button', 'aria-label': 'Remove ' + t, onclick: () => { post.tags = post.tags.filter(x => x !== t); drawTags(); touch(); } }, '×'))), ui.tagInput);
}
function takeTags() {
    for (const t of ui.tagInput.value.split(/[,\n]/).map(x => x.trim().replace(/^#/, '').toLowerCase())) if (t && !post.tags.includes(t) && post.tags.length < 10) post.tags.push(t);
    ui.tagInput.value = '';
    drawTags(); ui.tagInput.focus(); touch();
}

function preview() {
    const { user } = login;
    const words = checks()[1].text.replace(/\D/g, '');
    const box = h('dialog.preview', { 'aria-label': 'Preview', onclose: () => box.remove() },
        h('div.notice', {}, 'This is how your post will look.', h('button.btn.tiny', { type: 'button', onclick: () => box.close() }, 'Back to writing')),
        article({ ...collect(), category_name: categories.find(c => c.slug === post.category)?.name, author_name: post.author_name || user.name, author_photo: post.author_name ? null : user.picture, created_at: new Date().toISOString(), reading_time: Math.max(1, Math.ceil(words / 200)) }));
    document.body.append(box);
    box.showModal();
}

function build() {
    ui.title = h('textarea.w-title', { rows: 1, maxlength: 200, placeholder: 'Title', 'aria-label': 'Title' }, post.title);
    const grow = () => { ui.title.style.height = 'auto'; ui.title.style.height = ui.title.scrollHeight + 'px'; };
    ui.title.oninput = () => { ui.title.value = ui.title.value.replace(/\n/g, ' '); post.title = ui.title.value; grow(); touch(); };
    ui.title.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); editor.commands.focus('start'); } };
    ui.state = h('span.state', { role: 'status' });
    ui.actions = h('div.row', { style: 'flex-wrap:nowrap' });
    ui.cover = h('div.w-cover');
    const place = h('div');
    ui.page = h('div.w-page', {}, ui.cover, ui.title, place);

    ui.category = h('select.field', {}, h('option', { value: '' }, 'Choose one'), categories.map(c => h('option', { value: c.slug, selected: [c.slug, c.name].includes(post.category) }, c.name)));
    post.category = ui.category.value;
    ui.category.onchange = () => { post.category = ui.category.value; touch(); };
    ui.excerpt = h('textarea.field', { rows: 3, maxlength: 300, placeholder: 'One or two sentences' }, post.excerpt);
    ui.excerpt.oninput = () => { post.excerpt = ui.excerpt.value; touch(); };
    ui.tags = h('div.field.tagbox');
    ui.tagInput = h('input', { id: 'tag', placeholder: 'Add a tag, press Enter', maxlength: 60 });
    ui.tagInput.onkeydown = e => {
        if ((e.key === 'Enter' || e.key === ',') && !e.isComposing) { e.preventDefault(); takeTags(); }
        else if (e.key === 'Backspace' && !ui.tagInput.value && post.tags.length) { post.tags.pop(); drawTags(); ui.tagInput.focus(); touch(); }
    };
    ui.tagInput.onchange = () => { if (ui.tagInput.value.trim()) takeTags(); };
    ui.slug = h('input.field', { value: post.slug, placeholder: 'Made from the title' });
    ui.slug.onchange = async () => {
        if (!ui.slug.value.trim()) { ui.slug.value = post.slug; return; }
        try { post.slug = ui.slug.value = (await api('check_slug.php', { data: { slug: ui.slug.value, post_id: post.id } })).slug; touch(); } catch (e) { toast(e.message, true); }
    };
    ui.designs = h('div.designs');
    ui.checks = h('ul.checks');
    ui.side = h('aside.w-side.stack', { 'aria-label': 'Post settings' },
        h('button.close', { type: 'button', 'aria-label': 'Close settings', onclick: () => ui.side.classList.remove('open') }, icon('x-lg')),
        h('div', {}, h('label', {}, 'Page style'), ui.designs),
        h('label', {}, 'Category', ui.category),
        h('div', {}, h('label', { for: 'tag' }, 'Tags'), ui.tags),
        h('label', {}, 'Summary', ui.excerpt, h('p.hint', {}, 'Shown on the blog home page and when the post is shared.')),
        h('label', {}, 'Web address', ui.slug, post.status === 'published' && h('p.hint', {}, 'Links that people already shared stop working when you change this.')),
        h('div', {}, h('label', {}, 'Before you send'), ui.checks));

    editor = new T.Editor({
        element: place,
        extensions: [
            T.StarterKit.configure({ blockquote: false, heading: { levels: [1, 2, 3, 4] } }), Quote, T.Underline, T.TextStyle, T.Color, T.FontFamily,
            T.Highlight.extend({ parseHTML: () => [{ tag: 'mark' }, { tag: 'span[style*="background-color"]', priority: 60, consuming: false }] }).configure({ multicolor: true }) /* span: posts from the old editor */, T.Link.configure({ openOnClick: false, HTMLAttributes: { rel: null, target: '_blank' } }),
            T.TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center'], defaultAlignment: 'left' }),
            T.Table.configure({ resizable: false }), T.TableRow, T.TableHeader, T.TableCell,
            T.Placeholder.configure({ placeholder: 'Tell your story…' }), Photo, Gallery, Video, Note, LinkButton, Uploads],
        content: post.content || '',
        editorProps: {
            attributes: { class: 'rb', 'aria-label': 'Story', spellcheck: 'true' },
            transformPastedHTML: html => html.replace(/<img[^>]+src=["']?(data|file|blob):[^>]*>/gi, ''), // photos inside the text cannot be read from Word
            handlePaste: (view, e) => {
                const files = [...e.clipboardData.files].filter(f => f.type.startsWith('image/'));
                if (files.length && !e.clipboardData.getData('text/html')) { addPhotos(files); return true; }
                const src = videoLink(e.clipboardData.getData('text/plain').trim());
                if (src && !/\s/.test(e.clipboardData.getData('text/plain').trim()) && view.state.selection.empty) { insert({ type: 'video', attrs: { src } }); return true; }
                return false;
            },
            handleDrop: (view, e, _slice, moved) => {
                const files = [...(e.dataTransfer?.files || [])].filter(f => f.type.startsWith('image/'));
                if (moved || !files.length) return false;
                e.preventDefault();
                addPhotos(files, view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos);
                return true;
            },
        },
        onUpdate: touch,
        onTransaction: () => ui.watch?.(),
    });

    const bar = toolbar();
    ui.restore = h('div');
    $('#writer').replaceChildren(
        h('div.w-top', {}, h('div.in', {}, h('a.brand', { href: 'user-portal.html#posts', 'aria-label': 'Back to my posts' }, icon('arrow-left')), ui.state, ui.actions), bar),
        ui.restore, h('div.w-main', {}, ui.page, ui.side));
    drawCover(); drawActions(); drawDesigns(); drawTags(); drawChecks(); ui.watch(); grow();
    document.fonts?.ready.then(grow);
    addEventListener('resize', grow);
}

/** Offers text that was written here but never reached the server, for example after a power cut. */
function offerBackup() {
    let b;
    try { b = JSON.parse(localStorage.getItem(backupKey())); } catch { return; }
    const isBlank = !b || (!b.title && !b.featured_image && !(b.content || '').replace(/<[^>]*>/g, '').trim() && !/<img|<iframe/.test(b.content || ''));
    if (isBlank) return;
    const clear = () => { try { localStorage.removeItem(backupKey()); } catch { /* storage is off */ } ui.restore.replaceChildren(); };
    ui.restore.replaceChildren(h('div.row.restore', {}, `You have unsaved writing from ${day(new Date(b.at).toISOString(), true)}.`,
        h('button.btn.tiny', {
            type: 'button', onclick: () => {
                for (const k of ['title', 'excerpt', 'featured_image', 'category', 'tags', 'design', 'content']) if (b[k] !== undefined) post[k] = b[k];
                editor.destroy(); build(); ready = true; touch();
            }
        }, 'Bring it back'),
        h('button.btn.line.tiny', { type: 'button', onclick: clear }, 'Delete it')));
}

async function start() {
    const main = $('#writer');
    const problem = (name, title, text, action) => main.replaceChildren(h('div.wrap', { style: 'padding-top:60px' }, empty(name, title, text, action)));
    if (!login.user) {
        problem('pencil-square', 'Write for the RSSI blog', 'Sign in with Google to start. Your drafts are saved as you write.', h('button.btn', { type: 'button', onclick: async () => { if (await signIn()) start(); } }, 'Sign in'));
        return;
    }
    main.replaceChildren(h('span.wait'));
    const id = Number(new URLSearchParams(location.search).get('id')) || 0;
    try {
        const [c, p] = await Promise.all([api('get_categories.php'), id ? api('get_post.php', { query: { id } }) : null]);
        categories = c.categories;
        if (p) {
            Object.assign(post, p.post, { id: Number(p.post.id), excerpt: p.post.excerpt || '', featured_image: p.post.featured_image || '', category: p.post.category || '', design: p.post.design || 'classic' });
            if (p.post.is_mine) post.author_name = '';
        }
    } catch (e) {
        problem('exclamation-circle', 'The writing page did not open', e.message, h('a.btn', { href: 'user-portal.html#posts' }, 'My posts'));
        return;
    }
    build();
    state({ draft: post.id ? 'Draft' : 'New post', pending: 'Waiting for review', published: 'On the blog' }[post.status]);
    offerBackup();
    if (post.is_rejected && post.status === 'draft' && post.rejection_reason) {
        ui.page.prepend(h('div.feedback', { style: 'width:min(820px,100% - 40px);margin:20px auto 0' }, h('strong', {}, 'An admin asked for changes: '), lastNote(post.rejection_reason)));
    }
    setTimeout(() => { ready = true; if (!post.id) ui.title.focus(); }, 0);
}

const lastNote = text => (text.split('Reason:').pop() || text).trim();

addEventListener('beforeunload', e => { if (changed || saving || uploads) e.preventDefault(); });
document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's' && editor) { e.preventDefault(); if (post.status !== 'published') save(post.status); }
});
start();
