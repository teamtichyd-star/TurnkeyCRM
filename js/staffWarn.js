// Soft warning (instead of blocking): a triangle in the top bar when the signed-in
// employee's own Staff Profile is missing, unsubmitted, or has wrong details.
// Cost: 1 Firestore read per CRM open.
(function() {
  if (!/(^|\/)(index\.html)?$/.test(location.pathname)) return;
  const esc = v => String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

  function render(items) {
    if (document.getElementById('profileWarn')) return;
    const right = document.querySelector('.topbar-right');
    const bell = document.getElementById('notifBell');
    if (!right || !bell || !items.length) return;
    const el = document.createElement('div');
    el.id = 'profileWarn';
    el.tabIndex = 0;
    el.title = '';
    el.style.cssText = 'position:relative;cursor:pointer;padding:6px 8px;border-radius:8px;background:rgba(255,152,0,0.14);';
    el.innerHTML = '<i class="fas fa-exclamation-triangle" style="font-size:17px;color:#ff9800"></i>' +
      '<div class="pw-tip" style="display:none;position:absolute;top:calc(100% + 8px);right:0;width:290px;max-width:80vw;background:#1a2550;border:1px solid rgba(255,152,0,0.5);border-radius:10px;padding:12px 14px;box-shadow:0 8px 24px rgba(0,0,0,0.5);z-index:300;cursor:default;text-align:left">' +
      '<div style="font-weight:700;font-size:13px;color:#ff9800;margin-bottom:6px">Your Staff Profile needs attention</div>' +
      '<ul style="margin:0 0 8px 16px;padding:0;font-size:12px;line-height:1.6;color:#f0f0f0">' + items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>' +
      '<div style="font-size:11px;color:#8888aa">Click the triangle to open My Profile</div></div>';
    const tip = el.querySelector('.pw-tip');
    el.addEventListener('mouseenter', () => { tip.style.display = 'block'; });
    el.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
    el.addEventListener('click', () => { if (typeof showPage === 'function') showPage('staffprofile'); });
    right.insertBefore(el, bell);
  }

  firebase.auth().onAuthStateChanged(function(user) {
    if (!user) return;
    setTimeout(async function() {
      try {
        if (sessionStorage.getItem('crm_role') === 'superadmin') return;
        const snap = await firebase.firestore().collection('staffProfiles').doc(user.uid).get();
        const items = [];
        if (!snap.exists) items.push('Your Staff Profile has not been started yet.');
        else {
          const d = snap.data();
          if ((d.profileStatus || 'draft') === 'draft') items.push('Your Staff Profile is saved but not submitted.');
          const probs = TIC_STAFF.validate(d);
          probs.forEach(p => items.push(p));
          if (!probs.length && d.correctionNote && (d.profileStatus || 'draft') === 'draft') items.push('Admin note: ' + d.correctionNote);
        }
        render(items);
      } catch (e) { console.log('Profile warning skipped:', e.message); }
    }, 4500);
  });
})();
