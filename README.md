# Firebase Analytics Error Tracking Dashboard

An internal monitoring dashboard for tracking Firebase Analytics SDK implementation errors across multiple GA4 properties over time. Data flows from BigQuery through Cloud Functions into Firestore, with a Tailwind/Chart.js frontend pulling directly from Firestore via the Firebase JS SDK.

## The Problem

Firebase Analytics logs SDK implementation errors — invalid event names, oversized parameter values, reserved property names — as `firebase_error` events. The raw data is accessible in BigQuery, but there is no built-in view for spotting trends across multiple properties simultaneously or detecting when a particular error code starts spiking. The only way to catch a regression early is to query BigQuery manually, which this dashboard aims to solve.

## How It Works

### Data Pipeline

A BigQuery SQL query scans each property's `events_*` table for `firebase_error` events and groups the results by date and error code to produce daily counts. The date range is passed in as a variable, so the same query works for both the daily sync and longer backfills.

Two Cloud Functions v2 run it:

- A **scheduled function** runs at 4am daily, syncing a rolling 3-day window to capture late-arriving Firebase export data. Results are written to Firestore using batch `merge: true` writes keyed by `date_propertyName_errorCode`.
- A **callable function** is triggered from the dashboard UI and runs a configurable historical backfill of up to 30 days — useful for initial setup or recovering from a sync gap.

### Firestore Structure

Each document in the `firebase_error_metrics` collection is a flat record:

| Field | Type | Description |
|-------|------|-------------|
| `date` | string | Date in `YYYY-MM-DD` format |
| `propertyName` | string | GA4 property name |
| `errorCode` | integer | Firebase Analytics SDK error code |
| `count` | integer | Number of errors on that date |
| `updatedAt` | timestamp | Last sync time |

The flat structure means the frontend can filter and group client-side with just a date-range `where` clause, then pivot the data in JavaScript.

### Frontend

The dashboard is hosted on Firebase Hosting. You can, of course, host this elsewhere, whilst it is also advisable to add authentication to any internal dashboards. It provides:

- **Date range filter** — start and end date pickers defaulting to the last 7 days, with an Apply Filter button that re-queries Firestore and redraws everything.
- **Error trend chart** — a Chart.js line chart showing daily error counts per property. Clicking any error code tag in the breakdown table isolates that specific property/code combination in the chart. A Reset Filter button returns to the full view.
- **Breakdown table** — togglable between two perspectives:
  - *By Property* — property → error code → date
  - *By Error Code* — error code → property → date
  
  Both show totals at each level with an expand/collapse tree view.
- **Error code glossary** — an inline reference panel covering all Firebase Analytics SDK error codes with plain-English descriptions, colour-coded by severity.

## Setup

### Prerequisites

- Firebase project with Analytics enabled and BigQuery export active
- Node.js 18+
- Firebase CLI (`npm install -g firebase-tools`)

### Configuration

**1. Add your GA4 properties**

In `functions/index.js`, update the `PROPERTIES` array with your BigQuery dataset IDs:

```js
const PROPERTIES = [
  { name: 'Your Property Name', tableId: 'your-gcp-project.analytics_XXXXXXXXX' },
  // add more properties as needed
];
```

**2. Add your Firebase config**

In `public/index.html`, replace the placeholder comment with your Firebase project config:

```html
<script>
  const firebaseConfig = {
    apiKey: "...",
    authDomain: "...",
    projectId: "...",
    // etc.
  };
  firebase.initializeApp(firebaseConfig);
</script>
```

**3. Update the CORS origin**

In `functions/index.js`, update the `cors` setting on the `triggerHistoricErrorBackfill` function to match your Firebase Hosting URL:

```js
exports.triggerHistoricErrorBackfill = onCall({
  cors: ["https://your-project.web.app"],
  ...
});
```

**4. Update the Cloud Function region**

Both functions default to `europe-west2`. Update the `region` field if you are using a different region.

### Deployment

```bash
# Install dependencies
cd functions && npm install && cd ..

# Login and select your project
firebase login
firebase use your-project-id

# Deploy functions and hosting
firebase deploy
```

### Running the Backfill

Once deployed, open the dashboard and click **Run 30-Day Backfill** to populate historical data. Subsequent daily syncs will run automatically at 4am.

## Tech Stack

- **Cloud Functions v2** (Node.js) — scheduled sync and callable backfill
- **BigQuery** — Firebase Analytics export, parameterised date-range queries
- **Firestore** — flat document store with batch writes
- **Firebase Hosting** — static frontend hosting
- **Tailwind CSS** — utility-first styling via CDN
- **Chart.js** — error trend line chart

## Firebase Analytics Error Code Reference

| Code | Description | Severity |
|------|-------------|----------|
| 1 | Invalid Firebase Project ID | 🔴 Error |
| 2 | Event name is invalid | 🔴 Error |
| 3 | Event parameter name is invalid | 🔴 Error |
| 4 | Event parameter value is too long | 🔴 Error |
| 5 | Event has more than 25 parameters | 🟡 Warning |
| 6 | User property name is invalid | 🔴 Error |
| 7 | User property value is too long | 🔴 Error |
| 8 | App instance logs more than 500 unique event types | 🟡 Warning |
| 9 | App instance sets more than 25 unique user properties | 🟡 Warning |
| 10 | App instance exceeds conversion event limit | ℹ️ Info |
| 11 | App instance logs blocked event | 🟡 Warning |
| 12 | App instance sets blocked user property | 🟡 Warning |
| 13 | Event name is reserved | 🔴 Error |
| 14 | Event parameter name is reserved | 🔴 Error |
| 15 | User property name is reserved | 🔴 Error |
| 17 | Parameter array length exceeds limit (200) | 🟡 Warning |
| 18 | Missing or invalid value parameter type | 🔴 Error |
| 19 | Missing currency parameter on a conversion event | 🟡 Warning |
| 20 | Event array parameter name is invalid | 🔴 Error |
| 21 | Event does not support array parameters | 🟡 Warning |
| 22 | Item cannot contain an array-based parameter | 🟡 Warning |
| 23 | Item cannot contain custom parameters | ℹ️ Info |
| 25 | Item array not supported on client's version of Google Play Services (Android only) | ℹ️ Info |
| 28 | Item has more than 27 custom parameters | 🟡 Warning |

Full reference: [Firebase Analytics Error Codes](https://firebase.google.com/docs/analytics/errors)
