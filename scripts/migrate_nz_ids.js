import mongoose from 'mongoose';
import dotenv from 'dotenv';
import path from 'path';
import Numbering from '../src/models/Numbering.js';
import { DEFAULT_PREFIXES, generateNextNumber, getPrefixForModule } from '../src/services/numberingService.js';

dotenv.config({ path: path.join(process.cwd(), '.env') });

const TARGETS = [
  { collection: 'leads', field: 'leadId', module: 'LEAD', backfillMissing: false },
  { collection: 'clients', field: 'clientId', module: 'CLIENT', backfillMissing: false },
  { collection: 'projects', field: 'projectId', module: 'PROJECT', backfillMissing: false },
  { collection: 'domains', field: 'domainId', module: 'DOMAIN', backfillMissing: true },
  { collection: 'contacts', field: 'contactId', module: 'CONTACT', backfillMissing: true },
  { collection: 'tasks', field: 'taskId', module: 'TASK', backfillMissing: false },
  { collection: 'invoices', field: 'invoiceNumber', module: 'INVOICE', backfillMissing: false },
  { collection: 'employees', field: 'employeeId', module: 'EMPLOYEE', backfillMissing: false },
  { collection: 'quotations', field: 'quotationNumber', module: 'QUOTATION', backfillMissing: false },
  { collection: 'tickets', field: 'ticketId', module: 'TICKET', backfillMissing: false },
  { collection: 'contracts', field: 'contractNumber', module: 'CONTRACT', backfillMissing: false },
  { collection: 'expenses', field: 'expenseId', module: 'EXPENSE', backfillMissing: false },
  { collection: 'payments', field: 'paymentId', module: 'PAYMENT', backfillMissing: false },
  { collection: 'payments', field: 'receiptNumber', module: 'RECEIPT', backfillMissing: false },
  { collection: 'websites', field: 'websiteId', module: 'WEBSITE', backfillMissing: false },
  { collection: 'amcs', field: 'amcNumber', module: 'AMC', backfillMissing: false },
  { collection: 'servicecatalogs', field: 'serviceId', module: 'SERVICE', backfillMissing: false },
  { collection: 'creditnotes', field: 'creditNoteNumber', module: 'CREDITNOTE', backfillMissing: false },
  { collection: 'bugs', field: 'bugId', module: 'BUG', backfillMissing: false },
  { collection: 'changerequests', field: 'crNumber', module: 'CHANGEREQUEST', backfillMissing: false },
  { collection: 'procurements', field: 'poNumber', module: 'PURCHASE', backfillMissing: false }
];

function convertLegacyId(oldValue, targetPrefix) {
  if (!oldValue || typeof oldValue !== 'string') return null;
  if (!oldValue.startsWith('INN-')) return null;

  // Preserve numeric sequence at the end (e.g. INN-CLI-000001 -> NZ-CLIENT-000001)
  const match = oldValue.match(/(\d+)$/);
  if (match) {
    const seq = String(Number(match[1])).padStart(6, '0');
    return `${targetPrefix}${seq}`;
  }
  return oldValue.replace(/^INN-[A-Z0-9]+-/, targetPrefix);
}

async function runMigration() {
  await mongoose.connect(process.env.MONGODB_URI, { family: 4 });
  const db = mongoose.connection.db;

  console.log('=== 1. Migrating Numbering Sequences ===');
  const numberings = await Numbering.find({});
  let seqUpdated = 0;
  for (const num of numberings) {
    const modKey = String(num.module || '').toUpperCase();
    const expectedPrefix = DEFAULT_PREFIXES[modKey] || getPrefixForModule(modKey);
    if (num.prefix !== expectedPrefix || num.padding !== 6) {
      await Numbering.updateOne(
        { _id: num._id },
        { $set: { prefix: expectedPrefix, padding: 6 } }
      );
      console.log(`  [Numbering] ${modKey}: "${num.prefix}" -> "${expectedPrefix}" (currentNumber=${num.currentNumber})`);
      seqUpdated++;
    }
  }
  console.log(`Updated ${seqUpdated} Numbering sequence(s).\n`);

  console.log('=== 2. Migrating Existing Records (INN-* -> NZ-*) ===');
  let totalMigrated = 0;
  let totalBackfilled = 0;

  for (const target of TARGETS) {
    const col = db.collection(target.collection);
    const targetPrefix = getPrefixForModule(target.module);

    const legacyDocs = await col.find({ [target.field]: { $regex: '^INN-' } }).toArray();
    for (const doc of legacyDocs) {
      const newVal = convertLegacyId(doc[target.field], targetPrefix);
      if (newVal && newVal !== doc[target.field]) {
        await col.updateOne({ _id: doc._id }, { $set: { [target.field]: newVal } });
        console.log(`  [${target.collection}] ${doc[target.field]} -> ${newVal}`);
        totalMigrated++;
      }
    }

    if (target.backfillMissing) {
      const missingDocs = await col.find({
        $or: [{ [target.field]: { $exists: false } }, { [target.field]: null }, { [target.field]: '' }]
      }).toArray();
      for (const doc of missingDocs) {
        const generated = await generateNextNumber(target.module, doc.companyId || null);
        await col.updateOne({ _id: doc._id }, { $set: { [target.field]: generated } });
        console.log(`  [${target.collection}] (backfill) -> ${generated}`);
        totalBackfilled++;
      }
    }
  }

  console.log(`\nMigration complete: ${totalMigrated} record(s) migrated, ${totalBackfilled} record(s) backfilled.`);
  await mongoose.disconnect();
}

runMigration().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
