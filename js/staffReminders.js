// Twice-weekly (Mon/Thu) e-mail reminders (via Brevo) to staff whose profile is missing or has wrong details.
// Runs when an admin opens the CRM, at most once per scheduled day across all admins:
//   - 0 Firestore reads after the first admin open of the day (localStorage guard)
//   - 1 read + 1 write to claim the day, then ~20 reads (staffProfiles + users) on the one run
const TIC_STAFF_MAIL = {
  CRM_URL: 'https://crm.turnkeyinteriorcontractors.com/index.html',

  // Sent twice a week: the most recent Monday/Thursday on or before `day` is when a send is "due".
  // lastRunDate older than that => due (so a missed Monday is caught up on the next admin open).
  latestScheduled(day) {
    const d = new Date(day + 'T00:00:00Z');
    for (let i = 0; i < 7; i++) {
      const w = d.getUTCDay();
      if (w === 1 || w === 4) return d.toISOString().slice(0, 10);
      d.setUTCDate(d.getUTCDate() - 1);
    }
  },
  isDue(last, day) { return !last || last < TIC_STAFF_MAIL.latestScheduled(day); },

  today() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); },
  esc(v) { return String(v == null ? '' : v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); },

  // Other employees' names must never appear in an e-mail to an employee.
  anonymise(issue) { return issue.replace(/ is already registered to .*\.$/, ' is already registered to another employee.'); },

  buildHtml(name, intro, issues) {
    const E = TIC_STAFF_MAIL.esc;
    const list = issues.length
      ? '<p style="margin:16px 0 6px;font-weight:700;">Please fix the following:</p><ul style="margin:0 0 16px 18px;padding:0;line-height:1.7;">' + issues.map(i => '<li>' + E(i) + '</li>').join('') + '</ul>'
      : '';
    return '<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;padding:28px 24px;color:#222;">' +
      '<h2 style="margin:0 0 14px;color:#1a1a1a;">Hi ' + E(name) + ',</h2>' +
      '<p style="font-size:15px;line-height:1.6;margin:0;">' + intro + '</p>' + list +
      '<p style="font-size:14px;line-height:1.6;margin:0 0 20px;color:#b00020;"><strong>Please complete this at the earliest.</strong> Attendance marking may be restricted for incomplete profiles.</p>' +
      '<p style="margin:0 0 24px;"><a href="' + TIC_STAFF_MAIL.CRM_URL + '" style="background:#c8a96e;color:#fff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:700;display:inline-block;">Open My Profile</a></p>' +
      '<p style="font-size:12px;color:#777;line-height:1.5;margin:0;">In the CRM go to <em>My Profile</em>, correct the details and press Submit. You will receive this reminder twice a week until it is corrected.</p>' +
      '</div>';
  },

  async brevoSend(config, to, name, subject, html) {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'api-key': config.brevoApiKey },
      body: JSON.stringify({ sender: { name: config.brevoSenderName || 'SB Interior Solutions', email: config.brevoSenderEmail }, to: [{ email: to, name: name || '' }], subject: subject, htmlContent: html })
    });
    if (!r.ok) throw new Error('Brevo ' + r.status + ' ' + (await r.text()).slice(0, 150));
  },

  // opts.force: ignore the once-a-day guard (manual "send now" button)
  async run(db, opts) {
    opts = opts || {};
    const day = TIC_STAFF_MAIL.today();
    const lsKey = 'staff_mail_' + day;
    try { if (!opts.force && !opts.dryRun && localStorage.getItem(lsKey)) return { skipped: 'already-ran-today' }; } catch (e) {}

    const flagRef = db.collection('counters').doc('staffReminderMail');
    const claimed = opts.dryRun ? true : await db.runTransaction(async tx => {
      const d = await tx.get(flagRef);
      if (!opts.force && d.exists && !TIC_STAFF_MAIL.isDue(d.data().lastRunDate, day)) return false;
      tx.set(flagRef, { lastRunDate: day, lastRunAt: new Date().toISOString() }, { merge: true });
      return true;
    });
    if (!opts.dryRun) { try { localStorage.setItem(lsKey, '1'); } catch (e) {} }
    if (!claimed) return { skipped: 'already-ran-today' };

    const cfgDoc = await db.collection('settings').doc('integrations').get();
    const config = cfgDoc.exists ? cfgDoc.data() : null;
    if (!config || !config.brevoApiKey || !config.brevoSenderEmail) {
      if (!opts.dryRun) await flagRef.set({ lastRunDate: '' }, { merge: true });
      return { error: 'Brevo is not configured (Admin Panel > Brevo Integration)' };
    }

    const [profSnap, userSnap] = await Promise.all([db.collection('staffProfiles').get(), db.collection('users').get()]);
    const profiles = []; profSnap.forEach(d => profiles.push({ id: d.id, data: d.data() }));
    const users = []; userSnap.forEach(d => { const u = d.data(); users.push({ email: (u.email || d.id || '').toLowerCase(), name: u.name || '', role: u.role || '' }); });

    const byEmail = {};
    profiles.forEach(p => { if (p.data.userEmail) byEmail[p.data.userEmail.toLowerCase()] = p; });
    // old profiles saved without an e-mail: link to the one user whose name is a whole word in the profile name
    profiles.forEach(p => {
      if (p.data.userEmail) return;
      const fn = ' ' + (p.data.fullName || '').toLowerCase().replace(/[^a-z ]/g, ' ') + ' ';
      const c = users.filter(u => u.name.trim().length > 2 && !byEmail[u.email] && fn.indexOf(' ' + u.name.toLowerCase().trim() + ' ') > -1);
      if (c.length === 1) byEmail[c[0].email] = p;
    });

    let sent = 0, failed = 0, reopened = 0, firstError = '';
    const plan = [];
    for (const u of users) {
      if (!u.email || u.role === 'superadmin') continue;
      const p = byEmail[u.email];
      let intro, subject, issues = [];
      if (!p) {
        subject = 'Action needed: complete your Staff Profile';
        intro = 'You have not yet completed your <strong>Staff Profile</strong> in the Turnkey CRM. We need your correct personal, emergency contact, ID and bank details on record.';
      } else {
        const d = p.data, st = d.profileStatus || 'draft';
        const others = profiles.filter(o => o !== p).map(o => o.data);
        issues = TIC_STAFF.validate(d).concat(TIC_STAFF.duplicatesAgainst(d, others)).map(TIC_STAFF_MAIL.anonymise);
        if (st === 'draft') {
          subject = 'Action needed: submit your Staff Profile';
          intro = 'Your <strong>Staff Profile</strong> is saved as a draft but has not been submitted yet.';
          if (d.correctionNote && !issues.length) issues = [d.correctionNote];
        } else if (issues.length) {
          subject = 'Action needed: correct your Staff Profile details';
          intro = 'We checked your submitted <strong>Staff Profile</strong> and found details that look incorrect. It has been reopened so you can fix them.';
          if (opts.dryRun) { reopened++; } else try {
            await db.collection('staffProfiles').doc(p.id).update({ profileStatus: 'draft', correctionNote: issues.join('; '), correctionRequestedAt: firebase.firestore.FieldValue.serverTimestamp() });
            reopened++;
          } catch (e) { console.warn('reopen failed', e.message); continue; }
        } else continue; // submitted/verified and clean
      }
      if (opts.dryRun) { plan.push({ to: u.email, name: u.name, subject, issues }); continue; }
      try {
        await TIC_STAFF_MAIL.brevoSend(config, u.email, u.name, subject, TIC_STAFF_MAIL.buildHtml(u.name || 'there', intro, issues));
        sent++;
      } catch (e) { failed++; if (!firstError) firstError = e.message; console.warn('staff mail failed for', u.email, e.message); }
    }
    if (opts.dryRun) return { plan, wouldReopen: reopened };
    await flagRef.set({ lastSent: sent, lastFailed: failed, lastReopened: reopened }, { merge: true });
    return { sent, failed, reopened, firstError };
  }
};

// Automatic daily run when an admin opens the CRM (index.html only)
(function() {
  if (!/(^|\/)(index\.html)?$/.test(location.pathname)) return;
  firebase.auth().onAuthStateChanged(function(user) {
    if (!user) return;
    setTimeout(function() {
      const role = sessionStorage.getItem('crm_role');
      if (!['admin', 'superadmin'].includes(role)) return;
      TIC_STAFF_MAIL.run(firebase.firestore()).then(r => { if (r && !r.skipped) console.log('Staff reminder mail:', r); })
        .catch(e => console.warn('Staff reminder mail failed:', e.message));
    }, 8000);
  });
})();
