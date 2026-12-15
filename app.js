/* ============================================================
   CareFlow — hospital flow workspace
   Patient data is accessed through authenticated Supabase RPC functions
   with hospital/department checks and append-only audit logging.
   ============================================================ */
(function () {
  'use strict';

  var STATE_KEY = 'careflow-demo-v1';
  var ROLE_KEY = 'careflow-role';
  var SUPABASE_URL = 'https://ajwlfuaiuihnlyfjmqfw.supabase.co';
  var SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFqd2xmdWFpdWlobmx5ZmptcWZ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyNDkzMTAsImV4cCI6MjExMjgyNTMxMH0.Q4COKeTo703zQLfbvBizwDs3rZ5kErH2njXvfahmDbg';
  var VERSION = 2;
  var TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
  var MAX_REQUEST_ATTACHMENTS = 3;
  var MAX_ATTACHMENT_BYTES = 600 * 1024;

  var DEPTS = {
    admitting: { key: 'admitting', name: 'Admitting', short: 'Admitting', icon: 'i-user', desc: 'Register, admit, assign' },
    er: { key: 'er', name: 'Emergency', short: 'ER', icon: 'i-er', desc: 'Triage, stabilize, decide' },
    ward: { key: 'ward', name: 'Ward', short: 'Ward', icon: 'i-bed', desc: 'Admit, plan, reassess' },
    opd: { key: 'opd', name: 'OPD', short: 'OPD', icon: 'i-stethoscope', desc: 'Consult, screen, refer' },
    csr: { key: 'csr', name: 'CSR', short: 'CSR', icon: 'i-box', desc: 'Supplies, sterile processing' },
    lab: { key: 'lab', name: 'Laboratory', short: 'LAB', icon: 'i-flask', desc: 'Collect, process, result' },
    pharmacy: { key: 'pharmacy', name: 'Pharmacy', short: 'Pharmacy', icon: 'i-pill', desc: 'Review, prepare, dispense' },
    billing: { key: 'billing', name: 'Billing', short: 'Billing', icon: 'i-wallet', desc: 'Verify, post, clear' },
    medrec: { key: 'medrec', name: 'Medical Records', short: 'Med Records', icon: 'i-doc', desc: 'Charts, abstracts, releases' },
    isolation: { key: 'isolation', name: 'Isolation Ward', short: 'Isolation', icon: 'i-shield', desc: 'Isolation care and precautions' },
    animalbite: { key: 'animalbite', name: 'Animal Bite Clinic', short: 'Animal Bite', icon: 'i-alert', desc: 'Bite care and rabies prophylaxis' }
  };
  var FLOW = { key: 'flow', name: 'Flow desk', short: 'Flow desk', icon: 'i-flow', desc: 'Oversee every handoff' };
  var ROLES = {
    admitting: DEPTS.admitting, er: DEPTS.er, ward: DEPTS.ward, isolation: DEPTS.isolation,
    opd: DEPTS.opd, animalbite: DEPTS.animalbite, csr: DEPTS.csr, lab: DEPTS.lab,
    pharmacy: DEPTS.pharmacy, billing: DEPTS.billing, medrec: DEPTS.medrec, flow: FLOW
  };
  var STAGES = {
    admitting: DEPTS.admitting, er: DEPTS.er, ward: DEPTS.ward, isolation: DEPTS.isolation,
    opd: DEPTS.opd, animalbite: DEPTS.animalbite, csr: DEPTS.csr, lab: DEPTS.lab,
    pharmacy: DEPTS.pharmacy, billing: DEPTS.billing, medrec: DEPTS.medrec,
    discharged: { key: 'discharged', name: 'Discharged', short: 'Discharged', icon: 'i-check', desc: 'Visit complete' },
    transferred: { key: 'transferred', name: 'Transferred', short: 'Transferred', icon: 'i-arrow-right', desc: 'Transferred to another facility' }
  };
  var ORDER = ['opd', 'er', 'admitting', 'ward', 'isolation', 'animalbite', 'csr', 'pharmacy', 'lab', 'billing', 'medrec'];
  var ROLE_ORDER = ['opd', 'er', 'admitting', 'ward', 'isolation', 'animalbite', 'csr', 'pharmacy', 'lab', 'billing', 'medrec', 'flow'];

  var PRIORITIES = {
    p1: { label: 'P1', full: 'P1 — critical', cls: 'p1' },
    p2: { label: 'P2', full: 'P2 — urgent', cls: 'p2' },
    p3: { label: 'P3', full: 'P3 — stable', cls: 'p3' }
  };
  var REQ_PRIORITIES = {
    stat: { label: 'STAT', rank: 0 },
    urgent: { label: 'Urgent', rank: 1 },
    routine: { label: 'Routine', rank: 2 }
  };
  var TYPES = {
    handoff: 'Handoff',
    medication: 'Medication/Material',
    labs: 'Labs / imaging',
    procedure: 'Procedure / OR',
    coverage: 'Coverage / LOA',
    charges: 'Charges',
    document: 'Document',
    discharge: 'Discharge clearance',
    transfer: 'Transfer clearance',
    clarify: 'Clarification',
    other: 'Other'
  };
  var VISIT_LABELS = { consultation: 'Consultation', followup: 'Follow-up', animal: 'Animal bite' };
  var CASE_LABELS = { surgery: 'Surgery', delivery: 'OB-GYNE delivery', other: 'OR case' };
  var OBGYN_CASE_LABELS = { prenatal: 'Prenatal', labor: 'Labor', delivery: 'Delivery', postpartum: 'Postpartum', gyne: 'Gynecologic' };
  var ER_DISPOSITIONS = { undecided: 'Undecided', admit: 'Admit to ward', discharge: 'Treat and discharge', transfer: 'Transfer' };
  var OPD_DISPOSITIONS = { close: 'Close visit', admit: 'Admit', refer: 'Refer', transfer: 'Transfer' };
  var STAGE_INFO = {
    admitting: {
      desc: 'Registration, admission details, and initial assignment.',
      next: 'Admit and assign the patient.'
    },
    opd: {
      desc: 'Outpatient consultation, screening, and referral.',
      next: 'Consult, treat, or refer.'
    },
    er: {
      desc: 'Triage, stabilize, and decide the disposition.',
      next: 'Admit, discharge, or transfer.'
    },
    csr: {
      desc: 'Central supply requests, sterile packs, and equipment.',
      next: 'Prepare and issue requested items.'
    },
    isolation: {
      desc: 'Isolation care, precautions, and monitoring.',
      next: 'Maintain precautions and reassess.'
    },
    animalbite: {
      desc: 'Animal bite assessment, wound care, and rabies prophylaxis.',
      next: 'Treat, vaccinate, or refer.'
    },
    medrec: {
      desc: 'Chart requests, abstracts, certifications, and record releases.',
      next: 'Process and release the requested record.'
    },
    or: {
      desc: 'Surgical procedures and recovery.',
      next: 'Prepare, operate, recover.'
    },
    obgyn: {
      desc: 'Prenatal care, labor, delivery, postpartum, and gynecologic care.',
      next: 'Assess, monitor, deliver, or refer.'
    },
    lab: {
      desc: 'Specimen collection and diagnostic results.',
      next: 'Collect, process, result.'
    },
    ward: {
      desc: 'Admitted patients are reassessed and the care plan is carried out.',
      next: 'Review plan, medications, and coverage.'
    },
    pharmacy: {
      desc: 'Medication orders are reviewed, prepared, and dispensed.',
      next: 'Dispense, counsel, and send charges.'
    },
    billing: {
      desc: 'Coverage and final charges are verified before the visit closes.',
      next: 'Verify coverage and clear the bill.'
    },
    discharged: {
      desc: 'The visit is complete and the record is closed.',
      next: 'Visit complete.'
    },
    transferred: {
      desc: 'The patient was transferred to another facility and the record is closed.',
      next: 'Transfer complete.'
    }
  };
  var ROLE_HINTS = {
    er: 'Triage, vitals, ER note, and disposition. Other department records are view-only.',
    ward: 'Bed, care plan, and precautions. Other department records are view-only.',
    pharmacy: 'Medication orders and dispensing status. Other records are view-only.',
    billing: 'Coverage, deposits, and clearance. Other records are view-only.',
    flow: 'Oversight only: view every record, request, notification, and Trash. Switch to a department to act.'
  };
  var DEPT_GUIDANCE = {
    er: ['Triage level drives the patient priority badge.', 'Vitals and ER note are visible to every department.', 'Disposition tells the team where the patient should go next.'],
    ward: ['Bed and consultant appear on the patient card and handoffs.', 'Allergies and precautions are shown as safety flags.', 'Use quick requests to pull medications or billing checks.'],
    pharmacy: ['Each line becomes part of the medication list.', 'Dispensing status tells Ward and Billing what is still pending.', 'Send charges after dispensing so Billing can close the loop.'],
    billing: ['Coverage details are shared with the requesting department.', 'Balance is calculated from running charges minus deposits.', 'Clearance status tells the team whether discharge can proceed.']
  };
  var NEXT_DEPT = {
    admitting: 'ward', er: 'ward', ward: 'pharmacy', isolation: 'pharmacy',
    opd: 'ward', animalbite: 'discharged', csr: 'ward',
    lab: 'ward', pharmacy: 'billing', billing: 'discharged', medrec: 'ward',
    or: 'ward', obgyn: 'ward'
  };
  var ACTOR_VERB = { accept: 'accepted', decline: 'declined', done: 'completed', cancel: 'cancelled' };

  var $ = function (sel, ctx) { return (ctx || document).querySelector(sel); };
  var $$ = function (sel, ctx) { return Array.prototype.slice.call((ctx || document).querySelectorAll(sel)); };

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function money(value) {
    var n = Number(value) || 0;
    try {
      return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 0 }).format(n);
    } catch (err) {
      return 'PHP ' + n.toLocaleString();
    }
  }
  function number(value) {
    var n = parseFloat(value);
    return Number.isFinite(n) ? n : 0;
  }
  function initials(name) {
    return String(name || '?').trim().split(/\s+/).slice(0, 2).map(function (part) {
      return part.charAt(0);
    }).join('').toUpperCase() || '?';
  }
  function nowIso() { return new Date().toISOString(); }

  function timeAgo(iso) {
    if (!iso) return '—';
    var diff = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diff) || diff < 0) diff = 0;
    var mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + 'm ago';
    var hours = Math.floor(mins / 60);
    if (hours < 24) return hours + 'h ago';
    var days = Math.floor(hours / 24);
    return days + 'd ago';
  }
  function duration(iso) {
    if (!iso) return '—';
    var diff = Date.now() - new Date(iso).getTime();
    if (!Number.isFinite(diff) || diff < 0) diff = 0;
    var mins = Math.floor(diff / 60000);
    if (mins < 1) return '<1m';
    if (mins < 60) return mins + 'm';
    var hours = Math.floor(mins / 60);
    var rem = mins % 60;
    if (hours < 24) return hours + 'h' + (rem ? ' ' + rem + 'm' : '');
    return Math.floor(hours / 24) + 'd';
  }
  function dateTime(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString(undefined, {
        month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
      });
    } catch (err) { return '—'; }
  }
  function clockTime(iso) {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    } catch (err) { return '—'; }
  }
  function dayKey(iso) {
    var d = new Date(iso);
    if (!Number.isFinite(d.getTime())) return 'unknown';
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }
  function activityDayLabel(iso) {
    var key = dayKey(iso);
    if (key === dayKey(nowIso())) return 'Today';
    if (key === dayKey(new Date(Date.now() - 86400000).toISOString())) return 'Yesterday';
    try {
      return new Date(iso).toLocaleDateString(undefined, {
        weekday: 'long', month: 'short', day: 'numeric', year: 'numeric'
      });
    } catch (err) { return 'Earlier'; }
  }
  function timeSpanAgo(iso) {
    return '<span data-time-ago="' + esc(iso) + '">' + esc(timeAgo(iso)) + '</span>';
  }
  function timeSpanDuration(iso) {
    return '<span data-duration="' + esc(iso) + '">' + esc(duration(iso)) + '</span>';
  }
  function options(pairs, selected) {
    return pairs.map(function (pair) {
      return '<option value="' + esc(pair[0]) + '"' + (String(selected) === String(pair[0]) ? ' selected' : '') + '>' +
        esc(pair[1]) + '</option>';
    }).join('');
  }
  function deptIcon(key) {
    if (typeof key === 'string' && key.indexOf('i-') === 0) {
      return '<svg aria-hidden="true"><use href="#' + key + '"/></svg>';
    }
    var def = ROLES[key] || STAGES[key] || DEPTS[key];
    return '<svg aria-hidden="true"><use href="#' + (def ? def.icon : 'i-info') + '"/></svg>';
  }

  /* ------------------------------------------------------------
     Demo data
     ------------------------------------------------------------ */
  function blankPatient(fields) {
    var p = {
      id: fields.id,
      mrn: fields.mrn,
      name: fields.name,
      age: fields.age === '' || fields.age == null ? '' : Number(fields.age),
      sex: fields.sex || 'F',
      complaint: fields.complaint || '',
      allergies: fields.allergies || '',
      stage: fields.stage || 'er',
      priority: fields.priority || 'p3',
      location: fields.location || '',
      flags: [],
      createdAt: fields.createdAt || nowIso(),
      stageSince: fields.createdAt || nowIso(),
      updatedAt: fields.createdAt || nowIso(),
      lastTransfer: null,
      opd: { visitType: 'consultation', clinician: '', bp: '', hr: '', temp: '', spo2: '', note: '', disposition: 'close', updatedAt: null },
      er: { triage: fields.priority || 'p3', clinician: '', bp: '', hr: '', rr: '', temp: '', spo2: '', note: '', disposition: 'undecided', animalBite: false, updatedAt: null },
      or: { caseType: 'surgery', procedure: '', surgeon: '', room: '', anesthesia: '', status: 'Scheduled', note: '', updatedAt: null },
      obgyn: { caseType: 'prenatal', status: 'Stable', gravida: '', para: '', edc: '', clinician: '', babyOutcome: '', note: '', updatedAt: null },
      lab: { tests: '', specimen: '', requestedBy: '', status: 'Requested', note: '', updatedAt: null },
      ward: { bed: '', consultant: '', diagnosis: '', allergies: fields.allergies || '', note: '', precautions: [], erImport: '', erImportedAt: null, surgeryDone: false, deliveryDone: false, updatedAt: null },
      pharmacy: { orders: '', status: 'Pending review', note: '', updatedAt: null },
      billing: { coverage: 'Self-pay', philhealth: '', hmo: '', running: 0, deposit: 0, status: 'For review', note: '', updatedAt: null },
      admitting: { caseCategory: 'Medical', admissionType: 'ER admission', attending: '', assignment: '', status: 'For admission', note: '', updatedAt: null },
      csr: { requestType: 'Supplies', item: '', quantity: '', status: 'Requested', note: '', updatedAt: null },
      medrec: { requestType: 'Chart request', requestedBy: '', status: 'Requested', note: '', updatedAt: null },
      isolation: { reason: '', isolationType: 'Contact', room: '', consultant: '', precautions: [], status: 'Monitoring', note: '', updatedAt: null },
      animalbite: { animal: '', site: '', category: 'II', treatment: 'Wound care', rabiesStatus: 'For vaccination', tetanus: '', status: 'For vaccination', note: '', updatedAt: null },
      census: { admittingAt: null, erAt: null, wardAt: null, isolationAt: null, opdAt: null, animalBiteClinicAt: null, csrAt: null, labAt: null, pharmacyAt: null, billingAt: null, medrecAt: null, orAt: null, obgynAt: null, surgeryAt: null, deliveryAt: null, animalBiteAt: null, admissionAt: null, admittedAt: null, dischargedAt: null, transferredAt: null }
    };
    return p;
  }

  function emptyState() {
    return {
      version: VERSION,
      seq: { patient: 1000, request: 2000, activity: 3000, notification: 4000, trash: 5000, mrn: 1001 },
      patients: [],
      requests: [],
      activity: [],
      notifications: [],
      trash: []
    };
  }

  function normalizeState(candidate) {
    if (!candidate || candidate.version !== VERSION || !Array.isArray(candidate.patients)) return null;
    candidate.patients.forEach(function (p) {
      if (!Array.isArray(p.flags)) p.flags = [];
      p.opd = p.opd || {};
      p.er = p.er || {};
      p.or = p.or || {};
      p.obgyn = p.obgyn || {};
      p.lab = p.lab || {};
      p.ward = p.ward || {};
      p.pharmacy = p.pharmacy || {};
      p.billing = p.billing || {};
      p.admitting = p.admitting || {};
      p.csr = p.csr || {};
      p.medrec = p.medrec || {};
      p.isolation = p.isolation || {};
      p.animalbite = p.animalbite || {};
      if (!Array.isArray(p.isolation.precautions)) p.isolation.precautions = [];
      p.census = p.census || {};
      if (p.census.admissionAt === undefined) p.census.admissionAt = null;
      if (!Array.isArray(p.ward.precautions)) p.ward.precautions = [];
      if (p.ward.erImport == null) p.ward.erImport = '';
      if (p.ward.erImportedAt == null) p.ward.erImportedAt = null;
      p.ward.surgeryDone = !!p.ward.surgeryDone;
      p.ward.deliveryDone = !!p.ward.deliveryDone;
      p.admitting.caseCategory = p.admitting.caseCategory || 'Medical';
      var since = p.stageSince || p.createdAt || nowIso();
      if (p.stage === 'admitting' && !p.census.admittingAt) p.census.admittingAt = since;
      if (p.stage === 'opd' && !p.census.opdAt) p.census.opdAt = since;
      if (p.stage === 'er' && !p.census.erAt) p.census.erAt = since;
      if (p.stage === 'animalbite' && !p.census.animalBiteClinicAt) p.census.animalBiteClinicAt = since;
      if (p.stage === 'isolation' && !p.census.isolationAt) p.census.isolationAt = since;
      if (p.stage === 'csr' && !p.census.csrAt) p.census.csrAt = since;
      if (p.stage === 'medrec' && !p.census.medrecAt) p.census.medrecAt = since;
      if (p.stage === 'or' && !p.census.orAt) p.census.orAt = since;
      if (p.stage === 'obgyn' && !p.census.obgynAt) p.census.obgynAt = since;
      if (p.stage === 'lab' && !p.census.labAt) p.census.labAt = since;
      if (p.stage === 'ward' || p.stage === 'isolation' || p.stage === 'or' || p.stage === 'obgyn') {
        if (p.stage === 'ward' && !p.census.wardAt) p.census.wardAt = since;
        if (!p.census.admittedAt) p.census.admittedAt = since;
        if (p.census.dischargedAt) p.census.dischargedAt = null;
        if (p.census.transferredAt) p.census.transferredAt = null;
      }
      if (p.stage === 'pharmacy' || p.stage === 'billing') {
        if (p.stage === 'pharmacy' && !p.census.pharmacyAt) p.census.pharmacyAt = since;
        if (p.stage === 'billing' && !p.census.billingAt) p.census.billingAt = since;
        if (!p.census.wardAt && p.census.admittedAt) p.census.wardAt = p.census.admittedAt;
        if (!p.census.admittedAt && p.census.wardAt) p.census.admittedAt = p.census.wardAt;
        if (p.census.dischargedAt) p.census.dischargedAt = null;
        if (p.census.transferredAt) p.census.transferredAt = null;
      }
      if (p.stage === 'discharged' && !p.census.dischargedAt) p.census.dischargedAt = p.updatedAt || since;
      if (p.stage === 'transferred' && !p.census.transferredAt) p.census.transferredAt = p.updatedAt || since;
    });
    candidate.requests = Array.isArray(candidate.requests) ? candidate.requests : [];
    candidate.requests.forEach(function (r) {
      if (!Array.isArray(r.events)) r.events = [{ at: r.createdAt, by: r.from, text: 'Request sent' }];
      if (!Array.isArray(r.attachments)) r.attachments = [];
    });
    candidate.activity = Array.isArray(candidate.activity) ? candidate.activity : [];
    candidate.notifications = Array.isArray(candidate.notifications) ? candidate.notifications : [];
    function scrubRequestType(text) {
      return typeof text === 'string' ? text.replace(/Handoff \/ bed/gi, 'Handoff') : text;
    }
    candidate.activity.forEach(function (item) {
      if (item) item.text = scrubRequestType(item.text);
    });
    candidate.requests.forEach(function (req) {
      req.note = scrubRequestType(req.note);
      (req.events || []).forEach(function (event) { event.text = scrubRequestType(event.text); });
    });
    candidate.notifications.forEach(function (note) { note.text = scrubRequestType(note.text); });
    candidate.trash = Array.isArray(candidate.trash) ? candidate.trash.filter(function (item) {
      return item && item.patient && item.deletedAt;
    }) : [];
    candidate.trash.forEach(function (item) {
      (item.activity || []).forEach(function (entry) { entry.text = scrubRequestType(entry.text); });
      (item.requests || []).forEach(function (req) {
        req.note = scrubRequestType(req.note);
        (req.events || []).forEach(function (event) { event.text = scrubRequestType(event.text); });
      });
      (item.notifications || []).forEach(function (note) { note.text = scrubRequestType(note.text); });
    });
    candidate.seq = candidate.seq || { patient: 1000, request: 2000, activity: 3000, notification: 4000, trash: 5000, mrn: 1001 };
    if (!candidate.seq.activity) candidate.seq.activity = 3000;
    if (!candidate.seq.notification) candidate.seq.notification = 4000;
    if (!candidate.seq.trash) candidate.seq.trash = 5000;
    if (!candidate.seq.mrn) candidate.seq.mrn = 1001;
    return candidate;
  }

  function purgeTrashData(data) {
    if (!Array.isArray(data.trash)) {
      data.trash = [];
      return 0;
    }
    var cutoff = Date.now() - TRASH_TTL_MS;
    var before = data.trash.length;
    data.trash = data.trash.filter(function (item) {
      var deleted = new Date(item.deletedAt).getTime();
      return Number.isFinite(deleted) && deleted > cutoff;
    });
    return before - data.trash.length;
  }

  function loadState() {
    try {
      var raw = localStorage.getItem(STATE_KEY);
      if (raw) {
        var parsed = normalizeState(JSON.parse(raw));
        if (parsed) {
          if (purgeTrashData(parsed)) {
            try { localStorage.setItem(STATE_KEY, JSON.stringify(parsed)); } catch (err) { /* storage blocked */ }
          }
          return parsed;
        }
      }
    } catch (err) { /* fall through to an empty workspace */ }
    var fresh = emptyState();
    try { localStorage.setItem(STATE_KEY, JSON.stringify(fresh)); } catch (err) { /* storage blocked */ }
    return fresh;
  }

  var supabaseClient = window.supabase && window.supabase.createClient
    ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
    : null;
  var state = emptyState();
  var role = 'admitting';
  var currentProfile = null;
  var currentUserEmail = '';
  var currentHospitalId = null;
  var recoveryMode = false;
  var remoteReady = false;
  var saveTimer = null;
  var savePending = false;
  var workspaceChannel = null;
  var dismissedNotificationIds = {};
  var renderedNotificationIds = {};
  var audioContext = null;

  var currentRoute = { view: 'board' };
  var chartTab = 'overview';
  var chartPatientId = null;
  var folderDept = null;
  var careThreadOpen = false;
  var requestFilter = 'inbox';
  var searchQuery = '';
  var requestAttachments = [];
  var attachmentsBusy = false;
  var movePatientId = null;
  var cameraStream = null;
  var deletePatientId = null;
  var patientInfoId = null;
  var toastTimer = null;

  /* ------------------------------------------------------------
     Persistence + small helpers
     ------------------------------------------------------------ */
  function mergeById(localList, remoteList, timestampKey) {
    var remote = {};
    (remoteList || []).forEach(function (item) { if (item && item.id) remote[item.id] = item; });
    var seen = {};
    var merged = (localList || []).map(function (item) {
      if (!item || !item.id) return item;
      seen[item.id] = true;
      var other = remote[item.id];
      if (!other) return item;
      var localTime = new Date(item[timestampKey] || item.at || item.createdAt || 0).getTime();
      var remoteTime = new Date(other[timestampKey] || other.at || other.createdAt || 0).getTime();
      return remoteTime > localTime ? other : item;
    });
    (remoteList || []).forEach(function (item) {
      if (item && item.id && !seen[item.id]) merged.push(item);
    });
    return merged;
  }

  function mergeWorkspace(localState, remoteState) {
    var merged = JSON.parse(JSON.stringify(localState));
    merged.version = remoteState.version || merged.version;
    merged.patients = mergeById(merged.patients, remoteState.patients, 'updatedAt');
    merged.requests = mergeById(merged.requests, remoteState.requests, 'updatedAt');
    merged.activity = mergeById(merged.activity, remoteState.activity, 'at');
    merged.trash = mergeById(merged.trash, remoteState.trash, 'deletedAt');
    var remoteNotifications = {};
    (remoteState.notifications || []).forEach(function (n) { remoteNotifications[n.id] = n; });
    var seenNotifications = {};
    merged.notifications = (merged.notifications || []).map(function (n) {
      seenNotifications[n.id] = true;
      var other = remoteNotifications[n.id];
      if (!other) return n;
      var combined = JSON.parse(JSON.stringify(n));
      combined.read = !!(n.read || other.read);
      return combined;
    });
    (remoteState.notifications || []).forEach(function (n) {
      if (!seenNotifications[n.id]) merged.notifications.push(n);
    });
    merged.seq = merged.seq || {};
    Object.keys(remoteState.seq || {}).forEach(function (key) {
      merged.seq[key] = Math.max(Number(merged.seq[key]) || 0, Number(remoteState.seq[key]) || 0);
    });
    if (remoteState.censusSummary) merged.censusSummary = remoteState.censusSummary;
    return merged;
  }

  function save() {
    if (!remoteReady || !supabaseClient || !currentHospitalId) return;
    if (saveTimer) window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(function () {
      var localSnapshot = JSON.parse(JSON.stringify(state));
      savePending = true;
      supabaseClient.rpc('save_workspace_state', {
        p_state: localSnapshot,
        p_role: role
      }).then(function (result) {
        savePending = false;
        if (result && result.error) {
          toast('Cloud save failed: ' + result.error.message);
          refreshWorkspaceFromServer(false);
          return;
        }
        var next = normalizeState(result.data);
        if (next) {
          state = next;
          renderNotificationStack(false);
        }
      }).catch(function () {
        savePending = false;
        toast('Cloud save failed. Check your connection.');
        refreshWorkspaceFromServer(false);
      });
    }, 250);
  }

  function logActivity(patientId, dept, text, at) {
    state.activity.unshift({
      id: 'act_' + (++state.seq.activity),
      patientId: patientId,
      dept: dept,
      text: text,
      at: at || nowIso()
    });
    var kept = 0;
    state.activity = state.activity.filter(function (item) {
      if (item.patientId !== patientId) return true;
      kept += 1;
      return kept <= 500;
    });
  }

  function notify(to, patientId, text, kind, requestId) {
    if (!DEPTS[to]) return null;
    var entry = {
      id: 'ntf_' + (++state.seq.notification),
      to: to,
      patientId: patientId || null,
      requestId: requestId || null,
      kind: kind || 'update',
      text: text,
      at: nowIso(),
      read: false
    };
    state.notifications.unshift(entry);
    if (state.notifications.length > 150) state.notifications.length = 150;
    if (entry.to === role && remoteReady) announceNotification(entry);
    return entry;
  }

  function notificationTitle(kind) {
    var titles = {
      transfer: 'Incoming transfer',
      request: 'New department request',
      update: 'Department update',
      billing: 'Billing update',
      cleared: 'Clearance update',
      discharge: 'Discharge update'
    };
    return titles[kind] || 'New notification';
  }

  function ensureAudioContext() {
    var AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    if (!audioContext) audioContext = new AudioCtor();
    if (audioContext.state === 'suspended') audioContext.resume().catch(function () {});
    return audioContext;
  }

  function playNotificationSound(delaySeconds) {
    var ctx = ensureAudioContext();
    if (!ctx) return;
    var delay = Math.max(0, Number(delaySeconds) || 0);
    var play = function () {
      var now = ctx.currentTime + delay;
      [880, 1174.66].forEach(function (frequency, index) {
        var oscillator = ctx.createOscillator();
        var gain = ctx.createGain();
        var start = now + index * 0.13;
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.18, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(start);
        oscillator.stop(start + 0.24);
      });
    };
    if (ctx.state === 'suspended') ctx.resume().then(play).catch(function () {});
    else play();
  }

  function renderNotificationStack(playSound) {
    var stack = $('#notificationStack');
    if (!stack) return;
    var notes = state.notifications.filter(function (n) {
      return n.to === role && !n.read && !dismissedNotificationIds[n.id];
    });
    var nextRendered = {};
    var hasNew = false;
    notes.forEach(function (n) {
      nextRendered[n.id] = true;
      if (!renderedNotificationIds[n.id]) hasNew = true;
    });
    renderedNotificationIds = nextRendered;
    if (!notes.length) {
      stack.innerHTML = '';
      stack.hidden = true;
      return;
    }
    stack.hidden = false;
    stack.innerHTML = notes.map(function (n) {
      return '<article class="notification-card">' +
        '<span class="notification-card-icon">' + deptIcon('i-bell') + '</span>' +
        '<div class="notification-card-copy"><strong>' + esc(notificationTitle(n.kind)) + '</strong>' +
          '<p>' + esc(n.text) + '</p></div>' +
        '<div class="notification-card-actions">' +
          '<button class="btn btn-secondary btn-sm" type="button" data-notif-open="' + esc(n.id) + '">Open</button>' +
          '<button class="btn btn-success btn-sm" type="button" data-notif-read="' + esc(n.id) + '">Mark read</button>' +
          '<button class="icon-btn notification-card-close" type="button" data-notif-dismiss="' + esc(n.id) + '" aria-label="Dismiss notification">' +
            '<svg aria-hidden="true"><use href="#i-close"/></svg>' +
          '</button>' +
        '</div>' +
      '</article>';
    }).join('');
    if (playSound && hasNew) playNotificationSound();
  }

  function announceNotification(entry) {
    if (!entry || entry.to !== role || entry.read) return;
    renderNotificationStack(true);
  }

  function announceNewNotifications(previousNotifications) {
    var previous = {};
    (previousNotifications || []).forEach(function (n) { if (n && n.id) previous[n.id] = true; });
    var fresh = (state.notifications || []).filter(function (n) {
      return n && n.to === role && !n.read && !previous[n.id];
    });
    fresh.forEach(function (n, index) {
      playNotificationSound(index * 0.42);
    });
  }

  function clearNotificationStack() {
    var stack = $('#notificationStack');
    if (stack) {
      stack.innerHTML = '';
      stack.hidden = true;
    }
    dismissedNotificationIds = {};
    renderedNotificationIds = {};
  }

  function visibleNotifications() {
    return state.notifications.filter(function (n) {
      return role === 'flow' || n.to === role;
    });
  }

  function unreadNotificationCount(roleKey) {
    return state.notifications.filter(function (n) {
      return !n.read && (roleKey === 'flow' || n.to === roleKey);
    }).length;
  }

  function patientById(id) {
    return state.patients.find(function (p) { return p.id === id; });
  }
  function openRequestsFor(patientId) {
    return state.requests.filter(function (r) {
      return r.patientId === patientId && (r.status === 'new' || r.status === 'accepted');
    });
  }
  function canEdit(dept) {
    return role === dept;
  }
  function isClosedStage(stage) {
    return stage === 'discharged' || stage === 'transferred';
  }
  function isInpatient(p) {
    return !!(p && p.census && p.census.admittedAt && !isClosedStage(p.stage));
  }
  function canMove(p) {
    return p && !isClosedStage(p.stage) && role === p.stage;
  }
  function canDeletePatient(p) {
    if (!p) return false;
    if (role === 'er' || role === 'ward') return true;
    return role === p.stage;
  }
  function canEditPatientInfo() {
    return !!DEPTS[role];
  }
  function canViewPatient(p) {
    if (!p) return false;
    if (role === 'flow') return true;
    if (role === p.stage) return true;
    return state.requests.some(function (r) {
      return r.patientId === p.id && (r.status === 'new' || r.status === 'accepted') &&
        (r.to === role || r.from === role);
    });
  }
  function findOpenHandoff(patientId, from, to) {
    return state.requests.find(function (r) {
      return r.patientId === patientId && r.from === from && r.to === to &&
        r.type === 'handoff' && (r.status === 'new' || r.status === 'accepted');
    });
  }
  function hasErInfo(p) {
    var er = p.er || {};
    return !!(er.updatedAt || er.note || er.clinician || er.bp || er.hr || er.rr || er.temp || er.spo2);
  }
  function cameFromEr(p) {
    if (p.lastTransfer && p.lastTransfer.from === 'er' && p.lastTransfer.to === 'ward') return true;
    return state.requests.some(function (r) {
      return r.patientId === p.id && r.from === 'er' && r.to === 'ward';
    });
  }
  function canImportErToWard(p) {
    return !!(p && p.stage === 'ward' && !p.ward.erImportedAt && hasErInfo(p) && cameFromEr(p) && role === 'ward');
  }
  function buildErHandoffSummary(p) {
    var er = p.er || {};
    var lines = ['Imported from Emergency' + (er.updatedAt ? ' · ER saved ' + dateTime(er.updatedAt) : '')];
    lines.push('Triage: ' + ((PRIORITIES[er.triage] || {}).full || 'Not set'));
    if (er.clinician) lines.push('ER clinician: ' + er.clinician);
    if (p.complaint) lines.push('Chief complaint: ' + p.complaint);
    var vitals = [];
    if (er.bp) vitals.push('BP ' + er.bp);
    if (er.hr) vitals.push('HR ' + er.hr);
    if (er.rr) vitals.push('RR ' + er.rr);
    if (er.temp) vitals.push('Temp ' + er.temp);
    if (er.spo2) vitals.push('SpO₂ ' + er.spo2);
    if (vitals.length) lines.push('Vitals: ' + vitals.join(' · '));
    if (er.note) lines.push('ER note: ' + er.note);
    var dispositions = { undecided: 'Undecided', admit: 'Admit to ward', discharge: 'Treat and discharge', transfer: 'Transfer' };
    lines.push('ER disposition: ' + (dispositions[er.disposition] || 'Undecided'));
    if (p.allergies) lines.push('Allergies: ' + p.allergies);
    return lines.join('\n');
  }
  function erHandoffBanner(p) {
    if (p.stage !== 'ward') return '';
    if (p.ward.erImportedAt) {
      return '<div class="workflow-banner success">' + deptIcon('i-check') +
        '<div><strong>ER handoff closed</strong><p>Imported ' + esc(timeAgo(p.ward.erImportedAt)) + '.</p></div></div>';
    }
    if (!hasErInfo(p) || !cameFromEr(p)) return '';
    if (!canImportErToWard(p)) return '';
    return '<div class="workflow-banner info">' + deptIcon('i-bed') +
      '<div><strong>Incoming from ER</strong><p>Accept to import the ER assessment.</p></div>' +
      '<button class="btn btn-primary btn-sm" type="button" data-import-er="' + esc(p.id) + '">Import ER info</button>' +
      '</div>';
  }
  function finalizeErHandoff(p, context) {
    var stamp = nowIso();
    var imported = false;
    var closedId = null;
    if (!p.ward.erImportedAt && hasErInfo(p)) {
      p.ward.erImport = buildErHandoffSummary(p);
      p.ward.erImportedAt = stamp;
      if (p.allergies && !/^none/i.test(p.allergies) && (!p.ward.allergies || /^none/i.test(p.ward.allergies))) {
        p.ward.allergies = p.allergies;
      }
      imported = true;
    }
    var eventText = context === 'save'
      ? 'Closed when Ward saved the admission record'
      : 'Accepted and ER information transferred by Ward';
    state.requests.forEach(function (r) {
      if (r.patientId === p.id && r.from === 'er' && r.to === 'ward' && r.type === 'handoff' &&
        (r.status === 'new' || r.status === 'accepted')) {
        r.status = 'done';
        r.updatedAt = stamp;
        if (!r.events) r.events = [];
        r.events.push({ at: stamp, by: 'ward', text: eventText });
        closedId = r.id;
      }
    });
    p.updatedAt = stamp;
    if (imported) logActivity(p.id, 'ward', 'Ward imported the ER assessment into the Ward record.');
    if (closedId) logActivity(p.id, 'ward', 'ER handoff request closed by Ward.');
    return { imported: imported, closed: !!closedId };
  }
  function importErToWard(p) {
    if (!p || !canImportErToWard(p)) {
      toast('Switch to Ward or the Flow desk to accept this transfer.');
      return false;
    }
    var result = finalizeErHandoff(p, 'import');
    save();
    chartPatientId = p.id;
    chartTab = 'ward';
    if (currentRoute.view === 'patient' && currentRoute.id === p.id) {
      render();
    } else {
      var hash = '#patient/' + p.id;
      if (window.location.hash === hash) renderRoute();
      else window.location.hash = hash;
    }
    toast(result.imported ? 'ER information transferred to the Ward record.' : 'ER handoff closed.');
    return true;
  }
  function roleName(key) {
    return (ROLES[key] || FLOW).name;
  }
  function deptLabel(key) {
    return (STAGES[key] || DEPTS[key] || ROLES[key] || { short: key }).short;
  }
  function patientFlags(p) {
    var flags = [];
    if (canImportErToWard(p)) flags.push({ text: 'ER handoff to import', cls: 'handoff' });
    if (p.allergies && !/^none/i.test(p.allergies)) flags.push({ text: 'Allergy: ' + p.allergies, cls: 'allergy' });
    (p.flags || []).forEach(function (flag) { flags.push({ text: flag, cls: '' }); });
    return flags;
  }
  function balanceOf(p) {
    return Math.max(number(p.billing && p.billing.running) - number(p.billing && p.billing.deposit), 0);
  }
  function ordersOf(p) {
    return String((p.pharmacy && p.pharmacy.orders) || '').split('\n').map(function (line) {
      return line.trim();
    }).filter(Boolean);
  }

  function toast(message) {
    var el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () { el.classList.remove('show'); }, 2800);
  }

  /* ------------------------------------------------------------
     Role + navigation
     ------------------------------------------------------------ */
  function isDeveloper() {
    return !!(currentProfile && currentProfile.is_developer === true);
  }

  function isOversight() {
    return role === 'flow' || isDeveloper();
  }

  function setRole(next) {
    if (!isDeveloper() || !ROLES[next]) return;
    role = next;
    careThreadOpen = false;
    renderNotificationStack(false);
    try { sessionStorage.setItem('careflow-developer-role', next); } catch (err) { /* ignore */ }
    var count = role === 'flow'
      ? state.requests.filter(function (r) { return r.status === 'new' || r.status === 'accepted'; }).length
      : state.requests.filter(function (r) { return r.to === role && (r.status === 'new' || r.status === 'accepted'); }).length;
    var unread = unreadNotificationCount(role);
    var parts = [];
    if (count) parts.push(count + ' open request' + (count === 1 ? '' : 's'));
    if (unread) parts.push(unread + ' new notification' + (unread === 1 ? '' : 's'));
    toast('Now working as ' + roleName(role) + (parts.length ? ' — ' + parts.join(' · ') : ''));
    render();
    var notifOpen = $('#notifDialog');
    var active = $('.role-pill[data-set-role="' + role + '"]');
    if (active && !(notifOpen && notifOpen.open)) active.focus({ preventScroll: true });
  }

  function renderRole() {
    var pills = $('#rolePills');
    var signOut = $('#signOutBtn');
    var changePassword = $('#changePasswordBtn');
    var label = $('#roleLabel');
    if (!pills) return;
    if (!currentProfile) {
      pills.innerHTML = '';
      if (signOut) signOut.hidden = true;
      if (changePassword) changePassword.hidden = true;
      return;
    }
    if (label) label.textContent = 'Signed in as';
    if (isDeveloper()) {
      pills.innerHTML = ROLE_ORDER.map(function (key) {
        var def = ROLES[key];
        var count = key === 'flow'
          ? state.requests.filter(function (r) { return r.status === 'new' || r.status === 'accepted'; }).length
          : state.requests.filter(function (r) { return r.to === key && (r.status === 'new' || r.status === 'accepted'); }).length;
        return '<button type="button" class="role-pill" data-set-role="' + key + '" aria-pressed="' + (role === key) + '">' +
          deptIcon(key) + '<span>' + esc(def.short) + '</span>' +
          (count ? '<span class="role-count" aria-label="' + count + ' open request' + (count === 1 ? '' : 's') + '">' + count + '</span>' : '') +
          '</button>';
      }).join('');
      if (signOut) signOut.hidden = false;
      if (changePassword) changePassword.hidden = false;
      return;
    }
    var def = ROLES[role] || FLOW;
    var count = role === 'flow'
      ? state.requests.filter(function (r) { return r.status === 'new' || r.status === 'accepted'; }).length
      : state.requests.filter(function (r) { return r.to === role && (r.status === 'new' || r.status === 'accepted'); }).length;
    pills.innerHTML = '<span class="role-pill account-pill" title="' + esc(currentUserEmail) + '">' +
      deptIcon(role) + '<span>' + esc(def.short) + '</span>' +
      (count ? '<span class="role-count" aria-label="' + count + ' open request' + (count === 1 ? '' : 's') + '">' + count + '</span>' : '') +
      '</span>';
    if (signOut) signOut.hidden = false;
    if (changePassword) changePassword.hidden = false;
  }

  function renderNav() {
    var openCount = role === 'flow'
      ? state.requests.filter(function (r) { return r.status === 'new' || r.status === 'accepted'; }).length
      : state.requests.filter(function (r) { return r.to === role && (r.status === 'new' || r.status === 'accepted'); }).length;
    ['#navRequests', '#navRequestsMobile'].forEach(function (sel) {
      var el = $(sel);
      if (!el) return;
      el.textContent = openCount;
      el.hidden = openCount === 0;
    });
    $$('[data-nav]').forEach(function (link) {
      var nav = link.getAttribute('data-nav');
      var isCurrent = nav === currentRoute.view || (currentRoute.view === 'patient' && nav === 'board');
      if (isCurrent) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }

  /* ------------------------------------------------------------
     Notifications
     ------------------------------------------------------------ */
  function notificationIcon(kind) {
    if (kind === 'transfer') return 'i-arrow-right';
    if (kind === 'discharge') return 'i-pill';
    if (kind === 'billing') return 'i-wallet';
    if (kind === 'cleared') return 'i-check';
    if (kind === 'request') return 'i-send';
    return 'i-bell';
  }

  function renderNotifList() {
    var list = visibleNotifications().slice().sort(function (a, b) {
      return new Date(b.at) - new Date(a.at);
    });
    var target = $('#notifList');
    var sub = $('#notifSub');
    if (sub) sub.textContent = role === 'flow' ? 'All department alerts · view only' : 'Action alerts for ' + roleName(role);
    if (!target) return;
    if (!list.length) {
      target.innerHTML = '<div class="notif-empty">' + deptIcon('i-bell') +
        '<p>No alerts.</p></div>';
      var none = $('#notifMarkAll');
      if (none) none.disabled = true;
      return;
    }
    target.innerHTML = list.map(function (n) {
      var patient = n.patientId ? patientById(n.patientId) : null;
      return '<button class="notif-item ' + (n.read ? '' : 'unread') + '" type="button" data-notif-id="' + esc(n.id) + '">' +
        '<span class="notif-kind ' + esc(n.kind) + '">' + deptIcon(notificationIcon(n.kind)) + '</span>' +
        '<span class="notif-body"><strong>' + esc(n.text) + '</strong>' +
          '<span class="notif-meta">' + (patient ? esc(patient.name) + ' · ' : '') + timeSpanAgo(n.at) + ' · to ' + esc(deptLabel(n.to)) + '</span></span>' +
        (n.read ? '' : '<span class="notif-dot" aria-label="Unread"></span>') +
      '</button>';
    }).join('');
    var markAll = $('#notifMarkAll');
    if (markAll) markAll.disabled = !list.some(function (n) { return !n.read; });
  }

  function renderNotifications() {
    var count = unreadNotificationCount(role);
    var badge = $('#notifBadge');
    if (badge) {
      badge.textContent = count;
      badge.hidden = count === 0;
    }
    var btn = $('#notifBtn');
    if (btn) btn.setAttribute('aria-label', count ? 'Notifications (' + count + ' unread)' : 'Notifications');
    var dialog = $('#notifDialog');
    if (dialog && dialog.open) renderNotifList();
  }

  function openNotifDialog() {
    renderNotifList();
    var dialog = $('#notifDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  function openNotification(id, markRead) {
    var entry = state.notifications.find(function (n) { return n.id === id; });
    if (!entry) return;
    if (markRead !== false) {
      entry.read = true;
      save();
      renderNotificationStack(false);
    }
    var dialog = $('#notifDialog');
    if (dialog && dialog.open) dialog.close();
    var patient = entry.patientId ? patientById(entry.patientId) : null;
    if (!patient) {
      render();
      return;
    }
    chartPatientId = patient.id;
    chartTab = entry.kind === 'transfer' ? 'overview' : (entry.requestId ? 'requests' : 'overview');
    var hash = '#patient/' + patient.id;
    if (window.location.hash === hash) renderRoute();
    else window.location.hash = hash;
  }

  function markAllNotificationsRead() {
    var changed = false;
    state.notifications.forEach(function (n) {
      if (!n.read && (role === 'flow' || n.to === role)) {
        n.read = true;
        changed = true;
      }
    });
    if (!changed) return;
    save();
    renderNotifications();
    renderNotifList();
    renderNotificationStack(false);
    toast('Notifications marked read.');
  }

  function parseHash() {
    var hash = String(window.location.hash || '').replace(/^#/, '');
    if (hash.indexOf('patient/') === 0) {
      return { view: 'patient', id: hash.slice('patient/'.length) };
    }
    if (hash === 'requests' || hash === 'guide' || hash === 'board' || hash === 'census') return { view: hash };
    return { view: 'board' };
  }

  function renderRoute() {
    currentRoute = parseHash();
    careThreadOpen = false;
    var target = $('#view-' + currentRoute.view);
    $$('.view').forEach(function (view) { view.hidden = true; });
    if (target) target.hidden = false;
    if (currentRoute.view === 'patient' && currentRoute.id !== chartPatientId) {
      chartPatientId = currentRoute.id;
      chartTab = 'overview';
    }
    render();
    var main = $('#main');
    if (main) main.focus({ preventScroll: true });
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }

  function render() {
    renderRole();
    renderNav();
    renderNotifications();
    renderTrashCount();
    renderFlowControls();
    var trashDialog = $('#trashDialog');
    if (trashDialog && trashDialog.open) renderTrashList();
    var folderDialog = $('#folderDialog');
    if (folderDialog && folderDialog.open) renderFolderList();
    if (currentRoute.view === 'board') renderBoard();
    else if (currentRoute.view === 'requests') renderRequests();
    else if (currentRoute.view === 'patient') renderPatient(currentRoute.id);
    else if (currentRoute.view === 'census') renderCensus();
    renderNotificationStack(false);
  }

  function renderFlowControls() {
    var isFlow = role === 'flow';
    ['#newPatientBtn', '#newPatientBtnBoard', '#newPatientBtnMobile', '#newRequestBtn', '#boardWelcomeAdd'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.hidden = isFlow;
    });
    ['#navCensus', '#navCensusMobile'].forEach(function (sel) {
      var el = $(sel);
      if (el) el.hidden = !currentProfile;
    });
    var note = $('#boardWelcomeFlowNote');
    if (note) note.hidden = !isFlow;
  }

  function isToday(iso) {
    if (!iso) return false;
    var d = new Date(iso);
    var n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }

  function censusToday(key) {
    if (state.censusSummary && state.censusSummary[key] != null) {
      return Number(state.censusSummary[key]) || 0;
    }
    return state.patients.filter(function (p) {
      return p.census && isToday(p.census[key]);
    }).length;
  }

  var CENSUS_KEYS = {
    admitting: 'admittingAt', er: 'erAt', ward: 'wardAt', isolation: 'isolationAt',
    opd: 'opdAt', animalbite: 'animalBiteClinicAt', csr: 'csrAt', lab: 'labAt',
    pharmacy: 'pharmacyAt', billing: 'billingAt', medrec: 'medrecAt'
  };

  function markDeptCensus(p, dept, at) {
    if (!p || !DEPTS[dept]) return;
    if (!p.census) p.census = {};
    var key = CENSUS_KEYS[dept];
    if (key) p.census[key] = at || nowIso();
  }

  function renderCensus() {
    var target = $('#censusGrid');
    var date = $('#censusDate');
    if (date) {
      date.textContent = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });
    }
    if (!target) return;
    var inpatients = state.censusSummary && state.censusSummary.inpatients != null
      ? Number(state.censusSummary.inpatients) || 0
      : state.patients.filter(isInpatient).length;
    var tiles = [
      { cls: 'inpatient', icon: 'i-users', value: inpatients, label: 'Total in-patients' },
      { cls: 'opd', icon: 'i-stethoscope', value: censusToday('opdAt'), label: 'OPD patients served' },
      { cls: 'obgyn', icon: 'i-heart', value: censusToday('deliveryAt'), label: 'OB-GYN deliveries' },
      { cls: 'admission', icon: 'i-plus', value: censusToday('admissionAt'), label: 'Total admissions' },
      { cls: 'er', icon: 'i-er', value: censusToday('erAt'), label: 'ER patients served' },
      { cls: 'lab', icon: 'i-flask', value: censusToday('labAt'), label: 'Laboratory patients served' },
      { cls: 'discharge', icon: 'i-check', value: censusToday('dischargedAt'), label: 'Discharged patients' },
      { cls: 'animal', icon: 'i-alert', value: censusToday('animalBiteClinicAt'), label: 'Animal bite patients served' },
      { cls: 'or', icon: 'i-activity', value: censusToday('surgeryAt'), label: 'Surgery operations' }
    ];
    target.innerHTML = tiles.map(function (tile) {
      return '<article class="census-tile ' + tile.cls + '">' +
        '<span class="census-icon">' + deptIcon(tile.icon) + '</span>' +
        '<div class="census-copy"><strong>' + tile.value + '</strong><span>' + esc(tile.label) + '</span></div>' +
      '</article>';
    }).join('');
  }

  /* ------------------------------------------------------------
     Board
     ------------------------------------------------------------ */
  function matchesSearch(p) {
    if (!searchQuery) return true;
    var hay = [p.name, p.mrn, p.complaint, p.location, p.er && p.er.clinician, p.ward && p.ward.diagnosis]
      .join(' ').toLowerCase();
    return hay.indexOf(searchQuery) !== -1;
  }

  function renderKpis() {
    var oversight = isOversight();
    var active = state.patients.filter(function (p) { return !isClosedStage(p.stage); });
    if (!oversight) active = active.filter(function (p) { return p.stage === role; });
    var open = state.requests.filter(function (r) { return r.status === 'new' || r.status === 'accepted'; });
    if (!oversight) open = open.filter(function (r) { return r.to === role || r.from === role; });
    var urgent = open.filter(function (r) { return r.priority === 'stat' || r.priority === 'urgent'; });
    var mine = role === 'flow' || isDeveloper() ? open : open.filter(function (r) { return r.to === role; });
    var mineNew = mine.filter(function (r) { return r.status === 'new'; });
    var closed;
    if (oversight) {
      closed = state.patients.filter(function (p) { return isClosedStage(p.stage); });
    } else {
      closed = state.requests.filter(function (r) { return r.to === role && r.status === 'done'; });
    }

    var items = [
      {
        cls: '', icon: 'i-users', value: active.length, label: 'Active patients',
        sub: active.length + ' active'
      },
      {
        cls: 'alert', icon: 'i-send', value: open.length, label: 'Open handoffs',
        sub: urgent.length + ' urgent or STAT'
      },
      {
        cls: '', icon: 'i-bell', value: mine.length, label: oversight ? 'Open across hospital' : 'In ' + roleName(role) + ' inbox',
        sub: mineNew.length + ' new and unacknowledged'
      },
      {
        cls: 'done', icon: 'i-check', value: closed.length, label: oversight ? 'Closed visits' : 'Completed requests',
        sub: closed.length + ' completed'
      }
    ];

    var target = $('#kpiGrid');
    if (!target) return;
    target.innerHTML = items.map(function (item) {
      return '<article class="kpi ' + item.cls + '">' +
        '<span class="kpi-icon">' + deptIcon(item.icon) + '</span>' +
        '<div><span class="kpi-value">' + item.value + '</span>' +
        '<span class="kpi-label">' + esc(item.label) + '</span></div></article>';
    }).join('');
  }

  function patientCard(p) {
    var open = openRequestsFor(p.id);
    var mine = role === 'flow' ? open : open.filter(function (r) { return r.to === role; });
    var canOpen = canViewPatient(p);
    var flags = patientFlags(p);
    var lockHtml = canOpen ? '' : '<span class="flag lock">' + deptIcon('i-lock') + 'Record restricted</span>';
    var flagHtml = lockHtml + flags.slice(0, 3).map(function (flag) {
      return '<span class="flag ' + flag.cls + '">' + esc(flag.text) + '</span>';
    }).join('');
    var reqText = open.length
      ? open.length + ' open' + (mine.length ? ' · ' + mine.length + ' for you' : '')
      : 'No open requests';

    return '<a class="patient-card priority-' + esc(p.priority) + (canOpen ? '' : ' restricted') + '" href="#patient/' + esc(p.id) + '">' +
      '<div class="pcard-top">' +
        '<span class="prio ' + esc(p.priority) + '">' + esc((PRIORITIES[p.priority] || PRIORITIES.p3).label) + '</span>' +
        '<span class="pcard-time">' + deptIcon('i-clock') + timeSpanDuration(p.stageSince) + ' in stage</span>' +
      '</div>' +
      '<h3>' + esc(p.name) + '</h3>' +
      '<p class="pcard-meta">' + esc(p.mrn) + ' · ' + esc(p.age || '—') + ' · ' + esc(p.sex || '—') + ' · ' + esc(p.location || 'Location pending') + '</p>' +
      '<p class="pcard-complaint">' + esc(p.complaint || 'No reason recorded') + '</p>' +
      (flagHtml ? '<div class="pcard-flags">' + flagHtml + '</div>' : '') +
      '<div class="pcard-foot">' +
        '<span class="req-pill' + (open.length ? '' : ' none') + '">' + deptIcon('i-send') + esc(reqText) + '</span>' +
        '<span>' + timeSpanAgo(p.updatedAt) + '</span>' +
      '</div>' +
    '</a>';
  }

  function renderBoard() {
    renderKpis();
    var board = $('#flowBoard');
    if (!board) return;

    var oversight = isOversight();
    var allActive = state.patients.filter(function (p) { return !isClosedStage(p.stage); });
    var visibleActive = oversight ? allActive : allActive.filter(function (p) { return p.stage === role; });
    var matching = visibleActive.filter(matchesSearch);
    var hasActive = allActive.length > 0;
    var columns = oversight ? ORDER : [role];

    board.hidden = false;
    var welcome = $('#boardWelcome');
    if (welcome) welcome.hidden = hasActive;
    var toolbar = $('#boardToolbar');
    if (toolbar) toolbar.hidden = !hasActive;

    board.innerHTML = columns.filter(function (dept) { return !!DEPTS[dept]; }).map(function (dept) {
      var def = DEPTS[dept];
      var pts = matching.filter(function (p) { return p.stage === dept; });
      var openCount = pts.reduce(function (sum, p) { return sum + openRequestsFor(p.id).length; }, 0);
      var mineCount = pts.reduce(function (sum, p) {
        return sum + openRequestsFor(p.id).filter(function (r) { return r.to === role; }).length;
      }, 0);
      var metaBits = [];
      if (openCount) metaBits.push(openCount + ' open request' + (openCount === 1 ? '' : 's'));
      if (mineCount) metaBits.push(mineCount + ' for you');
      if (!pts.length) metaBits.push('Empty');
      var countLabel = pts.length + ' file' + (pts.length === 1 ? '' : 's');
      return '<section class="board-col col-' + dept + '" aria-labelledby="col-' + dept + '">' +
        '<div class="board-col-head">' +
          '<span class="col-icon">' + deptIcon(dept) + '</span>' +
          '<div class="board-col-title"><h2 id="col-' + dept + '">' + esc(def.name) + '</h2></div>' +
          (role !== 'flow' ? '<button class="col-add" type="button" data-new-patient-stage="' + dept + '" aria-label="Add patient to ' + esc(def.name) + '">' +
            '<svg aria-hidden="true"><use href="#i-plus"/></svg>' +
          '</button>' : '') +
        '</div>' +
        '<button class="folder-tile" type="button" data-open-folder="' + dept + '" aria-label="Open ' + esc(def.name) + ' patient folder">' +
          '<span class="folder-icon">' + deptIcon('i-folder') + '</span>' +
          '<span class="folder-copy"><strong>' + countLabel + '</strong>' +
            (metaBits.length ? '<span>' + esc(metaBits.join(' · ')) + '</span>' : '') +
          '</span>' +
          '<span class="folder-open">Open ' + deptIcon('i-arrow-right') + '</span>' +
        '</button>' +
      '</section>';
    }).join('');

    var empty = $('#boardEmpty');
    if (empty) {
      empty.hidden = !(hasActive && searchQuery && matching.length === 0);
      var term = $('#boardEmptyTerm');
      if (term) term.textContent = searchQuery;
    }
  }

  function openFolderDialog(dept) {
    if (!DEPTS[dept]) return;
    if (!isOversight() && dept !== role) {
      toast('You can only open your own department folder.');
      return;
    }
    folderDept = dept;
    var def = DEPTS[dept];
    var list = state.patients.filter(function (p) {
      return p.stage === dept && matchesSearch(p);
    }).sort(function (a, b) {
      var pa = (PRIORITIES[a.priority] || PRIORITIES.p3).label;
      var pb = (PRIORITIES[b.priority] || PRIORITIES.p3).label;
      if (pa !== pb) return pa.localeCompare(pb);
      return new Date(a.createdAt) - new Date(b.createdAt);
    });
    var openCount = list.reduce(function (sum, p) { return sum + openRequestsFor(p.id).length; }, 0);
    var title = $('#folderTitle');
    if (title) title.textContent = def.name + ' files';
    var sub = $('#folderSub');
    if (sub) {
      sub.textContent = list.length + ' file' + (list.length === 1 ? '' : 's') +
        (openCount ? ' · ' + openCount + ' open' : '') +
        (searchQuery ? ' · “' + searchQuery + '”' : '');
    }
    renderFolderList();
    var dialog = $('#folderDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  function renderFolderList() {
    var target = $('#folderList');
    if (!target) return;
    var list = state.patients.filter(function (p) {
      return p.stage === folderDept && matchesSearch(p);
    }).sort(function (a, b) {
      var pa = (PRIORITIES[a.priority] || PRIORITIES.p3).label;
      var pb = (PRIORITIES[b.priority] || PRIORITIES.p3).label;
      if (pa !== pb) return pa.localeCompare(pb);
      return new Date(a.createdAt) - new Date(b.createdAt);
    });
    if (!list.length) {
      target.innerHTML = '<div class="folder-empty">' + deptIcon('i-folder') +
        '<p>Empty folder' + (searchQuery ? ' · no matches' : '') + '.</p></div>';
      return;
    }
    target.innerHTML = list.map(function (p) {
      var canOpen = canViewPatient(p);
      var open = openRequestsFor(p.id);
      var mine = open.filter(function (r) { return r.to === role; }).length;
      var recordText = canOpen ? folderRecordSummary(p) : 'Record restricted';
      var reqText = open.length
        ? open.length + ' request' + (open.length === 1 ? '' : 's') + (mine ? ' · ' + mine + ' for you' : '')
        : '';
      return '<button class="folder-row" type="button" data-folder-patient="' + esc(p.id) + '" title="' + (canOpen ? 'Open record' : 'Record restricted') + '">' +
        '<span class="discharge-avatar" aria-hidden="true">' + esc(initials(p.name)) + '</span>' +
        '<span class="folder-row-main">' +
          '<strong>' + esc(p.name) + '</strong>' +
          '<span class="folder-row-meta-line">' + esc(p.mrn) + ' · ' + esc(p.location || 'Location pending') + '</span>' +
          (recordText ? '<span class="folder-record' + (canOpen ? '' : ' locked') + '">' + esc(recordText) + '</span>' : '') +
        '</span>' +
        '<span class="folder-row-side">' +
          '<span class="prio ' + esc(p.priority) + '">' + esc((PRIORITIES[p.priority] || PRIORITIES.p3).label) + '</span>' +
          '<span class="pcard-time">' + deptIcon('i-clock') + timeSpanDuration(p.stageSince) + '</span>' +
          (reqText ? '<span class="folder-row-requests' + (mine ? ' for-you' : '') + '">' + esc(reqText) + '</span>' : '') +
          '<span class="folder-row-open">' + deptIcon(canOpen ? 'i-arrow-right' : 'i-lock') + '</span>' +
        '</span>' +
      '</button>';
    }).join('');
  }

  /* ------------------------------------------------------------
     Requests
     ------------------------------------------------------------ */
  function requestStatusLabel(status) {
    return { new: 'New', accepted: 'Accepted', done: 'Completed', declined: 'Declined', cancelled: 'Cancelled' }[status] || status;
  }

  function requestAttachmentsHtml(req) {
    var attachments = req.attachments || [];
    if (!attachments.length) return '';
    return '<div class="req-attachments">' + attachments.map(function (att, index) {
      var isImage = att.type && att.type.indexOf('image/') === 0;
      return '<button class="req-attachment" type="button" data-request-attachment="' + esc(req.id) + '" data-attachment-index="' + index + '" title="Open ' + esc(att.name) + '">' +
        (isImage
          ? '<img src="' + esc(att.dataUrl) + '" alt="">'
          : '<span class="attach-file-icon">' + deptIcon('i-doc') + '</span>') +
        '<span class="attach-name">' + esc(att.name) + '</span>' +
      '</button>';
    }).join('') + '</div>';
  }

  function requestCard(req) {
    var patient = patientById(req.patientId);
    var patientName = patient ? patient.name : (role === 'flow' ? 'Unknown patient' : 'Restricted patient record');
    var patientMeta = patient ? (patient.mrn + ' · ' + (patient.location || deptLabel(patient.stage))) : '';
    var recipient = req.to === role;
    var sender = req.from === role;
    var canOpen = !!(patient && canViewPatient(patient));
    var actions = [];
    var canImportHere = !!(patient && req.from === 'er' && req.to === 'ward' && req.type === 'handoff' &&
      (req.status === 'new' || req.status === 'accepted') && canImportErToWard(patient));

    if (canImportHere) {
      actions.push('<button class="btn btn-primary btn-sm" type="button" data-import-er="' + esc(patient.id) + '">Accept &amp; import ER info</button>');
    }
    if (recipient && req.status === 'new' && !canImportHere) {
      actions.push('<button class="btn btn-success btn-sm" type="button" data-request-action="accept" data-request-id="' + esc(req.id) + '">Accept</button>');
      actions.push('<button class="btn btn-danger-soft btn-sm" type="button" data-request-action="decline" data-request-id="' + esc(req.id) + '">Decline</button>');
    } else if (recipient && req.status === 'accepted' && !canImportHere) {
      actions.push('<button class="btn btn-success btn-sm" type="button" data-request-action="done" data-request-id="' + esc(req.id) + '">Mark done</button>');
    } else if (recipient && req.status === 'new' && canImportHere) {
      actions.push('<button class="btn btn-danger-soft btn-sm" type="button" data-request-action="decline" data-request-id="' + esc(req.id) + '">Decline</button>');
    }
    if (sender && req.status === 'new') {
      actions.push('<button class="btn btn-ghost btn-sm" type="button" data-request-action="cancel" data-request-id="' + esc(req.id) + '">Cancel</button>');
    }
    if (patient && canOpen) {
      actions.push('<a class="btn btn-ghost btn-sm" href="#patient/' + esc(req.patientId) + '">Open chart</a>');
    }

    var statusText = requestStatusLabel(req.status);
    if (req.status === 'done' && req.completedByName) {
      statusText = 'Completed by ' + req.completedByName;
    }
    if (sender) {
      if (req.status === 'new') statusText = 'Waiting on ' + deptLabel(req.to);
      else if (req.status === 'accepted') statusText = 'Accepted by ' + deptLabel(req.to);
      else if (req.status === 'done') {
        statusText = 'Completed by ' + (req.completedByName || deptLabel(req.to)) +
          (req.completedByName ? ' · ' + deptLabel(req.to) : '');
      }
      else if (req.status === 'declined') statusText = 'Declined by ' + deptLabel(req.to);
    }

    var history = req.events && req.events.length > 1
      ? '<details class="req-history"><summary>History (' + req.events.length + ')</summary><ol>' +
        req.events.slice().sort(function (a, b) { return new Date(a.at) - new Date(b.at); }).map(function (event) {
          return '<li>' + esc(event.text) + ' · ' + esc(dateTime(event.at)) + '</li>';
        }).join('') + '</ol></details>'
      : '';

    return '<article class="request-card priority-' + esc(req.priority) + ' status-' + esc(req.status) + '">' +
      '<div>' +
        '<div class="req-top">' +
          '<span class="dept-chip ' + esc(req.from) + '">' + deptIcon(req.from) + esc(deptLabel(req.from)) + '</span>' +
          '<span class="req-arrow" aria-hidden="true"><svg><use href="#i-arrow-right"/></svg></span>' +
          '<span class="dept-chip ' + esc(req.to) + '">' + deptIcon(req.to) + esc(deptLabel(req.to)) + '</span>' +
          '<span class="req-type">' + esc(TYPES[req.type] || 'Request') + '</span>' +
          '<span class="req-priority ' + esc(req.priority) + '">' + esc((REQ_PRIORITIES[req.priority] || REQ_PRIORITIES.routine).label) + '</span>' +
        '</div>' +
        '<h3>' + (patient && canOpen ? '<a href="#patient/' + esc(req.patientId) + '">' + esc(patientName) + '</a>' : esc(patientName)) + '</h3>' +
        '<p class="req-patient-meta">' + esc(patientMeta) + '</p>' +
        '<p class="req-note">' + esc(req.note) + '</p>' +
        requestAttachmentsHtml(req) +
        '<p class="req-meta">' +
          '<span class="req-status ' + esc(req.status) + '">' + esc(statusText) + '</span>' +
          '<span>Sent ' + timeSpanAgo(req.createdAt) + ' by ' + esc(deptLabel(req.from)) + '</span>' +
        '</p>' +
        history +
      '</div>' +
      '<div class="req-actions">' + actions.join('') + '</div>' +
    '</article>';
  }

  function renderRequests() {
    var filters = [
      { key: 'inbox', label: role === 'flow' ? 'Oversight' : 'My inbox' },
      { key: 'sent', label: 'Sent by me' },
      { key: 'all', label: 'All open' },
      { key: 'closed', label: 'Closed' }
    ];

    function filterFor(key) {
      if (key === 'inbox') {
        return state.requests.filter(function (r) {
          return (role === 'flow' || r.to === role) && (r.status === 'new' || r.status === 'accepted');
        });
      }
      if (key === 'sent') {
        return state.requests.filter(function (r) { return r.from === role; });
      }
      if (key === 'closed') {
        return state.requests.filter(function (r) {
          var involved = role === 'flow' || r.from === role || r.to === role;
          return involved && (r.status === 'done' || r.status === 'declined' || r.status === 'cancelled');
        });
      }
      return state.requests.filter(function (r) {
        var involved = role === 'flow' || r.from === role || r.to === role;
        return involved && (r.status === 'new' || r.status === 'accepted');
      });
    }

    var filterBar = $('#requestFilters');
    if (filterBar) {
      filterBar.innerHTML = filters.map(function (f) {
        var count = filterFor(f.key).length;
        return '<button type="button" data-request-filter="' + f.key + '" aria-pressed="' + (requestFilter === f.key) + '">' +
          esc(f.label) + '<span class="seg-count">' + count + '</span></button>';
      }).join('');
    }

    var list = filterFor(requestFilter).slice().sort(function (a, b) {
      var aOpen = a.status === 'new' ? 0 : 1;
      var bOpen = b.status === 'new' ? 0 : 1;
      if (aOpen !== bOpen) return aOpen - bOpen;
      var pa = (REQ_PRIORITIES[a.priority] || REQ_PRIORITIES.routine).rank;
      var pb = (REQ_PRIORITIES[b.priority] || REQ_PRIORITIES.routine).rank;
      if (pa !== pb) return pa - pb;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    var target = $('#requestList');
    if (target) {
      if (!list.length) {
        var labels = {
          inbox: role === 'flow' ? 'There are no open requests across the hospital.' : 'Nothing is waiting on ' + roleName(role) + ' right now.',
          sent: 'You have not sent any requests yet.',
          all: role === 'flow' ? 'No open requests across the hospital.' : 'No open requests involving your department.',
          closed: role === 'flow' ? 'No closed requests across the hospital.' : 'No closed requests involving your department.'
        };
        target.innerHTML = '<div class="empty-state">' + deptIcon('i-send') +
          '<h2>' + esc(requestFilter === 'inbox' ? (role === 'flow' ? 'No open requests' : 'Inbox zero') : 'Nothing here') + '</h2>' +
          '<p>' + esc(labels[requestFilter]) + (role === 'flow' ? '' : ' Use New request.') + '</p></div>';
      } else {
        target.innerHTML = list.map(requestCard).join('');
      }
    }

    var summary = $('#requestSummary');
    if (summary) {
      var urgent = list.filter(function (r) { return r.priority === 'stat' || r.priority === 'urgent'; }).length;
      var text = '';
      if (requestFilter === 'inbox') {
        text = role === 'flow'
          ? list.length + ' open request' + (list.length === 1 ? '' : 's') + ' across the hospital'
          : list.length + ' request' + (list.length === 1 ? '' : 's') + ' waiting on ' + roleName(role);
      } else if (requestFilter === 'sent') {
        text = list.length + ' request' + (list.length === 1 ? '' : 's') + ' sent by ' + roleName(role);
      } else if (requestFilter === 'closed') {
        text = list.length + ' closed request' + (list.length === 1 ? '' : 's') + (role === 'flow' ? '' : ' involving your department');
      } else {
        text = list.length + ' open request' + (list.length === 1 ? '' : 's') + (role === 'flow' ? ' across the hospital' : ' involving your department');
      }
      if (urgent && requestFilter !== 'closed') text += ' · ' + urgent + ' urgent or STAT';
      summary.textContent = text;
    }
  }

  /* ------------------------------------------------------------
     Patient chart
     ------------------------------------------------------------ */
  function stageSnapshot(p, dept) {
    var data = p[dept] || {};
    var title = 'Not recorded yet';
    var sub = '';
    var updated = data.updatedAt ? 'Updated ' + timeAgo(data.updatedAt) : 'No entry';
    if (dept === 'admitting') {
      title = data.status || 'For admission';
      sub = [(data.caseCategory || ''), (data.admissionType || ''), (data.assignment || '')].filter(Boolean).join(' · ');
    } else if (dept === 'csr') {
      title = data.status || 'No request';
      sub = (data.requestType || '') + (data.item ? ' · ' + data.item : '');
    } else if (dept === 'medrec') {
      title = data.status || 'No request';
      sub = (data.requestType || '') + (data.requestedBy ? ' · ' + data.requestedBy : '');
    } else if (dept === 'isolation') {
      title = data.status || 'Monitoring';
      sub = [(data.isolationType || ''), (data.room || '')].filter(Boolean).join(' · ');
    } else if (dept === 'animalbite') {
      title = data.status || 'For vaccination';
      sub = [(data.animal ? data.animal + ' bite' : ''), (data.category ? 'Category ' + data.category : '')].filter(Boolean).join(' · ');
    } else if (dept === 'opd') {
      title = data.visitType === 'animal' ? 'Animal bite' : data.visitType === 'followup' ? 'Follow-up' : 'Consultation';
      sub = data.clinician || '';
    } else if (dept === 'er') {
      title = data.triage ? (PRIORITIES[data.triage] || PRIORITIES.p3).full : 'Not triaged';
      sub = data.bp ? 'BP ' + data.bp + ' · HR ' + (data.hr || '—') + ' · SpO₂ ' + (data.spo2 || '—') : '';
    } else if (dept === 'or') {
      title = data.caseType === 'delivery' ? 'Delivery' : data.caseType === 'surgery' ? 'Surgery' : 'OR case';
      sub = data.procedure || data.surgeon || '';
    } else if (dept === 'obgyn') {
      title = (OBGYN_CASE_LABELS[data.caseType] || 'OB-GYNE') + (data.status ? ' · ' + data.status : '');
      sub = data.clinician || data.babyOutcome || '';
    } else if (dept === 'lab') {
      title = data.status || 'No request';
      var testCount = String(data.tests || '').split('\n').filter(function (line) { return line.trim(); }).length;
      sub = testCount ? testCount + ' test' + (testCount === 1 ? '' : 's') : '';
    } else if (dept === 'ward') {
      title = data.bed ? 'Bed ' + data.bed : 'No bed';
      var wardBits = [];
      if (data.diagnosis) wardBits.push(data.diagnosis);
      if (data.surgeryDone) wardBits.push('Surgery');
      if (data.deliveryDone) wardBits.push('Delivery');
      sub = wardBits.join(' · ');
    } else if (dept === 'pharmacy') {
      title = data.status || 'No orders';
      sub = ordersOf(p).length ? ordersOf(p).length + ' med line' + (ordersOf(p).length === 1 ? '' : 's') : '';
    } else if (dept === 'billing') {
      title = data.coverage || 'No coverage';
      sub = 'Balance ' + money(balanceOf(p));
    }
    return { title: title, sub: sub, updated: updated };
  }

  function folderRecordSummary(p) {
    var opd = p.opd || {};
    var er = p.er || {};
    var or = p.or || {};
    var obgyn = p.obgyn || {};
    var lab = p.lab || {};
    var ward = p.ward || {};
    var billing = p.billing || {};
    var admitting = p.admitting || {};
    var csr = p.csr || {};
    var medrec = p.medrec || {};
    var isolation = p.isolation || {};
    var animalbite = p.animalbite || {};
    if (p.stage === 'isolation') {
      return (isolation.status || 'Monitoring') +
        (isolation.isolationType ? ' · ' + isolation.isolationType : '') +
        (isolation.room ? ' · ' + isolation.room : '');
    }
    if (p.stage === 'animalbite') {
      return (animalbite.animal ? animalbite.animal + ' bite' : 'Animal bite') +
        (animalbite.category ? ' · Category ' + animalbite.category : '') +
        (animalbite.status ? ' · ' + animalbite.status : '');
    }
    if (p.stage === 'admitting') {
      return (admitting.status || 'For admission') +
        (admitting.caseCategory ? ' · ' + admitting.caseCategory : '') +
        (admitting.admissionType ? ' · ' + admitting.admissionType : '') +
        (admitting.assignment ? ' · ' + admitting.assignment : '');
    }
    if (p.stage === 'csr') {
      return (csr.requestType || 'CSR') + (csr.status ? ' · ' + csr.status : '') +
        (csr.item ? ' · ' + csr.item : '');
    }
    if (p.stage === 'medrec') {
      return (medrec.requestType || 'Medical Records') + (medrec.status ? ' · ' + medrec.status : '') +
        (medrec.requestedBy ? ' · ' + medrec.requestedBy : '');
    }
    if (p.stage === 'opd') {
      return (opd.visitType === 'animal' ? 'Animal bite' : opd.visitType === 'followup' ? 'Follow-up' : 'Consultation') +
        (opd.clinician ? ' · ' + opd.clinician : '');
    }
    if (p.stage === 'or') {
      return (or.caseType === 'delivery' ? 'Delivery' : or.caseType === 'surgery' ? 'Surgery' : 'OR case') +
        (or.procedure ? ' · ' + or.procedure : '');
    }
    if (p.stage === 'obgyn') {
      return (OBGYN_CASE_LABELS[obgyn.caseType] || 'OB-GYNE') +
        (obgyn.status ? ' · ' + obgyn.status : '') +
        (obgyn.clinician ? ' · ' + obgyn.clinician : '');
    }
    if (p.stage === 'lab') {
      var testLines = String(lab.tests || '').split('\n').filter(function (line) { return line.trim(); }).length;
      return (lab.status || 'Laboratory') + (testLines ? ' · ' + testLines + ' tests' : '');
    }
    if (p.stage === 'er') {
      var bits = [];
      if (er.triage) bits.push((PRIORITIES[er.triage] || PRIORITIES.p3).full);
      if (er.bp) bits.push('BP ' + er.bp);
      if (er.spo2) bits.push('SpO₂ ' + er.spo2);
      return bits.join(' · ');
    }
    if (p.stage === 'ward') {
      var wardBits = [];
      if (ward.diagnosis) wardBits.push(ward.diagnosis);
      if (ward.consultant) wardBits.push(ward.consultant);
      if (ward.surgeryDone) wardBits.push('Surgery');
      if (ward.deliveryDone) wardBits.push('Delivery');
      return wardBits.join(' · ');
    }
    if (p.stage === 'pharmacy') {
      var count = ordersOf(p).length;
      return (p.pharmacy.status || '') + (count ? ' · ' + count + ' meds' : '');
    }
    if (p.stage === 'billing') return (billing.coverage || '') + ' · ' + money(balanceOf(p));
    return '';
  }

  function timelineHtml(entries, useClockTime) {
    if (!entries.length) return '<p class="mini-empty">No activity recorded yet.</p>';
    return '<ul class="timeline">' + entries.map(function (item) {
      var dept = STAGES[item.dept] ? item.dept : 'flow';
      return '<li>' +
        '<span class="timeline-dot ' + dept + '">' + deptIcon(dept) + '</span>' +
        '<div class="timeline-body"><strong>' + esc(item.text) + '</strong>' +
        '<span>' + esc(useClockTime ? clockTime(item.at) : dateTime(item.at)) + ' · ' + esc(deptLabel(item.dept)) + '</span></div>' +
      '</li>';
    }).join('') + '</ul>';
  }

  function groupedTimelineHtml(entries) {
    if (!entries.length) return '<p class="mini-empty">No activity recorded yet.</p>';
    var groups = [];
    var index = {};
    entries.forEach(function (item) {
      var key = dayKey(item.at);
      if (!index[key]) {
        index[key] = { label: activityDayLabel(item.at), items: [] };
        groups.push(index[key]);
      }
      index[key].items.push(item);
    });
    return groups.map(function (group) {
      return '<section class="activity-day">' +
        '<h3 class="activity-day-label">' + esc(group.label) + '</h3>' +
        timelineHtml(group.items, true) +
      '</section>';
    }).join('');
  }

  function miniRequests(p) {
    var open = openRequestsFor(p.id);
    if (!open.length) return '<p class="mini-empty">No open requests for this patient.</p>';
    return open.slice(0, 4).map(function (req) {
      return '<div class="mini-request">' +
        '<span class="mini-req-icon">' + deptIcon(req.from) + '</span>' +
        '<div><strong>' + esc(TYPES[req.type] || 'Request') + ' · ' + esc(deptLabel(req.from)) + ' → ' + esc(deptLabel(req.to)) + '</strong>' +
        '<span>' + esc(requestStatusLabel(req.status)) + ' · ' + esc(REQ_PRIORITIES[req.priority] ? REQ_PRIORITIES[req.priority].label : 'Routine') + ' · ' + timeSpanAgo(req.createdAt) + '</span></div>' +
      '</div>';
    }).join('');
  }

  function chartHeader(p) {
    var owner = STAGES[p.stage] || STAGES.discharged;
    var primaryActions = '';
    var utilityActions = '';
    if (role !== 'flow') {
      primaryActions += '<button class="btn btn-white btn-sm" type="button" data-new-request="' + esc(p.id) + '">' +
        '<svg aria-hidden="true"><use href="#i-send"/></svg> New request</button>';
    }
    if (canMove(p)) {
      primaryActions += '<button class="btn btn-sm" type="button" data-move-patient="' + esc(p.id) + '">' +
        '<svg aria-hidden="true"><use href="#i-arrow-right"/></svg> Move patient</button>';
    }
    if (canEditPatientInfo()) {
      utilityActions += '<button class="btn btn-sm chart-info" type="button" data-edit-patient="' + esc(p.id) + '" aria-label="Edit patient information" title="Edit patient information">' +
        deptIcon('i-edit') + '</button>';
    }
    if (canDeletePatient(p)) {
      utilityActions += '<button class="btn btn-sm chart-delete" type="button" data-delete-patient="' + esc(p.id) + '" aria-label="Move patient to Trash" title="Move patient to Trash">' +
        deptIcon('i-trash') + '</button>';
    }
    var actions = (primaryActions ? '<div class="chart-action-group">' + primaryActions + '</div>' : '') +
      (utilityActions ? '<div class="chart-action-group chart-utils">' + utilityActions + '</div>' : '');
    var open = openRequestsFor(p.id).length;
    return '<div class="chart-header">' +
      '<div class="chart-header-main">' +
        '<div class="chart-avatar" aria-hidden="true">' + esc(initials(p.name)) + '</div>' +
        '<div class="chart-id">' +
          '<h1 id="chartTitle">' + esc(p.name) + '</h1>' +
          '<div class="chart-meta">' +
            '<span>' + esc(p.mrn) + '</span><span class="dot-sep"></span>' +
            '<span>' + esc(p.age || '—') + ' years · ' + esc(p.sex || '—') + '</span><span class="dot-sep"></span>' +
            '<span>' + esc(p.location || 'Location pending') + '</span>' +
          '</div>' +
          '<div class="chart-badges">' +
            '<span class="chart-badge ' + esc(p.priority) + '">' + deptIcon('i-alert') + esc((PRIORITIES[p.priority] || PRIORITIES.p3).full) + '</span>' +
            '<span class="chart-badge">' + deptIcon(owner.icon) + esc(owner.name) + ' · ' + timeSpanDuration(p.stageSince) + '</span>' +
            '<span class="chart-badge">' + deptIcon('i-send') + open + ' open request' + (open === 1 ? '' : 's') + '</span>' +
          '</div>' +
        '</div>' +
        '<div class="chart-actions">' + actions + '</div>' +
      '</div>' +
    '</div>';
  }

  function chartTabs(p) {
    var open = openRequestsFor(p.id).length;
    var tabs = [
      { key: 'overview', label: 'Overview', icon: 'i-flow' },
      { key: 'admitting', label: 'Admitting', icon: 'i-user' },
      { key: 'er', label: 'ER', icon: 'i-er' },
      { key: 'ward', label: 'Ward', icon: 'i-bed' },
      { key: 'isolation', label: 'Isolation', icon: 'i-shield' },
      { key: 'opd', label: 'OPD', icon: 'i-stethoscope' },
      { key: 'animalbite', label: 'Animal Bite', icon: 'i-alert' },
      { key: 'csr', label: 'CSR', icon: 'i-box' },
      { key: 'lab', label: 'LAB', icon: 'i-flask' },
      { key: 'pharmacy', label: 'Pharmacy', icon: 'i-pill' },
      { key: 'billing', label: 'Billing', icon: 'i-wallet' },
      { key: 'medrec', label: 'Med Records', icon: 'i-doc' },
      { key: 'requests', label: 'Requests', icon: 'i-send', count: open },
      { key: 'activity', label: 'Activity', icon: 'i-clock' }
    ];
    return '<div class="chart-tabs" role="tablist" aria-label="Patient chart sections">' + tabs.map(function (tab) {
      var selected = chartTab === tab.key;
      return '<button class="chart-tab" type="button" role="tab" id="tab-' + tab.key + '" aria-controls="chartPanel" data-chart-tab="' + tab.key + '" aria-selected="' + selected + '" tabindex="' + (selected ? '0' : '-1') + '">' +
        deptIcon(tab.icon) + esc(tab.label) +
        (tab.count ? '<span class="tab-count">' + tab.count + '</span>' : '') +
      '</button>';
    }).join('') + '</div>';
  }

  function overviewPanel(p) {
    var owner = STAGES[p.stage] || STAGES.discharged;
    var info = STAGE_INFO[p.stage] || STAGE_INFO.discharged;
    var recent = state.activity.filter(function (item) { return item.patientId === p.id; })
      .sort(function (a, b) { return new Date(b.at) - new Date(a.at); }).slice(0, 5);

    var snapshots = ORDER.map(function (dept) {
      var snap = stageSnapshot(p, dept);
      var editable = canEdit(dept);
      return '<button class="snapshot ' + dept + '" type="button" data-chart-tab-link="' + dept + '">' +
        '<span class="snapshot-head">' + deptIcon(dept) + esc(DEPTS[dept].short) +
          (editable ? '<span class="edit-dot" title="Editable by you" aria-label="Editable by you"></span>' : '') +
        '</span>' +
        '<strong>' + esc(snap.title) + '</strong>' +
        (snap.sub ? '<span>' + esc(snap.sub) + '</span>' : '') +
      '</button>';
    }).join('');

    return erHandoffBanner(p) + '<div class="overview-grid">' +
      '<div class="side-stack">' +
        '<section class="current-step dept-' + esc(p.stage) + '">' +
          '<h2>' + esc(owner.name) + '</h2>' +
          '<div class="step-next">' + deptIcon('i-info') + '<span><strong>Next:</strong> ' + esc(info.next) + '</span></div>' +
        '</section>' +
        '<section class="section-card care-thread-card' + (careThreadOpen ? ' open' : ' closed') + '">' +
          '<div class="section-card-head"><h2>Care thread</h2>' +
            '<div class="care-thread-actions">' +
              '<button class="btn btn-ghost btn-sm" type="button" data-toggle-care-thread aria-expanded="' + (careThreadOpen ? 'true' : 'false') + '">' + (careThreadOpen ? 'Close' : 'Open') + '</button>' +
              '<button class="btn btn-ghost btn-sm" type="button" data-chart-tab-link="activity">View all</button>' +
            '</div>' +
          '</div>' +
          (careThreadOpen ? timelineHtml(recent) : '') +
        '</section>' +
      '</div>' +
      '<div class="side-stack">' +
        '<div class="snapshot-grid">' + snapshots + '</div>' +
      '</div>' +
    '</div>';
  }

  function recordHeader(p, dept) {
    var data = p[dept] || {};
    return '<div class="record-head">' +
      '<span class="dept-icon dept-' + dept + '">' + deptIcon(dept) + '</span>' +
      '<div><h2>' + esc(DEPTS[dept].name) + ' record</h2></div>' +
      '<span class="last-saved">' + (data.updatedAt ? 'Last saved ' + timeAgo(data.updatedAt) : 'Not saved yet') + '</span>' +
    '</div>';
  }

  function readonlyNote(dept, editable) {
    if (editable) return '';
    return '<div class="readonly-note">' + deptIcon('i-info') +
      '<span>View only · only <strong>' + esc(DEPTS[dept].short) + '</strong> can edit.</span>' +
    '</div>';
  }

  function sidePanel(p, dept, editable) {
    var guidance = DEPT_GUIDANCE[dept] || [];
    var quick = {
      er: [
        { to: 'ward', type: 'handoff', label: 'Request a bed' },
        { to: 'pharmacy', type: 'medication', label: 'Request medication' },
        { to: 'billing', type: 'coverage', label: 'Check coverage' }
      ],
      ward: [
        { to: 'pharmacy', type: 'medication', label: 'Order medication' },
        { to: 'billing', type: 'coverage', label: 'Verify coverage' },
        { to: 'billing', type: 'document', label: 'Send document' }
      ],
      pharmacy: [
        { to: 'billing', type: 'charges', label: 'Send charges' },
        { to: 'ward', type: 'clarify', label: 'Clarify with Ward' }
      ],
      billing: [
        { to: 'ward', type: 'document', label: 'Request document' },
        { to: 'pharmacy', type: 'charges', label: 'Request itemization' },
        { to: 'ward', type: 'discharge', label: 'Confirm clearance' }
      ]
    }[dept] || [];

    var showQuick = role === dept;
    return '<aside class="record-side">' +
      '<div class="panel">' +
        '<h3>What this section drives</h3>' +
        '<ul>' + guidance.map(function (line) { return '<li>' + esc(line) + '</li>'; }).join('') + '</ul>' +
      '</div>' +
      (showQuick ? '<div class="panel">' +
        '<h3>Quick requests</h3>' +
        '<div class="quick-actions">' + quick.map(function (item) {
          return '<button class="btn btn-secondary btn-sm btn-block" type="button" data-quick-request="' + esc(p.id) + '" data-to="' + item.to + '" data-type="' + item.type + '">' +
            deptIcon('i-send') + esc(item.label) + '</button>';
        }).join('') + '</div>' +
        '<p class="inline-note">' + deptIcon('i-info') + 'Requests appear in the other department\'s inbox instantly.</p>' +
      '</div>' : '') +
      '<div class="panel">' +
        '<h3>Open with this patient</h3>' +
        (openRequestsFor(p.id).length
          ? '<p>' + openRequestsFor(p.id).length + ' open request' + (openRequestsFor(p.id).length === 1 ? '' : 's') + '. <button class="btn btn-ghost btn-sm" type="button" data-chart-tab-link="requests">Review requests</button></p>'
          : '<p class="mini-empty">No open requests. The handoff trail is clear.</p>') +
      '</div>' +
    '</aside>';
  }

  function erForm(p) {
    var editable = canEdit('er');
    var dis = editable ? '' : ' disabled';
    var er = p.er || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'er') +
        '<div class="record-body">' +
          readonlyNote('er', editable) +
          '<form data-dept-form="er">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="erTriage">Triage level</label>' +
                '<select id="erTriage" name="triage"' + dis + '>' +
                  options([['p1', 'P1 — critical'], ['p2', 'P2 — urgent'], ['p3', 'P3 — stable']], er.triage || p.priority) +
                '</select></div>' +
              '<div class="field"><label for="erLocation">Location / bay</label>' +
                '<input id="erLocation" name="location" maxlength="60" value="' + esc(er.location || (p.stage === 'er' ? p.location : '')) + '"' + dis + '></div>' +
              '<div class="field full"><label for="erClinician">Attending clinician</label>' +
                '<input id="erClinician" name="clinician" maxlength="80" value="' + esc(er.clinician || '') + '" placeholder="e.g. Dr. A. Lim"' + dis + '></div>' +
              '<div class="field full"><span class="field-label">Vitals</span>' +
                '<div class="vitals-grid">' +
                  '<div class="field"><label for="erBp">BP</label><input id="erBp" name="bp" maxlength="12" value="' + esc(er.bp || '') + '" placeholder="120/80"' + dis + '></div>' +
                  '<div class="field"><label for="erHr">HR</label><input id="erHr" name="hr" maxlength="8" value="' + esc(er.hr || '') + '" placeholder="88"' + dis + '></div>' +
                  '<div class="field"><label for="erRr">RR</label><input id="erRr" name="rr" maxlength="8" value="' + esc(er.rr || '') + '" placeholder="18"' + dis + '></div>' +
                  '<div class="field"><label for="erTemp">Temp</label><input id="erTemp" name="temp" maxlength="8" value="' + esc(er.temp || '') + '" placeholder="36.8"' + dis + '></div>' +
                  '<div class="field"><label for="erSpo2">SpO₂</label><input id="erSpo2" name="spo2" maxlength="8" value="' + esc(er.spo2 || '') + '" placeholder="98%"' + dis + '></div>' +
                '</div>' +
              '</div>' +
              '<div class="field full"><label for="erNote">ER note</label>' +
                '<textarea id="erNote" name="note" rows="4" maxlength="800" placeholder="Assessment, interventions, and pending results"' + dis + '>' + esc(er.note || '') + '</textarea></div>' +
              '<div class="field"><label for="erDisposition">Disposition</label>' +
                '<select id="erDisposition" name="disposition"' + dis + '>' +
                  options([
                    ['undecided', 'Undecided'], ['admit', 'Admit to ward'],
                    ['discharge', 'Treat and discharge'], ['transfer', 'Transfer']
                  ], er.disposition || 'undecided') +
                '</select>' +
                '<span class="hint">Admit to ward notifies Ward.</span>' +
              '</div>' +
              '<div class="field"><span class="field-label">Flags</span>' +
                '<label class="check-item"><input type="checkbox" name="animalBite"' + (er.animalBite ? ' checked' : '') + dis + '> Animal bite</label>' +
              '</div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save ER record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function admittingForm(p) {
    var editable = canEdit('admitting');
    var dis = editable ? '' : ' disabled';
    var data = p.admitting || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'admitting') +
        '<div class="record-body">' +
          readonlyNote('admitting', editable) +
          '<form data-dept-form="admitting">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="admittingCategory">Case category</label>' +
                '<select id="admittingCategory" name="caseCategory"' + dis + '>' +
                  options([
                    ['Medical', 'Medical'], ['Surgery', 'Surgery'], ['OB-GYN delivery', 'OB-GYN delivery']
                  ], data.caseCategory || 'Medical') +
                '</select></div>' +
              '<div class="field"><label for="admittingType">Admission type</label>' +
                '<select id="admittingType" name="admissionType"' + dis + '>' +
                  options([
                    ['ER admission', 'ER admission'], ['Direct admission', 'Direct admission'],
                    ['Transfer in', 'Transfer in'], ['Outpatient admission', 'Outpatient admission']
                  ], data.admissionType || 'ER admission') +
                '</select></div>' +
              '<div class="field"><label for="admittingStatus">Status</label>' +
                '<select id="admittingStatus" name="status"' + dis + '>' +
                  options([
                    ['For admission', 'For admission'], ['Admitted', 'Admitted'],
                    ['On hold', 'On hold'], ['Cancelled', 'Cancelled']
                  ], data.status || 'For admission') +
                '</select><span class="hint">Admitted status counts in Total admissions.</span></div>' +
              '<div class="field full"><label for="admittingAttending">Attending clinician</label>' +
                '<input id="admittingAttending" name="attending" maxlength="80" value="' + esc(data.attending || '') + '" placeholder="Attending clinician"' + dis + '></div>' +
              '<div class="field full"><label for="admittingAssignment">Ward / room assignment</label>' +
                '<input id="admittingAssignment" name="assignment" maxlength="80" value="' + esc(data.assignment || '') + '" placeholder="e.g. Ward 3 · W-12"' + dis + '></div>' +
              '<div class="field full"><label for="admittingNote">Admitting note</label>' +
                '<textarea id="admittingNote" name="note" rows="3" maxlength="500" placeholder="Admission details, coverage, or instructions"' + dis + '>' + esc(data.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save admitting record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function animalbiteForm(p) {
    var editable = canEdit('animalbite');
    var dis = editable ? '' : ' disabled';
    var data = p.animalbite || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'animalbite') +
        '<div class="record-body">' +
          readonlyNote('animalbite', editable) +
          '<form data-dept-form="animalbite">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="animalbiteAnimal">Animal</label>' +
                '<input id="animalbiteAnimal" name="animal" maxlength="60" value="' + esc(data.animal || '') + '" placeholder="Dog, cat, other"' + dis + '></div>' +
              '<div class="field"><label for="animalbiteSite">Bite site</label>' +
                '<input id="animalbiteSite" name="site" maxlength="80" value="' + esc(data.site || '') + '" placeholder="e.g. Left forearm"' + dis + '></div>' +
              '<div class="field"><label for="animalbiteCategory">Wound category</label>' +
                '<select id="animalbiteCategory" name="category"' + dis + '>' +
                  options([['I', 'Category I'], ['II', 'Category II'], ['III', 'Category III']], data.category || 'II') +
                '</select></div>' +
              '<div class="field"><label for="animalbiteStatus">Status</label>' +
                '<select id="animalbiteStatus" name="status"' + dis + '>' +
                  options([['For vaccination', 'For vaccination'], ['Vaccinated', 'Vaccinated'], ['Completed', 'Completed'], ['Referred', 'Referred']], data.status || 'For vaccination') +
                '</select></div>' +
              '<div class="field"><label for="animalbiteTreatment">Treatment</label>' +
                '<select id="animalbiteTreatment" name="treatment"' + dis + '>' +
                  options([['Wound care', 'Wound care'], ['Sutured', 'Sutured'], ['Referred', 'Referred']], data.treatment || 'Wound care') +
                '</select></div>' +
              '<div class="field"><label for="animalbiteRabies">Rabies prophylaxis</label>' +
                '<select id="animalbiteRabies" name="rabiesStatus"' + dis + '>' +
                  options([['For vaccination', 'For vaccination'], ['Day 0', 'Day 0'], ['Day 3', 'Day 3'], ['Day 7', 'Day 7'], ['Completed', 'Completed'], ['Not indicated', 'Not indicated']], data.rabiesStatus || 'For vaccination') +
                '</select></div>' +
              '<div class="field full"><label for="animalbiteTetanus">Tetanus</label>' +
                '<input id="animalbiteTetanus" name="tetanus" maxlength="80" value="' + esc(data.tetanus || '') + '" placeholder="Tetanus prophylaxis or status"' + dis + '></div>' +
              '<div class="field full"><label for="animalbiteNote">Clinic note</label>' +
                '<textarea id="animalbiteNote" name="note" rows="4" maxlength="800" placeholder="Wound care, vaccination schedule, or referral note"' + dis + '>' + esc(data.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save animal bite record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function csrForm(p) {
    var editable = canEdit('csr');
    var dis = editable ? '' : ' disabled';
    var data = p.csr || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'csr') +
        '<div class="record-body">' +
          readonlyNote('csr', editable) +
          '<form data-dept-form="csr">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="csrType">Request type</label>' +
                '<select id="csrType" name="requestType"' + dis + '>' +
                  options([
                    ['Supplies', 'Supplies'], ['Sterile pack', 'Sterile pack'],
                    ['Equipment', 'Equipment'], ['Other', 'Other']
                  ], data.requestType || 'Supplies') +
                '</select></div>' +
              '<div class="field"><label for="csrStatus">Status</label>' +
                '<select id="csrStatus" name="status"' + dis + '>' +
                  options([
                    ['Requested', 'Requested'], ['Preparing', 'Preparing'],
                    ['Issued', 'Issued'], ['Returned', 'Returned']
                  ], data.status || 'Requested') +
                '</select></div>' +
              '<div class="field full"><label for="csrItem">Item / pack</label>' +
                '<input id="csrItem" name="item" maxlength="100" value="' + esc(data.item || '') + '" placeholder="Item, sterile pack, or equipment"' + dis + '></div>' +
              '<div class="field"><label for="csrQuantity">Quantity</label>' +
                '<input id="csrQuantity" name="quantity" maxlength="20" value="' + esc(data.quantity || '') + '" placeholder="e.g. 2"' + dis + '></div>' +
              '<div class="field full"><label for="csrNote">CSR note</label>' +
                '<textarea id="csrNote" name="note" rows="3" maxlength="500" placeholder="Stock, preparation, or issuance note"' + dis + '>' + esc(data.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save CSR record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function medrecForm(p) {
    var editable = canEdit('medrec');
    var dis = editable ? '' : ' disabled';
    var data = p.medrec || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'medrec') +
        '<div class="record-body">' +
          readonlyNote('medrec', editable) +
          '<form data-dept-form="medrec">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="medrecType">Request type</label>' +
                '<select id="medrecType" name="requestType"' + dis + '>' +
                  options([
                    ['Chart request', 'Chart request'], ['Abstract', 'Abstract'],
                    ['Certification', 'Certification'], ['Transfer records', 'Transfer records'], ['Other', 'Other']
                  ], data.requestType || 'Chart request') +
                '</select></div>' +
              '<div class="field"><label for="medrecStatus">Status</label>' +
                '<select id="medrecStatus" name="status"' + dis + '>' +
                  options([
                    ['Requested', 'Requested'], ['Processing', 'Processing'], ['Released', 'Released']
                  ], data.status || 'Requested') +
                '</select></div>' +
              '<div class="field full"><label for="medrecRequestedBy">Requested by</label>' +
                '<input id="medrecRequestedBy" name="requestedBy" maxlength="80" value="' + esc(data.requestedBy || '') + '" placeholder="Department, patient, or authorized person"' + dis + '></div>' +
              '<div class="field full"><label for="medrecNote">Medical Records note</label>' +
                '<textarea id="medrecNote" name="note" rows="3" maxlength="500" placeholder="Record requested, release details, or blocker"' + dis + '>' + esc(data.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save Medical Records record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function opdForm(p) {
    var editable = canEdit('opd');
    var dis = editable ? '' : ' disabled';
    var opd = p.opd || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'opd') +
        '<div class="record-body">' +
          readonlyNote('opd', editable) +
          '<form data-dept-form="opd">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="opdVisitType">Visit type</label>' +
                '<select id="opdVisitType" name="visitType"' + dis + '>' +
                  options([['consultation', 'Consultation'], ['followup', 'Follow-up']], opd.visitType || 'consultation') +
                '</select></div>' +
              '<div class="field"><label for="opdDisposition">Disposition</label>' +
                '<select id="opdDisposition" name="disposition"' + dis + '>' +
                  options([['close', 'Close visit'], ['admit', 'Admit'], ['refer', 'Refer'], ['transfer', 'Transfer']], opd.disposition || 'close') +
                '</select></div>' +
              '<div class="field full"><label for="opdClinician">Clinician</label>' +
                '<input id="opdClinician" name="clinician" maxlength="80" value="' + esc(opd.clinician || '') + '" placeholder="Clinician"' + dis + '></div>' +
              '<div class="field full"><span class="field-label">Vitals</span>' +
                '<div class="vitals-grid">' +
                  '<div class="field"><label for="opdBp">BP</label><input id="opdBp" name="bp" maxlength="12" value="' + esc(opd.bp || '') + '" placeholder="120/80"' + dis + '></div>' +
                  '<div class="field"><label for="opdHr">HR</label><input id="opdHr" name="hr" maxlength="8" value="' + esc(opd.hr || '') + '" placeholder="88"' + dis + '></div>' +
                  '<div class="field"><label for="opdTemp">Temp</label><input id="opdTemp" name="temp" maxlength="8" value="' + esc(opd.temp || '') + '" placeholder="36.8"' + dis + '></div>' +
                  '<div class="field"><label for="opdSpo2">SpO₂</label><input id="opdSpo2" name="spo2" maxlength="8" value="' + esc(opd.spo2 || '') + '" placeholder="98%"' + dis + '></div>' +
                '</div>' +
              '</div>' +
              '<div class="field full"><label for="opdNote">Consult note</label>' +
                '<textarea id="opdNote" name="note" rows="4" maxlength="800" placeholder="Assessment and plan"' + dis + '>' + esc(opd.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save OPD record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function orForm(p) {
    var editable = canEdit('or');
    var dis = editable ? '' : ' disabled';
    var data = p.or || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'or') +
        '<div class="record-body">' +
          readonlyNote('or', editable) +
          '<form data-dept-form="or">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="orCaseType">Case type</label>' +
                '<select id="orCaseType" name="caseType"' + dis + '>' +
                  options([['surgery', 'Surgery'], ['delivery', 'OB-GYNE delivery'], ['other', 'Other']], data.caseType || 'surgery') +
                '</select></div>' +
              '<div class="field"><label for="orStatus">Status</label>' +
                '<select id="orStatus" name="status"' + dis + '>' +
                  options([['Scheduled', 'Scheduled'], ['In OR', 'In OR'], ['Recovery', 'Recovery'], ['Completed', 'Completed']], data.status || 'Scheduled') +
                '</select></div>' +
              '<div class="field full"><label for="orProcedure">Procedure</label>' +
                '<input id="orProcedure" name="procedure" maxlength="120" value="' + esc(data.procedure || '') + '" placeholder="Procedure"' + dis + '></div>' +
              '<div class="field"><label for="orSurgeon">Surgeon</label>' +
                '<input id="orSurgeon" name="surgeon" maxlength="80" value="' + esc(data.surgeon || '') + '" placeholder="Surgeon"' + dis + '></div>' +
              '<div class="field"><label for="orRoom">OR / room</label>' +
                '<input id="orRoom" name="room" maxlength="30" value="' + esc(data.room || '') + '" placeholder="OR 1"' + dis + '></div>' +
              '<div class="field full"><label for="orAnesthesia">Anesthesia</label>' +
                '<input id="orAnesthesia" name="anesthesia" maxlength="80" value="' + esc(data.anesthesia || '') + '" placeholder="Anesthesia" ' + dis + '></div>' +
              '<div class="field full"><label for="orNote">OR note</label>' +
                '<textarea id="orNote" name="note" rows="4" maxlength="800" placeholder="Case notes"' + dis + '>' + esc(data.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save OR record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function obgynForm(p) {
    var editable = canEdit('obgyn');
    var dis = editable ? '' : ' disabled';
    var data = p.obgyn || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'obgyn') +
        '<div class="record-body">' +
          readonlyNote('obgyn', editable) +
          '<form data-dept-form="obgyn">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="obgynCaseType">Case type</label>' +
                '<select id="obgynCaseType" name="caseType"' + dis + '>' +
                  options([
                    ['prenatal', 'Prenatal'], ['labor', 'Labor'], ['delivery', 'Delivery'],
                    ['postpartum', 'Postpartum'], ['gyne', 'Gynecologic']
                  ], data.caseType || 'prenatal') +
                '</select></div>' +
              '<div class="field"><label for="obgynStatus">Status</label>' +
                '<select id="obgynStatus" name="status"' + dis + '>' +
                  options([
                    ['Stable', 'Stable'], ['Monitoring', 'Monitoring'], ['In labor', 'In labor'],
                    ['Delivered', 'Delivered'], ['Postpartum', 'Postpartum']
                  ], data.status || 'Stable') +
                '</select></div>' +
              '<div class="field"><label for="obgynGravida">Gravida</label>' +
                '<input id="obgynGravida" name="gravida" maxlength="12" value="' + esc(data.gravida || '') + '" placeholder="e.g. G2"' + dis + '></div>' +
              '<div class="field"><label for="obgynPara">Para</label>' +
                '<input id="obgynPara" name="para" maxlength="12" value="' + esc(data.para || '') + '" placeholder="e.g. P1"' + dis + '></div>' +
              '<div class="field"><label for="obgynEdc">EDC</label>' +
                '<input id="obgynEdc" name="edc" type="date" value="' + esc(data.edc || '') + '"' + dis + '></div>' +
              '<div class="field"><label for="obgynClinician">Clinician</label>' +
                '<input id="obgynClinician" name="clinician" maxlength="80" value="' + esc(data.clinician || '') + '" placeholder="Obstetrician / gynecologist"' + dis + '></div>' +
              '<div class="field full"><label for="obgynBaby">Baby / outcome</label>' +
                '<input id="obgynBaby" name="babyOutcome" maxlength="120" value="' + esc(data.babyOutcome || '') + '" placeholder="e.g. Live birth · APGAR 9/10"' + dis + '></div>' +
              '<div class="field full"><label for="obgynNote">OB-GYNE note</label>' +
                '<textarea id="obgynNote" name="note" rows="4" maxlength="800" placeholder="Assessment, labor progress, delivery, or gyne plan"' + dis + '>' + esc(data.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save OB-GYNE record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function labForm(p) {
    var editable = canEdit('lab');
    var dis = editable ? '' : ' disabled';
    var data = p.lab || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'lab') +
        '<div class="record-body">' +
          readonlyNote('lab', editable) +
          '<form data-dept-form="lab">' +
            '<div class="form-grid">' +
              '<div class="field full"><label for="labTests">Tests — one per line</label>' +
                '<textarea id="labTests" name="tests" rows="4" maxlength="1200" placeholder="CBC, creatinine, electrolytes"' + dis + '>' + esc(data.tests || '') + '</textarea></div>' +
              '<div class="field"><label for="labSpecimen">Specimen</label>' +
                '<input id="labSpecimen" name="specimen" maxlength="60" value="' + esc(data.specimen || '') + '" placeholder="Blood, urine…"' + dis + '></div>' +
              '<div class="field"><label for="labStatus">Status</label>' +
                '<select id="labStatus" name="status"' + dis + '>' +
                  options([['Requested', 'Requested'], ['Collected', 'Collected'], ['Processing', 'Processing'], ['Resulted', 'Resulted']], data.status || 'Requested') +
                '</select></div>' +
              '<div class="field"><label for="labRequestedBy">Requested by</label>' +
                '<input id="labRequestedBy" name="requestedBy" maxlength="80" value="' + esc(data.requestedBy || '') + '" placeholder="Department / clinician"' + dis + '></div>' +
              '<div class="field full"><label for="labNote">Result / note</label>' +
                '<textarea id="labNote" name="note" rows="3" maxlength="500" placeholder="Result or handling note"' + dis + '>' + esc(data.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save laboratory record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function wardForm(p) {
    var editable = canEdit('ward');
    var dis = editable ? '' : ' disabled';
    var ward = p.ward || {};
    var precautions = ward.precautions || [];
    var showErHandoff = !!(ward.erImport || ward.erImportedAt || canImportErToWard(p));
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'ward') +
        '<div class="record-body">' +
          readonlyNote('ward', editable) +
          erHandoffBanner(p) +
          '<form data-dept-form="ward">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="wardBed">Bed / room</label>' +
                '<input id="wardBed" name="bed" maxlength="20" value="' + esc(ward.bed || '') + '" placeholder="e.g. W-12"' + dis + '></div>' +
              '<div class="field"><label for="wardConsultant">Consultant</label>' +
                '<input id="wardConsultant" name="consultant" maxlength="80" value="' + esc(ward.consultant || '') + '" placeholder="e.g. Dr. R. Reyes"' + dis + '></div>' +
              '<div class="field full"><label for="wardDiagnosis">Working diagnosis</label>' +
                '<input id="wardDiagnosis" name="diagnosis" maxlength="120" value="' + esc(ward.diagnosis || '') + '"' + dis + '></div>' +
              '<div class="field full"><label for="wardAllergies">Allergies</label>' +
                '<input id="wardAllergies" name="allergies" maxlength="120" value="' + esc(ward.allergies || p.allergies || '') + '"' + dis + '></div>' +
              (showErHandoff
                ? '<div class="field full"><label for="wardErImport">ER handoff summary</label>' +
                  '<textarea id="wardErImport" name="erImport" rows="5" maxlength="2000" placeholder="Accept the transfer to import the ER assessment"' + dis + '>' + esc(ward.erImport || '') + '</textarea>' +
                  '<span class="hint">Imported from ER.</span></div>'
                : '') +
              '<div class="field full"><span class="field-label">Precautions</span>' +
                '<div class="check-row">' +
                  '<label class="check-item"><input type="checkbox" name="precautions" value="Fall precautions"' + (precautions.indexOf('Fall precautions') !== -1 ? ' checked' : '') + dis + '> Fall precautions</label>' +
                  '<label class="check-item"><input type="checkbox" name="precautions" value="Isolation precautions"' + (precautions.indexOf('Isolation precautions') !== -1 ? ' checked' : '') + dis + '> Isolation precautions</label>' +
                '</div>' +
              '</div>' +
              '<div class="field full"><span class="field-label">Clinical events</span>' +
                '<div class="check-row">' +
                  '<label class="check-item"><input type="checkbox" name="surgeryDone"' + (ward.surgeryDone ? ' checked' : '') + dis + '> Surgery performed</label>' +
                  '<label class="check-item"><input type="checkbox" name="deliveryDone"' + (ward.deliveryDone ? ' checked' : '') + dis + '> OB-GYN delivery</label>' +
                '</div>' +
                '<span class="hint">Checked events are added to the daily census once.</span>' +
              '</div>' +
              '<div class="field full"><label for="wardNote">Care plan note</label>' +
                '<textarea id="wardNote" name="note" rows="4" maxlength="800" placeholder="Plan for the day, pending results, discharge barriers"' + dis + '>' + esc(ward.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save ward record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function isolationForm(p) {
    var editable = canEdit('isolation');
    var dis = editable ? '' : ' disabled';
    var data = p.isolation || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'isolation') +
        '<div class="record-body">' +
          readonlyNote('isolation', editable) +
          '<form data-dept-form="isolation">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="isolationType">Isolation type</label>' +
                '<select id="isolationType" name="isolationType"' + dis + '>' +
                  options([['Contact', 'Contact'], ['Droplet', 'Droplet'], ['Airborne', 'Airborne'], ['Protective', 'Protective']], data.isolationType || 'Contact') +
                '</select></div>' +
              '<div class="field"><label for="isolationStatus">Status</label>' +
                '<select id="isolationStatus" name="status"' + dis + '>' +
                  options([['Monitoring', 'Monitoring'], ['Stable', 'Stable'], ['Improving', 'Improving'], ['For clearance', 'For clearance']], data.status || 'Monitoring') +
                '</select></div>' +
              '<div class="field full"><label for="isolationReason">Reason for isolation</label>' +
                '<input id="isolationReason" name="reason" maxlength="120" value="' + esc(data.reason || '') + '" placeholder="Infection or condition requiring isolation"' + dis + '></div>' +
              '<div class="field"><label for="isolationRoom">Room / bed</label>' +
                '<input id="isolationRoom" name="room" maxlength="30" value="' + esc(data.room || '') + '" placeholder="e.g. ISO-1"' + dis + '></div>' +
              '<div class="field"><label for="isolationConsultant">Consultant</label>' +
                '<input id="isolationConsultant" name="consultant" maxlength="80" value="' + esc(data.consultant || '') + '" placeholder="Attending clinician"' + dis + '></div>' +
              '<div class="field full"><span class="field-label">Precautions</span>' +
                '<div class="check-row">' +
                  '<label class="check-item"><input type="checkbox" name="precautions" value="Contact precautions"' + ((data.precautions || []).indexOf('Contact precautions') !== -1 ? ' checked' : '') + dis + '> Contact precautions</label>' +
                  '<label class="check-item"><input type="checkbox" name="precautions" value="Droplet precautions"' + ((data.precautions || []).indexOf('Droplet precautions') !== -1 ? ' checked' : '') + dis + '> Droplet precautions</label>' +
                  '<label class="check-item"><input type="checkbox" name="precautions" value="Airborne precautions"' + ((data.precautions || []).indexOf('Airborne precautions') !== -1 ? ' checked' : '') + dis + '> Airborne precautions</label>' +
                '</div>' +
              '</div>' +
              '<div class="field full"><label for="isolationNote">Isolation note</label>' +
                '<textarea id="isolationNote" name="note" rows="4" maxlength="800" placeholder="Monitoring, precautions, or clearance note"' + dis + '>' + esc(data.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save isolation record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function pharmacyForm(p) {
    var editable = canEdit('pharmacy');
    var dis = editable ? '' : ' disabled';
    var pharmacy = p.pharmacy || {};
    var count = ordersOf(p).length;
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'pharmacy') +
        '<div class="record-body">' +
          readonlyNote('pharmacy', editable) +
          '<form data-dept-form="pharmacy">' +
            '<div class="form-grid">' +
              '<div class="field full"><label for="pharmacyOrders">Medication orders — one per line</label>' +
                '<textarea id="pharmacyOrders" name="orders" rows="5" maxlength="1200" placeholder="e.g. Ceftriaxone 1 g IV q24h"' + dis + '>' + esc(pharmacy.orders || '') + '</textarea>' +
                '<span class="hint">' + count + ' medication line' + (count === 1 ? '' : 's') + ' on file.</span></div>' +
              '<div class="field"><label for="pharmacyStatus">Dispensing status</label>' +
                '<select id="pharmacyStatus" name="status"' + dis + '>' +
                  options([
                    ['Pending review', 'Pending review'], ['Preparing', 'Preparing'],
                    ['Ready for pickup', 'Ready for pickup'], ['Dispensed', 'Dispensed']
                  ], pharmacy.status || 'Pending review') +
                '</select></div>' +
              '<div class="field full"><label for="pharmacyNote">Counseling / handling note</label>' +
                '<textarea id="pharmacyNote" name="note" rows="3" maxlength="500" placeholder="Substitution, stock issue, counseling given"' + dis + '>' + esc(pharmacy.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save pharmacy record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function billingForm(p) {
    var editable = canEdit('billing');
    var dis = editable ? '' : ' disabled';
    var billing = p.billing || {};
    return '<div class="record-layout">' +
      '<section class="record-card">' + recordHeader(p, 'billing') +
        '<div class="record-body">' +
          readonlyNote('billing', editable) +
          '<form data-dept-form="billing">' +
            '<div class="form-grid">' +
              '<div class="field"><label for="billingCoverage">Coverage</label>' +
                '<select id="billingCoverage" name="coverage"' + dis + '>' +
                  options([
                    ['Self-pay', 'Self-pay'], ['PhilHealth', 'PhilHealth'],
                    ['PhilHealth + HMO', 'PhilHealth + HMO'], ['HMO only', 'HMO only'],
                    ['Charity / other', 'Charity / other']
                  ], billing.coverage || 'Self-pay') +
                '</select></div>' +
              '<div class="field"><label for="billingStatus">Clearance status</label>' +
                '<select id="billingStatus" name="status"' + dis + '>' +
                  options([
                    ['For review', 'For review'], ['For clearance', 'For clearance'], ['Cleared', 'Cleared']
                  ], billing.status || 'For review') +
                '</select></div>' +
              '<div class="field"><label for="billingPhilhealth">PhilHealth number</label>' +
                '<input id="billingPhilhealth" name="philhealth" maxlength="30" value="' + esc(billing.philhealth || '') + '" placeholder="12-345678901-2"' + dis + '></div>' +
              '<div class="field"><label for="billingHmo">HMO / LOA reference</label>' +
                '<input id="billingHmo" name="hmo" maxlength="60" value="' + esc(billing.hmo || '') + '" placeholder="e.g. MedCare · LOA-7741"' + dis + '></div>' +
              '<div class="field"><label for="billingRunning">Running charges (PHP)</label>' +
                '<input id="billingRunning" name="running" type="number" min="0" step="100" value="' + esc(number(billing.running)) + '"' + dis + '></div>' +
              '<div class="field"><label for="billingDeposit">Deposits paid (PHP)</label>' +
                '<input id="billingDeposit" name="deposit" type="number" min="0" step="100" value="' + esc(number(billing.deposit)) + '"' + dis + '></div>' +
              '<div class="field full"><div class="balance-strip"><span>Estimated patient balance</span>' +
                '<strong id="billingBalance">' + esc(money(balanceOf(p))) + '</strong></div></div>' +
              '<div class="field full"><label for="billingNote">Billing note</label>' +
                '<textarea id="billingNote" name="note" rows="3" maxlength="500" placeholder="Coverage gaps, pending documents, clearance blockers"' + dis + '>' + esc(billing.note || '') + '</textarea></div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-success" type="submit"' + (editable ? '' : ' disabled') + '>' + deptIcon('i-check') + 'Save billing record</button>' +
            '</div>' +
          '</form>' +
        '</div>' +
      '</section>' +
    '</div>';
  }

  function requestsPanel(p) {
    var reqs = state.requests.filter(function (r) { return r.patientId === p.id; })
      .sort(function (a, b) {
        var aOpen = a.status === 'new' || a.status === 'accepted' ? 0 : 1;
        var bOpen = b.status === 'new' || b.status === 'accepted' ? 0 : 1;
        if (aOpen !== bOpen) return aOpen - bOpen;
        return new Date(b.createdAt) - new Date(a.createdAt);
      });
    return '<div class="side-stack">' +
      '<div class="section-card" style="display:flex;justify-content:space-between;align-items:center;gap:1rem;flex-wrap:wrap">' +
        '<div><h2 style="margin:0 0 .15rem;font-size:1rem">Requests for ' + esc(p.name.split(' ')[0]) + '</h2>' +
        '<p class="mini-empty" style="margin:0">Every ask and response stays attached to the patient.</p></div>' +
        (role !== 'flow' ? '<button class="btn btn-primary btn-sm" type="button" data-new-request="' + esc(p.id) + '">' + deptIcon('i-send') + 'New request</button>' : '') +
      '</div>' +
      (reqs.length
        ? '<div class="request-list">' + reqs.map(requestCard).join('') + '</div>'
        : '<div class="empty-state">' + deptIcon('i-send') + '<h2>No requests yet</h2><p>' + (role === 'flow' ? 'Sign in with a department account to create requests.' : 'Send the first request to another department from this patient\'s chart.') + '</p></div>') +
    '</div>';
  }

  function activityPanel(p) {
    var entries = state.activity.filter(function (item) { return item.patientId === p.id; })
      .sort(function (a, b) { return new Date(b.at) - new Date(a.at); });
    return '<div class="section-card">' +
      '<div class="section-card-head"><h2>Activity trail</h2>' +
        '<div class="care-thread-actions">' +
          '<span class="status-chip neutral">' + entries.length + ' event' + (entries.length === 1 ? '' : 's') + '</span>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-chart-tab="overview">Close</button>' +
        '</div>' +
      '</div>' +
      groupedTimelineHtml(entries) +
    '</div>';
  }

  function renderPatient(id) {
    var target = $('#patientChart');
    if (!target) return;
    var p = patientById(id);
    if (!p) {
      target.innerHTML = '<div class="empty-state">' + deptIcon('i-info') + '<h2>Patient not found</h2>' +
        '<p>This patient may have been removed by the demo reset. Return to the flow board.</p>' +
        '<a class="btn btn-primary" href="#board">Back to flow board</a></div>';
      return;
    }
    if (!canViewPatient(p)) {
      target.innerHTML = '<div class="restricted-card">' + deptIcon('i-lock') +
        '<h2 id="chartTitle">Patient record restricted</h2>' +
        '<p>Only the department currently handling this patient can view the full record. Your department receives access when a request for this patient is shared with you.</p>' +
        '<p class="restricted-meta">' + esc(p.name) + ' · ' + esc(p.mrn) + ' · ' + esc(deptLabel(p.stage)) + '</p>' +
        '<a class="btn btn-primary" href="#board">Back to flow board</a></div>';
      return;
    }
    chartPatientId = p.id;
    if (['overview', 'admitting', 'er', 'ward', 'isolation', 'opd', 'animalbite', 'csr', 'lab', 'pharmacy', 'billing', 'medrec', 'requests', 'activity'].indexOf(chartTab) === -1) {
      chartTab = 'overview';
    }

    var panel = '';
    if (chartTab === 'overview') panel = overviewPanel(p);
    else if (chartTab === 'admitting') panel = admittingForm(p);
    else if (chartTab === 'er') panel = erForm(p);
    else if (chartTab === 'ward') panel = wardForm(p);
    else if (chartTab === 'isolation') panel = isolationForm(p);
    else if (chartTab === 'opd') panel = opdForm(p);
    else if (chartTab === 'animalbite') panel = animalbiteForm(p);
    else if (chartTab === 'csr') panel = csrForm(p);
    else if (chartTab === 'lab') panel = labForm(p);
    else if (chartTab === 'pharmacy') panel = pharmacyForm(p);
    else if (chartTab === 'billing') panel = billingForm(p);
    else if (chartTab === 'medrec') panel = medrecForm(p);
    else if (chartTab === 'requests') panel = requestsPanel(p);
    else if (chartTab === 'activity') panel = activityPanel(p);

    target.innerHTML = '<div class="chart-top">' +
      '<a class="back-link" href="#board">' + deptIcon('i-arrow-left') + 'Flow board</a>' +
      '<span class="dot-sep" aria-hidden="true">·</span>' +
      '<span class="back-link">' + esc(p.mrn) + '</span>' +
    '</div>' +
    chartHeader(p) +
    chartTabs(p) +
    '<div class="chart-panel" id="chartPanel" role="tabpanel" aria-labelledby="tab-' + chartTab + '">' + panel + '</div>';
  }

  /* ------------------------------------------------------------
     Patient + request dialogs
     ------------------------------------------------------------ */
  function closeMobileMenu() {
    var menu = $('#mobileMenu');
    var toggle = $('#menuToggle');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    if (toggle) toggle.setAttribute('aria-expanded', 'false');
  }

  var PATIENT_NAME_HINT = 'Use format: Last name, First name Middle name Suffix';
  var PATIENT_NAME_ERROR = 'Use format: Last name, First name Middle name Suffix. Example: Dela Cruz, Juan Santos Jr.';

  function normalizePatientName(value) {
    var collapsed = String(value || '').replace(/\s+/g, ' ').trim();
    var comma = collapsed.indexOf(',');
    if (comma <= 0 || comma !== collapsed.lastIndexOf(',')) return '';
    var lastName = collapsed.slice(0, comma).trim();
    var rest = collapsed.slice(comma + 1).trim();
    if (!lastName || !rest) return '';
    return lastName + ', ' + rest;
  }

  function setNameHint(hintId, message, isError) {
    var hint = $('#' + hintId);
    if (!hint) return;
    hint.textContent = message || PATIENT_NAME_HINT;
    hint.classList.toggle('is-error', !!isError);
  }

  function openPatientDialog(stage) {
    if (role === 'flow') {
      toast('Flow desk is view-only. Sign in with a department account to register a patient.');
      return;
    }
    var form = $('#patientForm');
    if (!form) return;
    form.reset();
    setNameHint('npNameHint', PATIENT_NAME_HINT, false);
    var startingStage = stage && DEPTS[stage] ? stage : (DEPTS[role] ? role : 'er');
    $('#npStage').value = startingStage;
    $('#npPriority').value = 'p2';
    var dialog = $('#patientDialog');
    if (dialog && !dialog.open) dialog.showModal();
    window.setTimeout(function () { var input = $('#npName'); if (input) input.focus(); }, 30);
  }

  function fillRequestPatients(selectedId) {
    var select = $('#rqPatient');
    if (!select) return;
    var list = state.patients.slice().sort(function (a, b) {
      var aDone = isClosedStage(a.stage) ? 1 : 0;
      var bDone = isClosedStage(b.stage) ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return a.name.localeCompare(b.name);
    });
    select.innerHTML = list.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === selectedId ? ' selected' : '') + '>' +
        esc(p.name + ' · ' + p.mrn + ' · ' + deptLabel(p.stage)) + '</option>';
    }).join('');
  }

  function fillToOptions(from, preferred) {
    var to = $('#rqTo');
    if (!to) return;
    var choices = ORDER.filter(function (dept) { return dept !== from; });
    to.innerHTML = choices.map(function (dept) {
      return '<option value="' + dept + '">' + esc(DEPTS[dept].name) + '</option>';
    }).join('');
    if (preferred && preferred !== from) to.value = preferred;
    else if (choices.indexOf(NEXT_DEPT[from]) !== -1) to.value = NEXT_DEPT[from];
  }

  function formatBytes(bytes) {
    var value = Number(bytes) || 0;
    if (value < 1024) return value + ' B';
    if (value < 1024 * 1024) return Math.max(1, Math.round(value / 1024)) + ' KB';
    return (value / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function setRequestAttachError(message) {
    var error = $('#rqAttachError');
    if (!error) return;
    error.hidden = !message;
    error.textContent = message || '';
  }

  function renderRequestAttachments() {
    var list = $('#rqAttachList');
    var hint = $('#rqAttachHint');
    if (hint) {
      hint.textContent = requestAttachments.length
        ? requestAttachments.length + ' of ' + MAX_REQUEST_ATTACHMENTS + ' attached · ' + formatBytes(MAX_ATTACHMENT_BYTES) + ' max each'
        : 'Up to ' + MAX_REQUEST_ATTACHMENTS + ' files · ' + formatBytes(MAX_ATTACHMENT_BYTES) + ' each';
    }
    if (!list) return;
    list.hidden = requestAttachments.length === 0;
    list.innerHTML = requestAttachments.map(function (att, index) {
      var isImage = att.type && att.type.indexOf('image/') === 0;
      return '<div class="attach-item">' +
        '<span class="attach-thumb">' +
          (isImage ? '<img src="' + esc(att.dataUrl) + '" alt="">' : deptIcon('i-doc')) +
        '</span>' +
        '<span class="attach-item-main"><strong>' + esc(att.name) + '</strong>' +
          '<span>' + esc(formatBytes(att.size)) + ' · ' + esc(att.type || 'File') + '</span></span>' +
        '<button class="attach-remove" type="button" data-remove-request-attachment="' + index + '" aria-label="Remove ' + esc(att.name) + '">' +
          deptIcon('i-close') + '</button>' +
      '</div>';
    }).join('');
  }

  function clearRequestAttachments() {
    requestAttachments = [];
    attachmentsBusy = false;
    setRequestAttachError('');
    renderRequestAttachments();
  }

  function readFileDataUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(new Error('Could not read ' + file.name + '.')); };
      reader.readAsDataURL(file);
    });
  }

  function encodeImage(img, maxDim, quality) {
    var width = img.naturalWidth || img.width;
    var height = img.naturalHeight || img.height;
    var scale = Math.min(1, maxDim / Math.max(width, height));
    var targetW = Math.max(1, Math.round(width * scale));
    var targetH = Math.max(1, Math.round(height * scale));
    var canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    var context = canvas.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, targetW, targetH);
    context.drawImage(img, 0, 0, targetW, targetH);
    return canvas.toDataURL('image/jpeg', quality);
  }

  function prepareRequestAttachment(file) {
    return new Promise(function (resolve) {
      var isImage = file.type && file.type.indexOf('image/') === 0 && file.type !== 'image/svg+xml';
      if (!isImage) {
        if (file.size > MAX_ATTACHMENT_BYTES) {
          resolve({ error: file.name + ' is larger than ' + formatBytes(MAX_ATTACHMENT_BYTES) + '.' });
          return;
        }
        readFileDataUrl(file).then(function (dataUrl) {
          resolve({ name: file.name, type: file.type || 'application/octet-stream', size: file.size, dataUrl: dataUrl });
        }).catch(function () {
          resolve({ error: 'Could not read ' + file.name + '.' });
        });
        return;
      }
      var objectUrl = URL.createObjectURL(file);
      var image = new Image();
      image.onload = function () {
        try {
          var dataUrl = encodeImage(image, 1280, 0.78);
          if (dataUrl.length * 0.75 > MAX_ATTACHMENT_BYTES) {
            dataUrl = encodeImage(image, 960, 0.62);
          }
          URL.revokeObjectURL(objectUrl);
          if (dataUrl.length * 0.75 > MAX_ATTACHMENT_BYTES) {
            resolve({ error: file.name + ' is still too large after compression. Try a smaller image.' });
            return;
          }
          resolve({
            name: file.name.replace(/\.[^.]+$/, '') + '.jpg',
            type: 'image/jpeg',
            size: Math.round(dataUrl.length * 0.75),
            dataUrl: dataUrl
          });
        } catch (err) {
          URL.revokeObjectURL(objectUrl);
          resolve({ error: 'Could not process ' + file.name + '.' });
        }
      };
      image.onerror = function () {
        URL.revokeObjectURL(objectUrl);
        resolve({ error: 'Could not read ' + file.name + '.' });
      };
      image.src = objectUrl;
    });
  }

  function addRequestFiles(files) {
    var incoming = Array.prototype.slice.call(files || []);
    if (!incoming.length || attachmentsBusy) return;
    var slots = MAX_REQUEST_ATTACHMENTS - requestAttachments.length;
    if (slots <= 0) {
      setRequestAttachError('Remove an attachment before adding another one.');
      return;
    }
    var accepted = incoming.slice(0, slots);
    var errors = [];
    if (incoming.length > accepted.length) {
      errors.push('Only ' + MAX_REQUEST_ATTACHMENTS + ' attachments are allowed per request.');
    }
    attachmentsBusy = true;
    setRequestAttachError('Preparing attachment…');
    Promise.all(accepted.map(prepareRequestAttachment)).then(function (results) {
      results.forEach(function (result) {
        if (!result) return;
        if (result.error) errors.push(result.error);
        else requestAttachments.push(result);
      });
      attachmentsBusy = false;
      renderRequestAttachments();
      setRequestAttachError(errors.join(' '));
    }).catch(function () {
      attachmentsBusy = false;
      renderRequestAttachments();
      setRequestAttachError('Could not attach that file.');
    });
  }

  function stopCameraStream() {
    if (cameraStream) {
      cameraStream.getTracks().forEach(function (track) { track.stop(); });
      cameraStream = null;
    }
    var video = $('#cameraVideo');
    if (video) video.srcObject = null;
  }

  function openCameraDialog() {
    var input = $('#rqCameraInput');
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast('Camera is not available. Choose a photo file instead.');
      if (input) input.click();
      return;
    }
    var dialog = $('#cameraDialog');
    var video = $('#cameraVideo');
    var error = $('#cameraError');
    if (!dialog || !video) {
      if (input) input.click();
      return;
    }
    if (error) {
      error.hidden = true;
      error.textContent = '';
    }
    navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false
    }).then(function (stream) {
      cameraStream = stream;
      video.srcObject = stream;
      if (!dialog.open) dialog.showModal();
    }).catch(function () {
      toast('Camera could not be opened. Choose a photo file instead.');
      if (input) input.click();
    });
  }

  function captureCameraPhoto() {
    var video = $('#cameraVideo');
    var canvas = $('#cameraCanvas');
    var error = $('#cameraError');
    if (requestAttachments.length >= MAX_REQUEST_ATTACHMENTS) {
      if (error) {
        error.hidden = false;
        error.textContent = 'Remove an attachment before taking another photo.';
      }
      return;
    }
    if (!video || !canvas || !video.videoWidth) {
      if (error) {
        error.hidden = false;
        error.textContent = 'Camera is not ready yet. Try again in a moment.';
      }
      return;
    }
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    var context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(function (blob) {
      if (!blob) {
        if (error) {
          error.hidden = false;
          error.textContent = 'Could not capture the photo. Try again.';
        }
        return;
      }
      var file = new File([blob], 'camera-' + Date.now() + '.jpg', { type: 'image/jpeg' });
      addRequestFiles([file]);
      var dialog = $('#cameraDialog');
      if (dialog && dialog.open) dialog.close();
      stopCameraStream();
    }, 'image/jpeg', 0.9);
  }

  function canViewRequestAttachment(req) {
    return !!req && (role === 'flow' || role === req.from || role === req.to);
  }

  function openAttachmentViewer(reqId, index) {
    var req = state.requests.find(function (r) { return r.id === reqId; });
    if (!req || !canViewRequestAttachment(req)) {
      toast('You do not have access to this attachment.');
      return;
    }
    var att = (req.attachments || [])[Number(index)];
    if (!att) return;
    var title = $('#attachmentTitle');
    var sub = $('#attachmentSub');
    var viewer = $('#attachmentViewer');
    var download = $('#attachmentDownload');
    if (title) title.textContent = att.name || 'Attachment';
    if (sub) sub.textContent = deptLabel(req.from) + ' → ' + deptLabel(req.to) + ' · ' + formatBytes(att.size);
    if (viewer) {
      if (att.type && att.type.indexOf('image/') === 0) {
        viewer.innerHTML = '<img src="' + esc(att.dataUrl) + '" alt="' + esc(att.name) + '">';
      } else if (att.type === 'application/pdf') {
        viewer.innerHTML = '<iframe class="attachment-frame" title="' + esc(att.name) + '" src="' + esc(att.dataUrl) + '"></iframe>';
      } else {
        viewer.innerHTML = '<div class="attachment-file">' + deptIcon('i-doc') +
          '<p>Preview is not available for this file type. Download it to open.</p></div>';
      }
    }
    if (download) {
      download.href = att.dataUrl;
      download.download = att.name || 'attachment';
    }
    var dialog = $('#attachmentDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  function openRequestDialog(patientId, toDept, type) {
    if (role === 'flow') {
      toast('Flow desk is view-only. Sign in with a department account to send requests.');
      return;
    }
    var form = $('#requestForm');
    if (!form) return;
    if (!state.patients.length) {
      toast('Add a patient before sending a request.');
      openPatientDialog();
      return;
    }
    form.reset();
    clearRequestAttachments();
    var error = $('#requestError');
    if (error) error.hidden = true;

    var selected = patientId || (state.patients.find(function (p) { return !isClosedStage(p.stage); }) || state.patients[0] || {}).id;
    fillRequestPatients(selected);

    var fromField = $('#rqFromField');
    var fromStatic = $('#rqFromStatic');
    var fromSelect = $('#rqFrom');
    var from = role === 'flow' ? 'er' : role;
    if (role === 'flow') {
      fromField.hidden = false;
      fromStatic.hidden = true;
      fromSelect.innerHTML = ORDER.map(function (dept) {
        return '<option value="' + dept + '">' + esc(DEPTS[dept].name) + '</option>';
      }).join('');
      var patient = patientById(selected);
      if (patient && DEPTS[patient.stage]) from = patient.stage;
      fromSelect.value = from;
    } else {
      fromField.hidden = true;
      fromStatic.hidden = false;
      $('#rqFromLabel').textContent = DEPTS[role] ? DEPTS[role].name : FLOW.name;
    }

    fillToOptions(from, toDept);
    var typeSelect = $('#rqType');
    typeSelect.innerHTML = Object.keys(TYPES).map(function (key) {
      return '<option value="' + key + '">' + esc(TYPES[key]) + '</option>';
    }).join('');
    typeSelect.value = type && TYPES[type] ? type : 'clarify';
    $('#rqPriority').value = 'routine';

    var dialog = $('#requestDialog');
    if (dialog && !dialog.open) dialog.showModal();
    window.setTimeout(function () { var note = $('#rqNote'); if (note) note.focus(); }, 30);
  }

  function openMoveDialog(patientId, preferredDestination) {
    var p = patientById(patientId);
    if (!p) return;
    movePatientId = p.id;
    $('#movePatientName').textContent = p.name + ' · ' + p.mrn;
    var select = $('#mvStage');
    var destination = ORDER.filter(function (dept) { return dept !== p.stage; });
    destination.push('discharged');
    destination.push('transferred');
    select.innerHTML = destination.map(function (key) {
      return '<option value="' + key + '">' + esc(STAGES[key].name) + (isClosedStage(key) ? ' — close the visit' : '') + '</option>';
    }).join('');
    var next = NEXT_DEPT[p.stage] && destination.indexOf(NEXT_DEPT[p.stage]) !== -1 ? NEXT_DEPT[p.stage] : 'discharged';
    select.value = preferredDestination && destination.indexOf(preferredDestination) !== -1 ? preferredDestination : next;
    $('#mvReason').value = '';
    var dialog = $('#moveDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  /* ------------------------------------------------------------
     Mutations
     ------------------------------------------------------------ */
  function createRequest(patientId, from, to, type, priority, note, opts) {
    var attachments = (opts && Array.isArray(opts.attachments) ? opts.attachments : []).map(function (att) {
      return { name: att.name, type: att.type, size: att.size, dataUrl: att.dataUrl };
    });
    var req = {
      id: 'req_' + (++state.seq.request),
      patientId: patientId,
      from: from,
      to: to,
      type: type,
      priority: priority,
      status: 'new',
      note: note,
      attachments: attachments,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      events: [{ at: nowIso(), by: from, text: 'Request sent' + (attachments.length ? ' with ' + attachments.length + ' attachment' + (attachments.length === 1 ? '' : 's') : '') }]
    };
    state.requests.unshift(req);
    var patient = patientById(patientId);
    var attachmentText = attachments.length ? ' with ' + attachments.length + ' attachment' + (attachments.length === 1 ? '' : 's') : '';
    logActivity(patientId, from, deptLabel(from) + ' requested ' + (TYPES[type] || 'support') + ' from ' + deptLabel(to) + attachmentText + '.');
    notify(
      to,
      patientId,
      (opts && opts.notificationText) ||
        (deptLabel(from) + ' sent a ' + (TYPES[type] || 'request').toLowerCase() + ' request' + (patient ? ' for ' + patient.name : '') + attachmentText + '.'),
      (opts && opts.kind) || 'request',
      req.id
    );
    playNotificationSound();
    return req;
  }

  function addPatient(data) {
    var id = 'pt_' + (++state.seq.patient);
    var mrn = 'MRN-' + (state.seq.mrn++);
    var created = nowIso();
    var locations = { admitting: 'Admitting', er: 'ER · Triage', ward: 'Ward', isolation: 'Isolation Ward', opd: 'OPD', animalbite: 'Animal Bite Clinic', csr: 'CSR', lab: 'Laboratory', pharmacy: 'Pharmacy', billing: 'Billing', medrec: 'Medical Records', or: 'OR', obgyn: 'OB-GYNE' };
    var patient = blankPatient({
      id: id,
      mrn: mrn,
      name: data.name,
      age: data.age,
      sex: data.sex,
      complaint: data.complaint,
      allergies: data.allergies,
      stage: data.stage,
      priority: data.priority,
      location: locations[data.stage] || deptLabel(data.stage),
      createdAt: created
    });
    patient.er.triage = data.priority;
    markDeptCensus(patient, data.stage, created);
    if (data.stage === 'ward' || data.stage === 'isolation' || data.stage === 'or' || data.stage === 'obgyn') patient.census.admittedAt = created;
    state.patients.unshift(patient);
    logActivity(id, data.stage, 'Visit created in ' + deptLabel(data.stage) + '.');
    save();
    chartTab = 'overview';
    chartPatientId = null;
    careThreadOpen = false;
    if (!window.location.hash || window.location.hash === '#board') renderRoute();
    else window.location.hash = '#board';
    toast(patient.name + ' added to ' + deptLabel(data.stage) + '.');
    return patient;
  }

  function saveDepartment(dept, form) {
    var p = patientById(chartPatientId);
    if (!p) return;
    if (!canEdit(dept)) {
      toast('Only ' + DEPTS[dept].name + ' or the Flow desk can edit this section.');
      return;
    }
    var fd = new FormData(form);
    var stamp = nowIso();
    var notice = '';
    if (dept === 'admitting') {
      var previousCategory = p.admitting && p.admitting.caseCategory;
      var previousAdmittingStatus = p.admitting && p.admitting.status;
      var caseCategory = String(fd.get('caseCategory') || 'Medical');
      p.admitting = {
        caseCategory: caseCategory,
        admissionType: String(fd.get('admissionType') || 'ER admission'),
        attending: String(fd.get('attending') || '').trim(),
        assignment: String(fd.get('assignment') || '').trim(),
        status: String(fd.get('status') || 'For admission'),
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      if (!p.census) p.census = {};
      if (p.admitting.status === 'Admitted') {
        if (previousAdmittingStatus !== 'Admitted' || !p.census.admissionAt) p.census.admissionAt = stamp;
      } else {
        p.census.admissionAt = null;
      }
      markDeptCensus(p, 'admitting', stamp);
      if (caseCategory === 'Surgery' && previousCategory !== 'Surgery') p.census.surgeryAt = stamp;
      if (caseCategory === 'OB-GYN delivery' && previousCategory !== 'OB-GYN delivery') p.census.deliveryAt = stamp;
      logActivity(p.id, 'admitting', 'Admitting record saved — ' + p.admitting.caseCategory + ' · ' +
        p.admitting.admissionType + ' · ' + p.admitting.status +
        (p.admitting.attending ? ' · ' + p.admitting.attending : '') + '.');
    } else if (dept === 'csr') {
      p.csr = {
        requestType: String(fd.get('requestType') || 'Supplies'),
        item: String(fd.get('item') || '').trim(),
        quantity: String(fd.get('quantity') || '').trim(),
        status: String(fd.get('status') || 'Requested'),
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      markDeptCensus(p, 'csr', stamp);
      logActivity(p.id, 'csr', 'CSR record saved — ' + p.csr.requestType + ' · ' +
        p.csr.status + (p.csr.item ? ' · ' + p.csr.item : '') + '.');
    } else if (dept === 'medrec') {
      p.medrec = {
        requestType: String(fd.get('requestType') || 'Chart request'),
        requestedBy: String(fd.get('requestedBy') || '').trim(),
        status: String(fd.get('status') || 'Requested'),
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      markDeptCensus(p, 'medrec', stamp);
      logActivity(p.id, 'medrec', 'Medical Records record saved — ' + p.medrec.requestType + ' · ' +
        p.medrec.status + (p.medrec.requestedBy ? ' · ' + p.medrec.requestedBy : '') + '.');
    } else if (dept === 'er') {
      var triage = String(fd.get('triage') || 'p2');
      var disposition = String(fd.get('disposition') || 'undecided');
      p.er = {
        triage: triage,
        location: String(fd.get('location') || '').trim(),
        clinician: String(fd.get('clinician') || '').trim(),
        bp: String(fd.get('bp') || '').trim(),
        hr: String(fd.get('hr') || '').trim(),
        rr: String(fd.get('rr') || '').trim(),
        temp: String(fd.get('temp') || '').trim(),
        spo2: String(fd.get('spo2') || '').trim(),
        note: String(fd.get('note') || '').trim(),
        disposition: disposition,
        animalBite: !!fd.get('animalBite'),
        updatedAt: stamp
      };
      p.priority = triage;
      markDeptCensus(p, 'er', stamp);
      var location = String(fd.get('location') || '').trim();
      if (location && p.stage === 'er') p.location = location;
      logActivity(p.id, 'er', 'ER record saved — ' + (PRIORITIES[triage] || PRIORITIES.p3).full + ' · ' +
        (ER_DISPOSITIONS[disposition] || 'Undecided') + (fd.get('animalBite') ? ' · Animal bite' : '') + '.');
      if (p.stage === 'er') {
        if (disposition === 'admit') {
          var existingAdmission = findOpenHandoff(p.id, 'er', 'ward');
          if (existingAdmission) {
            existingAdmission.priority = p.priority === 'p1' ? 'urgent' : 'routine';
            existingAdmission.updatedAt = stamp;
            notice = 'ER record saved. Ward was already notified for admission.';
          } else {
            createRequest(
              p.id,
              'er',
              'ward',
              'handoff',
              p.priority === 'p1' ? 'urgent' : 'routine',
              'Admission requested from ER. Prepare a bed; the ER assessment can be imported once the patient arrives.',
              {
                kind: 'transfer',
                notificationText: 'ER is admitting ' + p.name + ' (' + p.mrn + '). Prepare a bed; you can import the ER assessment after transfer.'
              }
            );
            notice = 'ER record saved. Ward notified for admission.';
          }
        } else {
          var openAdmissions = state.requests.filter(function (r) {
            return r.patientId === p.id && r.from === 'er' && r.to === 'ward' &&
              r.type === 'handoff' && (r.status === 'new' || r.status === 'accepted');
          });
          if (openAdmissions.length) {
            openAdmissions.forEach(function (r) {
              r.status = 'cancelled';
              r.updatedAt = stamp;
              if (!r.events) r.events = [];
              r.events.push({ at: stamp, by: 'er', text: 'Admission request cancelled — ER disposition changed' });
            });
            notify('ward', p.id, 'ER cancelled the admission request for ' + p.name + '.', 'update', openAdmissions[0].id);
            logActivity(p.id, 'er', 'Admission request to Ward cancelled after the disposition changed.');
            notice = 'ER record saved. Ward admission request cancelled.';
          }
        }
      }
    } else if (dept === 'opd') {
      var visitType = String(fd.get('visitType') || 'consultation');
      p.opd = {
        visitType: visitType,
        clinician: String(fd.get('clinician') || '').trim(),
        bp: String(fd.get('bp') || '').trim(),
        hr: String(fd.get('hr') || '').trim(),
        temp: String(fd.get('temp') || '').trim(),
        spo2: String(fd.get('spo2') || '').trim(),
        note: String(fd.get('note') || '').trim(),
        disposition: String(fd.get('disposition') || 'close'),
        updatedAt: stamp
      };
      markDeptCensus(p, 'opd', stamp);
      logActivity(p.id, 'opd', 'OPD record saved — ' + (VISIT_LABELS[visitType] || 'Consultation') + ' · ' +
        (OPD_DISPOSITIONS[p.opd.disposition] || 'Close visit') +
        (p.opd.clinician ? ' · ' + p.opd.clinician : '') + '.');
    } else if (dept === 'animalbite') {
      p.animalbite = {
        animal: String(fd.get('animal') || '').trim(),
        site: String(fd.get('site') || '').trim(),
        category: String(fd.get('category') || 'II'),
        treatment: String(fd.get('treatment') || 'Wound care'),
        rabiesStatus: String(fd.get('rabiesStatus') || 'For vaccination'),
        tetanus: String(fd.get('tetanus') || '').trim(),
        status: String(fd.get('status') || 'For vaccination'),
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      markDeptCensus(p, 'animalbite', stamp);
      logActivity(p.id, 'animalbite', 'Animal Bite Clinic record saved — ' +
        (p.animalbite.animal ? p.animalbite.animal + ' bite · ' : '') +
        'Category ' + p.animalbite.category + ' · ' + p.animalbite.status + '.');
    } else if (dept === 'or') {
      var caseType = String(fd.get('caseType') || 'surgery');
      p.or = {
        caseType: caseType,
        procedure: String(fd.get('procedure') || '').trim(),
        surgeon: String(fd.get('surgeon') || '').trim(),
        room: String(fd.get('room') || '').trim(),
        anesthesia: String(fd.get('anesthesia') || '').trim(),
        status: String(fd.get('status') || 'Scheduled'),
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      markDeptCensus(p, 'or', stamp);
      if (caseType === 'surgery') p.census.surgeryAt = stamp;
      if (caseType === 'delivery') p.census.deliveryAt = stamp;
      logActivity(p.id, 'or', 'OR record saved — ' + (CASE_LABELS[caseType] || 'OR case') + ' · ' +
        p.or.status + (p.or.procedure ? ' · ' + p.or.procedure : '') + '.');
    } else if (dept === 'obgyn') {
      var obgynCaseType = String(fd.get('caseType') || 'prenatal');
      p.obgyn = {
        caseType: obgynCaseType,
        status: String(fd.get('status') || 'Stable'),
        gravida: String(fd.get('gravida') || '').trim(),
        para: String(fd.get('para') || '').trim(),
        edc: String(fd.get('edc') || '').trim(),
        clinician: String(fd.get('clinician') || '').trim(),
        babyOutcome: String(fd.get('babyOutcome') || '').trim(),
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      markDeptCensus(p, 'obgyn', stamp);
      if (obgynCaseType === 'delivery' || p.obgyn.status === 'Delivered') p.census.deliveryAt = stamp;
      logActivity(p.id, 'obgyn', 'OB-GYNE record saved — ' + (OBGYN_CASE_LABELS[obgynCaseType] || 'OB-GYNE') + ' · ' +
        p.obgyn.status + (p.obgyn.clinician ? ' · ' + p.obgyn.clinician : '') + '.');
    } else if (dept === 'lab') {
      p.lab = {
        tests: String(fd.get('tests') || '').trim(),
        specimen: String(fd.get('specimen') || '').trim(),
        requestedBy: String(fd.get('requestedBy') || '').trim(),
        status: String(fd.get('status') || 'Requested'),
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      markDeptCensus(p, 'lab', stamp);
      var labTestCount = String(p.lab.tests || '').split('\n').filter(function (line) { return line.trim(); }).length;
      logActivity(p.id, 'lab', 'Laboratory record saved — ' + p.lab.status +
        (labTestCount ? ' · ' + labTestCount + ' test' + (labTestCount === 1 ? '' : 's') : '') + '.');
    } else if (dept === 'ward') {
      var previousErImport = p.ward.erImport || '';
      var previousErImportedAt = p.ward.erImportedAt || null;
      var previousSurgery = !!p.ward.surgeryDone;
      var previousDelivery = !!p.ward.deliveryDone;
      var erImportValue = fd.get('erImport');
      p.ward = {
        bed: String(fd.get('bed') || '').trim(),
        consultant: String(fd.get('consultant') || '').trim(),
        diagnosis: String(fd.get('diagnosis') || '').trim(),
        allergies: String(fd.get('allergies') || '').trim(),
        note: String(fd.get('note') || '').trim(),
        precautions: fd.getAll('precautions').map(String),
        erImport: erImportValue !== null ? String(erImportValue).trim() : previousErImport,
        erImportedAt: previousErImportedAt,
        surgeryDone: !!fd.get('surgeryDone'),
        deliveryDone: !!fd.get('deliveryDone'),
        updatedAt: stamp
      };
      if (p.ward.bed && p.stage !== 'er' && !isClosedStage(p.stage)) p.location = 'Ward · ' + p.ward.bed;
      if (p.ward.allergies) p.allergies = p.ward.allergies;
      if (p.stage === 'ward') markDeptCensus(p, 'ward', stamp);
      if (p.ward.surgeryDone && !previousSurgery) p.census.surgeryAt = stamp;
      if (p.ward.deliveryDone && !previousDelivery) p.census.deliveryAt = stamp;
      logActivity(p.id, 'ward', 'Ward record saved — ' + (p.ward.bed ? 'Bed ' + p.ward.bed : 'No bed') +
        (p.ward.consultant ? ' · ' + p.ward.consultant : '') + '.');
      var handoffResult = null;
      if (p.stage === 'ward' && role === 'ward' && cameFromEr(p) &&
        (findOpenHandoff(p.id, 'er', 'ward') || (!p.ward.erImportedAt && hasErInfo(p)))) {
        handoffResult = finalizeErHandoff(p, 'save');
      }
      if (handoffResult && (handoffResult.imported || handoffResult.closed)) {
        var handoffParts = [];
        if (handoffResult.imported) handoffParts.push('ER information imported');
        if (handoffResult.closed) handoffParts.push('ER handoff closed');
        notice = 'Ward record saved. ' + handoffParts.join(' and ') + '.';
      }
    } else if (dept === 'isolation') {
      p.isolation = {
        reason: String(fd.get('reason') || '').trim(),
        isolationType: String(fd.get('isolationType') || 'Contact'),
        room: String(fd.get('room') || '').trim(),
        consultant: String(fd.get('consultant') || '').trim(),
        precautions: fd.getAll('precautions').map(String),
        status: String(fd.get('status') || 'Monitoring'),
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      if (p.isolation.room && p.stage === 'isolation') p.location = 'Isolation · ' + p.isolation.room;
      if (!p.census) p.census = {};
      if (p.stage === 'isolation') markDeptCensus(p, 'isolation', stamp);
      logActivity(p.id, 'isolation', 'Isolation Ward record saved — ' + p.isolation.isolationType +
        ' · ' + p.isolation.status + (p.isolation.room ? ' · ' + p.isolation.room : '') + '.');
    } else if (dept === 'pharmacy') {
      var pharmacyStatus = String(fd.get('status') || 'Pending review');
      p.pharmacy = {
        orders: String(fd.get('orders') || '').trim(),
        status: pharmacyStatus,
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      markDeptCensus(p, 'pharmacy', stamp);
      var pharmacyLineCount = ordersOf(p).length;
      logActivity(p.id, 'pharmacy', 'Pharmacy record saved — ' + pharmacyStatus +
        (pharmacyLineCount ? ' · ' + pharmacyLineCount + ' medication line' + (pharmacyLineCount === 1 ? '' : 's') : '') + '.');
    } else if (dept === 'billing') {
      var billingStatus = String(fd.get('status') || 'For review');
      p.billing = {
        coverage: String(fd.get('coverage') || 'Self-pay'),
        philhealth: String(fd.get('philhealth') || '').trim(),
        hmo: String(fd.get('hmo') || '').trim(),
        running: number(fd.get('running')),
        deposit: number(fd.get('deposit')),
        status: billingStatus,
        note: String(fd.get('note') || '').trim(),
        updatedAt: stamp
      };
      markDeptCensus(p, 'billing', stamp);
      logActivity(p.id, 'billing', 'Billing record saved — ' + billingStatus +
        ' · Balance ' + money(balanceOf(p)) + '.');
    }
    p.updatedAt = stamp;
    chartTab = 'overview';
    careThreadOpen = false;
    save();
    render();
    toast(notice || (DEPTS[dept].name + ' record saved.'));
  }

  function handleRequestAction(reqId, action) {
    if (role === 'flow') {
      toast('Flow desk is view-only. Sign in with a department account to act on requests.');
      return;
    }
    var req = state.requests.find(function (r) { return r.id === reqId; });
    if (!req) return;
    var recipient = req.to === role;
    var sender = req.from === role;

    if (action === 'cancel' && !sender) {
      toast('Only the sending department can cancel this request.');
      return;
    }
    if (action !== 'cancel' && !recipient) {
      toast('This request belongs to ' + deptLabel(req.to) + '. Switch roles to act on it.');
      return;
    }
    if (action === 'decline' && !window.confirm('Decline this request? The sending department will see that it was declined.')) return;
    if (action === 'cancel' && !window.confirm('Cancel this request?')) return;

    var completedByName = '';
    if (action === 'done') {
      var enteredName = window.prompt('Who completed this request? Enter the name.', '');
      if (enteredName === null) return;
      completedByName = enteredName.trim();
      if (!completedByName) {
        toast('Enter the name of the person who completed the request.');
        return;
      }
    }

    var actorName = role === 'flow' ? 'Flow desk' : roleName(role);
    var stamp = nowIso();
    if (action === 'accept') req.status = 'accepted';
    else if (action === 'decline') req.status = 'declined';
    else if (action === 'done') req.status = 'done';
    else if (action === 'cancel') req.status = 'cancelled';
    else return;

    req.updatedAt = stamp;
    if (action === 'done') {
      req.completedByName = completedByName;
      req.completedAt = stamp;
      req.completedByDept = role;
      var requestPatient = patientById(req.patientId);
      if (requestPatient) markDeptCensus(requestPatient, req.to, stamp);
    }
    if (!req.events) req.events = [];
    req.events.push({
      at: stamp,
      by: role === 'flow' ? req.to : role,
      text: action === 'done'
        ? 'Completed by ' + completedByName + ' (' + actorName + ')'
        : (ACTOR_VERB[action] ? ACTOR_VERB[action].charAt(0).toUpperCase() + ACTOR_VERB[action].slice(1) : 'Updated') + ' by ' + actorName
    });
    logActivity(req.patientId, role === 'flow' ? req.to : role,
      actorName + ' ' + (ACTOR_VERB[action] || 'updated') + ' ' + deptLabel(req.from) + ' → ' + deptLabel(req.to) + ' request (' + (TYPES[req.type] || 'request') + ')' +
      (completedByName ? ' — done by ' + completedByName : '') + '.');

    if (action === 'decline') {
      var declinedPatient = patientById(req.patientId);
      notify(
        req.from,
        req.patientId,
        actorName + ' declined the ' + (TYPES[req.type] || 'request').toLowerCase() + ' request' +
          (declinedPatient ? ' for ' + declinedPatient.name : '') + '.',
        'update',
        req.id
      );
    }

    save();
    render();
    toast('Request ' + (ACTOR_VERB[action] || 'updated') + '.');
  }

  function movePatient(destination, reason) {
    var p = patientById(movePatientId);
    if (!p) return;
    if (!canMove(p)) {
      toast('You can only move a patient from your own stage, or use the Flow desk.');
      return;
    }
    if (!STAGES[destination] || destination === p.stage) {
      toast('Choose a different destination.');
      return;
    }
    if (isClosedStage(destination) && p.billing && p.billing.status !== 'Cleared') {
      if (!window.confirm('Close this visit while the bill is still marked “' + p.billing.status + '”? Continue anyway?')) return;
    }
    var old = p.stage;
    var stamp = nowIso();
    var fromDept = DEPTS[old] ? old : (DEPTS[role] ? role : 'er');
    if (DEPTS[destination]) p.lastTransfer = { from: old, to: destination, at: stamp };
    p.stage = destination;
    p.stageSince = stamp;
    p.updatedAt = stamp;
    if (isClosedStage(destination)) {
      var transferredOut = destination === 'transferred';
      p.location = transferredOut ? 'Transferred' : 'Discharged';
      if (!p.census) p.census = {};
      if (transferredOut) p.census.transferredAt = stamp;
      else p.census.dischargedAt = stamp;
      var openRequests = state.requests.filter(function (r) {
        return r.patientId === p.id && (r.status === 'new' || r.status === 'accepted');
      });
      openRequests.forEach(function (r) {
        r.status = 'cancelled';
        r.updatedAt = stamp;
        if (!r.events) r.events = [];
        r.events.push({ at: stamp, by: 'flow', text: 'Closed automatically when the visit ended' });
      });
      if (openRequests.length) {
        logActivity(p.id, 'flow', openRequests.length + ' open request' + (openRequests.length === 1 ? '' : 's') + ' closed when the visit ended.');
      }
      logActivity(p.id, old, 'Visit closed. Patient ' + (transferredOut ? 'transferred' : 'discharged') + ' from ' + deptLabel(old) + '.');
    } else {
      if (destination === 'opd') p.location = 'OPD';
      if (destination === 'er') p.location = 'ER · Triage';
      if (destination === 'admitting') p.location = 'Admitting';
      if (destination === 'isolation') p.location = 'Isolation Ward';
      if (destination === 'animalbite') p.location = 'Animal Bite Clinic';
      if (destination === 'csr') p.location = 'CSR';
      if (destination === 'medrec') p.location = 'Medical Records';
      if (destination === 'or') p.location = 'OR';
      if (destination === 'obgyn') p.location = 'OB-GYNE';
      if (destination === 'lab') p.location = 'Laboratory';
      if (destination === 'ward') p.location = p.ward && p.ward.bed ? 'Ward · ' + p.ward.bed : 'Ward';
      if (destination === 'pharmacy' && !p.location) p.location = 'Pharmacy';
      if (destination === 'billing' && !p.location) p.location = 'Billing';
      markDeptCensus(p, destination, stamp);
      if (destination === 'ward' || destination === 'isolation' || destination === 'or' || destination === 'obgyn') {
        if (isClosedStage(old) || !p.census.admittedAt) p.census.admittedAt = stamp;
        p.census.dischargedAt = null;
        p.census.transferredAt = null;
      }
      logActivity(p.id, old, 'Moved from ' + deptLabel(old) + ' to ' + deptLabel(destination) + '.');
      var arrivalNotification = 'Patient transferred from ' + deptLabel(old) + ': ' + p.name + ' (' + p.mrn + '). Please receive and accept the handoff.' +
        (destination === 'ward' && old === 'er' ? ' Open the Ward record to import the ER information.' : '');
      var existingHandoff = findOpenHandoff(p.id, fromDept, destination);
      if (existingHandoff) {
        existingHandoff.updatedAt = stamp;
        existingHandoff.priority = p.priority === 'p1' ? 'urgent' : 'routine';
        existingHandoff.note = existingHandoff.note + '\nTransferred: ' + (reason || ('Patient moved from ' + deptLabel(old) + ' to ' + deptLabel(destination) + '.'));
        if (!existingHandoff.events) existingHandoff.events = [];
        existingHandoff.events.push({ at: stamp, by: fromDept, text: 'Patient transferred — please receive and import the handoff' });
        notify(destination, p.id, arrivalNotification, 'transfer', existingHandoff.id);
        playNotificationSound();
      } else {
        createRequest(
          p.id,
          fromDept,
          destination,
          'handoff',
          p.priority === 'p1' ? 'urgent' : 'routine',
          reason || ('Handoff from ' + deptLabel(old) + ' to ' + deptLabel(destination) + '. Please acknowledge and continue care.'),
          { kind: 'transfer', notificationText: arrivalNotification }
        );
      }
    }
    if (isClosedStage(destination)) playNotificationSound();
    save();
    var dialog = $('#moveDialog');
    if (dialog && dialog.open) dialog.close();
    chartTab = 'overview';
    careThreadOpen = false;
    render();
    toast(destination === 'discharged'
      ? p.name + ' discharged. Visit closed.'
      : destination === 'transferred'
        ? p.name + ' transferred. Visit closed.'
        : p.name + ' moved to ' + deptLabel(destination) + ' — ' + deptLabel(destination) + ' notified.');
  }

  function collectPatientBundle(p) {
    return {
      requests: state.requests.filter(function (r) { return r.patientId === p.id; }),
      notifications: state.notifications.filter(function (n) { return n.patientId === p.id; }),
      activity: state.activity.filter(function (a) { return a.patientId === p.id; })
    };
  }

  function movePatientToTrash(p, by) {
    var actor = by || role;
    logActivity(p.id, actor, 'Moved to Trash by ' + roleName(actor) + '.');
    var bundle = collectPatientBundle(p);
    var entry = {
      id: 'trash_' + (++state.seq.trash),
      patient: p,
      requests: bundle.requests,
      notifications: bundle.notifications,
      activity: bundle.activity,
      deletedAt: nowIso(),
      deletedBy: by || role
    };
    state.trash.unshift(entry);
    state.patients = state.patients.filter(function (x) { return x.id !== p.id; });
    state.requests = state.requests.filter(function (r) { return r.patientId !== p.id; });
    state.notifications = state.notifications.filter(function (n) { return n.patientId !== p.id; });
    state.activity = state.activity.filter(function (a) { return a.patientId !== p.id; });
    return entry;
  }

  function trashDaysLeft(item) {
    var expires = new Date(item.deletedAt).getTime() + TRASH_TTL_MS;
    return Math.max(0, Math.ceil((expires - Date.now()) / 86400000));
  }

  function renderTrashCount() {
    var el = $('#trashCount');
    if (!el) return;
    el.textContent = state.trash.length;
    el.hidden = state.trash.length === 0;
  }

  function renderTrashList() {
    var target = $('#trashList');
    if (!target) return;
    var sub = $('#trashSub');
    if (sub) {
      sub.textContent = state.trash.length
        ? state.trash.length + ' deleted patient' + (state.trash.length === 1 ? '' : 's') + ' · auto-delete after 30 days' + (role === 'flow' ? ' · view only' : '')
        : 'Deleted patients are kept here for 30 days.';
    }
    var empty = $('#emptyTrashBtn');
    if (empty) {
      empty.hidden = role === 'flow';
      empty.disabled = role === 'flow' || state.trash.length === 0;
    }
    if (!state.trash.length) {
      target.innerHTML = '<div class="trash-empty">' + deptIcon('i-trash') +
        '<p>Trash is empty.</p></div>';
      return;
    }
    var list = state.trash.slice().sort(function (a, b) {
      return new Date(b.deletedAt) - new Date(a.deletedAt);
    });
    target.innerHTML = list.map(function (item) {
      var p = item.patient;
      var days = trashDaysLeft(item);
      var expiry = days === 0 ? 'Deletes today' : 'Auto-deletes in ' + days + ' day' + (days === 1 ? '' : 's');
      var deletedBy = ROLES[item.deletedBy] ? deptLabel(item.deletedBy) : 'System';
      return '<article class="trash-item">' +
        '<div class="trash-item-main">' +
          '<span class="discharge-avatar" aria-hidden="true">' + esc(initials(p.name)) + '</span>' +
          '<div><strong>' + esc(p.name) + '</strong>' +
            '<span>' + esc(p.mrn) + ' · ' + esc(deptLabel(p.stage)) + ' · deleted ' + esc(timeAgo(item.deletedAt)) + ' by ' + esc(deletedBy) + '</span></div>' +
        '</div>' +
        '<span class="trash-expiry' + (days <= 3 ? ' soon' : '') + '">' + esc(expiry) + '</span>' +
        (role !== 'flow' ? '<div class="trash-actions">' +
          '<button class="btn btn-success btn-sm" type="button" data-restore-trash="' + esc(item.id) + '">Restore</button>' +
          '<button class="btn btn-danger-soft btn-sm" type="button" data-permanent-trash="' + esc(item.id) + '">Delete permanently</button>' +
        '</div>' : '') +
      '</article>';
    }).join('');
  }

  function purgeExpiredTrash(showToast) {
    var removed = purgeTrashData(state);
    if (!removed) return 0;
    save();
    renderTrashCount();
    var dialog = $('#trashDialog');
    if (dialog && dialog.open) renderTrashList();
    if (showToast) {
      toast(removed + ' expired Trash item' + (removed === 1 ? '' : 's') + ' permanently deleted.');
    }
    return removed;
  }

  function openTrashDialog() {
    purgeExpiredTrash(false);
    renderTrashList();
    renderTrashCount();
    var dialog = $('#trashDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  function restoreTrashEntry(id) {
    if (role === 'flow') {
      toast('Flow desk is view-only. Sign in with a department account to restore Trash items.');
      return;
    }
    var entry = state.trash.find(function (item) { return item.id === id; });
    if (!entry) return;
    var p = entry.patient;
    if (!patientById(p.id)) state.patients.unshift(p);
    function mergeById(target, items) {
      (items || []).forEach(function (item) {
        if (!target.some(function (existing) { return existing.id === item.id; })) target.unshift(item);
      });
    }
    mergeById(state.requests, entry.requests);
    mergeById(state.notifications, entry.notifications);
    mergeById(state.activity, entry.activity);
    logActivity(p.id, role, 'Restored from Trash by ' + roleName(role) + '.');
    state.trash = state.trash.filter(function (item) { return item.id !== id; });
    save();
    render();
    toast(p.name + ' restored from Trash.');
  }

  function permanentlyDeleteTrashEntry(id) {
    if (role === 'flow') {
      toast('Flow desk is view-only. Sign in with a department account to manage Trash.');
      return;
    }
    var entry = state.trash.find(function (item) { return item.id === id; });
    if (!entry) return;
    if (!window.confirm('Permanently delete ' + entry.patient.name + ' and all records kept in Trash? This cannot be undone.')) return;
    state.trash = state.trash.filter(function (item) { return item.id !== id; });
    save();
    renderTrashCount();
    renderTrashList();
    toast(entry.patient.name + ' permanently deleted.');
  }

  function emptyTrash() {
    if (role === 'flow') {
      toast('Flow desk is view-only. Sign in with a department account to manage Trash.');
      return;
    }
    if (!state.trash.length) return;
    if (!window.confirm('Permanently delete all ' + state.trash.length + ' Trash item' + (state.trash.length === 1 ? '' : 's') + '? This cannot be undone.')) return;
    state.trash = [];
    save();
    renderTrashCount();
    renderTrashList();
    toast('Trash emptied.');
  }

  function openPatientInfoDialog(patientId) {
    var p = patientById(patientId);
    if (!p) return;
    if (!canEditPatientInfo()) {
      toast('Sign in with a department account to edit patient information.');
      return;
    }
    patientInfoId = p.id;
    setNameHint('piNameHint', PATIENT_NAME_HINT, false);
    var mrn = $('#piMrn');
    if (mrn) mrn.textContent = p.mrn;
    $('#piName').value = p.name || '';
    $('#piAge').value = p.age === '' || p.age == null ? '' : p.age;
    var sex = $('#piSex');
    sex.value = ['F', 'M', 'Other'].indexOf(p.sex) !== -1 ? p.sex : 'F';
    $('#piPriority').value = PRIORITIES[p.priority] ? p.priority : 'p3';
    $('#piComplaint').value = p.complaint || '';
    $('#piAllergies').value = p.allergies || '';
    var dialog = $('#patientInfoDialog');
    if (dialog && !dialog.open) dialog.showModal();
    window.setTimeout(function () { var name = $('#piName'); if (name) name.focus(); }, 30);
  }

  function savePatientInfo(patientId, form) {
    var p = patientById(patientId);
    if (!p || !canEditPatientInfo()) {
      toast('You do not have permission to edit patient information.');
      return;
    }
    var fd = new FormData(form);
    var name = normalizePatientName(fd.get('name'));
    if (!name) {
      setNameHint('piNameHint', PATIENT_NAME_ERROR, true);
      toast(PATIENT_NAME_ERROR);
      var nameInput = $('#piName');
      if (nameInput) nameInput.focus();
      return;
    }
    setNameHint('piNameHint', PATIENT_NAME_HINT, false);
    var oldAllergies = p.allergies || '';
    p.name = name;
    p.age = String(fd.get('age') || '').trim();
    p.sex = String(fd.get('sex') || 'F');
    p.priority = PRIORITIES[String(fd.get('priority') || 'p3')] ? String(fd.get('priority')) : 'p3';
    p.complaint = String(fd.get('complaint') || '').trim();
    p.allergies = String(fd.get('allergies') || '').trim();
    if (p.ward && (!p.ward.allergies || p.ward.allergies === oldAllergies || /^none/i.test(p.ward.allergies))) {
      p.ward.allergies = p.allergies;
    }
    p.updatedAt = nowIso();
    logActivity(p.id, role === 'flow' ? 'flow' : role, 'Patient information updated.');
    save();
    var dialog = $('#patientInfoDialog');
    if (dialog && dialog.open) dialog.close();
    render();
    toast('Patient information updated.');
  }

  function openDeleteDialog(patientId) {
    var p = patientById(patientId);
    if (!p) return;
    if (!canDeletePatient(p)) {
      toast('Switch to the Flow desk or the owning department to move this patient to Trash.');
      return;
    }
    deletePatientId = p.id;
    var name = $('#deletePatientName');
    if (name) name.textContent = p.name + ' · ' + p.mrn;
    var dialog = $('#deleteDialog');
    if (dialog && !dialog.open) dialog.showModal();
  }

  function deletePatient(patientId) {
    var p = patientById(patientId);
    if (!p) return;
    if (!canDeletePatient(p)) {
      toast('You do not have permission to move this patient to Trash.');
      return;
    }
    var name = p.name;
    movePatientToTrash(p, role);
    save();
    var dialog = $('#deleteDialog');
    if (dialog && dialog.open) dialog.close();
    chartPatientId = null;
    chartTab = 'overview';
    if (currentRoute.view === 'patient' && currentRoute.id === p.id) {
      if (String(window.location.hash).indexOf('#patient/') === 0) window.location.hash = '#board';
      else renderRoute();
    } else {
      render();
    }
    toast(name + ' moved to Trash.');
  }

  /* ------------------------------------------------------------
     Events
     ------------------------------------------------------------ */
  /* ------------------------------------------------------------
     Supabase auth + shared workspace
     ------------------------------------------------------------ */
  function showAuthGate(message) {
    var gate = $('#authGate');
    var error = $('#loginError');
    var loginForm = $('#loginForm');
    var registerForm = $('#registerHospitalForm');
    var resetForm = $('#resetPasswordForm');
    var resetFields = $('#resetCodeFields');
    if (gate) gate.hidden = false;
    if (loginForm) loginForm.hidden = false;
    if (registerForm) registerForm.hidden = true;
    if (resetForm) resetForm.hidden = true;
    if (resetFields) resetFields.hidden = true;
    if (error) {
      error.hidden = !message;
      error.textContent = message || '';
    }
    var password = $('#loginPassword');
    if (password) password.value = '';
  }

  function hideAuthGate() {
    var gate = $('#authGate');
    if (gate) gate.hidden = true;
  }

  async function loadWorkspaceState() {
    var result = await supabaseClient.rpc('get_workspace_state', { p_role: role });
    if (result.error) throw new Error(result.error.message || 'Could not load the shared workspace.');
    state = normalizeState(result.data) || emptyState();
    if (purgeTrashData(state)) save();
    remoteReady = true;
  }

  async function refreshWorkspaceFromServer(showToast) {
    if (!supabaseClient || !currentHospitalId) return;
    var result = await supabaseClient.rpc('get_workspace_state', { p_role: role });
    if (result.error || !result.data) return;
    var incoming = normalizeState(result.data);
    if (!incoming) return;
    var next = savePending ? mergeWorkspace(state, incoming) : incoming;
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    var previousNotifications = (state.notifications || []).map(function (n) {
      return { id: n.id };
    });
    state = next;
    render();
    announceNewNotifications(previousNotifications);
    if (showToast) toast('Workspace updated by another department.');
  }

  function subscribeWorkspace() {
    if (!supabaseClient || workspaceChannel) return;
    workspaceChannel = supabaseClient.channel('workspace-revisions-' + currentHospitalId)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'workspace_revisions',
        filter: 'hospital_id=eq.' + currentHospitalId
      }, function () {
        if (!remoteReady) return;
        refreshWorkspaceFromServer(true);
      })
      .subscribe();
  }

  async function createDepartmentAccount(email, password, department, hospitalId) {
    var response = await fetch(SUPABASE_URL + '/auth/v1/signup', {
      method: 'POST',
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: 'Bearer ' + SUPABASE_ANON_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: email,
        password: password,
        data: { department: department, hospital_id: hospitalId }
      })
    });
    var data = await response.json().catch(function () { return {}; });
    if (!response.ok) {
      throw new Error(data.msg || data.message || data.error_description || 'Could not create account for ' + department + '.');
    }
    return data;
  }

  function openPasswordDialog(isRecovery) {
    recoveryMode = !!isRecovery;
    var dialog = $('#passwordDialog');
    var form = $('#passwordForm');
    var title = $('#passwordDialogTitle');
    var submit = $('#passwordSubmit');
    var error = $('#passwordError');
    var codeStatus = $('#passwordCodeStatus');
    var sendCode = $('#sendPasswordCodeBtn');
    var emailLabel = $('#passwordEmailLabel');
    if (!dialog || !form) return;
    form.reset();
    if (title) title.textContent = recoveryMode ? 'Set new password' : 'Change password';
    if (submit) submit.textContent = recoveryMode ? 'Set password' : 'Update password';
    if (error) { error.hidden = true; error.textContent = ''; }
    if (codeStatus) { codeStatus.hidden = true; codeStatus.textContent = ''; }
    if (sendCode) { sendCode.disabled = false; sendCode.textContent = 'Send code to email'; }
    if (emailLabel) emailLabel.textContent = currentUserEmail || 'your registered email';
    if (!dialog.open) dialog.showModal();
    $('#newPassword').focus();
  }

  async function bootSession(session) {
    if (!session) {
      showAuthGate('');
      return;
    }
    var profileResult = await supabaseClient.from('profiles')
      .select('department,email,is_developer,hospital_id')
      .eq('id', session.user.id)
      .single();
    var profileDepartment = profileResult.data && profileResult.data.department;
    if (profileResult.error || !profileResult.data || !ROLES[profileDepartment] || !profileResult.data.hospital_id) {
      await supabaseClient.auth.signOut();
      showAuthGate('This account is not linked to a hospital department.');
      return;
    }
    currentProfile = profileResult.data;
    currentUserEmail = session.user.email || profileResult.data.email || '';
    currentHospitalId = profileResult.data.hospital_id;
    if (profileResult.data.is_developer) {
      var savedDeveloperRole = null;
      try { savedDeveloperRole = sessionStorage.getItem('careflow-developer-role'); } catch (err) { /* ignore */ }
      role = savedDeveloperRole && ROLES[savedDeveloperRole] ? savedDeveloperRole : profileDepartment;
    } else {
      role = profileDepartment;
    }
    await loadWorkspaceState();
    renderNotificationStack(false);
    hideAuthGate();
    renderRole();
    renderRoute();
    subscribeWorkspace();
  }

  function initAuth() {
    if (!supabaseClient) {
      showAuthGate('Authentication could not start. Check the connection and reload.');
      return;
    }
    supabaseClient.auth.getSession().then(function (result) {
      bootSession(result.data && result.data.session);
    }).catch(function () {
      showAuthGate('Could not check your session. Reload and try again.');
    });
    supabaseClient.auth.onAuthStateChange(function (event) {
      if (event === 'SIGNED_OUT') {
        remoteReady = false;
        currentProfile = null;
        currentUserEmail = '';
        currentHospitalId = null;
        state = emptyState();
        role = 'admitting';
        clearNotificationStack();
        renderRole();
        showAuthGate('');
      } else if (event === 'PASSWORD_RECOVERY') {
        bootSession(session).then(function () {
          openPasswordDialog(true);
        }).catch(function () {
          showAuthGate('Could not start password recovery. Request a new reset link.');
        });
      }
    });
  }

  function bindEvents() {
    var loginForm = $('#loginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        ensureAudioContext();
        if (!supabaseClient) return;
        var error = $('#loginError');
        var submit = $('#loginSubmit');
        var email = $('#loginEmail').value.trim();
        var password = $('#loginPassword').value;
        if (error) { error.hidden = true; error.textContent = ''; }
        if (submit) {
          submit.disabled = true;
          submit.textContent = 'Signing in…';
        }
        var result = await supabaseClient.auth.signInWithPassword({ email: email, password: password });
        if (result.error) {
          if (error) {
            error.hidden = false;
            error.textContent = 'Sign in failed. Check the department email and password.';
          }
          if (submit) {
            submit.disabled = false;
            submit.textContent = 'Sign in';
          }
          return;
        }
        try {
          await bootSession(result.data.session);
        } catch (err) {
          if (error) {
            error.hidden = false;
            error.textContent = err.message || 'Could not open the shared workspace.';
          }
        } finally {
          if (submit) {
            submit.disabled = false;
            submit.textContent = 'Sign in';
          }
        }
      });
    }

    var showRegisterBtn = $('#showRegisterBtn');
    var showLoginBtn = $('#showLoginBtn');
    var registerForm = $('#registerHospitalForm');
    if (showRegisterBtn && registerForm && loginForm) {
      showRegisterBtn.addEventListener('click', function () {
        loginForm.hidden = true;
        registerForm.hidden = false;
        $('#resetPasswordForm').hidden = true;
        $('#registerHospitalName').focus();
      });
    }
    if (showLoginBtn && registerForm && loginForm) {
      showLoginBtn.addEventListener('click', function () {
        registerForm.hidden = true;
        loginForm.hidden = false;
        $('#resetPasswordForm').hidden = true;
        $('#loginEmail').focus();
      });
    }
    if (registerForm) {
      registerForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        ensureAudioContext();
        if (!supabaseClient) return;
        var error = $('#registerError');
        var status = $('#registerStatus');
        var submit = $('#registerSubmit');
        var hospitalName = $('#registerHospitalName').value.trim();
        var email = $('#registerEmail').value.trim();
        var password = $('#registerPassword').value;
        var departments = ['opd', 'er', 'admitting', 'ward', 'isolation', 'animalbite', 'csr', 'pharmacy', 'lab', 'billing', 'medrec'];
        var departmentAccounts = departments.map(function (key) {
          return {
            department: key,
            email: $('#regEmail-' + key).value.trim(),
            password: $('#regPassword-' + key).value
          };
        });
        if (error) { error.hidden = true; error.textContent = ''; }
        if (status) { status.hidden = true; status.textContent = ''; }
        if (!hospitalName || !email || !password) return;
        if (password.length < 8) {
          if (error) { error.hidden = false; error.textContent = 'The Flow main password must be at least 8 characters.'; }
          return;
        }
        var allEmails = [email.toLowerCase()].concat(departmentAccounts.map(function (a) { return a.email.toLowerCase(); }));
        if (allEmails.some(function (value) { return !value; })) {
          if (error) { error.hidden = false; error.textContent = 'Enter an email for the Flow account and every department.'; }
          return;
        }
        if (new Set(allEmails).size !== allEmails.length) {
          if (error) { error.hidden = false; error.textContent = 'Each account must use a different email address.'; }
          return;
        }
        if (departmentAccounts.some(function (a) { return a.password.length < 8; })) {
          if (error) { error.hidden = false; error.textContent = 'Every department password must be at least 8 characters.'; }
          return;
        }
        if (submit) {
          submit.disabled = true;
          submit.textContent = 'Creating hospital and accounts…';
        }
        var result = await supabaseClient.auth.signUp({
          email: email,
          password: password,
          options: { data: { hospital_name: hospitalName } }
        });
        if (result.error) {
          if (error) {
            error.hidden = false;
            error.textContent = result.error.message;
          }
        } else if (result.data.session) {
          var profileResult = await supabaseClient.from('profiles')
            .select('hospital_id')
            .eq('id', result.data.session.user.id)
            .single();
          var hospitalId = profileResult.data && profileResult.data.hospital_id;
          if (profileResult.error || !hospitalId) {
            if (error) {
              error.hidden = false;
              error.textContent = 'Hospital was created, but its workspace could not be linked.';
            }
          } else {
            var failures = [];
            for (var i = 0; i < departmentAccounts.length; i += 1) {
              var account = departmentAccounts[i];
              try {
                await createDepartmentAccount(account.email, account.password, account.department, hospitalId);
              } catch (err) {
                failures.push(DEPTS[account.department].short + ': ' + err.message);
              }
            }
            if (failures.length) {
              if (error) {
                error.hidden = false;
                error.textContent = 'Hospital created, but some department accounts failed — ' + failures.join(' · ');
              }
            }
            await bootSession(result.data.session);
            if (!failures.length) {
              toast('Hospital and all department accounts created.');
              registerForm.reset();
            }
          }
        } else {
          if (status) {
            status.hidden = false;
            status.textContent = 'Hospital registered. Check the Flow desk email to confirm, then sign in.';
          }
          registerForm.reset();
        }
        if (submit) {
          submit.disabled = false;
          submit.textContent = 'Create hospital';
        }
      });
    }

    var resetForm = $('#resetPasswordForm');
    var showResetBtn = $('#showResetBtn');
    var showLoginFromReset = $('#showLoginFromReset');
    var resetFields = $('#resetCodeFields');
    if (showResetBtn && resetForm && loginForm) {
      showResetBtn.addEventListener('click', function () {
        loginForm.hidden = true;
        if (registerForm) registerForm.hidden = true;
        resetForm.hidden = false;
        $('#resetEmail').focus();
      });
    }
    if (showLoginFromReset && resetForm && loginForm) {
      showLoginFromReset.addEventListener('click', function () {
        resetForm.hidden = true;
        loginForm.hidden = false;
        $('#loginEmail').focus();
      });
    }
    var sendResetCodeBtn = $('#sendResetCodeBtn');
    if (sendResetCodeBtn && resetForm) {
      sendResetCodeBtn.addEventListener('click', async function () {
        if (!supabaseClient) return;
        var email = $('#resetEmail').value.trim();
        var error = $('#resetError');
        var status = $('#resetStatus');
        if (error) { error.hidden = true; error.textContent = ''; }
        if (status) { status.hidden = true; status.textContent = ''; }
        if (!email) {
          if (error) { error.hidden = false; error.textContent = 'Enter your account email first.'; }
          return;
        }
        sendResetCodeBtn.disabled = true;
        sendResetCodeBtn.textContent = 'Sending code…';
        var result = await supabaseClient.auth.resetPasswordForEmail(email, {
          redirectTo: window.location.origin + window.location.pathname
        });
        sendResetCodeBtn.disabled = false;
        sendResetCodeBtn.textContent = 'Send reset link';
        if (result.error) {
          if (error) { error.hidden = false; error.textContent = result.error.message; }
          return;
        }
        if (resetFields) resetFields.hidden = false;
        if (status) {
          status.hidden = false;
          status.textContent = 'Reset link sent. Open the email link, or enter the code if one is shown.';
        }
        $('#resetCode').focus();
      });
    }
    if (resetForm) {
      resetForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (!supabaseClient) return;
        var email = $('#resetEmail').value.trim();
        var token = $('#resetCode').value.trim();
        var newPassword = $('#resetNewPassword').value;
        var error = $('#resetError');
        var status = $('#resetStatus');
        if (error) { error.hidden = true; error.textContent = ''; }
        if (status) { status.hidden = true; status.textContent = ''; }
        if (!token || !newPassword) {
          if (error) { error.hidden = false; error.textContent = 'Enter the reset code and your new password.'; }
          return;
        }
        if (newPassword.length < 8) {
          if (error) { error.hidden = false; error.textContent = 'The new password must be at least 8 characters.'; }
          return;
        }
        var verify = await supabaseClient.auth.verifyOtp({ email: email, token: token, type: 'recovery' });
        if (verify.error) {
          if (error) { error.hidden = false; error.textContent = verify.error.message; }
          return;
        }
        var update = await supabaseClient.auth.updateUser({ password: newPassword });
        if (update.error) {
          if (error) { error.hidden = false; error.textContent = update.error.message; }
          return;
        }
        await supabaseClient.auth.signOut();
        showAuthGate('Password updated. Sign in with your new password.');
        resetForm.reset();
        if (resetFields) resetFields.hidden = true;
      });
    }

    var changePasswordBtn = $('#changePasswordBtn');
    var passwordDialog = $('#passwordDialog');
    var passwordForm = $('#passwordForm');
    if (changePasswordBtn && passwordDialog && passwordForm) {
      changePasswordBtn.addEventListener('click', function () {
        openPasswordDialog(false);
      });
      var sendPasswordCodeBtn = $('#sendPasswordCodeBtn');
      if (sendPasswordCodeBtn) {
        sendPasswordCodeBtn.addEventListener('click', async function () {
          if (!supabaseClient) return;
          var error = $('#passwordError');
          var status = $('#passwordCodeStatus');
          var codeInput = $('#passwordEmailCode');
          if (error) { error.hidden = true; error.textContent = ''; }
          if (status) { status.hidden = true; status.textContent = ''; }
          if (!currentUserEmail) {
            if (error) { error.hidden = false; error.textContent = 'No registered email was found for this account.'; }
            return;
          }
          if (typeof supabaseClient.auth.reauthenticate !== 'function') {
            if (error) { error.hidden = false; error.textContent = 'Email verification code is not available. Reload the site and try again.'; }
            return;
          }
          sendPasswordCodeBtn.disabled = true;
          sendPasswordCodeBtn.textContent = 'Sending code…';
          var result = await supabaseClient.auth.reauthenticate();
          sendPasswordCodeBtn.disabled = false;
          sendPasswordCodeBtn.textContent = 'Resend code';
          if (result.error) {
            if (error) { error.hidden = false; error.textContent = result.error.message; }
            return;
          }
          if (status) {
            status.hidden = false;
            status.textContent = 'Verification code sent to ' + currentUserEmail + '. Enter the code, then update your password.';
          }
          if (codeInput) codeInput.focus();
        });
      }
      passwordForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (!supabaseClient) return;
        var password = $('#newPassword').value;
        var confirm = $('#confirmPassword').value;
        var code = $('#passwordEmailCode') ? $('#passwordEmailCode').value.trim() : '';
        var error = $('#passwordError');
        if (error) { error.hidden = true; error.textContent = ''; }
        if (password.length < 8) {
          if (error) { error.hidden = false; error.textContent = 'Use at least 8 characters.'; }
          return;
        }
        if (password !== confirm) {
          if (error) { error.hidden = false; error.textContent = 'The passwords do not match.'; }
          return;
        }
        var payload = { password: password };
        if (code) payload.nonce = code;
        var result = await supabaseClient.auth.updateUser(payload);
        if (result.error) {
          if (error) { error.hidden = false; error.textContent = result.error.message; }
          return;
        }
        passwordDialog.close();
        if (recoveryMode) {
          recoveryMode = false;
          await supabaseClient.auth.signOut();
          showAuthGate('Password updated. Sign in with your new password.');
        } else {
          toast('Password updated.');
        }
      });
    }

    var signOutBtn = $('#signOutBtn');
    if (signOutBtn) {
      signOutBtn.addEventListener('click', async function () {
        if (workspaceChannel && supabaseClient) {
          await supabaseClient.removeChannel(workspaceChannel);
          workspaceChannel = null;
        }
        await supabaseClient.auth.signOut();
      });
    }

    document.addEventListener('pointerdown', function () {
      ensureAudioContext();
    }, { once: true });

    var menuToggle = $('#menuToggle');
    var mobileMenu = $('#mobileMenu');
    if (menuToggle && mobileMenu) {
      menuToggle.addEventListener('click', function () {
        var open = mobileMenu.hidden;
        mobileMenu.hidden = !open;
        menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
        if (open) {
          var first = mobileMenu.querySelector('a');
          if (first) first.focus();
        }
      });
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !mobileMenu.hidden) {
          closeMobileMenu();
          menuToggle.focus();
        }
      });
      mobileMenu.addEventListener('click', function (e) {
        if (e.target.closest('a') || e.target.closest('button')) closeMobileMenu();
      });
      document.addEventListener('click', function (e) {
        if (mobileMenu.hidden) return;
        if (!mobileMenu.contains(e.target) && !menuToggle.contains(e.target)) closeMobileMenu();
      });
    }

    document.addEventListener('click', function (e) {
      var roleBtn = e.target.closest('[data-set-role]');
      if (roleBtn) {
        if (isDeveloper()) setRole(roleBtn.getAttribute('data-set-role'));
        return;
      }
      var notifOpen = e.target.closest('[data-notif-open]');
      if (notifOpen) {
        var openId = notifOpen.getAttribute('data-notif-open');
        dismissedNotificationIds[openId] = true;
        renderNotificationStack(false);
        openNotification(openId, false);
        return;
      }
      var notifRead = e.target.closest('[data-notif-read]');
      if (notifRead) {
        var readId = notifRead.getAttribute('data-notif-read');
        var readEntry = state.notifications.find(function (n) { return n.id === readId; });
        if (readEntry && !readEntry.read) {
          readEntry.read = true;
          save();
          render();
          renderNotificationStack(false);
          toast('Notification marked read.');
        }
        return;
      }
      var notifDismiss = e.target.closest('[data-notif-dismiss]');
      if (notifDismiss) {
        dismissedNotificationIds[notifDismiss.getAttribute('data-notif-dismiss')] = true;
        renderNotificationStack(false);
        return;
      }
      var attachmentBtn = e.target.closest('[data-request-attachment]');
      if (attachmentBtn) {
        openAttachmentViewer(
          attachmentBtn.getAttribute('data-request-attachment'),
          attachmentBtn.getAttribute('data-attachment-index')
        );
        return;
      }
      var removeAttachmentBtn = e.target.closest('[data-remove-request-attachment]');
      if (removeAttachmentBtn) {
        var removeIndex = Number(removeAttachmentBtn.getAttribute('data-remove-request-attachment'));
        if (Number.isInteger(removeIndex)) requestAttachments.splice(removeIndex, 1);
        setRequestAttachError('');
        renderRequestAttachments();
        return;
      }

      if (e.target.closest('#notifBtn')) {
        openNotifDialog();
        return;
      }
      if (e.target.closest('#notifMarkAll')) {
        markAllNotificationsRead();
        return;
      }
      var notifItem = e.target.closest('[data-notif-id]');
      if (notifItem) {
        openNotification(notifItem.getAttribute('data-notif-id'));
        return;
      }

      if (e.target.closest('#trashBtn')) {
        openTrashDialog();
        return;
      }
      var folderBtn = e.target.closest('[data-open-folder]');
      if (folderBtn) {
        openFolderDialog(folderBtn.getAttribute('data-open-folder'));
        return;
      }
      var folderPatient = e.target.closest('[data-folder-patient]');
      if (folderPatient) {
        var folderDialog = $('#folderDialog');
        if (folderDialog && folderDialog.open) folderDialog.close();
        var folderHash = '#patient/' + folderPatient.getAttribute('data-folder-patient');
        if (window.location.hash === folderHash) renderRoute();
        else window.location.hash = folderHash;
        return;
      }
      if (e.target.closest('#emptyTrashBtn')) {
        emptyTrash();
        return;
      }
      var restoreBtn = e.target.closest('[data-restore-trash]');
      if (restoreBtn) {
        restoreTrashEntry(restoreBtn.getAttribute('data-restore-trash'));
        return;
      }
      var permanentBtn = e.target.closest('[data-permanent-trash]');
      if (permanentBtn) {
        permanentlyDeleteTrashEntry(permanentBtn.getAttribute('data-permanent-trash'));
        return;
      }

      var deleteBtn = e.target.closest('[data-delete-patient]');
      if (deleteBtn) {
        openDeleteDialog(deleteBtn.getAttribute('data-delete-patient'));
        return;
      }

      var editPatientBtn = e.target.closest('[data-edit-patient]');
      if (editPatientBtn) {
        openPatientInfoDialog(editPatientBtn.getAttribute('data-edit-patient'));
        return;
      }

      var importBtn = e.target.closest('[data-import-er]');
      if (importBtn) {
        var importPatient = patientById(importBtn.getAttribute('data-import-er'));
        if (importPatient) importErToWard(importPatient);
        return;
      }

      var addPatient = e.target.closest('[data-new-patient-stage]');
      if (addPatient) {
        openPatientDialog(addPatient.getAttribute('data-new-patient-stage'));
        return;
      }

      var newPatient = e.target.closest('#newPatientBtn, #newPatientBtnBoard, #newPatientBtnMobile');
      if (newPatient) {
        closeMobileMenu();
        openPatientDialog();
        return;
      }

      var newRequest = e.target.closest('[data-new-request]');
      if (newRequest) {
        openRequestDialog(newRequest.getAttribute('data-new-request'));
        return;
      }

      var newRequestGlobal = e.target.closest('#newRequestBtn');
      if (newRequestGlobal) {
        openRequestDialog(null);
        return;
      }

      var quick = e.target.closest('[data-quick-request]');
      if (quick) {
        openRequestDialog(quick.getAttribute('data-quick-request'), quick.getAttribute('data-to'), quick.getAttribute('data-type'));
        return;
      }

      var requestAction = e.target.closest('[data-request-action]');
      if (requestAction) {
        handleRequestAction(requestAction.getAttribute('data-request-id'), requestAction.getAttribute('data-request-action'));
        return;
      }

      var careToggle = e.target.closest('[data-toggle-care-thread]');
      if (careToggle) {
        careThreadOpen = !careThreadOpen;
        renderPatient(chartPatientId);
        var refreshedToggle = $('[data-toggle-care-thread]');
        if (refreshedToggle) refreshedToggle.focus({ preventScroll: true });
        return;
      }

      var chartTabBtn = e.target.closest('[data-chart-tab], [data-chart-tab-link]');
      if (chartTabBtn) {
        var nextTab = chartTabBtn.getAttribute('data-chart-tab') || chartTabBtn.getAttribute('data-chart-tab-link');
        if (nextTab) {
          careThreadOpen = false;
          chartTab = nextTab;
          renderPatient(chartPatientId);
          var tabs = $('#chartPanel');
          if (tabs) tabs.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        return;
      }

      var moveBtn = e.target.closest('[data-move-patient]');
      if (moveBtn) {
        openMoveDialog(moveBtn.getAttribute('data-move-patient'), moveBtn.getAttribute('data-move-to'));
        return;
      }

      var closeBtn = e.target.closest('[data-close-dialog]');
      if (closeBtn) {
        var dlg = closeBtn.closest('dialog');
        if (dlg) dlg.close();
        return;
      }

      var filterBtn = e.target.closest('[data-request-filter]');
      if (filterBtn) {
        requestFilter = filterBtn.getAttribute('data-request-filter');
        renderRequests();
        var activeFilter = $('[data-request-filter="' + requestFilter + '"]');
        if (activeFilter) activeFilter.focus({ preventScroll: true });
        return;
      }

      if (e.target.closest('#printBtn')) {
        window.print();
        return;
      }
    });

    var chart = $('#patientChart');
    if (chart) {
      chart.addEventListener('submit', function (e) {
        var form = e.target.closest('form[data-dept-form]');
        if (!form) return;
        e.preventDefault();
        saveDepartment(form.getAttribute('data-dept-form'), form);
      });
      chart.addEventListener('input', function (e) {
        var form = e.target.closest('form[data-dept-form="billing"]');
        if (!form) return;
        var running = form.querySelector('[name="running"]');
        var deposit = form.querySelector('[name="deposit"]');
        var out = $('#billingBalance');
        if (!out || !running || !deposit) return;
        out.textContent = money(Math.max(number(running.value) - number(deposit.value), 0));
      });
      chart.addEventListener('keydown', function (e) {
        var tab = e.target.closest('[data-chart-tab]');
        if (!tab || (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft')) return;
        e.preventDefault();
        var tabs = $$('[data-chart-tab]', chart);
        var index = tabs.indexOf(tab);
        index = (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
        if (tabs[index]) {
          careThreadOpen = false;
          chartTab = tabs[index].getAttribute('data-chart-tab');
          renderPatient(chartPatientId);
          var refreshed = $('[data-chart-tab="' + chartTab + '"]', chart);
          if (refreshed) refreshed.focus();
        }
      });
    }

    var search = $('#patientSearch');
    if (search) {
      search.addEventListener('input', function () {
        searchQuery = search.value.trim().toLowerCase();
        renderBoard();
      });
    }

    [['#npName', 'npNameHint'], ['#piName', 'piNameHint']].forEach(function (pair) {
      var input = $(pair[0]);
      if (!input) return;
      input.addEventListener('input', function () {
        var hint = $('#' + pair[1]);
        if (hint && hint.classList.contains('is-error')) {
          setNameHint(pair[1], PATIENT_NAME_HINT, false);
        }
      });
    });

    var fromSelect = $('#rqFrom');
    if (fromSelect) {
      fromSelect.addEventListener('change', function () {
        fillToOptions(fromSelect.value, null);
      });
    }

    var patientForm = $('#patientForm');
    if (patientForm) {
      patientForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = new FormData(patientForm);
        var name = normalizePatientName(fd.get('name'));
        if (!name) {
          setNameHint('npNameHint', PATIENT_NAME_ERROR, true);
          toast(PATIENT_NAME_ERROR);
          var input = $('#npName');
          if (input) input.focus();
          return;
        }
        setNameHint('npNameHint', PATIENT_NAME_HINT, false);
        addPatient({
          name: name,
          age: String(fd.get('age') || '').trim(),
          sex: String(fd.get('sex') || 'F'),
          stage: String(fd.get('stage') || 'er'),
          priority: String(fd.get('priority') || 'p3'),
          complaint: String(fd.get('complaint') || '').trim(),
          allergies: String(fd.get('allergies') || '').trim()
        });
        var dialog = $('#patientDialog');
        if (dialog && dialog.open) dialog.close();
      });
    }

    var rqCameraBtn = $('#rqCameraBtn');
    var rqCameraInput = $('#rqCameraInput');
    if (rqCameraBtn && rqCameraInput) {
      rqCameraBtn.addEventListener('click', function () { openCameraDialog(); });
    }
    var cameraDialog = $('#cameraDialog');
    if (cameraDialog) {
      cameraDialog.addEventListener('close', stopCameraStream);
    }
    var cameraCaptureBtn = $('#cameraCaptureBtn');
    if (cameraCaptureBtn) {
      cameraCaptureBtn.addEventListener('click', captureCameraPhoto);
    }
    var rqFileBtn = $('#rqFileBtn');
    var rqFileInput = $('#rqFileInput');
    if (rqFileBtn && rqFileInput) {
      rqFileBtn.addEventListener('click', function () { rqFileInput.click(); });
    }
    [rqCameraInput, rqFileInput].forEach(function (input) {
      if (!input) return;
      input.addEventListener('change', function () {
        addRequestFiles(input.files);
        input.value = '';
      });
    });

    var requestForm = $('#requestForm');
    if (requestForm) {
      requestForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = new FormData(requestForm);
        var patientId = String(fd.get('patient') || '');
        var from = role === 'flow' ? String(fd.get('from') || '') : role;
        var to = String(fd.get('to') || '');
        var note = String(fd.get('note') || '').trim();
        var error = $('#requestError');
        if (!patientId || !DEPTS[from] || !DEPTS[to] || from === to) {
          if (error) {
            error.hidden = false;
            error.textContent = 'Choose two different departments and a patient.';
          }
          return;
        }
        if (!note) {
          if (error) {
            error.hidden = false;
            error.textContent = 'Add a short note so the receiving department knows what is needed.';
          }
          return;
        }
        if (attachmentsBusy) {
          if (error) {
            error.hidden = false;
            error.textContent = 'Wait for the attachment to finish preparing.';
          }
          return;
        }
        createRequest(patientId, from, to, String(fd.get('type') || 'clarify'), String(fd.get('priority') || 'routine'), note, {
          attachments: requestAttachments.slice()
        });
        save();
        clearRequestAttachments();
        var dialog = $('#requestDialog');
        if (dialog && dialog.open) dialog.close();
        if (currentRoute.view === 'patient') {
          chartTab = 'requests';
          renderPatient(chartPatientId);
        } else {
          render();
        }
        toast('Request sent — ' + DEPTS[to].name + ' notified.');
      });
    }

    var moveForm = $('#moveForm');
    if (moveForm) {
      moveForm.addEventListener('submit', function (e) {
        e.preventDefault();
        var fd = new FormData(moveForm);
        movePatient(String(fd.get('stage') || ''), String(fd.get('reason') || '').trim());
      });
    }

    var deleteForm = $('#deleteForm');
    if (deleteForm) {
      deleteForm.addEventListener('submit', function (e) {
        e.preventDefault();
        deletePatient(deletePatientId);
      });
    }

    var patientInfoForm = $('#patientInfoForm');
    if (patientInfoForm) {
      patientInfoForm.addEventListener('submit', function (e) {
        e.preventDefault();
        savePatientInfo(patientInfoId, patientInfoForm);
      });
    }

    $$('dialog').forEach(function (dialog) {
      dialog.addEventListener('click', function (e) {
        if (e.target === dialog) dialog.close();
      });
    });

    var backTop = $('#backTop');
    if (backTop) {
      backTop.addEventListener('click', function () {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
    window.addEventListener('scroll', function () {
      if (backTop) backTop.classList.toggle('show', window.scrollY > 700);
    }, { passive: true });

    window.addEventListener('hashchange', renderRoute);

    window.setInterval(function () {
      $$('[data-time-ago]').forEach(function (el) { el.textContent = timeAgo(el.getAttribute('data-time-ago')); });
      $$('[data-duration]').forEach(function (el) { el.textContent = duration(el.getAttribute('data-duration')); });
    }, 30000);

    window.setInterval(function () {
      purgeExpiredTrash(true);
    }, 60 * 60 * 1000);

    window.addEventListener('afterprint', function () { /* no-op for browsers that fire it */ });
  }

  /* ------------------------------------------------------------
     Start
     ------------------------------------------------------------ */
  bindEvents();
  initAuth();
})();
