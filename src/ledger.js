const usdFormatters = [0, 2].map((digits) => new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  minimumFractionDigits: digits,
  maximumFractionDigits: digits,
}));

export function formatUsd(cents, digits = 2) {
  return usdFormatters[digits === 0 ? 0 : 1].format((cents || 0) / 100);
}

export function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

export function createExpense(fields = {}) {
  const currency = fields.currency === 'JPY' ? 'JPY' : 'USD';
  const scale = currency === 'JPY' ? 1 : 100;
  const amountMinor = fields.amount == null ? null : Math.round(fields.amount * scale);
  const amount = amountMinor == null ? null : amountMinor / scale;
  const status = fields.status || (amount == null ? 'draft' : 'posted');
  const createdAt = fields.createdAt || new Date().toISOString();
  const usdCents = status === 'posted' && currency === 'USD' ? amountMinor : fields.usdCents ?? null;
  return {
    id: fields.id || crypto.randomUUID(),
    date: localDate(),
    createdAt,
    updatedAt: createdAt,
    title: '',
    note: '',
    category: '',
    payment: '',
    receipt: null,
    fxDate: null,
    fxRate: null,
    review: '',
    ...fields,
    amount, amountMinor, currency, status, usdCents,
  };
}

const rates = new Map();

function startOfRateWindow(date) {
  const first = new Date(date + 'T12:00:00Z');
  first.setUTCDate(first.getUTCDate() - 14);
  return first.toISOString().slice(0, 10);
}

async function fetchRate(date) {
  const params = new URLSearchParams({
    base: 'JPY', quotes: 'USD', from: startOfRateWindow(date), to: date, providers: 'ECB',
  });
  const response = await fetch('https://api.frankfurter.dev/v2/rates?' + params, {
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error('Historical exchange rate is temporarily unavailable.');

  const result = await response.json();
  if (!Array.isArray(result)) throw new Error('Unexpected exchange rate response.');
  let latest;
  for (const row of result) {
    if (row.base !== 'JPY' || row.quote !== 'USD' || !Number.isFinite(row.rate)
      || row.rate <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || row.date > date) continue;
    if (!latest || row.date > latest.date) latest = row;
  }
  if (!latest) throw new Error('No exchange rate has been published for this period.');
  return { fxRate: latest.rate, fxDate: latest.date };
}

export async function convertToUsd(expense) {
  const amount = expense.amount;
  if (amount == null) return { usdCents: null, fxRate: null, fxDate: null };
  if (expense.currency === 'USD') return { usdCents: Math.round(amount * 100), fxRate: null, fxDate: null };
  const date = expense.date;
  if (!rates.has(date)) {
    rates.set(date, fetchRate(date).catch((error) => {
      rates.delete(date);
      throw error;
    }));
  }
  const rate = await rates.get(date);
  return { ...rate, usdCents: Math.round(amount * rate.fxRate * 100) };
}

let database;

function openDatabase() {
  if (!database) {
    database = new Promise((resolve, reject) => {
      const request = indexedDB.open('outlay', 1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('expenses', { keyPath: ['scope', 'id'] });
        store.createIndex('scope', 'scope');
      };
      request.onerror = () => reject(new Error('Outlay could not open storage in this browser.'));
      request.onsuccess = () => {
        const connection = request.result;
        connection.onversionchange = () => {
          connection.close();
          database = null;
        };
        resolve(connection);
      };
    }).catch((error) => {
      database = null;
      throw error;
    });
  }
  return database;
}

async function runStore(mode, operation) {
  const connection = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = connection.transaction('expenses', mode);
    const request = operation(transaction.objectStore('expenses'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error || new Error('The expense could not be saved.'));
  });
}

export async function getExpenses(scope = 'guest') {
  const records = await runStore('readonly', (store) => store.index('scope').getAll(scope));
  return records.map(({ expense }) => expense);
}

export function saveExpense(expense, scope = 'guest') {
  return runStore('readwrite', (store) => store.put({ scope, id: expense.id, expense }));
}
