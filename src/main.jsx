import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowUpRight, Cloud, CloudOff, LayoutDashboard, List, Plus,
  ReceiptText, Settings as SettingsIcon, X,
} from 'lucide-react';
import '@fontsource-variable/dm-sans';
import '@fontsource/instrument-serif';
import '@fontsource/ibm-plex-mono/400.css';
import './styles.css';

import { cloudEnabled, getCloudUser, onCloudAuthChange, signIn, signOut } from './cloud.js';
import { convertToUsd, createExpense, localDate } from './ledger.js';
import { useLedger } from './useLedger.js';
import { Activity, AddExpense, ExpenseEditor, Overview, Settings, titleOf } from './views.jsx';

const titles = { overview: 'Spending overview', add: 'Add an expense', activity: 'Activity', settings: 'Settings' };
const navItems = [
  { page: 'overview', text: 'Overview', icon: LayoutDashboard },
  { page: 'activity', text: 'Activity', icon: List },
  { page: 'add', text: 'Add expense', mobile: 'Add', icon: Plus },
];

function currentRoute() {
  const hash = window.location.hash.slice(1);
  if (hash === 'new' || hash.startsWith('expense/')) return hash;
  if (Object.hasOwn(titles, hash)) return hash;
  return window.innerWidth <= 700 ? 'add' : 'overview';
}

function navigate(page) {
  if (window.location.hash.slice(1) !== page) window.location.hash = page;
}

function useRoute() {
  const [page, setPage] = useState(currentRoute);
  useEffect(() => {
    const syncRoute = () => { setPage(currentRoute()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', syncRoute);
    return () => window.removeEventListener('hashchange', syncRoute);
  }, []);
  return page;
}

function useConnection() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

function readDefaultCurrency() {
  try { return localStorage.getItem('outlay-currency') === 'JPY' ? 'JPY' : 'USD'; }
  catch { return 'USD'; }
}

function newAmount(value, currency) {
  const raw = value.trim();
  const pattern = currency === 'JPY' ? /^(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)$/ :
    /^(?:(?:[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+)(?:\.[0-9]{1,2})?|\.[0-9]{1,2})$/;
  const amount = Number(raw.replaceAll(',', ''));
  if (!pattern.test(raw) || !Number.isSafeInteger(Math.round(amount * (currency === 'JPY' ? 1 : 100)))) {
    throw new Error(currency === 'JPY' ? 'Enter the total in whole yen.' : 'Enter a USD total with up to two decimal places.');
  }
  return amount;
}

const photoTypes = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', avif: 'image/avif', gif: 'image/gif',
  bmp: 'image/bmp', tif: 'image/tiff', tiff: 'image/tiff',
};

async function normalizePhoto(file) {
  const extension = file.name.split('.').at(-1).toLowerCase();
  const type = file.type.toLowerCase() || photoTypes[extension];
  if (!file.size || !Object.values(photoTypes).includes(type)) {
    throw new Error('Select a JPEG, PNG, HEIC, WebP, AVIF, GIF, BMP, or TIFF photo.');
  }
  if (type === 'image/heic' || type === 'image/heif') {
    const { heicTo } = await import('heic-to');
    return heicTo({ blob: file, type: 'image/jpeg', quality: .94 });
  }
  return file.type ? file : file.slice(0, file.size, type);
}

function receiptFields(result) {
  const currency = result.currency === 'JPY' || result.currency === 'USD' ? result.currency : null;
  const amount = Number.isFinite(result.amount) && (currency !== 'JPY' || Number.isInteger(result.amount))
    ? result.amount : null;
  return {
    amount,
    currency,
    date: result.date && result.date <= localDate() ? result.date : null,
    title: result.title?.slice(0, 120) || null,
    category: result.category || null,
    payment: result.payment || null,
  };
}

function receiptReview(fields, { ambiguous, totalEvidence }) {
  if (ambiguous) return 'The scan found conflicting totals. Compare them with the receipt.';
  if (fields.amount == null) return 'Outlay could not verify the total. Check the photo and enter the amount paid.';
  if (!fields.currency) return 'Confirm the currency and total paid.';
  if (!fields.date) return 'Check the purchase date.';
  if (totalEvidence === 'suggested') return 'Confirm the suggested total against the receipt.';
  return '';
}

function sameReceiptDetails(left, right) {
  return left.amount === right.amount && left.currency === right.currency && left.date === right.date
    && (left.title || '') === (right.title || '') && (left.category || '') === (right.category || '')
    && (left.payment || '') === (right.payment || '');
}

async function readReceiptPhoto(receipt, entry, onProgress, angle = 0) {
  const photo = await receipt(entry);
  const { scanReceipt } = await import('./receipt.js');
  return scanReceipt(photo, {
    currencyHint: entry.currency,
    angle,
    onProgress: ({ status, progress }) => {
      if (status === 'recognizing text') onProgress(Math.round(progress * 100));
    },
  });
}

function useReceiptReading(ledger, online) {
  const [progress, setProgress] = useState(null);
  const work = useRef(null);
  const { expenses, update, receipt, scope } = ledger;
  useEffect(() => {
    if (work.current || !online) return;
    const entry = expenses.find((item) => item.scanState === 'queued');
    if (!entry) return;
    const key = scope + '/' + entry.id;
    work.current = key;
    setProgress({ key, percent: 0 });

    const read = async () => {
      try {
        const result = await readReceiptPhoto(receipt, entry, (percent) => setProgress({ key, percent }));
        const fields = receiptFields(result);
        await update(entry.id, (current) => {
          if (current?.deleted || current?.scanState !== 'queued') return null;
          if (current.checkedAt || current.scanCompletedBy === 'manual') {
            return { ...current, scanState: 'done' };
          }
          const posted = Boolean(fields.amount != null && fields.currency && fields.date && result.totalEvidence === 'confirmed');
          const review = receiptReview(fields, result);
          const metadata = {
            title: current.title || fields.title || '',
            category: current.category || fields.category || '',
            payment: current.payment || fields.payment || '',
          };
          if (current.status === 'posted' && !posted) {
            return { ...current, ...metadata, scanState: 'done', review };
          }
          const currency = fields.currency || current.currency;
          const date = fields.date || current.date;
          const fxRate = currency === 'JPY' && current.currency === 'JPY' && date === current.date ? current.fxRate : null;
          const usdCents = posted && currency === 'USD' ? Math.round(fields.amount * 100)
            : posted && fxRate ? Math.round(fields.amount * fxRate * 100) : null;
          return createExpense({
            ...current, ...metadata, date, currency, amount: fields.amount, usdCents,
            fxRate, fxDate: fxRate ? current.fxDate : null,
            status: posted ? 'posted' : 'draft', review, scanState: 'done', scanCompletedBy: 'ocr',
          });
        });
      } catch (error) {
        console.warn('Receipt could not be read.', error);
        await update(entry.id, (current) => current?.scanState === 'queued' && !current.deleted ? {
          ...current, scanState: 'error', review: 'Photo saved. Enter the details or try reading it again.',
        } : null).catch(console.error);
      } finally {
        work.current = null;
        setProgress(null);
      }
    };
    read();
  }, [expenses, online, progress, receipt, scope, update]);
  return progress;
}
function usePendingRates(ledger, online) {
  const { expenses, scope, update } = ledger;
  const attempts = useRef(new Map());
  const [clock, setClock] = useState(0);
  useEffect(() => {
    const retry = () => setClock((value) => value + 1);
    const interval = window.setInterval(retry, 60_000);
    document.addEventListener('visibilitychange', retry);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', retry);
    };
  }, []);

  useEffect(() => {
    if (!online) {
      attempts.current.clear();
      return;
    }
    const pending = expenses.filter((entry) =>
      entry.status === 'posted' && entry.usdCents == null && entry.currency === 'JPY' && entry.amount != null
    );
    for (const entry of pending) {
      const key = scope + '/' + entry.id + '/' + entry.date;
      if (Date.now() - (attempts.current.get(key) || 0) < 60_000) continue;
      attempts.current.set(key, Date.now());
      convertToUsd(entry).then((rate) => {
        if (rate.usdCents == null) return;
        return update(entry.id, (current) => {
          if (!current || current.deleted || current.status !== 'posted' || current.currency !== 'JPY'
            || current.date !== entry.date || current.amount !== entry.amount || current.usdCents != null) return null;
          return { ...current, ...rate };
        });
      }).catch((error) => console.warn('Exchange rate is pending.', error));
    }
  }, [clock, expenses, online, scope, update]);
}

function Navigation({ page, onNavigate, children }) {
  const active = Object.hasOwn(titles, page) ? page : (page === 'new' ? 'add' : 'activity');
  return <aside className="sidebar">
    <a className="brand" href="#overview" aria-label="Outlay overview">
      <span className="brand-mark"><ReceiptText size={21} strokeWidth={1.6} /></span>
      <span>Outlay<span className="brand-period">.</span></span>
    </a>
    <nav className="primary-nav" aria-label="Main navigation">
      {navItems.map(({ page: destination, text, mobile, icon: Icon }) => <a key={destination} href={'#' + destination}
        className={'nav-link nav-' + destination + (active === destination ? ' active' : '')}
        aria-current={active === destination ? 'page' : undefined}>
        <Icon size={18} strokeWidth={1.75} /><span className="desktop-nav-label">{text}</span>
        <span className="mobile-nav-label">{mobile || text}</span>
      </a>)}
    </nav>
    <div className="sidebar-bottom">
      {children}
      <button className={'nav-link nav-settings' + (active === 'settings' ? ' active' : '')} onClick={() => onNavigate('settings')}>
        <SettingsIcon size={17} strokeWidth={1.65} /> Settings
      </button>
    </div>
  </aside>;
}

function App() {
  const page = useRoute();
  const online = useConnection();
  const [user, setUser] = useState(null);
  const [authReady, setAuthReady] = useState(!cloudEnabled);
  const [currency, setCurrency] = useState(readDefaultCurrency);
  const [filter, setFilter] = useState('all');
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState('');
  const [savingPhoto, setSavingPhoto] = useState(false);
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [install, setInstall] = useState(null);
  const [retryReading, setRetryReading] = useState(null);
  const retryJob = useRef(null);
  const returnPage = useRef('activity');
  const camera = useRef(null);
  const picker = useRef(null);
  const savingPhotoRef = useRef(false);
  const ledger = useLedger(user?.id);
  const { expenses, update, remove } = ledger;
  const progress = useReceiptReading(ledger, online && authReady);
  usePendingRates(ledger, online && authReady);
  useEffect(() => {
    setRetryReading(null);
    return () => { retryJob.current = null; };
  }, [page, ledger.scope]);

  useEffect(() => {
    let active = true;
    const unsubscribe = onCloudAuthChange((next) => {
      if (active) { setUser(next); setAuthReady(true); }
    });
    getCloudUser().then((next) => {
      if (active) { setUser(next); setAuthReady(true); }
    }).catch(() => {
      if (active) setAuthReady(true);
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    const prompt = (event) => { event.preventDefault(); setInstall(event); };
    window.addEventListener('beforeinstallprompt', prompt);
    return () => window.removeEventListener('beforeinstallprompt', prompt);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(''), 6500);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const notify = (message) => { setNoticeError(''); setNotice(message); };
  const fail = (message) => { setNotice(''); setNoticeError(message); };
  const openExpense = (id) => {
    returnPage.current = page.startsWith('expense/') ? 'activity' : page;
    setFormError('');
    navigate('expense/' + id);
  };
  const manual = () => {
    returnPage.current = page === 'add' ? 'add' : page;
    setFormError('');
    navigate('new');
  };
  const showActivity = (status = 'all') => { setFilter(status); navigate('activity'); };
  const onPhoto = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file || savingPhotoRef.current) return;
    savingPhotoRef.current = true;
    setSavingPhoto(true);
    try {
      const receipt = await normalizePhoto(file);
      const entry = createExpense({
        date: localDate(), currency, receipt, status: 'draft', scanState: 'queued', checkedAt: null,
        review: 'Receipt saved. The details will be read when connected.',
      });
      const saved = await update(entry.id, () => entry);
      if (!saved) throw new Error('Your account changed while saving. Choose the photo again.');
      notify('Receipt saved. You can review it in Activity.');
    } catch (error) {
      fail(error.message || 'The photo could not be saved. Try again.');
    } finally {
      savingPhotoRef.current = false;
      setSavingPhoto(false);
    }
  };

  const expenseId = page.startsWith('expense/') ? page.slice('expense/'.length) : '';
  const editing = page === 'new' || Boolean(expenseId);
  const entry = expenses.find((item) => item.id === expenseId);

  const saveForm = async (values, { check = false } = {}) => {
    setFormBusy(true);
    setFormError('');
    try {
      const amount = newAmount(values.amount, values.currency);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date) || values.date > localDate()) {
        throw new Error('Enter a valid purchase date.');
      }
      const fresh = createExpense({ ...values, amount });
      const saved = await update(entry?.id || fresh.id, (latest) => {
        if (entry && (!latest || latest.deleted)) return null;
        const keepRate = latest?.currency === 'JPY' && latest.date === values.date && latest.fxRate;
        const fxRate = values.currency === 'JPY' && keepRate ? latest.fxRate : null;
        const usdCents = values.currency === 'USD' ? Math.round(amount * 100)
          : (fxRate ? Math.round(amount * fxRate * 100) : null);
        const title = values.title.trim();
        let checkedAt = latest?.checkedAt;
        if (latest?.receipt || latest?.receiptPath) {
          if (check) checkedAt = new Date().toISOString();
          else if (!sameReceiptDetails(latest, { ...values, title, amount })) checkedAt = null;
        }
        return createExpense({
          ...fresh, ...latest, ...values, title, note: values.note.trim(), checkedAt,
          amount, usdCents, fxRate, fxDate: fxRate ? latest.fxDate : null,
          status: 'posted', review: '', scanState: 'done', scanCompletedBy: 'manual',
        });
      });
      if (!saved) throw new Error('This expense changed before it could be saved.');
      notify(check ? 'Expense saved and marked checked.' : 'Expense saved.');
      navigate(returnPage.current);
    } catch (error) {
      setFormError(error.message || 'Could not save this expense.');
    } finally {
      setFormBusy(false);
    }
  };

  const removeEntry = async () => {
    setFormBusy(true);
    try {
      await remove(entry.id);
      notify('Expense deleted.');
      navigate(returnPage.current);
    } catch (error) {
      setFormError(error.message || 'Could not delete this expense.');
    } finally {
      setFormBusy(false);
    }
  };

  const setChecked = async (checked) => {
    if (!entry) return;
    setFormBusy(true);
    setFormError('');
    try {
      const saved = await update(entry.id, (current) => {
        if (!current || current.deleted || (!current.receipt && !current.receiptPath)) return null;
        if (!checked) return { ...current, checkedAt: null };
        if (current.status !== 'posted' || current.amount == null || !sameReceiptDetails(current, entry)) return null;
        return {
          ...current, checkedAt: new Date().toISOString(), review: '', scanState: 'done', scanCompletedBy: 'manual',
        };
      });
      if (!saved) throw new Error('The expense changed. Check the current details before marking it checked.');
    } catch (error) {
      setFormError(error.message || 'Could not change the receipt status.');
    } finally {
      setFormBusy(false);
    }
  };

  const retryScan = async (id, angle = 0) => {
    if (entry?.id !== id || retryJob.current) return;
    if (!online) {
      setFormError('Connect to the internet to read the receipt again.');
      return;
    }
    const job = {};
    retryJob.current = job;
    setFormError('');
    setRetryReading({ percent: 0 });
    try {
      const result = await readReceiptPhoto(ledger.receipt, entry, (percent) => {
        if (retryJob.current === job) setRetryReading({ percent });
      }, angle);
      if (retryJob.current !== job) return;
      const fields = receiptFields(result);
      const suggestion = Object.fromEntries(Object.entries(fields).filter(([key, value]) =>
        value != null && value !== entry[key] && (key !== 'currency' || fields.amount != null || entry.amount == null)
      ));
      const review = receiptReview(fields, result);
      suggestion.message = Object.keys(suggestion).length
        ? (review ? review + ' ' : '') + 'Save to apply the suggested details.'
        : review || 'The scan matches the saved details.';
      setRetryReading({ suggestion });
    } catch (error) {
      console.warn('Receipt could not be read.', error);
      if (retryJob.current === job) {
        setRetryReading(null);
        setFormError('Could not read the photo. Try again or enter the details.');
      }
    } finally {
      if (retryJob.current === job) retryJob.current = null;
    }
  };
  const currencyChange = (next) => {
    setCurrency(next);
    try { localStorage.setItem('outlay-currency', next); } catch { /* Current session can still use it. */ }
  };
  const captureProps = {
    onCamera: () => camera.current.click(),
    onUpload: () => picker.current.click(),
    saving: savingPhoto || !authReady || !ledger.loaded,
  };
  const label = entry ? titleOf(entry) : editing ? 'Expense details' : titles[page];
  const connectionLabel = !user ? 'This device only' : !online ? 'Offline'
    : ledger.syncStatus === 'error' ? 'Sync paused' : ledger.pending || ledger.syncStatus === 'syncing' ? 'Syncing' : 'Private sync';
  const StatusIcon = user && online && ledger.syncStatus !== 'error' ? Cloud : CloudOff;
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  return <div className="app-shell">
    <Navigation page={page} onNavigate={navigate}>
      <button className="connection" onClick={() => navigate('settings')}><StatusIcon size={15} /> {connectionLabel}</button>
    </Navigation>
    <main className="workspace" id="main-content">
      <div className="mobile-top">
        <a href="#overview" className="mobile-brand"><ReceiptText size={18} /> Outlay<span>.</span></a>
        <button className="icon-button" aria-label="Settings" onClick={() => navigate('settings')}><SettingsIcon size={20} /></button>
      </div>
      <header className="page-header">
        <div><div className="eyebrow page-date">{today}</div><h1>{label}</h1></div>
        {page !== 'add' && !editing && <button className="button button-primary header-add" onClick={() => navigate('add')}><Plus size={19} /> Add expense</button>}
      </header>
      <input className="file-input" ref={camera} type="file" accept="image/*" capture="environment" onChange={onPhoto} tabIndex={-1} aria-label="Take receipt photo" />
      <input className="file-input" ref={picker} type="file" accept="image/*,.heic,.heif" onChange={onPhoto} tabIndex={-1} aria-label="Choose receipt photo" />
      {(notice || noticeError || ledger.localError) && <div className={'notice' + (noticeError || ledger.localError ? ' notice-error' : '')}
        role={noticeError || ledger.localError ? 'alert' : 'status'}>
        <span>{noticeError || ledger.localError || notice}</span>
        {!ledger.localError && <button aria-label="Dismiss message" className="icon-button" onClick={() => { setNotice(''); setNoticeError(''); }}><X size={16} /></button>}
      </div>}
      {!authReady || !ledger.loaded ? <p className="loading-state">Opening your ledger…</p> : <>
        {page === 'overview' && <Overview entries={expenses} onOpen={openExpense} onActivity={showActivity} {...captureProps} />}
        {page === 'activity' && <Activity entries={expenses} filter={filter} setFilter={setFilter} onOpen={openExpense} />}
        {page === 'add' && <AddExpense entries={expenses} onOpen={openExpense} onManual={manual} {...captureProps} />}
        {page === 'settings' && <Settings defaultCurrency={currency} onCurrency={currencyChange}
          cloudEnabled={cloudEnabled} user={user} onSignIn={signIn} onSignOut={signOut} onCopy={ledger.copyGuestExpenses}
          syncing={ledger.syncStatus === 'syncing'} connectionLabel={connectionLabel} onSync={ledger.sync} install={install} onInstall={async () => {
            await install.prompt();
            setInstall(null);
          }} smallScreen={window.innerWidth <= 700} />}
        {editing && (entry || page === 'new' ? <ExpenseEditor key={entry?.id || 'new'} entry={entry} defaultCurrency={currency}
          onSave={saveForm} onSetChecked={setChecked} onClose={() => navigate(returnPage.current)} onDelete={removeEntry} onRetryScan={retryScan}
          readReceipt={ledger.receipt} scanSuggestion={retryReading?.suggestion}
          scanProgress={retryReading?.percent ?? (progress?.key === ledger.scope + '/' + entry?.id ? progress.percent : null)}
          busy={formBusy} error={formError} /> : <div className="panel missing-entry"><p>Expense unavailable.</p>
          <button className="text-button" onClick={() => showActivity()}>Back to activity <ArrowUpRight size={15} /></button></div>)}
      </>}
    </main>
  </div>;
}

createRoot(document.getElementById('root')).render(<App />);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(new URL('./sw.js', document.baseURI)).catch(console.warn);
}
