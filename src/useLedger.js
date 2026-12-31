import { useCallback, useEffect, useRef, useState } from 'react';
import { getExpenses, saveExpense } from './ledger.js';
import { deleteCloudExpense, getCloudReceipt, listCloudExpenses, putCloudExpense } from './cloud.js';

const writes = new Map();
const syncs = new Map();

function serialize(scope, operation) {
  const previous = writes.get(scope) || Promise.resolve();
  const current = previous.catch(() => {}).then(operation);
  writes.set(scope, current);
  const clear = () => {
    if (writes.get(scope) === current) writes.delete(scope);
  };
  current.then(clear, clear);
  return current;
}

function keepLocalReceipt(local, remote) {
  return remote.receiptPath && local?.receiptPath === remote.receiptPath
    ? local.receipt : null;
}

function fromCloud(remote, local, uploadedReceipt = null) {
  return {
    ...remote,
    receipt: remote.deleted ? null : uploadedReceipt || keepLocalReceipt(local, remote),
    syncPending: false,
  };
}

export function useLedger(userId) {
  const scope = userId || 'guest';
  const scopeRef = useRef(scope);
  scopeRef.current = scope;
  const [snapshot, setSnapshot] = useState({ scope: '', entries: [] });
  const [localError, setLocalError] = useState('');
  const [syncStatus, setSyncStatus] = useState('idle');

  const publish = useCallback(async () => {
    const entries = await getExpenses(scope);
    if (scopeRef.current === scope) {
      setSnapshot({ scope, entries });
      setLocalError('');
    }
    return entries;
  }, [scope]);

  const sync = useCallback(() => {
    if (!userId || !navigator.onLine) return Promise.resolve();
    if (syncs.has(scope)) return syncs.get(scope);
    setSyncStatus('syncing');

    const job = (async () => {
      const remoteEntries = await listCloudExpenses(userId);
      const pending = await serialize(scope, async () => {
        const local = new Map((await getExpenses(scope)).map((item) => [item.id, item]));
        for (const remote of remoteEntries) {
          const entry = local.get(remote.id);
          if (!entry || remote.updatedAt > entry.updatedAt
            || (remote.updatedAt === entry.updatedAt && entry.syncPending)) {
            const uploaded = entry?.updatedAt === remote.updatedAt && remote.receiptPath
              ? entry.receipt : null;
            await saveExpense(fromCloud(remote, entry, uploaded), scope);
          }
        }
        return (await publish()).filter((entry) => entry.syncPending);
      });

      let failure;
      for (const entry of pending) {
        if (scopeRef.current !== scope) break;
        try {
          const attachment = entry.receipt && !entry.receiptPath ? entry.receipt : undefined;
          const saved = entry.deleted
            ? await deleteCloudExpense(userId, entry)
            : await putCloudExpense(userId, entry, attachment);
          await serialize(scope, async () => {
            const latest = (await getExpenses(scope)).find((item) => item.id === entry.id);
            if (latest?.updatedAt === entry.updatedAt) {
              const uploaded = saved.updatedAt === entry.updatedAt && saved.receiptPath ? attachment : null;
              await saveExpense(fromCloud(saved, latest, uploaded), scope);
            } else if (latest?.receipt && attachment && saved.receiptPath && saved.updatedAt === entry.updatedAt) {
              await saveExpense({ ...latest, receiptPath: saved.receiptPath }, scope);
            }
            await publish();
          });
        } catch (error) {
          failure = error;
        }
      }

      if (failure) throw failure;
      if (scopeRef.current === scope) setSyncStatus('synced');
    })().catch((error) => {
      if (scopeRef.current === scope) setSyncStatus('error');
      console.warn('Expense sync could not finish.', error);
    }).finally(() => {
      syncs.delete(scope);
    });

    syncs.set(scope, job);
    return job;
  }, [publish, scope, userId]);

  useEffect(() => {
    setSyncStatus('idle');
    publish().then(sync).catch((error) => {
      if (scopeRef.current === scope) setLocalError(error.message);
    });
    const refresh = () => {
      if (document.visibilityState === 'visible') sync();
    };
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    const interval = window.setInterval(refresh, 25_000);
    return () => {
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(interval);
    };
  }, [publish, scope, sync]);

  const update = useCallback(async (id, transform) => {
    const result = await serialize(scope, async () => {
      if (scopeRef.current !== scope) return null;
      const current = (await getExpenses(scope)).find((item) => item.id === id);
      const next = transform(current);
      if (!next) return null;
      const previousTime = current ? Date.parse(current.updatedAt) : 0;
      const updatedAt = new Date(Math.max(Date.now(), previousTime + 1)).toISOString();
      const saved = { ...next, id, updatedAt, syncPending: Boolean(userId) };
      await saveExpense(saved, scope);
      await publish();
      return saved;
    });
    if (result) {
      const activeSync = syncs.get(scope);
      if (activeSync) activeSync.then(sync);
      else sync();
    }
    return result;
  }, [publish, scope, sync, userId]);

  const receipt = useCallback(async (entry) => {
    if (entry.receipt) return entry.receipt;
    if (!userId || !entry.receiptPath) throw new Error('Receipt image is unavailable.');
    const blob = await getCloudReceipt(userId, entry.receiptPath);
    await serialize(scope, async () => {
      const current = (await getExpenses(scope)).find((item) => item.id === entry.id);
      if (current && current.receiptPath === entry.receiptPath) {
        await saveExpense({ ...current, receipt: blob }, scope);
        await publish();
      }
    });
    return blob;
  }, [publish, scope, userId]);

  const copyGuestExpenses = useCallback(async () => {
    if (!userId) return 0;
    const guest = await getExpenses('guest');
    const remote = await listCloudExpenses(userId);
    const copied = await serialize(scope, async () => {
      const existing = new Set([...(await getExpenses(scope)), ...remote].map((entry) => entry.id));
      let count = 0;
      for (const entry of guest) {
        if (entry.deleted || existing.has(entry.id)) continue;
        await saveExpense({ ...entry, syncPending: true }, scope);
        count++;
      }
      await publish();
      return count;
    });
    const activeSync = syncs.get(scope);
    if (activeSync) activeSync.then(sync);
    else sync();
    return copied;
  }, [publish, scope, sync, userId]);

  const remove = useCallback((id) => update(id, (current) => current && {
    id, deleted: true, receiptPath: current.receiptPath,
  }), [update]);

  return {
    expenses: snapshot.scope === scope ? snapshot.entries.filter((entry) => !entry.deleted) : [],
    loaded: snapshot.scope === scope,
    pending: snapshot.scope === scope && snapshot.entries.some((entry) => entry.syncPending),
    localError, syncStatus, sync, update, remove, receipt, copyGuestExpenses, scope,
  };
}
