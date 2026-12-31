import { useEffect, useState } from 'react';
import {
  ArrowDownToLine, ArrowDownRight, ArrowLeft, ArrowRight, Camera, Check,
  ChevronLeft, ChevronRight, CircleAlert, Cloud, FileText,
  Image, ListFilter, Pencil, ReceiptText, Search, Smartphone, Wallet,
} from 'lucide-react';
import { formatUsd, localDate } from './ledger.js';

export const categories = [
  ['groceries', 'Groceries'], ['snacks', 'Snacks'], ['food', 'Food & dining'],
  ['fun', 'Fun'], ['academics', 'Academics'], ['transport', 'Transport'],
  ['shopping', 'Shopping'], ['bills', 'Bills'], ['health', 'Health'], ['other', 'Other'],
];

const usdOriginal = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const jpyOriginal = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'JPY' });
const months = Array.from({ length: 12 }, (_, index) => new Date(2020, index));
const monthName = (date, month = 'long') => date.toLocaleDateString('en-US', { month });
export const categoryName = (id) => categories.find(([value]) => value === id)?.[1] || 'Uncategorized';
export const paymentName = (value) => ({ cash: 'Cash', card: 'Credit card' })[value] || 'Unspecified';
export const titleOf = (entry) => entry.title || (entry.category ? categoryName(entry.category) : (
  entry.receipt || entry.receiptPath ? 'Receipt' : 'Expense'
));
export const dateLabel = (date) => new Date(date + 'T12:00:00').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric',
});
const originalAmount = (entry) => (entry.currency === 'JPY' ? jpyOriginal : usdOriginal).format(entry.amount);
export const isReview = (entry) => entry.status === 'draft' || Boolean(entry.review) || entry.usdCents == null;
function receiptStatus(entry) {
  if (!entry?.receipt && !entry?.receiptPath) return null;
  return entry.checkedAt ? 'checked' : 'unchecked';
}

function ReceiptStatus({ status }) {
  if (!status) return null;
  return <span className={'receipt-status receipt-status-' + status}>
    {status === 'checked' && <Check size={12} strokeWidth={2} />}
    {status === 'checked' ? 'Checked' : 'Unchecked'}
  </span>;
}

export const sortExpenses = (entries) => [...entries].sort((a, b) => (
  b.date.localeCompare(a.date) || (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt)
));
const ofMonth = (entries, year, month) => {
  const prefix = year + '-' + String(month + 1).padStart(2, '0');
  return entries.filter((entry) => entry.date.startsWith(prefix));
};
const usdTotal = (entries) => entries.reduce((sum, entry) => (
  sum + (entry.status === 'posted' ? entry.usdCents || 0 : 0)
), 0);

export function ReceiptMotif() {
  return <div className="receipt-art" aria-hidden="true">
    <div className="receipt-shadow" />
    <div className="receipt-paper"><span /><i /><i /><i /><i /><b /><em /></div>
    <ArrowDownRight className="receipt-arrow" size={31} strokeWidth={1.25} />
  </div>;
}

export function CaptureCard({ onCamera, onUpload, saving }) {
  return <section className="capture-card">
    <div className="capture-copy">
      <h2>Save a receipt</h2>
      <p>Take a photo now. Outlay will read the details and keep the image for later.</p>
    </div>
    <ReceiptMotif />
    <div className="capture-actions">
      <button className="button button-lime" onClick={onCamera} disabled={saving}>
        <Camera size={17} /> {saving ? 'Saving photo…' : 'Take a photo'}
      </button>
      <button className="text-button capture-upload" onClick={onUpload} disabled={saving}>
        <Image size={15} /> Choose a photo
      </button>
    </div>
  </section>;
}

function EntryAmount({ entry }) {
  if (entry.amount == null) return <span className="amount-pending">Enter total</span>;
  if (entry.status === 'draft' || entry.usdCents == null) {
    return <span className="entry-amount"><strong>{originalAmount(entry)}</strong>
      <small>{entry.status === 'draft' ? 'Review' : 'Rate pending'}</small></span>;
  }
  return <span className="entry-amount"><strong>{formatUsd(entry.usdCents)}</strong>
    {entry.currency === 'JPY' && <small>{originalAmount(entry)}</small>}</span>;
}

export function ExpenseList({ entries, onOpen, empty, showHeading = true }) {
  if (!entries.length) return <div className="empty-list">
    <span className="empty-icon"><ReceiptText size={20} strokeWidth={1.5} /></span>
    <p>{empty}</p>
  </div>;
  return <div className="expense-list">
    {showHeading && <div className="expense-table-head" aria-hidden="true">
      <span>Expense</span><span>Date</span><span>Payment</span><span>Amount</span><span />
    </div>}
    {entries.map((entry) => <button type="button" className="expense-row" key={entry.id} onClick={() => onOpen(entry.id)}>
      <span className="expense-identity">
        <span className={'entry-icon' + (isReview(entry) ? ' entry-icon-review' : '')}>
          {entry.receipt || entry.receiptPath ? <ReceiptText size={17} /> : <FileText size={17} />}
        </span>
        <span className="entry-description">
          <strong>{titleOf(entry)}</strong>
          <small><span className="list-mobile-date">{dateLabel(entry.date)} · </span>{categoryName(entry.category)}
            <ReceiptStatus status={receiptStatus(entry)} />
            {isReview(entry) && <span className="review-dot" title="Needs review" />}
          </small>
        </span>
      </span>
      <span className="row-date">{dateLabel(entry.date)}</span>
      <span className="row-payment">{paymentName(entry.payment)}</span>
      <EntryAmount entry={entry} />
      <ChevronRight className="row-arrow" size={15} />
    </button>)}
  </div>;
}

function MonthlyChart({ entries, year, month, onYear, onMonth }) {
  const values = months.map((_, index) => usdTotal(ofMonth(entries, year, index)));
  const largest = Math.max(...values, 0);
  const step = largest > 0 ? Math.max(100, 10 ** Math.floor(Math.log10(largest / 4))) : 2500;
  const limit = largest > 0 ? Math.max(4 * step, Math.ceil(largest / (4 * step)) * 4 * step) : 10000;
  const scale = [1, .75, .5, .25, 0];
  return <div className="monthly-chart">
    <div className="chart-heading">
      <h2>Monthly spending</h2>
      <div className="year-picker">
        <button className="icon-button" onClick={() => onYear(year - 1)} aria-label="Previous year"><ChevronLeft size={15} /></button>
        <span>{year}</span>
        <button className="icon-button" onClick={() => onYear(year + 1)} aria-label="Next year"><ChevronRight size={15} /></button>
      </div>
    </div>
    <div className="chart">
      <div className="chart-scale" aria-hidden="true">
        {scale.map((point) => <span key={point}>{formatUsd(limit * point, 0)}</span>)}
      </div>
      <div className="chart-data">
        <div className="chart-grid" aria-hidden="true">{scale.map((point) => <i key={point} />)}</div>
        <div className="chart-bars">
          {values.map((value, index) => <button key={index} className={'chart-month' + (month === index ? ' selected' : '')}
            onClick={() => onMonth(index)} aria-pressed={month === index}
            aria-label={monthName(months[index]) + ', ' + formatUsd(value)}
            title={monthName(months[index]) + ' · ' + formatUsd(value)}>
            <span className="bar" style={{ '--bar-height': Math.max(1.5, value / limit * 100) + '%' }} />
            <span className="bar-label">{monthName(months[index], 'short')}</span>
          </button>)}
        </div>
      </div>
    </div>
  </div>;
}

function Breakdown({ entries, label }) {
  const [view, setView] = useState('category');
  const totals = new Map();
  for (const entry of entries) {
    if (entry.status !== 'posted' || !entry.usdCents) continue;
    const name = view === 'category' ? categoryName(entry.category) : paymentName(entry.payment);
    totals.set(name, (totals.get(name) || 0) + entry.usdCents);
  }
  const rows = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const total = usdTotal(entries);
  return <section className="panel breakdown">
    <div className="panel-heading">
      <h2>Breakdown</h2><span className="section-date">{label}</span>
    </div>
    <div className="segments" aria-label="Breakdown by">
      <button className={view === 'category' ? 'selected' : ''} aria-pressed={view === 'category'} onClick={() => setView('category')}>Category</button>
      <button className={view === 'payment' ? 'selected' : ''} aria-pressed={view === 'payment'} onClick={() => setView('payment')}>Payment</button>
    </div>
    {rows.length ? <ul className="breakdown-list">{rows.map(([name, amount]) => <li key={name}>
      <div><span>{name}</span><strong>{formatUsd(amount)}</strong></div>
      <div className="breakdown-track"><span style={{ width: amount / total * 100 + '%' }} /></div>
    </li>)}</ul> : <p className="breakdown-empty">No spending this month.</p>}
  </section>;
}

export function Overview({ entries, onCamera, onUpload, onOpen, onActivity, saving }) {
  const today = new Date();
  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const monthEntries = ofMonth(entries, year, month);
  const uncheckedCount = entries.filter((entry) => receiptStatus(entry) === 'unchecked').length;
  const monthLabel = monthName(months[month]) + ' ' + year;

  return <>
    <div className="dashboard-grid">
      <section className="panel spending-panel" aria-label="Spending totals">
        <div className="spending-totals">
          <div className="spending-primary">
            <span className="eyebrow">{monthLabel}</span>
            <strong>{formatUsd(usdTotal(monthEntries))}</strong>
            <small>{monthEntries.length} {monthEntries.length === 1 ? 'entry' : 'entries'} this month</small>
          </div>
          <div className="spending-secondary">
            <span className="eyebrow">All time</span>
            <strong>{formatUsd(usdTotal(entries))}</strong>
            <small>USD total</small>
          </div>
        </div>
        <MonthlyChart entries={entries} year={year} month={month} onYear={setYear} onMonth={setMonth} />
      </section>
      <div className="dashboard-side">
        <CaptureCard onCamera={onCamera} onUpload={onUpload} saving={saving} />
        <button className="panel review-panel" onClick={() => onActivity('unchecked')}>
          <span className="review-icon"><CircleAlert size={19} strokeWidth={1.65} /></span>
          <span><strong>Unchecked receipts</strong><small>{uncheckedCount === 1 ? '1 receipt' : uncheckedCount + ' receipts'}</small></span>
          <ArrowRight size={17} />
        </button>
      </div>
      <section className="panel recent-panel">
        <div className="panel-heading"><h2>Recent activity</h2>
          <button className="text-button" onClick={() => onActivity('all')}>View activity <ArrowRight size={15} /></button>
        </div>
        <ExpenseList entries={sortExpenses(entries).slice(0, 5)} onOpen={onOpen} empty="Your expenses will appear here." />
      </section>
      <Breakdown entries={monthEntries} label={monthName(months[month], 'short') + ' ' + year} />
    </div>
  </>;
}

export function Activity({ entries, filter, setFilter, onOpen }) {
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState('');
  const [payment, setPayment] = useState('');
  const [category, setCategory] = useState('');
  const query = search.trim().toLowerCase();
  const availableMonths = [...new Set(entries.map((entry) => entry.date.slice(0, 7)))].sort().reverse();
  const filtered = sortExpenses(entries.filter((entry) => (
    (filter !== 'review' || isReview(entry))
    && (filter !== 'checked' && filter !== 'unchecked' || receiptStatus(entry) === filter)
    && (!month || entry.date.startsWith(month))
    && (!payment || payment === entry.payment)
    && (!category || category === entry.category)
    && (!query || [titleOf(entry), entry.note, categoryName(entry.category), paymentName(entry.payment)]
      .some((value) => value?.toLowerCase().includes(query)))
  )));
  return <section className="panel activity-panel">
    <div className="activity-bar">
      <div className="segments activity-status" aria-label="Entry status">
        <button className={filter === 'all' ? 'selected' : ''} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>All entries</button>
        <button className={filter === 'unchecked' ? 'selected' : ''} aria-pressed={filter === 'unchecked'} onClick={() => setFilter('unchecked')}>Unchecked</button>
        <button className={filter === 'checked' ? 'selected' : ''} aria-pressed={filter === 'checked'} onClick={() => setFilter('checked')}>Checked</button>
        <button className={filter === 'review' ? 'selected' : ''} aria-pressed={filter === 'review'} onClick={() => setFilter('review')}>Needs review</button>
      </div>
      <label className="search-input"><Search size={16} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)}
        placeholder="Search expenses" aria-label="Search expenses" /></label>
    </div>
    <div className="activity-filters">
      <ListFilter size={16} aria-hidden="true" />
      <select aria-label="Filter by month" value={month} onChange={(event) => setMonth(event.target.value)}>
        <option value="">All months</option>
        {availableMonths.map((value) => <option key={value} value={value}>{new Date(value + '-01T12:00:00')
          .toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</option>)}
      </select>
      <select aria-label="Filter by payment" value={payment} onChange={(event) => setPayment(event.target.value)}>
        <option value="">All payments</option><option value="cash">Cash</option><option value="card">Credit card</option>
      </select>
      <select aria-label="Filter by category" value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="">All categories</option>
        {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <span className="filtered-total">{formatUsd(usdTotal(filtered))} USD</span>
    </div>
    <ExpenseList entries={filtered} onOpen={onOpen} empty={{
      review: 'No entries need review.',
      checked: 'No checked receipts to show.',
      unchecked: 'No unchecked receipts to show.',
    }[filter] || 'No expenses to show.'} />
  </section>;
}

export function AddExpense({ onCamera, onUpload, onManual, saving, entries, onOpen }) {
  const latest = [...entries]
    .sort((a, b) => (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt))
    .slice(0, 3);
  return <div className="add-layout">
    <CaptureCard onCamera={onCamera} onUpload={onUpload} saving={saving} />
    <button className="panel manual-card" onClick={onManual}>
      <span className="manual-icon"><Pencil size={22} strokeWidth={1.5} /></span>
      <span><strong>Enter manually</strong><small>Add an expense without a photo.</small></span>
      <ArrowRight size={18} />
    </button>
    {latest.length > 0 && <section className="panel add-recent">
      <div className="panel-heading"><h2>Recently added</h2></div>
      <ExpenseList entries={latest} onOpen={onOpen} showHeading={false} />
    </section>}
  </div>;
}

function ReceiptPreview({ entry, readReceipt, onRetryScan, canScan }) {
  const [state, setState] = useState({ url: '', extension: '', error: '' });
  const [angle, setAngle] = useState(0);
  const [aspect, setAspect] = useState(1);
  const radians = angle * Math.PI / 180;
  const sin = Math.abs(Math.sin(radians));
  const cos = Math.abs(Math.cos(radians));
  const scale = Math.min(1, 1 / (cos + sin / aspect), 1 / (cos + sin * aspect));
  useEffect(() => {
    let active = true;
    let url;
    setState({ url: '', error: '' });
    readReceipt(entry).then((blob) => {
      if (!active) return;
      url = URL.createObjectURL(blob);
      setState({ url, extension: blob.type.split('/')[1] || 'jpg', error: '' });
    }).catch(() => {
      if (active) setState({ url: '', error: 'The photo is unavailable. Check your connection and reopen this expense.' });
    });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [entry.id, entry.receiptPath, readReceipt]);

  return <section className="panel photo-panel">
    <div className="panel-heading">
      <h2>Receipt photo</h2>
      {state.url && <a className="text-button" href={state.url} download={(entry.title || 'receipt') + '.' + state.extension}>
        <ArrowDownToLine size={16} /> Save image
      </a>}
    </div>
    {state.url ? <a href={state.url} target="_blank" rel="noreferrer" className="receipt-preview">
      <img src={state.url} alt="Receipt photo" onLoad={({ currentTarget }) => {
        setAspect(currentTarget.naturalWidth / currentTarget.naturalHeight || 1);
      }} style={angle ? { transform: 'rotate(' + angle + 'deg) scale(' + scale + ')' } : undefined} />
    </a> : <p className="photo-status">{state.error || 'Opening photo…'}</p>}
    {state.url && <details className="receipt-straighten">
      <summary>Straighten photo</summary>
      <label>
        <span>Rotation <output>{angle}°</output></span>
        <input type="range" min="-180" max="180" value={angle} aria-label="Receipt rotation"
          onChange={(event) => setAngle(Number(event.target.value))} />
      </label>
      <button className="button button-outline" type="button" disabled={!canScan || angle === 0}
        onClick={() => onRetryScan(entry.id, angle)}>Read straightened photo</button>
    </details>}
  </section>;
}

export function ExpenseEditor({ entry, defaultCurrency, onSave, onSetChecked, onClose, onDelete,
  onRetryScan, readReceipt, scanProgress, scanSuggestion, busy, error }) {
  const [edits, setEdits] = useState({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const status = receiptStatus(entry);
  const savedFields = {
    amount: entry?.amount == null ? '' : String(entry.amount),
    currency: entry?.currency || defaultCurrency,
    date: entry?.date || localDate(),
    title: entry?.title || '',
    category: entry?.category || '',
    payment: entry?.payment || '',
    note: entry?.note || '',
  };
  const { message: suggestionMessage, ...suggestions } = scanSuggestion || {};
  if (suggestions.amount != null) suggestions.amount = String(suggestions.amount);
  const form = { ...savedFields, ...suggestions, ...edits };
  const canCheckSaved = entry?.status === 'posted' && entry.amount != null
    && Object.keys(savedFields).every((field) => form[field] === savedFields[field]);
  const change = (name) => (event) => {
    const { value } = event.target;
    setEdits((current) => ({ ...current, [name]: value }));
  };
  return <>
    <button className="text-button back-button" onClick={onClose}><ArrowLeft size={16} /> Back</button>
    <div className={'editor-layout' + (status ? ' with-photo' : '')}>
      <form className="panel expense-form" onSubmit={(event) => {
        event.preventDefault();
        onSave(form, { check: event.nativeEvent.submitter?.value === 'check' });
      }}>
        <div className="panel-heading"><h2>{entry ? 'Expense details' : 'New expense'}</h2></div>
        {status && <div className="receipt-check-row">
          <ReceiptStatus status={status} />
          {status === 'checked' && <button className="text-button" type="button" disabled={busy}
            onClick={() => onSetChecked(false)}>Mark unchecked</button>}
          {status === 'unchecked' && canCheckSaved && <button className="text-button" type="button" disabled={busy}
            onClick={() => onSetChecked(true)}>Mark checked</button>}
        </div>}
        {suggestionMessage ? <div className="inline-note" role="status"><ReceiptText size={16} />{suggestionMessage}</div>
          : entry?.review && <div className="inline-note"><CircleAlert size={16} />{entry.review}</div>}
        {scanProgress != null && <div className="inline-note" role="status"><ReceiptText size={16} /> {scanProgress <= 12 ? 'Preparing receipt reader…' : 'Reading receipt · ' + scanProgress + '%'}</div>}
        {status && entry.scanState !== 'queued' && scanProgress == null && <button className="text-button retry-button" type="button"
          disabled={busy} onClick={() => onRetryScan(entry.id)}><ReceiptText size={15} /> Read receipt again</button>}
        <div className="field-row amount-fields">
          <label>Total paid<input required value={form.amount} onChange={change('amount')} inputMode={form.currency === 'JPY' ? 'numeric' : 'decimal'}
            placeholder={form.currency === 'JPY' ? '0' : '0.00'} /></label>
          <label>Currency<select value={form.currency} onChange={change('currency')}><option value="USD">USD</option><option value="JPY">JPY</option></select></label>
        </div>
        <div className="field-row">
          <label>Purchase date<input type="date" required value={form.date} onChange={change('date')} max={localDate()} /></label>
          <label>Paid with<select value={form.payment} onChange={change('payment')}>
            <option value="">Unspecified</option><option value="cash">Cash</option><option value="card">Credit card</option>
          </select></label>
        </div>
        <label>Title <span className="optional">optional</span><input maxLength={120} value={form.title} onChange={change('title')} placeholder="What was it for?" /></label>
        <label>Category<select value={form.category} onChange={change('category')}><option value="">Uncategorized</option>
          {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Note <span className="optional">optional</span><textarea rows={3} maxLength={2000} value={form.note} onChange={change('note')} /></label>
        {entry?.currency === 'JPY' && entry.usdCents != null && entry.fxRate && <p className="fx-note">
          {originalAmount(entry)} was recorded as {formatUsd(entry.usdCents)} at ¥{(1 / entry.fxRate).toFixed(2)} per USD
          {entry.fxDate ? ' · rate dated ' + dateLabel(entry.fxDate) : ''}.
        </p>}
        {entry?.status === 'posted' && entry.usdCents == null && <p className="fx-note">The USD conversion is pending. Outlay will retry when connected.</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="form-actions">
          <button type="submit" className="button button-primary" disabled={busy}>{busy ? 'Saving…' : 'Save expense'}</button>
          {status && !canCheckSaved && <button type="submit" value="check" className="button button-outline" disabled={busy}>
            Save &amp; mark checked
          </button>}
          {entry && <button type="button" className="text-button delete-button" onClick={() => setConfirmDelete(true)}>Delete</button>}
        </div>
        {confirmDelete && <div className="delete-confirm" role="alert">
          <p>Delete this expense and its receipt?</p>
          <button type="button" className="button button-danger" disabled={busy} onClick={onDelete}>Delete expense</button>
          <button type="button" className="text-button" onClick={() => setConfirmDelete(false)}>Keep expense</button>
        </div>}
      </form>
      {status && <ReceiptPreview entry={entry} readReceipt={readReceipt} onRetryScan={onRetryScan}
        canScan={!busy && entry.scanState !== 'queued' && scanProgress == null} />}
    </div>
  </>;
}

export function Settings({ defaultCurrency, onCurrency, cloudEnabled, user, onSignIn, onSignOut, onCopy,
  syncing, connectionLabel, onSync, install, onInstall, smallScreen }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const run = async (action) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      setMessage(await action() || '');
    } catch (failure) {
      setError(failure.message || 'Try again in a moment.');
    } finally {
      setBusy(false);
    }
  };
  return <div className="settings-layout">
    <section className="panel settings-panel">
      <div className="panel-heading"><h2><Cloud size={19} /> Device sync</h2></div>
      {!cloudEnabled ? <p>This build uses storage on this device. Configure a private Supabase project to sync with your other devices.</p>
        : user ? <>
          <p>Signed in as <strong>{user.email}</strong> · {connectionLabel}</p>
          <div className="settings-actions">
            <button className="button button-primary" disabled={busy || syncing} onClick={onSync}>{syncing ? 'Syncing…' : 'Sync now'}</button>
            <button className="button button-outline" disabled={busy} onClick={() => run(async () => {
              const copied = await onCopy();
              return copied ? 'Copied ' + copied + (copied === 1 ? ' entry' : ' entries') + ' from this device.' : 'No additional device expenses to copy.';
            })}>Copy device expenses</button>
            <button className="text-button" disabled={busy} onClick={() => run(onSignOut)}>Sign out</button>
          </div>
        </> : <form onSubmit={(event) => {
          event.preventDefault();
          run(async () => { await onSignIn(email.trim(), password); setPassword(''); });
        }}>
          <p>Sign in with the same account on your phone and laptop.</p>
          <label>Email<input type="email" autoComplete="username" required value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
          <button className="button button-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        </form>}
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p className="inline-note" role="status">{message}</p>}
    </section>
    <section className="panel settings-panel">
      <div className="panel-heading"><h2><Wallet size={19} /> Currency</h2></div>
      <label>Default for new expenses<select value={defaultCurrency} onChange={(event) => onCurrency(event.target.value)}>
        <option value="USD">US dollar (USD)</option><option value="JPY">Japanese yen (JPY)</option>
      </select></label>
      <p>Summaries are in USD. JPY expenses use the rate for the purchase date or the latest published rate before it.</p>
    </section>
    <section className="panel settings-panel">
      <div className="panel-heading"><h2><Smartphone size={19} /> Install Outlay</h2></div>
      {install ? <button className="button button-primary" onClick={onInstall}>Install app</button>
        : <p>{smallScreen ? 'On iPhone, open Outlay in Safari and tap Share, then Add to Home Screen. On Android, use Install app in the Chrome menu.'
          : 'On a phone, open Outlay in Safari or Chrome and add it to the Home Screen from the browser menu.'}</p>}
    </section>
  </div>;
}
