// =========================================================================
// Firebase error tracking
// =========================================================================
if (admin.apps.length === 0) {
admin.initializeApp();
}
const { logger } = require("firebase-functions");
const cors = require('cors')({ origin: true });
const admin = require('firebase-admin');
const { BigQuery } = require('@google-cloud/bigquery');
const bigquery = new BigQuery();
const { onCall } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const db = admin.firestore();


// Array for multiple BQ tables (if needed)
const PROPERTIES = [
 { name: 'Property 1', tableId: 'googlecloudproject.bqtablename' },
 { name: 'Property 2', tableId: 'googlecloudproject.bqtablename2' },
 { name: 'Property 3', tableId: 'googlecloudproject.bqtablename3' },
 { name: 'Property 4', tableId: 'googlecloudproject.bqtablename4' },
];


async function syncFirebaseErrorMetrics(startOffsetDays, endOffsetDays) {
 const batch = admin.firestore().batch();
 let totalSavedRecords = 0;


 for (const prop of PROPERTIES) {
   const query = `
     SELECT
       FORMAT_DATE('%Y-%m-%d', PARSE_DATE('%Y%m%d', event_date)) AS date_string,
       param.value.int_value AS error_code,
       COUNT(1) AS error_count
     FROM
       \`${prop.tableId}.events_*\`,
       UNNEST(event_params) AS param
     WHERE
       _TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE(), INTERVAL @start_offset DAY))
                         AND FORMAT_DATE('%Y%m%d', DATE_SUB(CURRENT_DATE(), INTERVAL @end_offset DAY))
       AND param.key = 'firebase_error'
     GROUP BY
       date_string,
       error_code
     HAVING error_code IS NOT NULL
   `;


   const options = {
     query: query,
     params: {
       start_offset: startOffsetDays,
       end_offset: endOffsetDays
     },
     location: 'EU'
   };


   try {
     const [rows] = await bigquery.query(options);


     rows.forEach(row => {
       const docId = `${row.date_string}_${prop.name.replace(/\s+/g, '')}_${row.error_code}`;
       const docRef = admin.firestore().collection('firebase_error_metrics').doc(docId);
      
       batch.set(docRef, {
         date: row.date_string,
         propertyName: prop.name,
         errorCode: parseInt(row.error_code),
         count: parseInt(row.error_count),
         updatedAt: admin.firestore.FieldValue.serverTimestamp()
       }, { merge: true });
      
       totalSavedRecords++;
     });
   } catch (err) {
     logger.error(`Failed executing BigQuery error sync execution pipeline for ${prop.name}:`, err);
   }
 }


 if (totalSavedRecords > 0) {
   await batch.commit();
 }
  return { success: true, recordsSynced: totalSavedRecords };
}


/**
* Automated running at 4am daily
* Region needs updating based on your relevant regions
* Set to run daily, can be updated to the time that works for you
*/
exports.dailyFirebaseErrorSync = onSchedule({
 schedule: "0 4 * * *",
 // Replace region where needed
 region: "europe-west2"
}, async (event) => {
 logger.info("Beginning rolling 3-day automated overwrite synchronization sync step...");
 await syncFirebaseErrorMetrics(3, 1);
});


/**
* Manual backfill trigger
* Region will need to be updated if using different one
* CORS is dynamically whitelisted to process actions originating from the site
* update URL for where you deploy.
*/
exports.triggerHistoricErrorBackfill = onCall({
 cors: ["https://examplefirebaseproject.web.app"],
 region: "europe-west2"
}, async (request) => {
 const lookbackRange = request.data.days || 30;
 logger.info(`Executing manual explicit historic telemetry backfill for lookback of ${lookbackRange} days.`);
 return await syncFirebaseErrorMetrics(lookbackRange, 1);
});
