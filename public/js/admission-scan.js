/*
 * Admission form helpers (admission.html)
 *  1. Aadhaar card: upload the front and back (photo or e-Aadhaar PDF). The QR code on the card is read in the
 *     browser; the printed text is read by login.rssi.in/api/aadhaar_ocr.php (mainly for the 12-digit number,
 *     or everything when there is no readable QR). The details are filled in and highlighted for checking.
 *     Both sides are sent as one file in the existing "aadhar-card-upload" field, so the form's saving is unchanged.
 *  2. "Use phone" (js/phone-link.js, loaded before this file): photo, Aadhaar sides and caste certificate can be
 *     taken on a phone and appear in the form by themselves.
 */
(function () {
    'use strict';

    const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
    const API = LOCAL ? 'http://localhost:8082/api' : 'https://login.rssi.in/api';
    const LIB = {
        jsqr: 'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js',
        pdfjs: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
        pdfworker: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
    };
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    const loaded = {};
    function loadScript(url) {
        if (!loaded[url]) {
            loaded[url] = new Promise((resolve, reject) => {
                const s = document.createElement('script');
                s.src = url; s.async = true;
                s.onload = resolve; s.onerror = () => { delete loaded[url]; reject(new Error('Could not load ' + url)); };
                document.head.appendChild(s);
            });
        }
        return loaded[url];
    }

    /** Put a file into a file input, as if the user had picked it */
    function setInputFile(input, file, fireChange) {
        const dt = new DataTransfer();
        if (file) dt.items.add(file);
        input.files = dt.files;
        if (fireChange) input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // ---------------------------------------------------------------- images
    function loadImage(blob) {
        return new Promise((resolve, reject) => {
            const url = URL.createObjectURL(blob);
            const img = new Image();
            img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
            img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Not an image')); };
            img.src = url;
        });
    }
    function toCanvas(src, maxSide) {
        const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
        const k = Math.min(1, maxSide / Math.max(w, h));
        const c = document.createElement('canvas');
        c.width = Math.round(w * k); c.height = Math.round(h * k);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(src, 0, 0, c.width, c.height);
        return c;
    }
    const canvasBlob = (c, q = 0.88) => new Promise((r) => c.toBlob(r, 'image/jpeg', q));

    /** Front above back, one JPEG (the form keeps a single Aadhaar file) */
    async function stitch(images) {
        const W = 1400, gap = 24;
        const parts = images.map((im) => toCanvas(im, W));
        const width = Math.max(...parts.map((p) => p.width));
        const c = document.createElement('canvas');
        c.width = width; c.height = parts.reduce((t, p) => t + p.height, 0) + gap * (parts.length - 1);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
        let y = 0;
        parts.forEach((p) => { ctx.drawImage(p, Math.round((width - p.width) / 2), y); y += p.height + gap; });
        return canvasBlob(c, 0.9);
    }

    // ---------------------------------------------------------------- PDF (e-Aadhaar)
    async function renderPdf(file) {
        await loadScript(LIB.pdfjs);
        const pdfjs = window.pdfjsLib;
        pdfjs.GlobalWorkerOptions.workerSrc = LIB.pdfworker;
        const bytes = new Uint8Array(await file.arrayBuffer());
        let password = '', protectedPdf = false;
        for (let attempt = 0; attempt < 4; attempt++) {
            try {
                const doc = await pdfjs.getDocument({ data: bytes.slice(), password }).promise;
                const page = await doc.getPage(1);
                const vp1 = page.getViewport({ scale: 1 });
                const scale = Math.min(5, 3400 / Math.max(vp1.width, vp1.height));
                const vp = page.getViewport({ scale });
                const c = document.createElement('canvas');
                c.width = Math.round(vp.width); c.height = Math.round(vp.height);
                await page.render({ canvasContext: c.getContext('2d'), viewport: vp, background: '#fff' }).promise;
                return { canvas: c, protectedPdf };
            } catch (e) {
                if (e && e.name === 'PasswordException') {
                    protectedPdf = true;
                    const wrong = e.code === 2;
                    const res = await Swal.fire({
                        title: 'This PDF has a password',
                        html: (wrong ? '<div class="text-danger mb-2">That password didn\'t work.</div>' : '') +
                            'For an e-Aadhaar it is the first 4 letters of the name in CAPITALS followed by the year of birth, e.g. <b>RAHU2015</b>.',
                        input: 'password', inputAttributes: { autocapitalize: 'characters', autocomplete: 'off' },
                        showCancelButton: true, confirmButtonText: 'Open',
                    });
                    if (!res.isConfirmed) return null;
                    password = res.value || '';
                    continue;
                }
                throw e;
            }
        }
        return null;
    }

    // ---------------------------------------------------------------- QR code on the card
    async function findQr(canvas) {
        if ('BarcodeDetector' in window) {
            try {
                const formats = await BarcodeDetector.getSupportedFormats();
                if (formats.includes('qr_code')) {
                    const codes = await new BarcodeDetector({ formats: ['qr_code'] }).detect(canvas);
                    const hit = codes.find((c) => c.rawValue && c.rawValue.length > 50);
                    if (hit) return hit.rawValue;
                }
            } catch (e) { /* fall back to jsQR */ }
        }
        await loadScript(LIB.jsqr);
        const scan = (c) => {
            const d = c.getContext('2d').getImageData(0, 0, c.width, c.height);
            const r = window.jsQR(d.data, d.width, d.height, { inversionAttempts: 'attemptBoth' });
            return r && r.data && r.data.length > 50 ? r.data : null;
        };
        for (const size of [1800, 1200, 2600, 900]) {
            const hit = scan(toCanvas(canvas, size));
            if (hit) return hit;
            await new Promise((res) => setTimeout(res, 0));
        }
        // the QR code may be small in a big picture (e.g. a whole e-Aadhaar page): look at overlapping pieces
        const W = canvas.width, H = canvas.height;
        for (const [fx, fy, fw, fh] of [[0, .45, .55, .55], [.45, .45, .55, .55], [0, 0, .55, .55], [.45, 0, .55, .55], [0, .5, 1, .5], [0, 0, 1, .5]]) {
            const c = document.createElement('canvas');
            const sw = Math.round(W * fw), sh = Math.round(H * fh);
            const k = Math.min(2, 1800 / Math.max(sw, sh));
            c.width = Math.round(sw * k); c.height = Math.round(sh * k);
            const ctx = c.getContext('2d');
            ctx.imageSmoothingEnabled = k < 1;
            ctx.drawImage(canvas, Math.round(W * fx), Math.round(H * fy), sw, sh, 0, 0, c.width, c.height);
            const hit = scan(c);
            if (hit) return hit;
            await new Promise((res) => setTimeout(res, 0));
        }
        return null;
    }

    async function gunzip(bytes) {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    /** Aadhaar QR -> { name, dob, gender, care_of, address parts, uid or last4 } */
    async function parseAadhaarQr(text) {
        text = text.trim();
        if (text.startsWith('<')) {                       // old cards: XML with the full number
            const doc = new DOMParser().parseFromString(text, 'text/xml');
            const el = doc.querySelector('PrintLetterBarcodeData') || doc.documentElement;
            const a = (k) => (el.getAttribute(k) || '').trim();
            return {
                source: 'qr', uid: a('uid').replace(/\D/g, ''), name: a('name'), dob: a('dob') || a('yob'), gender: a('gender'),
                care_of: a('co'), house: a('house'), street: a('street'), landmark: a('lm'), location: a('loc'), vtc: a('vtc'),
                postoffice: a('po'), subdistrict: a('subdist'), district: a('dist'), state: a('state'), pincode: a('pc'),
            };
        }
        if (!/^\d{100,}$/.test(text)) return null;
        let n = BigInt(text), hex = n.toString(16);
        if (hex.length % 2) hex = '0' + hex;
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
        const raw = await gunzip(bytes);
        const fields = [];
        let start = 0;
        for (let i = 0; i < raw.length && fields.length < 20; i++) {
            if (raw[i] === 255) { fields.push(raw.slice(start, i)); start = i + 1; }
        }
        const latin = (b) => new TextDecoder('iso-8859-1').decode(b).trim();
        let f = fields.map(latin);
        if (/^V\d$/.test(f[0])) f = f.slice(1);          // V2 and later start with the version
        const [, ref, name, dob, gender, co, dist, lm, house, loc, pc, po, state, street, subdist, vtc] = f;
        return {
            source: 'qr', last4: (ref || '').slice(0, 4).replace(/\D/g, ''), name, dob, gender, care_of: co,
            house, street, landmark: lm, location: loc, vtc, postoffice: po, subdistrict: subdist, district: dist, state, pincode: pc,
        };
    }

    // ---------------------------------------------------------------- filling the form
    function joinAddress(d) {
        const seen = new Set(), out = [];
        for (const v of [d.house, d.street, d.landmark, d.location, d.vtc, d.postoffice, d.subdistrict, d.district, d.state]) {
            const t = (v || '').trim(), k = t.toLowerCase();
            if (t && !seen.has(k)) { seen.add(k); out.push(t); }
        }
        let a = out.join(', ');
        if (d.pincode && !a.includes(d.pincode)) a += ' - ' + d.pincode;
        return a;
    }
    function isoDate(s) {
        s = (s || '').trim();
        let m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/);
        if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
        m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        return m ? s : '';
    }
    function genderValue(g) {
        g = (g || '').trim().toUpperCase();
        return g === 'M' || g === 'MALE' ? 'Male' : g === 'F' || g === 'FEMALE' ? 'Female' : '';
    }
    function splitCareOf(s) {
        const m = (s || '').trim().match(/^(S\s*\/\s*O|D\s*\/\s*O|W\s*\/\s*O|C\s*\/\s*O)\s*[:.,-]?\s*(.+)$/i);
        if (!m) return { name: (s || '').trim(), relation: '' };
        const k = m[1].replace(/\s/g, '').toUpperCase();
        return { name: m[2].trim().replace(/[,.]+$/, ''), relation: k === 'S/O' || k === 'D/O' ? 'Father' : k === 'W/O' ? 'Spouse' : '' };
    }
    function stateValue(s) {
        const norm = (x) => (x || '').toLowerCase().replace(/&|\band\b/g, '').replace(/[^a-z]/g, '');
        const want = norm(s);
        if (!want) return '';
        const opt = [...$('state').options].find((o) => o.value && norm(o.value) === want);
        return opt ? opt.value : '';
    }

    const filled = new Set();
    function fill(id, value, label) {
        const el = $(id);
        if (!el || !value) return false;
        const current = (el.value || '').trim();
        if (current && el.dataset.asFilled !== '1') return false;       // never overwrite what the user typed
        if (el.tagName === 'SELECT' && ![...el.options].some((o) => o.value === value)) return false;
        el.value = value;
        el.dataset.asFilled = '1';
        el.classList.add('as-filled');
        el.dispatchEvent(new Event('change', { bubbles: true }));
        filled.add(label);
        return true;
    }
    document.addEventListener('input', (e) => {
        if (e.target.dataset && e.target.dataset.asFilled === '1' && e.isTrusted) {
            delete e.target.dataset.asFilled;
            e.target.classList.remove('as-filled');
        }
    }, true);

    function applyDetails(d) {
        fill('student-name', (d.name || '').replace(/\s+/g, ' ').trim(), 'Student name');
        fill('date-of-birth', isoDate(d.dob), 'Date of birth');
        fill('gender', genderValue(d.gender), 'Gender');
        const co = splitCareOf(d.care_of);
        if (fill('guardian-name', co.name, "Guardian's name") && co.relation) fill('relation', co.relation, 'Relation');
        fill('state', stateValue(d.state), 'State');
        const addr = d.address ? (d.pincode && !d.address.includes(d.pincode) ? d.address + ' - ' + d.pincode : d.address) : joinAddress(d);
        fill('permanent-address', addr, 'Permanent address');
        fill('postal-address', addr, 'Current address');
    }

    // ---------------------------------------------------------------- Aadhaar card: front and back
    const card = { front: null, back: null, pdf: null, run: 0, qr: null, lastOcr: null };

    function slotEl(side) { return document.querySelector(`.as-slot[data-side="${side}"]`); }

    async function setSide(side, file) {
        if (!file) return;
        const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
        if ($('aadhar-card').value !== 'Yes') { $('aadhar-card').value = 'Yes'; $('aadhar-card').dispatchEvent(new Event('change')); }
        status('busy', 'Opening the file…');
        try {
            if (isPdf) {
                const r = await renderPdf(file);
                if (!r) { status('', ''); return; }
                card.pdf = { file, canvas: r.canvas, protectedPdf: r.protectedPdf };
                card.front = card.back = null;
                card.lastOcr = null;
            } else {
                const img = await loadImage(file);
                card[side] = { file, canvas: toCanvas(img, 2600) };
                if (side === 'front' || card.pdf) card.lastOcr = null;   // the number is read from the front
                card.pdf = null;
            }
        } catch (e) {
            console.error(e);
            status('warn', 'That file could not be opened. Please upload a photo (JPG/PNG) or the e-Aadhaar PDF.');
            return;
        }
        drawSlots();
        processCard();
    }

    function clearSide(side) {
        if (card.pdf || side === 'front') card.lastOcr = null;
        if (card.pdf) card.pdf = null; else card[side] = null;
        drawSlots();
        processCard();
    }

    function drawSlots() {
        ['front', 'back'].forEach((side) => {
            const el = slotEl(side);
            if (!el) return;
            const prev = el.querySelector('.as-prev');
            let html = '';
            if (card.pdf) {
                const thumb = toCanvas(card.pdf.canvas, 320).toDataURL('image/jpeg', 0.8);
                html = side === 'front'
                    ? `<img src="${thumb}" alt=""><span class="as-name"><i class="bi bi-file-earmark-pdf"></i> ${esc(card.pdf.file.name || 'e-Aadhaar.pdf')}</span><button type="button" class="as-x" data-clear="front" title="Remove">&times;</button>`
                    : `<span class="as-note"><i class="bi bi-check2-circle"></i> Not needed – the PDF has both sides</span>`;
            } else if (card[side]) {
                html = `<img src="${toCanvas(card[side].canvas, 320).toDataURL('image/jpeg', 0.8)}" alt=""><button type="button" class="as-x" data-clear="${side}" title="Remove">&times;</button>`;
            }
            prev.innerHTML = html;
            el.classList.toggle('has-file', !!html);
        });
    }

    let statusEl;
    function status(kind, html) {
        if (!statusEl) return;
        statusEl.className = 'as-status' + (kind ? ' ' + kind : '');
        statusEl.innerHTML = (kind === 'busy' ? '<span class="spinner-border spinner-border-sm me-2"></span>' : '') + html;
        statusEl.style.display = html ? '' : 'none';
    }

    async function processCard() {
        const run = ++card.run;
        const upload = $('aadhar-card-upload');
        const sources = card.pdf ? [card.pdf.canvas] : [card.front, card.back].filter(Boolean).map((s) => s.canvas);
        if (!sources.length) { setInputFile(upload, null); status('', ''); return; }

        // 1. the file that is saved with the form
        let saved;
        if (card.pdf && !card.pdf.protectedPdf) saved = card.pdf.file;
        else {
            const blob = card.pdf ? await canvasBlob(card.pdf.canvas, 0.9) : await stitch(sources);
            saved = new File([blob], 'aadhaar_card.jpg', { type: 'image/jpeg' });
        }
        if (run !== card.run) return;
        setInputFile(upload, saved);

        // 2. QR code
        status('busy', 'Reading the QR code on the card…');
        filled.clear();
        let qr = null;
        for (const c of sources) {
            try {
                const text = await findQr(c);
                if (text) { qr = await parseAadhaarQr(text); if (qr) break; }
            } catch (e) { console.warn('QR', e); }
        }
        if (run !== card.run) return;
        if (qr) { card.qr = qr; applyDetails(qr); if (qr.uid && qr.uid.length === 12) fill('aadhar-number', qr.uid, 'Aadhaar number'); }

        // 3. printed text: for the 12-digit number (not in the new QR), or everything if there was no QR
        const needNumber = !(qr && qr.uid);
        const needAll = !qr;
        let ocr = null, ocrMsg = '';
        // the number was already read from this front side and the QR code gives the rest: no need to ask again
        const reuse = card.lastOcr && card.lastOcr.aadhaar_number && !needAll;
        if (reuse) ocr = card.lastOcr;
        else if (needNumber || needAll) {
            status('busy', 'Reading the details on the card…');
            try {
                const fd = new FormData();
                if (card.pdf) fd.append('front', await canvasBlob(toCanvas(card.pdf.canvas, 2000), 0.85), 'page.jpg');
                else {
                    if (card.front) fd.append('front', await canvasBlob(toCanvas(card.front.canvas, 1600), 0.85), 'front.jpg');
                    if (card.back) fd.append('back', await canvasBlob(toCanvas(card.back.canvas, 1600), 0.85), 'back.jpg');
                }
                const res = await fetch(API + '/aadhaar_ocr.php', { method: 'POST', body: fd });
                const j = await res.json().catch(() => ({}));
                if (j.success) { ocr = j.fields; card.lastOcr = j.fields; } else ocrMsg = j.message || '';
            } catch (e) { console.warn('OCR', e); ocrMsg = 'Could not reach the server to read the card.'; }
            if (run !== card.run) return;
        }

        let numberNote = '';
        if (ocr) {
            if (!qr && ocr.is_aadhaar === false) {
                status('warn', 'This doesn\'t look like an Aadhaar card. Please check the photo, or type the details.');
                return;
            }
            if (needAll) applyDetails(ocr);
            if (ocr.aadhaar_number) {
                if (qr && qr.last4 && !ocr.aadhaar_number.endsWith(qr.last4)) {
                    numberNote = 'The Aadhaar number on the card could not be read reliably – please type it.';
                } else fill('aadhar-number', ocr.aadhaar_number, 'Aadhaar number');
            } else if (!(qr && qr.uid)) numberNote = 'The Aadhaar number could not be read clearly – please type it.';
        } else if (needNumber) {
            numberNote = (ocrMsg ? esc(ocrMsg) + ' ' : '') + 'Please type the Aadhaar number.';
        }

        const missingBack = !card.pdf && card.front && !card.back && !(qr && (qr.house || qr.vtc || qr.district));
        let html;
        if (filled.size) {
            html = `<b><i class="bi bi-magic"></i> Filled from the card${qr ? ' (QR code' + (ocr ? ' and printed text' : '') + ')' : ''}:</b> ${[...filled].map(esc).join(', ')}.` +
                ` Please check the <span class="as-filled-chip">highlighted</span> fields before submitting.`;
        } else {
            html = qr || ocr ? 'The card was read, but the matching fields already have values, so nothing was changed.'
                : 'The card could not be read automatically. Please type the details.';
        }
        if (numberNote) html += `<div class="mt-1 text-danger">${numberNote}</div>`;
        if (missingBack) html += '<div class="mt-1">Add the <b>back side</b> too, so the address can be filled in.</div>';
        status(filled.size ? 'ok' : 'warn', html);
    }

    function buildAadhaarUi() {
        const upload = $('aadhar-card-upload');
        if (!upload) return;
        const td = upload.closest('td, .ctl');
        const box = document.createElement('div');
        box.className = 'as-card';
        box.innerHTML = ['front', 'back'].map((side) => `
            <div class="as-slot" data-side="${side}">
                <div class="as-title">${side === 'front' ? 'Front side' : 'Back side'}</div>
                <div class="as-prev"></div>
                <div class="as-actions">
                    <label class="btn btn-sm btn-outline-primary mb-0"><i class="bi bi-upload"></i> Choose
                        <input type="file" accept="image/*,application/pdf" hidden data-side="${side}"></label>
                    <button type="button" class="btn btn-sm btn-outline-secondary pl-btn" data-slot="aadhar-${side}"><i class="bi bi-phone"></i> Use phone</button>
                </div>
                <div class="as-drop">or drop the file here</div>
            </div>`).join('') + '<div class="as-status" style="display:none"></div>';
        td.insertBefore(box, upload);
        td.style.position = 'relative';
        upload.classList.add('as-carrier');
        upload.removeAttribute('onchange');
        upload.tabIndex = -1;
        statusEl = box.querySelector('.as-status');
        const help = $('aadhar-card-upload-help');
        if (help) help.innerHTML = 'Upload <b>both sides</b> of the Aadhaar card (photos) or the e-Aadhaar PDF. The details are read from the card and filled in for you to check.';
        const oldPrev = $('aadhar-card-preview-container');
        if (oldPrev) oldPrev.classList.add('d-none');

        box.addEventListener('change', (e) => {
            const inp = e.target.closest('input[type=file][data-side]');
            if (inp && inp.files[0]) { setSide(inp.dataset.side, inp.files[0]); inp.value = ''; }
        });
        box.addEventListener('click', (e) => {
            const x = e.target.closest('[data-clear]');
            if (x) clearSide(x.dataset.clear);
        });
        box.querySelectorAll('.as-slot').forEach((slot) => {
            slot.addEventListener('dragover', (e) => { e.preventDefault(); slot.classList.add('drag'); });
            slot.addEventListener('dragleave', () => slot.classList.remove('drag'));
            slot.addEventListener('drop', (e) => {
                e.preventDefault(); slot.classList.remove('drag');
                const f = e.dataTransfer.files[0];
                if (f) setSide(slot.dataset.side, f);
            });
        });
        // "Aadhaar available: No" clears the card
        $('aadhar-card').addEventListener('change', () => {
            if ($('aadhar-card').value !== 'Yes') {
                card.front = card.back = card.pdf = null; card.run++;
                drawSlots(); status('', '');
            }
        });
        // the browser's "please select a file" bubble points at the card box
        upload.addEventListener('invalid', () => box.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    }

    function addStyles() {
        const css = `
        .as-card{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:6px;position:relative}
        .as-slot{border:1.5px dashed #c5ccd6;border-radius:10px;padding:10px;background:#fafbfc;display:flex;flex-direction:column;gap:8px;min-height:150px}
        .as-slot.drag{border-color:#0d6efd;background:#eef4ff}
        .as-slot.has-file{border-style:solid;border-color:#9ec5fe;background:#fff}
        .as-title{font-weight:600;font-size:.9rem}
        .as-prev{position:relative;flex:1;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:4px}
        .as-prev img{max-width:100%;max-height:120px;border-radius:6px;box-shadow:0 1px 3px rgba(0,0,0,.15)}
        .as-prev .as-name{font-size:.78rem;color:#555;word-break:break-all}
        .as-prev .as-note{font-size:.82rem;color:#198754;text-align:center}
        .as-x{position:absolute;top:-4px;right:-4px;border:0;background:#dc3545;color:#fff;width:22px;height:22px;border-radius:50%;line-height:20px;font-size:16px;padding:0}
        .as-actions{display:flex;gap:6px;flex-wrap:wrap}
        .as-drop{font-size:.75rem;color:#8a94a3}
        .as-slot.has-file .as-drop{display:none}
        .as-status{grid-column:1/-1;font-size:.86rem;border-radius:8px;padding:8px 10px;background:#f1f3f5}
        .as-status.ok{background:#e9f7ef;color:#14532d}
        .as-status.warn{background:#fff4e5;color:#7a4b00}
        .as-status.busy{background:#eef4ff;color:#0b3d91}
        .as-carrier{position:absolute!important;opacity:0;width:100%!important;height:1px!important;padding:0!important;border:0!important;pointer-events:none}
        .as-filled{background-color:#fff8d6!important;box-shadow:0 0 0 .15rem rgba(255,193,7,.35)!important}
        .as-filled-chip{background:#fff8d6;border:1px solid #ffe08a;border-radius:4px;padding:0 4px}
        @media (max-width:576px){.as-card{grid-template-columns:1fr}}`;
        const s = document.createElement('style');
        s.textContent = css;
        document.head.appendChild(s);
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (!$('admission')) return;
        addStyles();
        buildAadhaarUi();
        if (window.PhoneLink) {
            window.PhoneLink.init({
                purpose: 'admission',
                slots: {
                    'student-photo': { label: 'Student photo', input: 'student-photo' },
                    'caste-document': { label: 'Caste certificate', input: 'caste-document' },
                    'aadhar-front': { label: 'Aadhaar – front', button: false, onFile: (f) => setSide('front', f) },
                    'aadhar-back': { label: 'Aadhaar – back', button: false, onFile: (f) => setSide('back', f) },
                },
            });
        }
    });

    // for testing in the browser console
    window.__admissionScan = { parseAadhaarQr, setSide, card };
})();
