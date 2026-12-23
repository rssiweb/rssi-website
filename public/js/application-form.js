/*
 * signup.html – application form behaviour: email check, questions that depend on what the person applies for,
 * subject preferences, address copy, file checks and previews, progress list, and submitting to api/signup.php.
 * Interview mode / slots and "Use phone" are in js/signup-interview.js and js/phone-link.js.
 */
(function () {
    'use strict';
    const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
    const LOGIN = LOCAL ? 'http://localhost:8082' : 'https://login.rssi.in';
    const scriptURL = LOGIN + '/api/signup.php';
    const $ = (id) => document.getElementById(id);
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    document.addEventListener('DOMContentLoaded', () => {
        const form = $('signup');
        const emailCard = $('s-email');
        if (!form) return;

        // ---------------------------------------------------------------- 1. email check
        $('emailForm').addEventListener('submit', async (e) => {
            e.preventDefault();
            const input = $('email_verify'), btn = $('verifybutton');
            if (!input.checkValidity()) { input.reportValidity(); return; }
            const original = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span> Checking…';
            try {
                const data = await (await fetch(scriptURL, { method: 'POST', body: new FormData(e.target) })).json();
                if (data.exists) {
                    const r = await Swal.fire({
                        icon: 'info', title: 'You have already applied',
                        html: `An application with <b>${esc(input.value)}</b> already exists.<br>Sign in to the applicant portal to see its status, or use a different email address.`,
                        showCancelButton: true, confirmButtonText: 'Go to applicant portal', cancelButtonText: 'Use another email',
                    });
                    if (r.isConfirmed) location.href = 'https://login.rssi.in/tap/';
                    input.value = '';
                    btn.disabled = false; btn.innerHTML = original;
                    return;
                }
                $('email-shown').textContent = input.value.toLowerCase();
                emailCard.classList.add('verified');
                input.readOnly = true;
                form.hidden = false;
                updateProgress();
                setTimeout(() => { $('s-about').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('applicant-name').focus({ preventScroll: true }); }, 50);
            } catch (err) {
                Swal.fire({ icon: 'error', title: 'Could not check your email', text: 'Please check your internet connection and try again.' });
                btn.disabled = false; btn.innerHTML = original;
            }
        });

        // ---------------------------------------------------------------- 4. questions for the chosen role
        const assocValue = () => (form.querySelector('input[name="association"]:checked') || {}).value || '';
        function setCond(el, on) {
            el.hidden = !on;
            el.querySelectorAll('[data-req]').forEach((f) => { f.required = on; if (!on) f.value = ''; });
            if (!on) el.querySelectorAll('input[type=checkbox]').forEach((c) => { c.checked = false; });
            if (!on) el.querySelectorAll('.preview').forEach((p) => { p.classList.remove('on'); p.innerHTML = ''; });
        }
        function refreshRole() {
            const a = assocValue();
            form.querySelectorAll('.cond[data-for]').forEach((el) => {
                const keys = el.dataset.for.split(' ');
                if (keys.includes('Faculty')) return;
                setCond(el, keys.includes(a));
            });
            const faculty = ['Employee', 'Intern'].includes(a) && $('post-select').value === 'Faculty';
            setCond($('subjectPreferences'), faculty);
            if (!faculty) subjects.forEach((s) => { s.value = ''; });
            refreshSubjects();
            updateProgress();
        }
        form.addEventListener('change', (e) => { if (e.target.name === 'association' || e.target.id === 'post-select') refreshRole(); });

        // subject preferences: 3 different subjects
        const SUBJECTS = ['Hindi', 'English', 'Mathematics', 'Science', 'Computer', 'Social Science', 'Arts and Crafts'];
        const subjects = [1, 2, 3].map((i) => {
            const wrap = document.createElement('div');
            wrap.innerHTML = `<label class="l small text-muted fw-normal" for="subject${i}">${['1st', '2nd', '3rd'][i - 1]} choice</label>
                <select class="form-select" id="subject${i}" name="subject${i}" data-req><option value="">Select subject</option>${SUBJECTS.map((s) => `<option value="${s}">${s}</option>`).join('')}</select>`;
            $('subjectPreferencesContainer').appendChild(wrap);
            return wrap.querySelector('select');
        });
        function refreshSubjects() {
            const chosen = subjects.map((s) => s.value);
            subjects.forEach((s, i) => s.querySelectorAll('option').forEach((o) => { o.disabled = !!o.value && chosen.some((c, j) => j !== i && c === o.value); }));
        }
        subjects.forEach((s) => s.addEventListener('change', refreshSubjects));
        if (window.matchMedia('(max-width: 640px)').matches) $('subjectPreferencesContainer').style.gridTemplateColumns = 'minmax(0,1fr)';

        // multi-choice pills (languages, days): at least one when shown
        function checkPills() {
            let ok = true;
            form.querySelectorAll('.pills[data-group]').forEach((g) => {
                const cond = g.closest('.cond');
                const need = !cond || !cond.hidden;
                const any = g.querySelector('input:checked');
                const first = g.querySelector('input');
                first.setCustomValidity(need && !any ? 'Please choose at least one.' : '');
                g.parentElement.querySelector('.pills-err').style.display = need && !any && form.classList.contains('was-checked') ? 'block' : 'none';
                if (need && !any) ok = false;
            });
            return ok;
        }
        form.addEventListener('change', (e) => { if (e.target.closest('.pills')) checkPills(); });

        // ---------------------------------------------------------------- 2. address + phone
        const cur = $('postal-address'), perm = $('permanent-address'), same = $('same-address');
        same.addEventListener('change', () => { perm.readOnly = same.checked; perm.value = same.checked ? cur.value : ''; updateProgress(); });
        cur.addEventListener('input', () => { if (same.checked) perm.value = cur.value; });
        $('telephone').addEventListener('input', (e) => {
            e.target.value = e.target.value.replace(/\D/g, '').slice(0, 10);
            $('contactnumber_error').textContent = e.target.value && e.target.value.length !== 10 ? 'Please enter a 10-digit mobile number.' : '';
        });

        // ---------------------------------------------------------------- 6. files: checks + previews
        function preview(input, box) {
            const f = input.files[0];
            if (!f) { box.classList.remove('on'); box.innerHTML = ''; return; }
            const size = f.size > 1048576 ? (f.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(f.size / 1024)) + ' KB';
            const thumb = f.type.startsWith('image/') ? `<img src="${URL.createObjectURL(f)}" alt="">` : `<i class="bi ${f.type === 'application/pdf' ? 'bi-file-earmark-pdf' : 'bi-file-earmark-text'}"></i>`;
            box.innerHTML = `${thumb}<div class="text-truncate"><b>${esc(f.name)}</b><div class="text-muted">${size}</div></div>`;
            box.classList.add('on');
        }
        $('applicant-photo').addEventListener('change', function () {
            const f = this.files[0];
            if (f && !['image/jpeg', 'image/png'].includes(f.type)) {
                Swal.fire({ icon: 'warning', title: 'Photo not accepted', text: 'Please upload a JPG or PNG photo.' }); this.value = '';
            } else if (f && f.size > 300 * 1024) {
                Swal.fire({ icon: 'warning', title: 'Photo is too large', text: 'The photo must be 300 KB or smaller. Please upload a smaller photo – or use "Use phone", which resizes it for you.' }); this.value = '';
            }
            preview(this, $('applicant-photo-preview'));
        });
        $('resume-upload').addEventListener('change', function () {
            const f = this.files[0];
            if (f && !/\.(pdf|docx?)$/i.test(f.name)) { Swal.fire({ icon: 'warning', title: 'File type not accepted', text: 'Please upload your resume as a PDF or Word (DOC/DOCX) file.' }); this.value = ''; }
            else if (f && f.size > 1048576) { Swal.fire({ icon: 'warning', title: 'Resume is too large', text: 'Please upload a file of 1 MB or less.' }); this.value = ''; }
            preview(this, $('resume-upload-preview'));
        });
        ['payment-photo', 'college-id'].forEach((id) => $(id).addEventListener('change', function () { preview(this, $(id + '-preview')); }));

        // ---------------------------------------------------------------- progress list
        const steps = [...document.querySelectorAll('#apf-steps li')];
        function sectionDone(sec) {
            if (sec.id === 's-email') return emailCard.classList.contains('verified');
            if (form.hidden) return false;
            const fields = [...sec.querySelectorAll('input, select, textarea')].filter((f) => f.willValidate && !f.closest('[hidden]'));
            return fields.length > 0 && fields.every((f) => f.checkValidity());
        }
        function updateProgress() {
            checkPills();
            steps.forEach((li) => { const sec = $(li.dataset.step); if (sec) li.classList.toggle('done', sectionDone(sec)); });
            const left = steps.filter((li) => !li.classList.contains('done') && li.dataset.step !== 's-finish').length;
            $('submit-hint').textContent = left ? `${left} section${left > 1 ? 's' : ''} still to complete.` : 'All set – you can submit your application.';
        }
        let pt = null;
        const later = () => { clearTimeout(pt); pt = setTimeout(updateProgress, 120); };
        form.addEventListener('input', later); form.addEventListener('change', later);
        new MutationObserver(later).observe(form, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'required'] });
        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver((entries) => {
                entries.forEach((en) => { if (en.isIntersecting) steps.forEach((li) => li.classList.toggle('active', li.dataset.step === en.target.id)); });
            }, { rootMargin: '-40% 0px -55% 0px' });
            steps.forEach((li) => { const s = $(li.dataset.step); if (s) io.observe(s); });
        }

        // ---------------------------------------------------------------- branches
        (function loadBranches() {
            const sel = $('branch'), help = $('branch-help');
            fetch(LOGIN + '/fetch_locations_api.php?for=job')
                .then((r) => { if (!r.ok || !(r.headers.get('content-type') || '').includes('application/json')) throw new Error('HTTP ' + r.status); return r.json(); })
                .then((list) => {
                    sel.innerHTML = '<option value="">Select branch</option>';
                    if (!Array.isArray(list) || !list.length) { help.textContent = 'No branches are taking applications right now.'; return; }
                    list.forEach((l) => { const o = document.createElement('option'); o.value = l.id; o.textContent = l.name; sel.appendChild(o); });
                    sel.disabled = false;
                    help.textContent = 'Your interview and work will be at this branch.';
                })
                .catch(() => { help.textContent = 'Could not load the branches. Please refresh the page.'; });
        })();

        // ---------------------------------------------------------------- submit
        form.addEventListener('submit', (e) => e.preventDefault());
        $('btnSubmit').addEventListener('click', async (e) => {
            e.preventDefault();
            form.classList.add('was-checked');
            const pillsOk = checkPills();
            if (!form.checkValidity() || !pillsOk) {
                const bad = [...form.querySelectorAll(':invalid')].find((f) => !f.closest('[hidden]'));
                if (bad) {
                    const target = bad.classList.contains('isp-carrier') ? bad.closest('#interview-slots-row') : (bad.closest('.pills') || bad);
                    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    setTimeout(() => { if (!bad.closest('.pills') && !bad.classList.contains('isp-carrier')) bad.focus({ preventScroll: true }); bad.reportValidity(); }, 350);
                }
                return;
            }
            const btn = e.currentTarget;
            btn.disabled = true;
            const modal = new bootstrap.Modal($('myModal'), { backdrop: 'static', keyboard: false });
            modal.show();
            const fd = new FormData(form);
            fd.append('email', $('email_verify').value.toLowerCase());
            try {
                const result = await (await fetch(scriptURL, { method: 'POST', body: fd })).json();
                modal.hide();
                if (result.success === true) {
                    await Swal.fire({
                        icon: 'success', title: 'Application submitted!',
                        html: `<p>Your application number is <b style="font-size:1.15em">${esc(result.application_number)}</b>. Please keep it for future reference.</p>
                            <p class="text-start mb-2"><b>Next step: Identity verification.</b> We have emailed you the instructions and your login details for the applicant portal.</p>
                            <p class="text-start small text-muted mb-0">Can't find the email? Please check your spam or junk folder. For any questions, call +91 7980168159 or write to info@rssi.in.</p>`,
                        confirmButtonText: 'OK', allowOutsideClick: false,
                    });
                    location.reload();
                } else {
                    Swal.fire({ icon: 'error', title: 'Not submitted', text: result.message && result.message !== 'Database error' ? result.message : 'Something went wrong while submitting. Please try again in a little while.' });
                }
            } catch (err) {
                modal.hide();
                Swal.fire({ icon: 'error', title: 'Not submitted', text: 'Please check your internet connection and try again.' });
            } finally {
                btn.disabled = false;
            }
        });

        refreshRole();
        updateProgress();
        window.__apfUpdate = updateProgress;
    });
})();
