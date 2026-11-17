// Shared staff-profile validation (staff-profile.html, staff-profile-admin.html)
const TIC_STAFF = {
  digits(v) { return String(v || '').replace(/\D/g, ''); },

  // 10-digit Indian mobile; strips +91 / 0 prefix. Returns '' if empty.
  phone(v) {
    let d = TIC_STAFF.digits(v);
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    return d;
  },

  _d: [[0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],[3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],[6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],[9,8,7,6,5,4,3,2,1,0]],
  _p: [[0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],[8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],[2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]],
  verhoeff(num) {
    let c = 0;
    const a = String(num).split('').reverse().map(Number);
    for (let i = 0; i < a.length; i++) c = TIC_STAFF._d[c][TIC_STAFF._p[i % 8][a[i]]];
    return c === 0;
  },

  fakePhone(n) {
    if (new Set(n.split('')).size <= 2) return true;                 // 9999999999, 9898989898
    if ('01234567890'.includes(n) || '9876543210'.includes(n)) return true; // sequences
    return false;
  },

  // Returns an array of human-readable problems ([] = all good).
  // Only fields that are filled in are format-checked; `forSubmit` adds the required-field checks.
  validate(d, opts) {
    opts = opts || {};
    const errs = [];
    const S = TIC_STAFF;

    // ── phone numbers ──
    const phoneFields = [['mobile1','Mobile 1'],['mobile2','Mobile 2'],['mobile3','Mobile 3'],
                         ['emergencyPhone1','Emergency Phone 1'],['emergencyPhone2','Emergency Phone 2'],['emergencyPhone3','Emergency Phone 3']];
    const seen = {};
    phoneFields.forEach(function(f) {
      const raw = d[f[0]];
      if (!raw || !String(raw).trim()) return;
      const n = S.phone(raw);
      if (!/^[6-9]\d{9}$/.test(n)) { errs.push(f[1] + ' must be a valid 10-digit mobile number (starts with 6-9).'); return; }
      if (S.fakePhone(n)) { errs.push(f[1] + ' (' + n + ') does not look like a real number.'); return; }
      if (seen[n]) errs.push(f[1] + ' is the same as ' + seen[n] + '. Every number must be different.');
      else seen[n] = f[1];
    });

    // ── name / contact ──
    const name = (d.fullName || '').trim().toLowerCase();
    const en = (d.emergencyName || '').trim().toLowerCase();
    if (name && !/^[A-Za-z][A-Za-z .'-]{2,}$/.test(d.fullName.trim())) errs.push('Full Name must contain letters only (min 3 characters).');
    if (en && !/^[A-Za-z][A-Za-z .'-]{1,}$/.test(d.emergencyName.trim())) errs.push('Emergency contact name must contain letters only.');
    if (name && en && name === en) errs.push('Emergency contact cannot be yourself.');

    // ── DOB ──
    if (d.dateOfBirth) {
      const age = (Date.now() - new Date(d.dateOfBirth).getTime()) / (365.25 * 86400000);
      if (isNaN(age) || age < 18 || age > 70) errs.push('Date of Birth looks wrong (age must be 18-70).');
    }

    // ── address ──
    if (d.permanentAddress && d.permanentAddress.trim()) {
      const a = d.permanentAddress.trim();
      if (a.length < 15 || new Set(a.toLowerCase().replace(/\s/g, '').split('')).size < 6) errs.push('Permanent Address is too short / incomplete. Enter full address with area, city and PIN.');
    }

    // ── identity ──
    const aadhar = S.digits(d.aadharNumber);
    if (d.aadharNumber && d.aadharNumber.trim()) {
      if (!/^[2-9]\d{11}$/.test(aadhar)) errs.push('Aadhar number must be 12 digits.');
      else if (!S.verhoeff(aadhar)) errs.push('Aadhar number is invalid (checksum failed). Please re-check each digit.');
    }
    const pan = (d.panNumber || '').trim().toUpperCase();
    if (pan && !/^[A-Z]{3}[PCHFATBLJG][A-Z][0-9]{4}[A-Z]$/.test(pan)) errs.push('PAN must be in the format ABCDE1234F.');

    // ── education ──
    if (d.yearOfPassing) {
      const y = parseInt(d.yearOfPassing, 10);
      if (isNaN(y) || y < 1980 || y > new Date().getFullYear()) errs.push('Year of Passing must be between 1980 and ' + new Date().getFullYear() + '.');
    }

    // ── bank ──
    const acc = S.digits(d.accountNumber);
    if (d.accountNumber && d.accountNumber.trim()) {
      if (acc.length < 9 || acc.length > 18 || acc !== String(d.accountNumber).replace(/\s/g, '')) errs.push('Account number must be 9-18 digits (numbers only).');
      else if (new Set(acc.split('')).size <= 2) errs.push('Account number does not look real.');
      else if (acc === aadhar) errs.push('Account number cannot be the same as the Aadhar number.');
      else if (seen[acc]) errs.push('Account number cannot be the same as a phone number.');
    }
    const ifsc = (d.ifscCode || '').trim().toUpperCase();
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) errs.push('IFSC code must be 11 characters like SBIN0001234.');
    if (d.upiId && d.upiId.trim() && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(d.upiId.trim())) errs.push('UPI ID must look like name@bank.');

    // ── required fields (submit only) ──
    if (opts.forSubmit) {
      const req = [['fullName','Full Name'],['dateOfBirth','Date of Birth'],['bloodGroup','Blood Group'],['gender','Gender'],
        ['mobile1','Mobile 1'],['mobile2','Mobile 2'],['permanentAddress','Permanent Address'],['emergencyName','Emergency Contact Name'],
        ['emergencyRelation','Emergency Relation'],['emergencyPhone1','Emergency Phone 1'],['emergencyPhone2','Emergency Phone 2'],
        ['aadharNumber','Aadhar Number'],['highestDegree','Highest Degree'],['institutionName','Institution Name'],['yearOfPassing','Year of Passing'],
        ['totalExperience','Total Experience'],['bankName','Bank Name'],['accountNumber','Account Number'],['ifscCode','IFSC Code']];
      req.forEach(function(r) { if (!d[r[0]] || !String(d[r[0]]).trim()) errs.unshift(r[1] + ' is required.'); });
    }
    return errs;
  },

  // Find other employees already using this person's mobile1 / Aadhar / PAN / account number.
  // `others` = array of staffProfiles data objects excluding the person being checked.
  duplicatesAgainst(d, others) {
    const S = TIC_STAFF, errs = [];
    const mine = { m: S.phone(d.mobile1), a: S.digits(d.aadharNumber), p: (d.panNumber||'').trim().toUpperCase(), c: S.digits(d.accountNumber) };
    others.forEach(function(o) {
      const who = o.fullName || o.userEmail || 'another employee';
      if (mine.m && S.phone(o.mobile1) === mine.m) errs.push('Mobile 1 is already registered to ' + who + '.');
      if (mine.a && S.digits(o.aadharNumber) === mine.a) errs.push('Aadhar number is already registered to ' + who + '.');
      if (mine.p && (o.panNumber||'').trim().toUpperCase() === mine.p) errs.push('PAN is already registered to ' + who + '.');
      if (mine.c && S.digits(o.accountNumber) === mine.c) errs.push('Account number is already registered to ' + who + '.');
    });
    return errs;
  }
};
