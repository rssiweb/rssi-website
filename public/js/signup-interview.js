/*
 * signup.html: interview mode for interns (online only for outstation students, with a college ID),
 * the interview slot picker (3 times, from the slots the admin opened) and "Use phone" uploads.
 * Needs js/phone-link.js; loads login.rssi.in/assets_new/js/interview-slot-picker.js itself.
 */
(function () {
    'use strict';
    const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
    const LOGIN = LOCAL ? 'http://localhost:8082' : 'https://login.rssi.in';
    const $ = (id) => document.getElementById(id);

    function loadScript(src) {
        return new Promise((res, rej) => {
            const s = document.createElement('script');
            s.src = src; s.onload = res; s.onerror = rej;
            document.head.appendChild(s);
        });
    }

    function buildOnlineModal() {
        if (!window.bootstrap || !bootstrap.Modal) return null;
        const st = document.createElement('style');
        st.textContent = `
        #onlineModal .modal-content{border:0;border-radius:18px;overflow:hidden;box-shadow:0 20px 60px rgba(15,23,42,.22)}
        #onlineModal .om-top{background:#eef3fd;padding:24px 26px 18px;position:relative}
        #onlineModal .om-ic{width:48px;height:48px;border-radius:14px;background:#fff;color:#3567d6;display:flex;align-items:center;justify-content:center;font-size:24px;margin-bottom:12px;box-shadow:0 1px 3px rgba(15,23,42,.08)}
        #onlineModal .om-top h5{font-weight:700;margin:0 0 4px;color:#1f2937}
        #onlineModal .om-top p{margin:0;color:#64748b;font-size:.92rem}
        #onlineModal .btn-close{position:absolute;top:14px;right:14px}
        #onlineModal .om-body{padding:20px 26px 6px}
        #onlineModal .om-h{font-size:.74rem;font-weight:700;text-transform:uppercase;letter-spacing:.05em;color:#64748b;margin-bottom:10px}
        #onlineModal .om-item{display:flex;gap:12px;align-items:flex-start;margin-bottom:12px;font-size:.95rem;color:#1f2937}
        #onlineModal .om-item i{flex:0 0 28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:14px}
        #onlineModal .om-yes i{background:#edf7f1;color:#2f855a}
        #onlineModal .om-doc i{background:#eef3fd;color:#3567d6}
        #onlineModal .om-note{background:#fff8e6;border-radius:12px;padding:10px 14px;font-size:.86rem;color:#7a5a12;margin:6px 0 4px}
        #onlineModal .om-foot{padding:14px 26px 22px;display:flex;gap:10px;flex-wrap:wrap}
        #onlineModal .om-foot .btn{border-radius:10px;padding:10px 16px;font-weight:600;flex:1 1 180px}
        #onlineModal .om-foot .btn-primary{background:#3567d6;border-color:#3567d6}`;
        document.head.appendChild(st);
        const m = document.createElement('div');
        m.className = 'modal fade'; m.id = 'onlineModal'; m.tabIndex = -1;
        m.setAttribute('aria-labelledby', 'omTitle');
        m.innerHTML = `
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
              <div class="om-top">
                <button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="Close"></button>
                <div class="om-ic"><i class="bi bi-camera-video"></i></div>
                <h5 id="omTitle">Online interview is for outstation students</h5>
                <p>Please check that this applies to you before you continue.</p>
              </div>
              <div class="om-body">
                <div class="om-h">You can choose it if</div>
                <div class="om-item om-yes"><i class="bi bi-check-lg"></i><div>You <b>live outside the city</b> of your preferred branch</div></div>
                <div class="om-item om-yes"><i class="bi bi-check-lg"></i><div>Your <b>college is outside that city</b></div></div>
                <div class="om-item om-yes"><i class="bi bi-check-lg"></i><div>You are <b>currently enrolled</b> as a student there</div></div>
                <div class="om-h mt-3">You will need to upload</div>
                <div class="om-item om-doc"><i class="bi bi-person-vcard"></i><div>Your <b>college ID card</b> or a <b>letter from your college</b> (photo or PDF)</div></div>
                <div class="om-note"><i class="bi bi-info-circle"></i> If you live or study in the same city as the branch, please choose an in-person interview.</div>
              </div>
              <div class="om-foot">
                <button type="button" class="btn btn-light border" id="om-inperson" data-bs-dismiss="modal">Choose in-person instead</button>
                <button type="button" class="btn btn-primary" id="om-ok" data-bs-dismiss="modal">Got it, continue</button>
              </div>
            </div>
          </div>`;
        document.body.appendChild(m);
        return new bootstrap.Modal(m);
    }

    document.addEventListener('DOMContentLoaded', async () => {
        const form = $('signup');
        const branch = $('branch');
        const modeRow = $('interview-mode-row');
        const collegeRow = $('college-id-row');
        const collegeInput = $('college-id');
        const confirmBox = $('online-confirm');
        const slotRow = $('interview-slots-row');
        const wait = $('interview-wait');
        if (!form || !slotRow) return;
        const assoc = () => (form.querySelector('input[name="association"]:checked') || {}).value || '';

        // ---- interview mode (interns only)
        const mode = () => (form.querySelector('input[name="interview-mode"]:checked') || {}).value || '';
        function refreshMode() {
            const intern = assoc() === 'Intern';
            modeRow.hidden = !intern;
            form.querySelectorAll('input[name="interview-mode"]').forEach((r) => { r.required = intern; if (!intern) r.checked = false; });
            const online = intern && mode() === 'Online';
            collegeRow.hidden = !online;
            collegeInput.required = online;
            confirmBox.required = online;
            if (!online) {
                collegeInput.value = ''; confirmBox.checked = false;
                const p = $('college-id-preview'); if (p) { p.classList.remove('on'); p.innerHTML = ''; }
            }
        }

        // choosing "Online" (or the link) opens a short explanation: who can choose it and what to upload
        const onlineModal = buildOnlineModal();
        $('online-info') && $('online-info').addEventListener('click', (e) => { e.preventDefault(); onlineModal && onlineModal.show(); });
        $('mode-online').addEventListener('change', () => { if ($('mode-online').checked && onlineModal) onlineModal.show(); });
        $('om-inperson') && $('om-inperson').addEventListener('click', () => {
            const r = $('mode-inperson'); r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true }));
        });
        $('om-ok') && $('om-ok').addEventListener('click', () => {
            const r = $('mode-online');
            if (!r.checked) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
            setTimeout(() => collegeRow.scrollIntoView({ behavior: 'smooth', block: 'center' }), 350);
        });

        // ---- slot picker (every type of application)
        let picker = null;
        const syncCarrier = () => { const c = slotRow.querySelector('.isp-carrier'); if (c) c.disabled = slotRow.hidden; };
        function refreshSlots() {
            const show = !!assoc();
            slotRow.hidden = !show;
            wait.hidden = show;
            syncCarrier();
            if (show && picker) picker.setBranch(branch.value || null);
        }
        try {
            await loadScript(LOGIN + '/assets_new/js/interview-slot-picker.js?v=1.1.0');
            picker = window.InterviewSlotPicker.mount($('interview-slot-picker'), {
                api: LOGIN + '/api/interview_slots.php',
                branch: branch.value || null,
                name: 'interview_slots[]',
            });
        } catch (e) {
            $('interview-slot-picker').innerHTML = '<div class="note">Interview times could not be loaded. You can still apply – we will contact you to fix a time.</div>';
        }
        // the picker redraws itself; keep its check switched off while the section is hidden
        new MutationObserver(syncCarrier).observe($('interview-slot-picker'), { childList: true });

        form.addEventListener('change', (e) => {
            if (e.target.name === 'association') { refreshMode(); refreshSlots(); }
            if (e.target.name === 'interview-mode') refreshMode();
            if (e.target === branch) refreshSlots();
        });
        refreshMode();
        refreshSlots();

        // ---- Use phone
        if (window.PhoneLink) {
            window.PhoneLink.init({
                purpose: 'signup',
                slots: {
                    'applicant-photo': { label: 'Your photo', input: 'applicant-photo' },
                    'college-id': { label: 'College ID / letter', input: 'college-id' },
                    'payment-photo': { label: 'Payment screenshot', input: 'payment-photo' },
                },
            });
        }
    });
})();
