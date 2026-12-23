/*
 * Side progress list for long forms (admission.html): ticks a section green when all its required
 * fields are filled, and highlights the section on screen. The list is <ol id="apf-steps"> with
 * <li data-step="section-id">; sections that are not shown (e.g. the payment page) count as not done.
 */
(function () {
    'use strict';
    function init() {
        const steps = [...document.querySelectorAll('#apf-steps li[data-step]')];
        if (!steps.length) return;
        const visible = (el) => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
        // shown, ignoring which page of the form is open (a filled section on page 1 stays ticked on page 2)
        const shown = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { if (!e.classList.contains('form-page') && getComputedStyle(e).display === 'none') return false; } return true; };
        function done(sec) {
            if (!sec || !shown(sec)) return false;
            const page = sec.closest('.form-page');
            if (page && getComputedStyle(page).display === 'none' && !page.querySelector('[required]')) return false;
            const f = [...sec.querySelectorAll('input, select, textarea')].filter((x) => x.willValidate && x.required && (shown(x) || x.classList.contains('as-carrier')));
            return f.length > 0 && f.every((x) => x.checkValidity() && String(x.value).trim() !== '');
        }
        function update() { steps.forEach((li) => li.classList.toggle('done', done(document.getElementById(li.dataset.step)))); }
        let t = null;
        const later = () => { clearTimeout(t); t = setTimeout(update, 150); };
        document.addEventListener('input', later, true);
        document.addEventListener('change', later, true);
        if ('IntersectionObserver' in window) {
            const io = new IntersectionObserver((en) => en.forEach((e) => {
                if (e.isIntersecting) steps.forEach((li) => li.classList.toggle('active', li.dataset.step === e.target.id));
            }), { rootMargin: '-40% 0px -55% 0px' });
            steps.forEach((li) => { const s = document.getElementById(li.dataset.step); if (s) io.observe(s); });
        }
        // clicking a step on the other page of the form switches pages first
        steps.forEach((li) => li.querySelector('a').addEventListener('click', (e) => {
            const sec = document.getElementById(li.dataset.step);
            if (sec && !visible(sec)) {
                e.preventDefault();
                if (li.dataset.step === 's-payment' && typeof window.nextPage === 'function') window.nextPage();
                else if (typeof window.prevPage === 'function') { window.prevPage(); setTimeout(() => sec.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); }
            }
        }));
        update();
        window.__formSteps = { update };
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
