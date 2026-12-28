import Numbering from '../models/Numbering.js';

export const DEFAULT_PREFIXES = {
  LEAD: 'NZ-LEAD-',
  STUDENT: 'NZ-STU-',
  CLIENT: 'NZ-CLIENT-',
  PROJECT: 'NZ-PROJ-',
  DOMAIN: 'NZ-DOM-',
  CONTACT: 'NZ-CONT-',
  TASK: 'NZ-TASK-',
  INVOICE: 'NZ-INV-',
  EMPLOYEE: 'NZ-EMP-',
  QUOTATION: 'NZ-QUO-',
  TICKET: 'NZ-TCK-',
  CONTRACT: 'NZ-CON-',
  EXPENSE: 'NZ-EXP-',
  PURCHASE: 'NZ-PO-',
  PAYMENT: 'NZ-PAY-',
  RECEIPT: 'NZ-REC-',
  CHANGEREQUEST: 'NZ-CR-',
  BUG: 'NZ-BUG-',
  WEBSITE: 'NZ-WEB-',
  HOSTING: 'NZ-HST-',
  AMC: 'NZ-AMC-',
  SERVICE: 'NZ-SRV-',
  CREDITNOTE: 'NZ-CN-'
};

export const getPrefixForModule = (moduleName) => {
  const modKey = String(moduleName || '').trim().toUpperCase();
  return DEFAULT_PREFIXES[modKey] || `NZ-${modKey}-`;
};

export const generateNextNumber = async (moduleName, companyId = null) => {
  const modKey = String(moduleName || '').trim().toUpperCase();
  const expectedPrefix = getPrefixForModule(modKey);

  let record = await Numbering.findOneAndUpdate(
    { module: modKey },
    {
      $inc: { currentNumber: 1 },
      $setOnInsert: { prefix: expectedPrefix, padding: 6, companyId }
    },
    { new: true, upsert: true }
  );

  // Ensure any legacy INN-* prefix in an existing Numbering doc is upgraded to NZ-*
  if (!record.prefix || record.prefix.startsWith('INN-') || record.padding !== 6) {
    record = await Numbering.findByIdAndUpdate(
      record._id,
      { $set: { prefix: expectedPrefix, padding: 6 } },
      { new: true }
    );
  }

  const numStr = String(record.currentNumber).padStart(record.padding || 6, '0');
  return `${record.prefix}${numStr}${record.suffix || ''}`;
};
