/**
 * Remove people from every project Drive folder (whole tree under ROOT_FOLDER_ID).
 * Paste into the SAME Apps Script project that creates the project folders
 * (it must run as the Google account that owns those folders: hari1.sbis@gmail.com).
 *
 * 1. Paste this file into the project (new file: drive-revoke.gs).
 * 2. Project Settings > Script properties > add  REVOKE_SECRET = <any long random text>
 *    (use the same text later as the Worker secret DRIVE_REVOKE_SECRET).
 * 3. ONE-TIME CLEAN-UP NOW: edit EMAILS_TO_REMOVE_NOW below, select the function
 *    removeAccessNow and press Run. Read the log (View > Logs / Execution log).
 * 4. AUTOMATIC: at the very top of your existing doPost(e), after the line that
 *    parses the request body into `data`, add:
 *        if (data.action === 'revokeAccess') return revokeAccessHandler_(data);
 *    then Deploy > Manage deployments > edit > New version > Deploy.
 */

const ROOT_FOLDER_ID = '1Ne30UOA-T011qCEwY46HB9PgNeQ9ATE6'; // parent of all project folders

const EMAILS_TO_REMOVE_NOW = [
  'akhilrapelli81@gmail.com',
  'dileepsurisetti@gmail.com'
];

function removeAccessNow() {
  const report = revokeEverywhere_(EMAILS_TO_REMOVE_NOW);
  Logger.log(JSON.stringify(report, null, 2));
}

// Called by the CRM (via the Cloudflare Worker) when a user is removed.
function revokeAccessHandler_(data) {
  const secret = PropertiesService.getScriptProperties().getProperty('REVOKE_SECRET');
  if (!secret || data.secret !== secret) return json_({ success: false, error: 'bad secret' });
  const emails = (data.emails || []).map(function(e) { return String(e).trim().toLowerCase(); }).filter(Boolean);
  if (!emails.length) return json_({ success: false, error: 'no emails' });
  const report = revokeEverywhere_(emails);
  return json_({ success: true, report: report });
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function revokeEverywhere_(emails) {
  const report = { removedFrom: 0, owned: [], errors: [] };
  const root = DriveApp.getFolderById(ROOT_FOLDER_ID);
  walk_(root, emails, report);
  return report;
}

function walk_(folder, emails, report) {
  stripFrom_(folder, emails, report);
  const files = folder.getFiles();
  while (files.hasNext()) stripFrom_(files.next(), emails, report);
  const subs = folder.getFolders();
  while (subs.hasNext()) walk_(subs.next(), emails, report);
}

function stripFrom_(item, emails, report) {
  let ownerEmail = '';
  try { ownerEmail = (item.getOwner() ? item.getOwner().getEmail() : '').toLowerCase(); } catch (e) {}
  emails.forEach(function(email) {
    if (ownerEmail === email) {
      // An owner cannot be removed: ownership must be transferred first (or the file copied).
      report.owned.push(item.getName() + ' (' + item.getId() + ')');
      return;
    }
    try {
      const editors = item.getEditors().map(function(u) { return u.getEmail().toLowerCase(); });
      const viewers = item.getViewers().map(function(u) { return u.getEmail().toLowerCase(); });
      if (editors.indexOf(email) > -1) { item.removeEditor(email); report.removedFrom++; }
      else if (viewers.indexOf(email) > -1) { item.removeViewer(email); report.removedFrom++; }
    } catch (e) {
      report.errors.push(item.getName() + ': ' + e.message);
    }
  });
}
