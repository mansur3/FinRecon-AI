import React from 'react';
import { ShieldCheck, FileSearch, MailCheck, GitMerge } from 'lucide-react';

interface SignedOutScreenProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export const SignedOutScreen: React.FC<SignedOutScreenProps> = ({ onSignIn, isSigningIn, notice }) => {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between">
      <header className="flex items-center justify-between gap-8 px-8 py-5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 font-display">
          FinRecon AI
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
          <span className="whitespace-nowrap shrink-0">Document OCR</span>
          <span className="whitespace-nowrap shrink-0">Gmail Ingestion</span>
          <span className="whitespace-nowrap shrink-0">Reconciliation</span>
          <span className="whitespace-nowrap shrink-0">Audit Trail</span>
        </nav>
        <button
          type="button"
          onClick={onSignIn}
          disabled={isSigningIn}
          className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
        >
          {isSigningIn ? 'Connecting…' : 'Sign In'}
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-medium tracking-wide text-teal-700 dark:text-teal-400">
              Enterprise Financial Document Intelligence
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-tight text-balance">
              Payment slip extraction, Gmail ingestion, and deterministic reconciliation
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              Connect your Google Workspace account to ingest payment receipts from Gmail, extract structured
              UTR and invoice data with AI OCR, verify against settled bank feeds, and issue QR-verifiable
              confirmation slips.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="p-4 bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <FileSearch className="w-4 h-4 text-teal-600" />
                  <span>Universal OCR Engine</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  PDF, PNG, JPG, TIFF, HEIC, Excel, CSV, and DOCX extraction with field-level provenance.
                </p>
              </div>
              <div className="p-4 bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <MailCheck className="w-4 h-4 text-teal-600" />
                  <span>Gmail Ingestion Pipeline</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Reads payment-related messages and attachments with permission, plus approved PDF replies.
                </p>
              </div>
              <div className="p-4 bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <GitMerge className="w-4 h-4 text-teal-600" />
                  <span>Checkpointed Approvals</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Human-in-the-loop pause/resume workflow with tiered RBAC authorization and audit logging.
                </p>
              </div>
              <div className="p-4 bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  <ShieldCheck className="w-4 h-4 text-teal-600" />
                  <span>Bank-Verified Ledger</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Uploaded slips never self-verify; matched against settled bank transaction feeds.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="bg-white border border-slate-200 rounded-xl p-8 space-y-6 dark:bg-slate-900 dark:border-slate-800">
              <div className="space-y-2">
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                  Sign in to FinRecon AI
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Authenticate with Google to access your organization ledger and connect Gmail for automated
                  payment document ingestion.
                </p>
              </div>

              {notice && (
                <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg dark:bg-red-950/40 dark:border-red-900 dark:text-red-300">
                  {notice}
                </div>
              )}

              <button
                type="button"
                onClick={onSignIn}
                disabled={isSigningIn}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 bg-white border border-slate-300 rounded-lg text-sm font-medium text-slate-800 hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="w-5 h-5 shrink-0">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span className="whitespace-nowrap">
                  {isSigningIn ? 'Signing in with Google…' : 'Sign in with Google'}
                </span>
              </button>

              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Uses read-only Gmail access for document ingestion and explicit confirmation before sending
                any payment confirmation reply.
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="px-8 py-4 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 flex items-center justify-between">
        <span>FinRecon AI</span>
        <span>Multi-tenant Firestore persistence · Zero-trust security rules</span>
      </footer>
    </div>
  );
};
