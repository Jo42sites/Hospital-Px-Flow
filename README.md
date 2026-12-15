# CareFlow

A demo of coordinated hospital patient flow across **OPD, Emergency (ER),
Admitting, Ward, Isolation Ward, Animal Bite Clinic, CSR, Pharmacy, Laboratory,
Billing, and Medical Records**, with a separate Flow desk account.

CareFlow shares no branding, links, styles, or data with the Dialysis Companion
site.

## Links

- **Live site:** [https://jo42sites.github.io/Hospital-Px-Flow/](https://jo42sites.github.io/Hospital-Px-Flow/)
- **GitHub repository:** [https://github.com/Jo42sites/Hospital-Px-Flow](https://github.com/Jo42sites/Hospital-Px-Flow)
- **Invite a collaborator:** [Open collaborator settings](https://github.com/Jo42sites/Hospital-Px-Flow/settings/access)

Open the live site in Chrome, Safari, Edge, or any modern browser.

> **Workflow prototype.** CareFlow is not an EHR, medical device, or billing
> system. The backend now enforces hospital/department access through Supabase
> RPC functions and records an append-only audit log, but real clinical use
> still requires a production Supabase plan with backups/PITR, a signed DPA/BAA,
> custom SMTP, individual staff accounts/MFA, private file storage, and applicable
> privacy/security compliance review.

## Accounts

Each hospital has its own isolated workspace. A new hospital can register from
the sign-in screen and choose its own email and password for the Flow desk main
account plus every department account. Registration creates the hospital, all
department profiles, and an empty workspace.

Signed-in users can change their password from the top bar. **Change password**
supports a direct update for a recent session or an emailed one-time verification
code sent to the registered department email with **Send code to email**. The
sign-in screen also has **Forgot password?**: Supabase sends a secure reset link
to the account email, and the reset form also supports an email OTP code when the
Supabase email template provides one. Production email delivery should use
custom SMTP; the built-in mailer has strict rate limits.

| Account | Department |
| --- | --- |
| `admitting@hospitalpxflow.app` | Admitting |
| `er@hospitalpxflow.app` | ER |
| `ward@hospitalpxflow.app` | Ward |
| `isolation@hospitalpxflow.app` | Isolation Ward |
| `opd@hospitalpxflow.app` | OPD |
| `animalbite@hospitalpxflow.app` | Animal Bite Clinic |
| `csr@hospitalpxflow.app` | CSR |
| `lab@hospitalpxflow.app` | LAB |
| `pharmacy@hospitalpxflow.app` | Pharmacy |
| `billing@hospitalpxflow.app` | Billing |
| `medrec@hospitalpxflow.app` | Medical Records |
| `flow@hospitalpxflow.app` | Flow desk |

Passwords are kept outside this public repository. The signed-in department
comes from the account profile and cannot be changed from a department account.

## Run it

Serve the folder with any static file server and open `index.html`:

```bash
python3 -m http.server 8765
```

Sign in with a department account. The shared Supabase workspace starts empty.
Register the
first patient to begin.

## What it does

Each department works from the same patient thread:

| Department | Records it owns | Typical requests it sends |
| --- | --- | --- |
| **Admitting** | Case category, admission type, attending clinician, ward/room assignment, status, note | Handoff to Ward, billing or records follow-up |
| **ER** | Triage, bay, clinician, vitals, ER note, disposition, animal-bite flag | Handoff to Ward, STAT medication to Pharmacy, coverage check to Billing |
| **Ward** | Bed, consultant, diagnosis, allergies, precautions, care plan, surgery/delivery events | Medication orders to Pharmacy, LOA verification to Billing, document follow-up |
| **Isolation Ward** | Isolation type, reason, room/bed, consultant, precautions, status, note | Medication orders to Pharmacy, isolation clearance follow-up |
| **OPD** | Visit type, clinician, vitals, consult note, disposition | Handoff to Ward, laboratory or imaging, coverage check to Billing |
| **Animal Bite Clinic** | Animal, bite site, wound category, treatment, rabies/tetanus prophylaxis, status | Vaccine or supply requests to Pharmacy/CSR, referral or billing follow-up |
| **CSR** | Supply request, sterile pack/equipment, quantity, status, note | Issue confirmation, item follow-up |
| **LAB** | Tests, specimen, requesting department, status, result note | Result clarification, handoff back to the requesting department |
| **Pharmacy** | Medication list, dispensing status, counseling note | Posted charges to Billing, order clarification to Ward/ER |
| **Billing** | Coverage, PhilHealth/HMO references, charges, deposits, clearance | Missing documents, itemized pharmacy charges, discharge clearance, transfer clearance |
| **Medical Records** | Chart/abstract/certification request, requester, status, note | Release confirmation, record clarification |

Also included:

- **Flow board** — each department account sees only its own department folder
  and the patients currently assigned to that department. When a patient is
  transferred, the file moves to the receiving department's folder. The Flow
  desk can view every department folder and patient file, read-only.
- **Restricted patient charts** — the full record opens only for the department
  currently handling the patient, the Flow desk, or a department with an open
  request shared for that patient. Other departments' folders are hidden from
  department accounts. Registering a patient returns to the board instead of
  automatically opening the record.
- **Patient chart** — tabbed records for Admitting, ER, Ward, Isolation Ward,
  OPD, Animal Bite Clinic, CSR, LAB, Pharmacy, Billing, and Medical Records,
  plus a consolidated overview, request history, and activity trail.
- **Daily census** — the Flow desk sees exactly nine tracked metrics: Total
  in-patients, OPD patients served, OB-GYN deliveries, Total admissions, ER
  patients served, Laboratory patients served, Discharged patients, Animal bite
  patients served, and Surgery operations. Counts come from department records,
  registration, movement, saved records, and completed requests. Animal bite
  patients served come from the Animal Bite Clinic record, and Isolation Ward
  patients count as in-patients while admitted. OB-GYN deliveries and surgery
  operations are recorded from the Admitting case category or the Ward
  clinical-event checkboxes. Each patient is counted once per metric per day.
  In-patients include previous-day admissions who are still in the hospital.
  **Total admissions** comes from the Admitting record when its status is set to
  **Admitted** today; it is not counted automatically from Ward transfers.
  Every signed-in department can view this hospital-wide tally.
- **Per-patient activity trail** — every patient action is recorded against that
  patient: registration, department record saves, transfers, requests and their
  responses, discharges, transfers, information edits, and Trash moves or restores.
  The chart's Activity tab groups the trail by day, and each entry shows the
  acting department and time.
- **Interdepartmental requests** — accept, decline, complete, or cancel; every
  action is logged against the patient. Marking a request done asks for the name
  of the person who completed it, and that name appears on the request. The
  Requests page only lists requests involving your department; Flow desk can
  view all.
- **Request attachments** — when creating a request, take a photo with the
  camera or attach images and files from the device. Up to three attachments of
  600 KB each are stored with the request. The sending department, receiving
  department, and Flow desk can preview images or download files from the
  request.
- **Hospital workspaces** — a hospital can register its own Flow desk main
  account, department accounts with custom emails and passwords, and an isolated
  workspace. The main Flow user can view everything in that hospital; department
  accounts only see their department and shared requests.
- **Department accounts** — each department signs in with its own shared
  Supabase account. Users can change their own password with an optional emailed
  verification code from **Change password**, and **Forgot password?** sends a
  reset link/code by email. The signed-in profile determines the department and
  cannot be changed from the site. Patients can be opened by the
  department currently handling them, Flow desk, or a department with an open
  shared request. Any department can also edit shared patient information. The
  **Flow desk** is view-only oversight and must sign in with a department account
  to act.
- **Patient information** — any department can change the patient's name, age,
  sex, priority, reason for visit, and allergies. Patient names use the format
  **Last name, First name Middle name Suffix** (example:
  `Dela Cruz, Juan Santos Jr.`). Changes update every department view and are
  recorded in the activity trail.
- **Automatic handoffs** — moving a patient to another stage notifies the
  receiving department with a bell alert and a handoff request.
- **ER admission handoff** — saving the ER disposition as **Admit to ward**
  notifies Ward and creates a handoff request without moving the patient. Once the
  patient is transferred, Ward can choose **Accept transfer & import ER info**
  to copy the ER triage, vitals, complaint, note, and allergies into the Ward
  record. Saving the Ward record also imports any missing ER information and
  closes the ER handoff automatically, so the transfer does not remain open.
- **Discharge or transfer** — request Pharmacy, Billing, or any other department
  manually with **New request**, then use **Move patient → Discharged** or
  **Transferred** to close the visit. There is no separate discharge-planning
  step.
- **Notification center** — a bell in the header shows action alerts only for the
  selected department: incoming transfers, requests to act on, and billing
  updates. Status changes such as “accepted” or “completed” stay in the request
  and activity history instead of creating more alerts. Flow desk can view alerts
  across all departments but cannot act on them. A request sender sees
  **“Waiting on [department]”** on the request; the action alert appears in the
  receiving department's bell. Every new incoming request and every patient move
  plays the notification chime only on the department that received the alert
  (each new incoming alert sounds separately); the sending department does not
  chime for its own outgoing action. New alerts stack in a side panel and remain
  there until manually dismissed or marked read. Dismissing the panel does not
  mark the alert as read.
- **Remove a patient** — ER and Ward can move any patient to Trash from the
  chart; Pharmacy and Billing can move a patient in their own stage. All linked
  requests, notifications, and activity move with them. Flow desk can view Trash
  but cannot restore or delete items.
- **Trash and restore** — open **Trash** in the top strip to restore a deleted
  patient or delete it permanently. Trash items are automatically and
  permanently deleted 30 days after removal.
- **Secured cloud data** — patient data is stored in normalized Supabase tables
  (`patients`, `requests`, `activity_log`, `notifications`, `trash`,
  `workspace_meta`, and `workspace_revisions`). Direct table access is revoked;
  reads and writes go through authenticated security-definer RPC functions that
  enforce hospital isolation, department visibility, Flow desk read-only access,
  immutable activity history, and append-only `audit_log` entries. Realtime only
  broadcasts hospital revision numbers, and clients refetch their permitted state.
  Hospital-wide census totals are computed server-side without exposing other
  departments' patient records.
- **Shared cloud sync** — departments share one Supabase PostgreSQL workspace.
  Changes propagate to other signed-in sessions through Supabase Realtime.
- **Print view** — prints the current board, request list, chart, or guide.

## Demo walkthrough

1. Click **New patient** and register someone, choosing ER as the starting
   department. The board opens as a collection of department folders.
2. Open the **ER folder**, then the patient file, and add the ER triage, vitals,
   and plan.
3. Set the ER disposition to **Admit to ward** and save. Ward receives a bell
   notification and a handoff request; the patient remains in ER until transferred.
4. Move the patient to **Ward**. Ward receives an arrival notification. Open the
   Ward record and choose **Accept transfer & import ER info** to copy the ER
   assessment. Alternatively, saving the Ward record imports any missing ER
   information and closes the ER handoff automatically.
5. From the patient chart, use **New request** to ask Pharmacy for take-home
   medications, Billing for clearance, or another department as needed.
6. Switch to **Pharmacy**. Handle the request and save the dispensing status.
7. Switch to **Billing**. Verify coverage, clear the bill, and complete the
   request.
8. Return to the department handling the patient and use **Move patient →
   Discharged** or **Transferred** to close the visit. Open requests for that
   visit are closed automatically.
9. Open the page in a second browser tab. Changes and notifications appear in the
   other tab.

Use **Move to Trash** in the chart (ER or Ward, plus Pharmacy/Billing for their own
stage) to remove one visit and everything attached to it. Deleted patients remain
in **Trash** for 30 days and can be restored or permanently deleted by department
roles. Flow desk can view Trash but not change it.

## Data model

State is stored in the Supabase `workspaces` table as JSONB, one workspace per
hospital. Each profile has a `hospital_id`, and Row Level Security only allows
accounts to read or update their own hospital's workspace. The first registered
Flow desk user sees everything in that hospital; department accounts remain
limited to their department and shared requests.

```js
{
  version: 2,
  seq: { patient, request, activity, notification, mrn },
  patients: [{
    id, mrn, name, age, sex, complaint, allergies,
    stage, priority, location, flags,
    createdAt, stageSince, updatedAt,
    lastTransfer: { from, to, at },
    admitting, er, ward, opd, csr, lab, pharmacy, billing, medrec,
    er.animalBite,
    admitting.caseCategory,
    ward.erImport, ward.erImportedAt,
    ward.surgeryDone, ward.deliveryDone,
    census: {
      admittingAt, erAt, wardAt, opdAt, csrAt, labAt, pharmacyAt, billingAt,
      medrecAt, animalBiteAt, admittedAt, dischargedAt, transferredAt
    }
  }],
  requests: [{
    id, patientId, from, to, type, priority, status,
    note, attachments: [{ name, type, size, dataUrl }],
    createdAt, updatedAt, events[]
  }],
  activity: [{ id, patientId, dept, text, at }],
  notifications: [{
    id, to, patientId, requestId, kind, text, at, read
  }],
  trash: [{
    id, deletedAt, deletedBy,
    patient, requests[], notifications[], activity[]
  }]
}
```

The selected role is stored in `sessionStorage` so different tabs can act as
different departments.

## Files

- `index.html` — shell, login gate, views, dialogs, SVG icon sprite
- `styles.css` — design system, auth screen, and responsive layout
- `app.js` — Supabase auth, cloud workspace, rendering, permissions, requests
- `supabase/schema.sql` — tables, trigger, RLS policies, and Realtime setup

## Limits

- Workflow demo using Supabase Auth and a shared PostgreSQL workspace. It does
  not provide clinical audit controls, medical-device safeguards, or
  hospital-system integration.
- Not suitable for real patient information or clinical use.
- The stage is a simplification: a patient sits in the department that owns the
  next action, which may differ from their physical location.
