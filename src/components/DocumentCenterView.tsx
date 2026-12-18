import React, { useMemo, useRef, useState } from 'react';
import { UploadCloud, Search, FileSpreadsheet, FileText, Image as ImageIcon, Loader2 } from 'lucide-react';
import type { DocumentRecord } from '../types/finrecon';

interface DocumentCenterViewProps {
  documents: DocumentRecord[];
  onUploadFiles: (files: FileList | File[]) => Promise<void>;
  isProcessing: boolean;
  uploadError: string | null;
  onInspectDocument: (documentId: string) => void;
}

export const DocumentCenterView: React.FC<DocumentCenterViewProps> = ({
  documents,
  onUploadFiles,
  isProcessing,
  uploadError,
  onInspectDocument,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);
  const [search, setSearch] = useState('');
  const [channelFilter, setChannelFilter] = useState<'ALL' | 'WEB_UPLOAD' | 'GMAIL_SYNC'>('ALL');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (channelFilter !== 'ALL' && d.sourceChannel !== channelFilter) return false;
      if (!q) return true;
      return (
        d.filename.toLowerCase().includes(q) ||
        d.documentId.toLowerCase().includes(q) ||
        d.documentType.toLowerCase().includes(q) ||
        d.sha256.toLowerCase().includes(q) ||
        d.rawText.toLowerCase().includes(q)
      );
    });
  }, [documents, search, channelFilter]);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await onUploadFiles(e.dataTransfer.files);
    }
  };

  return (
    <div className="space-y-6">
      {/* Drag & Drop Upload Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`bg-white dark:bg-slate-900 border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
          dragActive
            ? 'border-teal-600 bg-teal-50/40 dark:bg-teal-950/20'
            : 'border-slate-300 dark:border-slate-700'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.jpg,.jpeg,.png,.tiff,.tif,.webp,.heic,.docx,.xlsx,.xls,.csv"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              void onUploadFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <div className="max-w-lg mx-auto space-y-3">
          <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto">
            {isProcessing ? (
              <Loader2 className="w-5 h-5 text-teal-600 animate-spin" />
            ) : (
              <UploadCloud className="w-5 h-5 text-slate-700 dark:text-slate-300" />
            )}
          </div>
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {isProcessing ? 'Running OCR, AI Extraction & Reconciliation Workflow…' : 'Upload Payment Slips & Financial Documents'}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Supports PDF, JPG, PNG, TIFF, WEBP, HEIC, XLSX, XLS, CSV, and DOCX up to 25 MB. Files are validated by
              magic bytes, hashed with SHA-256, and processed through the stateful approval workflow.
            </p>
          </div>
          <div>
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => inputRef.current?.click()}
              className="px-4 py-2 text-sm font-medium bg-slate-900 text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900"
            >
              {isProcessing ? 'Processing Document…' : 'Select Files to Process'}
            </button>
          </div>
          {uploadError && (
            <p className="text-xs text-red-600 dark:text-red-400 pt-1">{uploadError}</p>
          )}
        </div>
      </div>

      {/* Document Repository Table */}
      <div className="bg-white border border-slate-200 rounded-xl dark:bg-slate-900 dark:border-slate-800 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
            {(['ALL', 'WEB_UPLOAD', 'GMAIL_SYNC'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setChannelFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  channelFilter === tab
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-slate-100'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {tab === 'ALL' ? 'All Sources' : tab === 'WEB_UPLOAD' ? 'Web Uploads' : 'Gmail Ingested'}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search filename, ID, SHA-256, or OCR text…"
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-100"
            />
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No documents match your filter. Upload a payment receipt or sync Gmail to populate this repository.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Document</th>
                  <th className="py-2.5 px-4 font-medium">Classification</th>
                  <th className="py-2.5 px-4 font-medium">Source</th>
                  <th className="py-2.5 px-4 font-medium text-right">OCR / AI Conf.</th>
                  <th className="py-2.5 px-4 font-medium">SHA-256</th>
                  <th className="py-2.5 px-4 font-medium">Workflow State</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((docItem) => {
                  const isSheet = docItem.mimeType.includes('sheet') || docItem.filename.endsWith('.csv') || docItem.filename.endsWith('.xlsx');
                  const isImage = docItem.mimeType.startsWith('image/');
                  return (
                    <tr key={docItem.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          {isImage ? (
                            <ImageIcon className="w-4 h-4 text-slate-500 shrink-0" />
                          ) : isSheet ? (
                            <FileSpreadsheet className="w-4 h-4 text-teal-600 shrink-0" />
                          ) : (
                            <FileText className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                          <div>
                            <p className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[220px]">
                              {docItem.filename}
                            </p>
                            <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                              {docItem.documentId} · {(docItem.fileSize / 1024).toFixed(1)} KB · v{docItem.version}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{docItem.documentType}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-400">{docItem.sourceChannel}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {Math.round(docItem.ocrConfidence * 100)}% / {Math.round(docItem.extractionConfidence * 100)}%
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-500">{docItem.sha256.slice(0, 14)}…</td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{docItem.status}</td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectDocument(docItem.documentId)}
                          className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400 whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Review OCR
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
