# CareFlow

A standalone, browser-only demo of coordinated hospital patient flow across
**OPD, Emergency (ER), Ward, Operating Room (OR), OB-GYNE, Laboratory, Pharmacy, and Billing**.

CareFlow is a standalone project. It shares no branding, links, styles, or data
with the Dialysis Companion site.

> **Demo only.** CareFlow is a workflow prototype, not an EHR, medical device,
> or billing system. It has no login and is not connected to any hospital
> system. Data lives in `localStorage` and the workspace starts empty. Never
> enter real patient data.

## Run it

No build step or server is needed:

```bash
open hospital-flow/index.html
```

Or serve the folder with any static file server and open `index.html`.

The workspace opens with **no patients, requests, or activity**. Register the
first patient to begin.

## What it does

Each department works from the same patient thread:

| Department | Records it owns | Typical requests it sends |
| --- | --- | --- |
| **OPD** | Visit type, clinician, vitals, consult note, disposition | Handoff to Ward, laboratory or imaging, coverage check to Billing |
| **ER** | Triage, bay, clinician, vitals, ER note, disposition, animal-bite flag | Handoff to Ward, STAT medication to Pharmacy, coverage check to Billing |
| **Ward** | Bed, consultant, diagnosis, allergies, precautions, care plan | Medication orders to Pharmacy, LOA verification to Billing, document follow-up |
| **OR** | Case type, procedure, surgeon, room, anesthesia, status | Handoff to Ward, laboratory, medication to Pharmacy |
| **OB-GYNE** | Case type, status, gravida/para, EDC, clinician, baby outcome, note | Handoff to Ward, laboratory, medication to Pharmacy |
| **Laboratory** | Tests, specimen, requesting department, status, result note | Result clarification, handoff back to the requesting department |
| **Pharmacy** | Medication list, dispensing status, counseling note | Posted charges to Billing, order clarification to Ward/ER |
| **Billing** | Coverage, PhilHealth/HMO references, charges, deposits, clearance | Missing documents, itemized pharmacy charges, discharge clearance, transfer clearance |

Also included:

- **Flow board** — visible to every department as a collection of department
  folders. Open a folder to see its compact patient list and record summaries;
  open a patient file to view the chart.
- **Restricted patient charts** — the full record opens only for the department
  currently handling the patient, the Flow desk, or a department with an open
  request shared for that patient. Restricted rows still appear in the folder
  list but show no clinical summary. Registering a patient returns to the board
  instead of automatically opening the record.
- **Patient chart** — tabbed records for OPD, ER, Ward, OR, OB-GYNE,
  Laboratory, Pharmacy, and Billing, plus a consolidated overview, request
  history, and activity trail.
- **Daily census** — the Flow desk sees today's tally of patients served by OPD,
  ER, Ward, OR, OB-GYNE, Laboratory, Pharmacy, and Billing, plus surgery
  operations, OB-GYNE deliveries, animal-bite patients, total admissions,
  discharges, transfers, total patients served, and total in-patients. A
  department is counted automatically
  when a patient is added there, moved there, has its record saved, or marks a
  request for that department as done. In-patients are patients who have been
  cared for by Ward and have not yet been discharged or transferred, including
  patients admitted on previous days and those now in Pharmacy or Billing.
  Departments do not see the census.
- **Per-patient activity trail** — every patient action is recorded against that
  patient: registration, department record saves, transfers, requests and their
  responses, discharges, transfers, information edits, and Trash moves or restores.
  The chart's Activity tab groups the trail by day, and each entry shows the
  acting department and time.
- **Interdepartmental requests** — accept, decline, complete, or cancel; every
  action is logged against the patient. The Requests page only lists requests
  involving your department; Flow desk can view all.
- **Request attachments** — when creating a request, take a photo with the
  camera or attach images and files from the device. Up to three attachments of
  600 KB each are stored with the request. The sending department, receiving
  department, and Flow desk can preview images or download files from the
  request.
- **Role switching** — each department can edit only its own clinical record.
  Patients can be opened by the department currently handling them, Flow desk, or
  a department with an open shared request. Any department can also edit shared
  patient information. The **Flow desk** is view-only oversight: it can see every
  record, request, alert, and Trash item, but must switch to a department to act.
- **Patient information** — any department can change the patient's name, age,
  sex, priority, reason for visit, and allergies. Changes update every department
  view and are recorded in the activity trail.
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
  receiving department's bell.
- **Remove a patient** — ER and Ward can move any patient to Trash from the
  chart; Pharmacy and Billing can move a patient in their own stage. All linked
  requests, notifications, and activity move with them. Flow desk can view Trash
  but cannot restore or delete items.
- **Trash and restore** — open **Trash** in the top strip to restore a deleted
  patient or delete it permanently. Trash items are automatically and
  permanently deleted 30 days after removal.
- **Cross-tab sync** — open the page in two tabs to simulate two departments;
  changes and notifications propagate through the browser's `storage` event.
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

State is stored under `careflow-demo-v1`:

```js
{
  version: 2,
  seq: { patient, request, activity, notification, mrn },
  patients: [{
    id, mrn, name, age, sex, complaint, allergies,
    stage, priority, location, flags,
    createdAt, stageSince, updatedAt,
    lastTransfer: { from, to, at },
    opd, er, or, obgyn, lab, ward, pharmacy, billing,
    er.animalBite,
    ward.erImport, ward.erImportedAt,
    census: {
      opdAt, erAt, wardAt, orAt, obgynAt, labAt, pharmacyAt, billingAt,
      surgeryAt, deliveryAt, animalBiteAt, admittedAt, dischargedAt,
      transferredAt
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

- `index.html` — shell, views, dialogs, SVG icon sprite
- `styles.css` — standalone design system and responsive layout
- `app.js` — data model, rendering, permissions, requests, dialogs, sync

## Limits

- Browser-only demo with no backend, authentication, audit controls, or
  encryption.
- Not suitable for real patient information or clinical use.
- The stage is a simplification: a patient sits in the department that owns the
  next action, which may differ from their physical location.
