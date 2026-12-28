const PHONE_FIELD = /(?:phone|mobile|whatsapp|telephone|contact[\s_-]?(?:number|no))/i;
const EMAIL_FIELD = /email/i;
const NUMERIC_FIELD = /(?:amount|fee|budget|price|salary|discount|tax|balance|paid|quantity|rate|commission|cost|hours|days_count|percentage|percent|duration|progress|expected_value|contract_value|amc_value|service_value|project_value)$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NUMBER_PATTERN = /^(?:\d+\.?\d*|\.\d+)$/;
const DATE_FIELDS = /(?:date|at)$/i;
const TIME_FIELDS = /(?:time|checkin|checkout)$/i;
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const DATE_PAIRS = [
  ['startDate', 'endDate'],
  ['startDate', 'expiryDate'],
  ['registrationDate', 'expiryDate'],
  ['startDate', 'targetCompletionDate'],
  ['startDate', 'expectedEndDate'],
  ['startDate', 'dueDate'],
  ['deploymentDate', 'renewalDate'],
  ['issueDate', 'dueDate'],
  ['startAt', 'endAt'],
  ['fromDate', 'toDate'],
  ['previousExpiry', 'newExpiry']
];
const REQUIRED_FIELDS_BY_RESOURCE = {
  leads: ['companyName', 'contactName'],
  students: ['studentName'],
  clients: ['companyName'],
  contacts: ['clientId', 'contactName'],
  projects: ['projectName', 'clientId'],
  tasks: ['taskName'],
  'service-catalog': ['serviceName'],
  contracts: ['title', 'startDate', 'endDate'],
  amc: ['clientId'],
  amcs: ['clientId'],
  domains: ['domainName', 'clientId', 'expiryDate'],
  websites: ['clientId', 'domainName'],
  attendances: ['employeeId', 'date'],
  leaves: ['employeeId', 'startDate', 'endDate', 'reason'],
  employees: ['name', 'email'],
  invoices: ['clientId', 'dueDate'],
  payments: ['clientId', 'amount'],
  expenses: ['category', 'amount'],
  tickets: ['clientId', 'subject', 'description'],
  followups: ['followUpDate']
};

function isBlank(value) {
  return value === '' || value === null || value === undefined;
}

function validDate(value) {
  if (!(typeof value === 'string' || value instanceof Date)) return false;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
  }
  return !Number.isNaN(new Date(value).getTime());
}

function validateDatePairs(object, path, errors) {
  const keys = new Map(Object.keys(object).map((key) => [key.toLowerCase(), key]));

  for (const [startName, endName] of DATE_PAIRS) {
    const startKey = keys.get(startName.toLowerCase());
    const endKey = keys.get(endName.toLowerCase());
    if (!startKey || !endKey || isBlank(object[startKey]) || isBlank(object[endKey])) continue;

    if (new Date(object[endKey]) < new Date(object[startKey])) {
      errors.push({
        field: path ? `${path}.${endKey}` : endKey,
        message: 'End date must be on or after start date.'
      });
    }
  }
}

function validateTimePairs(object, path, errors) {
  const keys = new Map(Object.keys(object).map((key) => [key.toLowerCase(), key]));
  const startKey = keys.get('checkin');
  const endKey = keys.get('checkout');
  if (!startKey || !endKey) return;

  const checkIn = object[startKey];
  const checkOut = object[endKey];
  const timeOnlyValues = TIME_PATTERN.test(checkIn) && TIME_PATTERN.test(checkOut);
  const dateTimeValues = validDate(checkIn) && validDate(checkOut);
  if (!timeOnlyValues && !dateTimeValues) return;

  if (
    (timeOnlyValues && checkOut < checkIn) ||
    (dateTimeValues && new Date(checkOut) < new Date(checkIn))
  ) {
    errors.push({
      field: path ? `${path}.${endKey}` : endKey,
      message: 'Check-out time must be on or after check-in time.'
    });
  }
}

export function validateRequestBody(body) {
  const errors = [];

  const visit = (value, path = '') => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`));
      return;
    }
    if (!value || typeof value !== 'object' || value instanceof Date) return;

    validateDatePairs(value, path, errors);
    validateTimePairs(value, path, errors);

    for (const [key, fieldValue] of Object.entries(value)) {
      const field = path ? `${path}.${key}` : key;

      if (PHONE_FIELD.test(key) && !isBlank(fieldValue) && !/^[6-9]\d{9}$/.test(String(fieldValue))) {
        errors.push({ field, message: 'Enter a valid 10-digit mobile number.' });
        continue;
      }

      if (EMAIL_FIELD.test(key) && !isBlank(fieldValue)) {
        if (typeof fieldValue !== 'string') {
          errors.push({ field, message: 'Enter a valid email address.' });
        } else {
          value[key] = fieldValue.trim();
          if (value[key] && !EMAIL_PATTERN.test(value[key])) {
            errors.push({ field, message: 'Enter a valid email address.' });
          }
        }
        continue;
      }

      const isAttendanceTime = /^(?:checkin|checkout)$/i.test(key);
      if (TIME_FIELDS.test(key) && !isBlank(fieldValue) && (
        typeof fieldValue !== 'string' ||
        (!TIME_PATTERN.test(fieldValue) && !(isAttendanceTime && validDate(fieldValue)))
      )) {
        errors.push({ field, message: 'Enter a valid time.' });
        continue;
      }

      const normalizedKey = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
      if (NUMERIC_FIELD.test(normalizedKey) && !isBlank(fieldValue)) {
        const numericValue = typeof fieldValue === 'number' ? fieldValue : (
          typeof fieldValue === 'string' && NUMBER_PATTERN.test(fieldValue) ? Number(fieldValue) : NaN
        );
        if (!Number.isFinite(numericValue) || numericValue < 0) {
          errors.push({ field, message: 'Enter a valid non-negative number.' });
        }
        continue;
      }

      if (DATE_FIELDS.test(key) && !isBlank(fieldValue) && !validDate(fieldValue)) {
        errors.push({ field, message: 'Enter a valid date.' });
        continue;
      }

      visit(fieldValue, field);
    }
  };

  visit(body);
  return errors;
}

export function validateRequiredFields(resource, body) {
  const requiredFields = REQUIRED_FIELDS_BY_RESOURCE[resource] || [];
  return requiredFields
    .filter((field) => isBlank(body?.[field]) || (typeof body[field] === 'string' && !body[field].trim()))
    .map((field) => ({ field, message: `${field} is required.` }));
}

export function validateRequest(req, res, next) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const errors = validateRequestBody(body);
  if (req.method === 'POST') {
    const segments = req.path.split('/').filter(Boolean);
    const resourceIndex = segments[1] === 'v1' ? 2 : 1;
    const resource = segments[0] === 'api' && segments.length === resourceIndex + 1
      ? segments[resourceIndex]
      : null;
    if (resource) errors.push(...validateRequiredFields(resource, body));
  }

  if (errors.length) {
    return res.status(400).json({
      success: false,
      message: errors[0].message,
      errors
    });
  }
  return next();
}
