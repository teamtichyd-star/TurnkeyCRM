// When a user is removed from the CRM, also remove their Google Drive access
// (project folders). Goes via the Cloudflare Worker, which verifies the caller is an admin.
const TIC_DRIVE = {
  WORKER: 'https://orange-sea-e881.teamtic-hyd.workers.dev',

  // Returns { ok:boolean, error?:string, report?:object }. Never throws.
  async revokeForUser(db, auth, email) {
    try {
      const emails = [email];
      try {
        const d = await db.collection('users').doc(email).get();
        const drive = d.exists && d.data().driveEmail;
        if (drive && drive.toLowerCase() !== email.toLowerCase()) emails.push(drive);
      } catch (e) {}
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch(TIC_DRIVE.WORKER + '/revoke-drive', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ emails, idToken })
      });
      const data = await res.json();
      return data.success ? { ok: true, report: data } : { ok: false, error: data.error || ('HTTP ' + res.status) };
    } catch (e) { return { ok: false, error: e.message }; }
  }
};
