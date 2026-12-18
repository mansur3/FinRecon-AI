import React, { useMemo, useState } from 'react';
import { Plus, Landmark, FileSpreadsheet, Users, Upload } from 'lucide-react';
import type {
  BankTransactionRecord,
  CounterpartyRecord,
  InvoiceRecord,
} from '../types/finrecon';

interface ReconciliationViewProps {
  currency: string;
  invoices: InvoiceRecord[];
  bankTransactions: BankTransactionRecord[];
  counterparties: CounterpartyRecord[];
  onCreateInvoice: (data: {
    invoiceNumber: string;
    partyName: string;
    partyType: 'CUSTOMER' | 'VENDOR';
    department: string;
    totalAmount: number;
    currency: string;
    dueDate: string;
  }) => Promise<void>;
  onCreateBankTx: (data: {
    transactionId: string;
    utrNumber: string;
    payerName: string;
    bankName: string;
    amount: number;
    currency: string;
    valueDate: string;
    status: 'SETTLED' | 'PENDING' | 'REVERSED' | 'FAILED';
    sourceFeed: string;
  }) => Promise<void>;
  onCreateCounterparty: (data: {
    name: string;
    partyType: 'CUSTOMER' | 'VENDOR';
    gstin?: string;
    email?: string;
    phone?: string;
    department: string;
    currency: string;
    paymentTermsDays: number;
    creditLimit: number;
  }) => Promise<void>;
  onImportBankCsv: (
    rows: Array<{
      transactionId: string;
      utrNumber: string;
      payerName: string;
      bankName: string;
      amount: number;
      currency: string;
      valueDate: string;
      status: 'SETTLED' | 'PENDING' | 'REVERSED' | 'FAILED';
      sourceFeed: string;
    }>,
  ) => Promise<void>;
}

function parseBankCsvText(csvText: string, defaultCurrency: string) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one bank transaction row.');
  }

  const splitCsvLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
  const colIdx = (candidates: string[]) => headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const txIdx = colIdx(['transactionid', 'txid', 'txnid', 'reference']);
  const utrIdx = colIdx(['utr', 'rrn']);
  const payerIdx = colIdx(['payer', 'party', 'name', 'narration']);
  const bankIdx = colIdx(['bank']);
  const amtIdx = colIdx(['amount', 'credit', 'value']);
  const curIdx = colIdx(['currency', 'ccy']);
  const dateIdx = colIdx(['valuedate', 'date']);
  const statusIdx = colIdx(['status', 'state']);

  if (amtIdx === -1) {
    throw new Error('CSV must include an Amount column.');
  }

  const rows: Array<{
    transactionId: string;
    utrNumber: string;
    payerName: string;
    bankName: string;
    amount: number;
    currency: string;
    valueDate: string;
    status: 'SETTLED' | 'PENDING' | 'REVERSED' | 'FAILED';
    sourceFeed: string;
  }> = [];

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvLine(lines[i]);
    const rawAmt = Number(String(cols[amtIdx] || '0').replace(/[^0-9.-]/g, ''));
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) continue;

    const rawStatus = String(statusIdx >= 0 ? cols[statusIdx] : 'SETTLED').toUpperCase();
    const status: 'SETTLED' | 'PENDING' | 'REVERSED' | 'FAILED' =
      rawStatus === 'PENDING' || rawStatus === 'REVERSED' || rawStatus === 'FAILED'
        ? rawStatus
        : 'SETTLED';

    const txId = (txIdx >= 0 ? cols[txIdx] : '') || `CSV-TX-${Date.now()}-${i}`;
    const utr = (utrIdx >= 0 ? cols[utrIdx] : '') || txId;

    rows.push({
      transactionId: txId,
      utrNumber: utr,
      payerName: (payerIdx >= 0 ? cols[payerIdx] : '') || 'Corporate Payer',
      bankName: (bankIdx >= 0 ? cols[bankIdx] : '') || 'Bank CSV Import',
      amount: Math.round(rawAmt * 100) / 100,
      currency: ((curIdx >= 0 ? cols[curIdx] : '') || defaultCurrency).toUpperCase().slice(0, 3),
      valueDate: (dateIdx >= 0 ? cols[dateIdx] : '') || new Date().toISOString().slice(0, 10),
      status,
      sourceFeed: 'BANK_STATEMENT_CSV_IMPORT',
    });
  }

  if (rows.length === 0) {
    throw new Error('No valid settled or positive-amount transactions found in CSV.');
  }
  return rows;
}

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  currency,
  invoices,
  bankTransactions,
  counterparties,
  onCreateInvoice,
  onCreateBankTx,
  onCreateCounterparty,
  onImportBankCsv,
}) => {
  const [showPartyForm, setShowPartyForm] = useState(false);
  const [showInvForm, setShowInvForm] = useState(false);
  const [showBankForm, setShowBankForm] = useState(false);

  const [cpName, setCpName] = useState('');
  const [cpType, setCpType] = useState<'CUSTOMER' | 'VENDOR'>('CUSTOMER');
  const [cpGstin, setCpGstin] = useState('');
  const [cpEmail, setCpEmail] = useState('');
  const [cpDept, setCpDept] = useState('Enterprise Sales');
  const [cpTerms, setCpTerms] = useState('30');
  const [cpCredit, setCpCredit] = useState('250000');

  const [invNum, setInvNum] = useState('');
  const [partyName, setPartyName] = useState('');
  const [partyType, setPartyType] = useState<'CUSTOMER' | 'VENDOR'>('CUSTOMER');
  const [department, setDepartment] = useState('Enterprise Sales');
  const [totalAmount, setTotalAmount] = useState('');
  const [dueDate, setDueDate] = useState('2027-01-15');

  const [txId, setTxId] = useState('');
  const [utrNum, setUtrNum] = useState('');
  const [txPayer, setTxPayer] = useState('');
  const [bankName, setBankName] = useState('HDFC Bank');
  const [txAmount, setTxAmount] = useState('');
  const [valueDate, setValueDate] = useState('2026-12-18');
  const [csvFeedback, setCsvFeedback] = useState<string | null>(null);

  const partyBalances = useMemo(() => {
    const map = new Map<string, { billed: number; outstanding: number; count: number }>();
    for (const inv of invoices) {
      const key = (inv.partyName || '').trim().toLowerCase();
      const prev = map.get(key) || { billed: 0, outstanding: 0, count: 0 };
      map.set(key, {
        billed: prev.billed + (inv.totalAmount || 0),
        outstanding: prev.outstanding + Math.max(0, inv.outstandingAmount || 0),
        count: prev.count + 1,
      });
    }
    return map;
  }, [invoices]);

  const submitCounterparty = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cpName.trim()) return;
    await onCreateCounterparty({
      name: cpName.trim(),
      partyType: cpType,
      gstin: cpGstin.trim() || undefined,
      email: cpEmail.trim() || undefined,
      department: cpDept.trim() || 'Finance',
      currency,
      paymentTermsDays: Number(cpTerms) || 30,
      creditLimit: Number(cpCredit) || 0,
    });
    setCpName('');
    setCpGstin('');
    setCpEmail('');
    setShowPartyForm(false);
  };

  const submitInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invNum.trim() || !partyName.trim() || !totalAmount) return;
    await onCreateInvoice({
      invoiceNumber: invNum.trim(),
      partyName: partyName.trim(),
      partyType,
      department: department.trim() || 'Finance',
      totalAmount: Number(totalAmount),
      currency,
      dueDate,
    });
    setInvNum('');
    setPartyName('');
    setTotalAmount('');
    setShowInvForm(false);
  };

  const submitBankTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txId.trim() || !txAmount) return;
    await onCreateBankTx({
      transactionId: txId.trim(),
      utrNumber: utrNum.trim() || txId.trim(),
      payerName: txPayer.trim() || 'Counterparty',
      bankName: bankName.trim() || 'Corporate Bank',
      amount: Number(txAmount),
      currency,
      valueDate,
      status: 'SETTLED',
      sourceFeed: 'MANUAL_BANK_STATEMENT_IMPORT',
    });
    setTxId('');
    setUtrNum('');
    setTxPayer('');
    setTxAmount('');
    setShowBankForm(false);
  };

  const handleBankCsvUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFeedback(null);
    try {
      const text = await file.text();
      const rows = parseBankCsvText(text, currency);
      await onImportBankCsv(rows);
      setCsvFeedback(`Imported ${rows.length} bank settlement rows from ${file.name}.`);
    } catch (err) {
      setCsvFeedback(err instanceof Error ? err.message : 'Failed to parse bank CSV.');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      {/* Customer & Vendor Master Directory */}
      <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Customer &amp; Vendor Master Directory ({counterparties.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Enterprise counterparties, tax IDs (GSTIN/VAT), payment terms, and live credit exposure.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowPartyForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer dark:border-slate-700 dark:hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Customer / Vendor</span>
          </button>
        </div>

        {showPartyForm && (
          <form
            onSubmit={submitCounterparty}
            className="p-5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-6 gap-3"
          >
            <input
              type="text"
              required
              value={cpName}
              onChange={(e) => setCpName(e.target.value)}
              placeholder="Legal Entity Name"
              className="sm:col-span-2 px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <select
              value={cpType}
              onChange={(e) => setCpType(e.target.value as 'CUSTOMER' | 'VENDOR')}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            >
              <option value="CUSTOMER">Customer (AR)</option>
              <option value="VENDOR">Vendor (AP)</option>
            </select>
            <input
              type="text"
              value={cpGstin}
              onChange={(e) => setCpGstin(e.target.value.toUpperCase())}
              placeholder="GSTIN / Tax ID"
              className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <input
              type="email"
              value={cpEmail}
              onChange={(e) => setCpEmail(e.target.value)}
              placeholder="Billing Email"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={cpTerms}
                onChange={(e) => setCpTerms(e.target.value)}
                placeholder="Net Days"
                title="Payment Terms (Days)"
                className="px-2.5 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
              />
              <button
                type="submit"
                className="px-3 py-2 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
              >
                Save Party
              </button>
            </div>
            <div className="sm:col-span-3">
              <input
                type="text"
                value={cpDept}
                onChange={(e) => setCpDept(e.target.value)}
                placeholder="Department (e.g. Enterprise Sales)"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
              />
            </div>
            <div className="sm:col-span-3">
              <input
                type="number"
                value={cpCredit}
                onChange={(e) => setCpCredit(e.target.value)}
                placeholder={`Credit Limit (${currency})`}
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
              />
            </div>
          </form>
        )}

        {counterparties.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            No custom customers or vendors registered yet. Add counterparties above to track GSTINs and credit limits.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Counterparty</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">GSTIN / Tax ID</th>
                  <th className="py-2.5 px-4 font-medium">Terms</th>
                  <th className="py-2.5 px-4 font-medium text-right">Billed Exposure</th>
                  <th className="py-2.5 px-4 font-medium text-right">Outstanding</th>
                  <th className="py-2.5 px-4 font-medium text-right">Credit Limit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {counterparties.map((cp) => {
                  const exp = partyBalances.get(cp.name.trim().toLowerCase()) || {
                    billed: 0,
                    outstanding: 0,
                    count: 0,
                  };
                  return (
                    <tr key={cp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <p className="font-medium text-slate-900 dark:text-slate-100">{cp.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {cp.department} {cp.email ? `· ${cp.email}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{cp.partyType}</td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                        {cp.gstin || 'Unregistered'}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                        Net {cp.paymentTermsDays}d
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {cp.currency} {exp.billed.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {cp.currency} {exp.outstanding.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {cp.currency} {cp.creditLimit.toFixed(2)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Invoices Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Invoices &amp; Outstanding Balances
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setShowInvForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0 cursor-pointer dark:bg-slate-100 dark:text-slate-900"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Invoice</span>
          </button>
        </div>

        {showInvForm && (
          <form
            onSubmit={submitInvoice}
            className="p-5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-6 gap-3"
          >
            <input
              type="text"
              required
              value={invNum}
              onChange={(e) => setInvNum(e.target.value)}
              placeholder="INV-2026-1008"
              className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <div className="sm:col-span-2">
              <input
                type="text"
                required
                list="counterparty-options"
                value={partyName}
                onChange={(e) => {
                  const val = e.target.value;
                  setPartyName(val);
                  const matched = counterparties.find((c) => c.name.toLowerCase() === val.toLowerCase());
                  if (matched) {
                    setPartyType(matched.partyType);
                    setDepartment(matched.department);
                  }
                }}
                placeholder="Customer / Vendor Name"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
              />
              <datalist id="counterparty-options">
                {counterparties.map((c) => (
                  <option key={c.id} value={c.name} />
                ))}
              </datalist>
            </div>
            <select
              value={partyType}
              onChange={(e) => setPartyType(e.target.value as 'CUSTOMER' | 'VENDOR')}
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            >
              <option value="CUSTOMER">Customer</option>
              <option value="VENDOR">Vendor</option>
            </select>
            <input
              type="number"
              required
              step="0.01"
              value={totalAmount}
              onChange={(e) => setTotalAmount(e.target.value)}
              placeholder={`Amount (${currency})`}
              className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <button
              type="submit"
              className="px-3 py-2 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              Save Invoice
            </button>
          </form>
        )}

        {invoices.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No invoices recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Invoice No</th>
                  <th className="py-2.5 px-4 font-medium">Party</th>
                  <th className="py-2.5 px-4 font-medium">Department</th>
                  <th className="py-2.5 px-4 font-medium text-right">Invoice Total</th>
                  <th className="py-2.5 px-4 font-medium text-right">Allocated Paid</th>
                  <th className="py-2.5 px-4 font-medium text-right">Outstanding</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-medium text-slate-900 dark:text-slate-100">
                      {inv.invoiceNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-800 dark:text-slate-200">
                      {inv.partyName} · <span className="text-slate-500">{inv.partyType}</span>
                    </td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{inv.department}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {inv.currency} {inv.totalAmount.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {inv.currency} {inv.paidAmount.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {inv.currency} {inv.outstandingAmount.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{inv.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Trusted Bank Transaction Feed + Batch CSV Import */}
      <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Landmark className="w-4 h-4 text-teal-600" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Trusted Bank Settlement Feed ({bankTransactions.length})
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Uploaded payment slips are verified strictly against these settled bank or gateway records.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer dark:border-slate-700 dark:hover:bg-slate-800">
              <Upload className="w-3.5 h-3.5" />
              <span>Import Bank CSV</span>
              <input type="file" accept=".csv,text/csv" className="hidden" onChange={handleBankCsvUpload} />
            </label>
            <button
              type="button"
              onClick={() => setShowBankForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Bank Settlement</span>
            </button>
          </div>
        </div>

        {csvFeedback && (
          <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-mono text-teal-700 dark:bg-slate-800/40 dark:border-slate-800 dark:text-teal-400">
            {csvFeedback}
          </div>
        )}

        {showBankForm && (
          <form
            onSubmit={submitBankTx}
            className="p-5 bg-slate-50 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-6 gap-3"
          >
            <input
              type="text"
              required
              value={txId}
              onChange={(e) => setTxId(e.target.value)}
              placeholder="Transaction ID"
              className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <input
              type="text"
              value={utrNum}
              onChange={(e) => setUtrNum(e.target.value)}
              placeholder="UTR Reference"
              className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <input
              type="text"
              value={txPayer}
              onChange={(e) => setTxPayer(e.target.value)}
              placeholder="Payer Name"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <input
              type="text"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="Bank Name"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <input
              type="number"
              required
              step="0.01"
              value={txAmount}
              onChange={(e) => setTxAmount(e.target.value)}
              placeholder={`Settled (${currency})`}
              className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white dark:bg-slate-900 dark:border-slate-700"
            />
            <button
              type="submit"
              className="px-3 py-2 text-xs font-medium bg-teal-700 text-white rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              Add Settled Tx
            </button>
          </form>
        )}

        {bankTransactions.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No bank feed transactions recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Transaction ID</th>
                  <th className="py-2.5 px-4 font-medium">UTR Number</th>
                  <th className="py-2.5 px-4 font-medium">Payer</th>
                  <th className="py-2.5 px-4 font-medium">Bank / Feed</th>
                  <th className="py-2.5 px-4 font-medium">Value Date</th>
                  <th className="py-2.5 px-4 font-medium text-right">Amount</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {bankTransactions.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-slate-900 dark:text-slate-100">{tx.transactionId}</td>
                    <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{tx.utrNumber}</td>
                    <td className="py-3 px-4 text-slate-800 dark:text-slate-200">{tx.payerName}</td>
                    <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                      {tx.bankName} · <span className="font-mono text-[11px]">{tx.sourceFeed}</span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {tx.valueDate}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 dark:text-slate-100">
                      {tx.currency} {tx.amount.toFixed(2)}
                    </td>
                    <td className="py-3 px-4 font-mono text-emerald-700 dark:text-emerald-400">{tx.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
