// Prints the academic catalog tables as JSON, using the site's own renderer (js/curriculum-data.js).
const fs = require('fs');
const path = require('path');

global.window = {};
global.document = { getElementById: () => ({}) }; // styles count as already present
new Function('window', 'document', fs.readFileSync(path.join(__dirname, '../js/curriculum-data.js'), 'utf8'))(window, document);

const C = window.ACNHS_CURRICULUM;
const parts = { DeliveryRoot: 'renderDeliveryTable', PlanRoot: 'renderPlan', HourSummary: 'renderHourSummary', SpecialtyHours: 'renderSpecialtyHours', ClinicalTable: 'renderClinicalTable' };
const blocks = {};
for (const id of ['bsn', 'asn']) {
  for (const [suffix, fn] of Object.entries(parts)) {
    const el = {};
    C[fn](id, el);
    blocks[id + suffix] = el.innerHTML;
  }
}
process.stdout.write(JSON.stringify({ blocks }));
