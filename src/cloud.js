import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || import.meta.env.VITE_SUPABASE_ANON_KEY?.trim();
const bucket = 'expense-receipts';
export const cloudEnabled = Boolean(url && key);
const client = cloudEnabled ? createClient(url, key) : null;

function unwrap({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

export async function getCloudUser() {
  if (!client) return null;
  const { session } = unwrap(await client.auth.getSession());
  return session?.user || null;
}

export function onCloudAuthChange(callback) {
  if (!client) return () => {};
  const { data: { subscription } } = client.auth.onAuthStateChange((_, session) => callback(session?.user || null));
  return () => subscription.unsubscribe();
}

export async function signIn(email, password) {
  return unwrap(await client.auth.signInWithPassword({ email, password })).user;
}

export async function signOut() {
  unwrap(await client.auth.signOut({ scope: 'local' }));
}

function entryFromRow(row) {
  return {
    ...row.payload,
    id: row.id,
    updatedAt: new Date(row.updated_at).toISOString(),
    receiptPath: row.receipt_path || null,
    deleted: row.deleted,
  };
}

export async function listCloudExpenses(userId) {
  const expenses = [];
  const pageSize = 500;
  let after;
  while (true) {
    let query = client.from('outlay_expenses').select('id,updated_at,payload,receipt_path,deleted')
      .eq('owner_id', userId).order('id').limit(pageSize);
    if (after) query = query.gt('id', after);
    const page = unwrap(await query);
    expenses.push(...page.map(entryFromRow));
    if (page.length < pageSize) return expenses;
    after = page.at(-1).id;
  }
}

async function removeReceipt(path) {
  if (!path) return;
  const { error } = await client.storage.from(bucket).remove([path]);
  if (error) console.warn('A receipt copy could not be removed.', error.message);
}

export async function putCloudExpense(userId, expense, receiptBlob) {
  const { id, updatedAt, deleted = false, receipt, receiptPath, syncPending, ...payload } = expense;
  let uploadPath;
  try {
    if (receiptBlob && !deleted) {
      uploadPath = userId + '/' + id + '/' + crypto.randomUUID();
      unwrap(await client.storage.from(bucket).upload(uploadPath, receiptBlob, {
        contentType: receiptBlob.type || 'application/octet-stream',
        upsert: false,
      }));
    }
    const data = unwrap(await client.rpc('outlay_save_expense', {
      p_id: id,
      p_updated_at: updatedAt,
      p_payload: deleted ? {} : payload,
      p_deleted: deleted,
      p_replace_receipt: receiptBlob !== undefined || deleted,
      p_receipt_path: uploadPath || null,
    }));
    if (uploadPath && uploadPath !== data.receipt_path) await removeReceipt(uploadPath);
    if (data.previous_receipt_path && data.previous_receipt_path !== data.receipt_path) {
      await removeReceipt(data.previous_receipt_path);
    }
    return entryFromRow(data);
  } catch (error) {
    // A response can be lost after the database commits. Check the stored path before cleanup.
    if (uploadPath) {
      const read = await client.from('outlay_expenses').select('receipt_path')
        .eq('owner_id', userId).eq('id', id).maybeSingle();
      if (!read.error && read.data?.receipt_path !== uploadPath) await removeReceipt(uploadPath);
    }
    throw error;
  }
}

export function deleteCloudExpense(userId, expense) {
  return putCloudExpense(userId, { ...expense, deleted: true }, null);
}

export async function getCloudReceipt(userId, path) {
  if (typeof path !== 'string' || !path.startsWith(userId + '/')) {
    throw new Error('Receipt image is unavailable.');
  }
  return unwrap(await client.storage.from(bucket).download(path));
}
