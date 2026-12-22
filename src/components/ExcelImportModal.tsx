import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Upload,
  X,
} from 'lucide-react';
import { Member } from '../types';
import {
  downloadExcelTemplate,
  ImportSheetType,
  ParsedImportResult,
  parseImportFile,
} from '../utils/excelImport';
import {
  BatchImportProgress,
  BatchImportSummary,
  ExcelImportMode,
} from '../services/dataService';
import { SyncErrorInfo } from '../services/firebase';
import { ConfirmModal } from './ConfirmModal';

interface ExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  existingMembers: Member[];
  existingAttendanceCount: number;
  existingTargetsCount: number;
  onRunImport: (
    parsed: ParsedImportResult,
    mode: ExcelImportMode,
    onProgress: (p: BatchImportProgress) => void
  ) => Promise<{ ok: true; summary: BatchImportSummary } | { ok: false; error: SyncErrorInfo }>;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const MAX_PREVIEW_ROWS = 40;

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  open,
  onClose,
  existingMembers,
  existingAttendanceCount,
  existingTargetsCount,
  onRunImport,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [parsing, setParsing] = useState(false);
  const [downloadingTpl, setDownloadingTpl] = useState(false);
  const [parsed, setParsed] = useState<ParsedImportResult | null>(null);
  const [previewTab, setPreviewTab] = useState<ImportSheetType>('members');
  const [importMode, setImportMode] = useState<ExcelImportMode>('merge');

  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<BatchImportProgress | null>(null);
  const [resultSummary, setResultSummary] = useState<BatchImportSummary | null>(null);
  const [importError, setImportError] = useState<SyncErrorInfo | null>(null);

  const errorIssues = useMemo(
    () => (parsed ? parsed.issues.filter((i) => i.severity === 'error') : []),
    [parsed]
  );
  const warningIssues = useMemo(
    () => (parsed ? parsed.issues.filter((i) => i.severity === 'warning') : []),
    [parsed]
  );

  if (!open) return null;

  const resetAll = () => {
    setParsed(null);
    setProgress(null);
    setResultSummary(null);
    setImportError(null);
    setImportMode('merge');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    if (importing) return;
    resetAll();
    onClose();
  };

  const handleDownloadTemplate = async () => {
    setDownloadingTpl(true);
    try {
      await downloadExcelTemplate();
      onToast('Đã tải file Excel mẫu (ThanhVien, DiemDanh, MucTieu).');
    } catch {
      onToast('Không thể tạo file mẫu Excel.', 'error');
    } finally {
      setDownloadingTpl(false);
    }
  };

  const handleFileSelected = async (file: File | undefined) => {
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    if (!['xlsx', 'xls', 'csv'].includes(ext)) {
      onToast('Vui lòng chọn file định dạng .xlsx, .xls hoặc .csv.', 'error');
      return;
    }

    setParsing(true);
    setResultSummary(null);
    setImportError(null);
    setProgress(null);
    try {
      const res = await parseImportFile(file, existingMembers);
      setParsed(res);
      if (res.detectedSheets.length > 0) {
        setPreviewTab(res.detectedSheets[0]);
      }
    } catch (err) {
      onToast(
        `Không thể đọc file "${file.name}": ${err instanceof Error ? err.message : 'Định dạng không hợp lệ'}`,
        'error'
      );
      setParsed(null);
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const executeImport = async () => {
    if (!parsed || parsed.hasBlockingErrors || importing) return;
    setConfirmOverwriteOpen(false);
    setImporting(true);
    setImportError(null);
    setResultSummary(null);
    setProgress({
      completedRows: 0,
      totalRows: parsed.totalValidRows,
      stage: `Đang nhập 0/${parsed.totalValidRows} dòng...`,
    });

    const outcome = await onRunImport(parsed, importMode, (p) => {
      setProgress(p);
    });

    setImporting(false);
    if (outcome.ok) {
      setResultSummary(outcome.summary);
    } else {
      setImportError(outcome.error);
    }
  };

  const handleClickStartImport = () => {
    if (!parsed || parsed.hasBlockingErrors) return;
    if (importMode === 'overwrite') {
      setConfirmOverwriteOpen(true);
    } else {
      void executeImport();
    }
  };

  const overwriteDescription = (() => {
    if (!parsed) return '';
    const parts: string[] = [];
    if (parsed.members.length > 0) {
      parts.push(
        `xóa toàn bộ ${existingMembers.length} thành viên cũ và thay bằng ${parsed.members.length} thành viên mới`
      );
    }
    if (parsed.attendanceWeeks.length > 0) {
      parts.push(
        `xóa toàn bộ ${existingAttendanceCount} tuần điểm danh cũ và thay bằng ${parsed.attendanceWeeks.length} tuần từ file`
      );
    }
    if (parsed.targetYears.length > 0) {
      parts.push(
        `xóa toàn bộ ${existingTargetsCount} năm mục tiêu cũ và thay bằng ${parsed.targetYears.length} năm từ file`
      );
    }
    return `Chế độ "Ghi đè toàn bộ" sẽ ${parts.join('; ')} trên Firebase Firestore. Hành động này không thể hoàn tác. Bạn có chắc muốn tiếp tục?`;
  })();

  const progressPct =
    progress && progress.totalRows > 0
      ? Math.min(100, Math.round((progress.completedRows / progress.totalRows) * 100))
      : 0;

  return (
    <>
      <div className="fixed inset-0 z-[66] flex items-center justify-center bg-slate-900/45 backdrop-blur-[2px] p-2.5 sm:p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nhập dữ liệu từ Excel hoặc CSV"
          className="w-[95vw] sm:w-full sm:max-w-3xl max-h-[85dvh] flex flex-col rounded-2xl bg-white shadow-xl border border-slate-200 overflow-hidden"
        >
          {/* Sticky Header */}
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 sm:px-6 py-3.5 sm:py-4 bg-white shrink-0">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900">
                Nhập dữ liệu từ Excel (.xlsx / .csv)
              </h2>
              <p className="mt-0.5 text-[11.5px] sm:text-xs text-slate-500">
                Dành riêng cho Quản trị viên · Đồng bộ hàng loạt lên Firebase Firestore
              </p>
            </div>
            <button
              type="button"
              disabled={importing}
              onClick={handleClose}
              className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-40 shrink-0"
              aria-label="Đóng"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
            {/* Step 1: Download Template & File Picker */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Template Box */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    1. Tải file Excel mẫu chuẩn
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Gồm sẵn 3 sheet chuẩn cột: <strong>ThanhVien</strong>,{' '}
                    <strong>DiemDanh</strong> (đánh dấu 1/0 hoặc Có/Không) và{' '}
                    <strong>MucTieu</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={downloadingTpl || importing}
                  onClick={() => void handleDownloadTemplate()}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {downloadingTpl ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4 text-emerald-700" />
                  )}
                  <span>Tải file Excel mẫu</span>
                </button>
              </div>

              {/* File Picker Box */}
              <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    2. Chọn file dữ liệu từ thiết bị
                  </div>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Hỗ trợ <strong>.xlsx</strong>, <strong>.xls</strong> hoặc{' '}
                    <strong>.csv</strong>. Hệ thống sẽ kiểm tra và xem trước trước khi lưu.
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => void handleFileSelected(e.target.files?.[0])}
                />
                <button
                  type="button"
                  disabled={parsing || importing}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-lg bg-[#1E3A5F] px-4 text-sm font-medium text-white hover:bg-[#162C49] disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {parsing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4" />
                  )}
                  <span>{parsed ? 'Chọn file khác' : 'Chọn file .xlsx / .csv'}</span>
                </button>
              </div>
            </div>

            {/* Live Progress Bar while Importing */}
            {importing && progress && (
              <div className="rounded-xl border border-[#1E3A5F]/25 bg-[#E8F0FE]/40 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2 font-semibold text-[#1E3A5F]">
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>{progress.stage}</span>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#1E3A5F]">
                    {progressPct}%
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-white overflow-hidden border border-[#1E3A5F]/15">
                  <div
                    className="h-full bg-[#1E3A5F] transition-all duration-200"
                    style={{ width: `${Math.max(4, progressPct)}%` }}
                  />
                </div>
                <p className="text-xs text-slate-600">
                  Đang đồng bộ theo từng lô (WriteBatch tối đa 400 mục/lô). Vui lòng không đóng cửa sổ.
                </p>
              </div>
            )}

            {/* Import Result: Success */}
            {resultSummary && !importing && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                  <span>Nhập dữ liệu lên Firebase Firestore thành công</span>
                </div>
                <div className="text-xs text-emerald-900/90 space-y-1 pl-7 tabular-nums">
                  {(resultSummary.membersCreated > 0 || resultSummary.membersUpdated > 0) && (
                    <div>
                      Thành viên: <strong>+{resultSummary.membersCreated}</strong> thêm mới ·{' '}
                      <strong>{resultSummary.membersUpdated}</strong> cập nhật
                    </div>
                  )}
                  {resultSummary.attendanceWeeksSaved > 0 && (
                    <div>
                      Điểm danh: <strong>{resultSummary.attendanceRowsSaved}</strong> dòng (
                      <strong>{resultSummary.attendanceWeeksSaved}</strong> tuần)
                    </div>
                  )}
                  {resultSummary.targetYearsSaved > 0 && (
                    <div>
                      Mục tiêu: <strong>{resultSummary.targetRowsSaved}</strong> dòng (
                      <strong>{resultSummary.targetYearsSaved}</strong> năm)
                    </div>
                  )}
                  {resultSummary.deletedDocs > 0 && (
                    <div className="text-amber-800">
                      Đã dọn <strong>{resultSummary.deletedDocs}</strong> bản ghi cũ trước khi ghi đè.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Import Result: Error */}
            {importError && !importing && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-red-900">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{importError.summary}</div>
                    <p className="mt-1 text-xs text-red-800 leading-relaxed break-words">
                      {importError.detail}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Step 2: Preview & Validation */}
            {parsed && (
              <div className="space-y-5 pt-4 border-t border-slate-200">
                {/* File summary metadata (unboxed text with typographic separators) */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {parsed.fileName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-600 tabular-nums flex-wrap">
                    <span>
                      Hợp lệ:{' '}
                      <strong className="text-emerald-700">{parsed.totalValidRows} dòng</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Lỗi:{' '}
                      <strong className={errorIssues.length > 0 ? 'text-red-700' : 'text-slate-700'}>
                        {errorIssues.length}
                      </strong>
                    </span>
                    {warningIssues.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Lưu ý:{' '}
                          <strong className="text-amber-700">{warningIssues.length}</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {/* Validation Errors & Warnings */}
                {errorIssues.length > 0 && (
                  <div className="rounded-xl border border-red-200 bg-red-50/80 p-3.5 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-red-900">
                      <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" />
                      <span>
                        Phát hiện {errorIssues.length} lỗi dữ liệu
                        {parsed.hasBlockingErrors
                          ? ' (thiếu cột bắt buộc hoặc không có dòng hợp lệ — không thể nhập)'
                          : ' (các dòng lỗi sẽ được bỏ qua khi nhập)'}
                      </span>
                    </div>
                    <ul className="max-h-36 overflow-y-auto space-y-1 pl-5 list-disc text-xs text-red-800">
                      {errorIssues.slice(0, 30).map((iss, idx) => (
                        <li key={idx}>
                          <span className="font-medium">[{iss.sheet}]</span> {iss.message}
                        </li>
                      ))}
                      {errorIssues.length > 30 && (
                        <li className="italic">
                          ...và {errorIssues.length - 30} lỗi khác.
                        </li>
                      )}
                    </ul>
                  </div>
                )}

                {warningIssues.length > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-1">
                    <div className="text-xs font-semibold text-amber-900">
                      {warningIssues.length} lưu ý tự động chuẩn hóa
                    </div>
                    <ul className="max-h-24 overflow-y-auto space-y-1 pl-5 list-disc text-xs text-amber-900/90">
                      {warningIssues.slice(0, 15).map((iss, idx) => (
                        <li key={idx}>
                          <span className="font-medium">[{iss.sheet}]</span> {iss.message}
                        </li>
                      ))}
                      {warningIssues.length > 15 && (
                        <li className="italic">...và {warningIssues.length - 15} lưu ý khác.</li>
                      )}
                    </ul>
                  </div>
                )}

                {/* Sheet Preview Tabs */}
                {parsed.detectedSheets.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg overflow-x-auto no-scrollbar max-w-full">
                        {parsed.detectedSheets.map((st) => {
                          const count =
                            st === 'members'
                              ? parsed.members.length
                              : st === 'attendance'
                              ? parsed.attendanceRows.length
                              : parsed.targetRows.length;
                          const label =
                            st === 'members'
                              ? `Thành viên (${count})`
                              : st === 'attendance'
                              ? `Điểm danh (${count})`
                              : `Mục tiêu (${count})`;
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setPreviewTab(st)}
                              className={`min-h-[34px] px-2.5 sm:px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                                previewTab === st
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <span className="text-xs text-slate-500">
                        Xem trước tối đa {MAX_PREVIEW_ROWS} dòng đầu
                      </span>
                    </div>

                    {/* Preview Table Container */}
                    <div className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="overflow-x-auto w-full max-h-60 overflow-y-auto">
                        {previewTab === 'members' && (
                          <table className="w-full border-collapse text-xs">
                            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-700">
                              <tr>
                                <th className="px-3 py-2 text-left font-semibold">Dòng</th>
                                <th className="px-3 py-2 text-left font-semibold">Họ tên</th>
                                <th className="px-3 py-2 text-left font-semibold">Tổ</th>
                                <th className="px-3 py-2 text-left font-semibold">Phân loại</th>
                                <th className="px-3 py-2 text-left font-semibold">Điện thoại</th>
                                <th className="px-3 py-2 text-left font-semibold">Hành động</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {parsed.members.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="px-4 py-6 text-center text-slate-500">
                                    Không có dòng thành viên hợp lệ.
                                  </td>
                                </tr>
                              ) : (
                                parsed.members.slice(0, MAX_PREVIEW_ROWS).map((m) => (
                                  <tr key={m.id} className="hover:bg-slate-50/70">
                                    <td className="px-3 py-2 font-mono tabular-nums text-slate-400">
                                      {m.rowNumber}
                                    </td>
                                    <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                                      {m.fullName}
                                    </td>
                                    <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                                      {m.group}
                                    </td>
                                    <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                      {m.category}
                                    </td>
                                    <td className="px-3 py-2 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                                      {m.phone || '—'}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap font-medium">
                                      {importMode === 'overwrite' ? (
                                        <span className="text-amber-700">Ghi mới</span>
                                      ) : m.isUpdate ? (
                                        <span className="text-[#1E3A8A]">Cập nhật</span>
                                      ) : (
                                        <span className="text-emerald-700">Thêm mới</span>
                                      )}
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        )}

                        {previewTab === 'attendance' && (
                          <table className="w-full border-collapse text-xs">
                            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-700">
                              <tr>
                                <th className="px-3 py-2 text-left font-semibold">Dòng</th>
                                <th className="px-3 py-2 text-left font-semibold">Tuần</th>
                                <th className="px-3 py-2 text-left font-semibold">Họ tên</th>
                                <th className="px-3 py-2 text-left font-semibold">Các buổi có mặt</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {parsed.attendanceRows.length === 0 ? (
                                <tr>
                                  <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                                    Không có dòng điểm danh hợp lệ.
                                  </td>
                                </tr>
                              ) : (
                                parsed.attendanceRows.slice(0, MAX_PREVIEW_ROWS).map((a, idx) => (
                                  <tr key={`${a.weekKey}_${a.memberId}_${idx}`} className="hover:bg-slate-50/70">
                                    <td className="px-3 py-2 font-mono tabular-nums text-slate-400">
                                      {a.rowNumber}
                                    </td>
                                    <td className="px-3 py-2 font-mono tabular-nums text-[#1E3A5F] whitespace-nowrap">
                                      {a.weekKey}
                                    </td>
                                    <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                                      {a.memberName}
                                    </td>
                                    <td className="px-3 py-2 text-slate-700">
                                      {a.presentLabels.length > 0
                                        ? `${a.presentLabels.length}/7 · ${a.presentLabels.join(', ')}`
                                        : '0/7 (Vắng tất cả)'}
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        )}

                        {previewTab === 'targets' && (
                          <table className="w-full border-collapse text-xs">
                            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-700">
                              <tr>
                                <th className="px-3 py-2 text-left font-semibold">Dòng</th>
                                <th className="px-3 py-2 text-left font-semibold">Năm</th>
                                <th className="px-3 py-2 text-left font-semibold">Hạng mục</th>
                                <th className="px-3 py-2 text-right font-semibold">Mục tiêu năm</th>
                                <th className="px-3 py-2 text-right font-semibold">Mục tiêu tháng</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {parsed.targetRows.length === 0 ? (
                                <tr>
                                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                                    Không có dòng mục tiêu hợp lệ.
                                  </td>
                                </tr>
                              ) : (
                                parsed.targetRows.slice(0, MAX_PREVIEW_ROWS).map((t, idx) => (
                                  <tr key={`${t.year}_${t.metricKey}_${idx}`} className="hover:bg-slate-50/70">
                                    <td className="px-3 py-2 font-mono tabular-nums text-slate-400">
                                      {t.rowNumber}
                                    </td>
                                    <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
                                      {t.year}
                                    </td>
                                    <td className="px-3 py-2 font-medium text-slate-900 whitespace-nowrap">
                                      {t.metricLabel}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-[#8C5319]">
                                      {t.annual}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700">
                                      {t.monthly}
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Safe Import Mode Selection */}
                {!parsed.hasBlockingErrors && (
                  <div className="space-y-2.5 pt-2">
                    <div className="text-sm font-semibold text-slate-900">
                      3. Chọn phương thức lưu lên Firebase
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => setImportMode('merge')}
                        className={`text-left rounded-xl border p-3.5 transition-colors ${
                          importMode === 'merge'
                            ? 'border-[#1E3A5F] bg-[#1E3A5F]/5'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900">
                            Cập nhật &amp; Bổ sung
                          </span>
                          <RefreshCw
                            className={`w-4 h-4 shrink-0 ${
                              importMode === 'merge' ? 'text-[#1E3A5F]' : 'text-slate-400'
                            }`}
                          />
                        </div>
                        <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                          An toàn (khuyên dùng). Giữ nguyên dữ liệu cũ, thêm người mới hoặc cập nhật người trùng tên.
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => setImportMode('overwrite')}
                        className={`text-left rounded-xl border p-3.5 transition-colors ${
                          importMode === 'overwrite'
                            ? 'border-red-600 bg-red-50/50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-red-800">
                            Ghi đè toàn bộ
                          </span>
                          <ShieldAlert
                            className={`w-4 h-4 shrink-0 ${
                              importMode === 'overwrite' ? 'text-red-700' : 'text-slate-400'
                            }`}
                          />
                        </div>
                        <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                          Xóa dữ liệu cũ của các bảng có trong file và thay thế hoàn toàn bằng file mới (có bước xác nhận).
                        </p>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 border-t border-slate-200 bg-slate-50/70 px-4 sm:px-6 py-3 sm:py-3.5 shrink-0">
            <button
              type="button"
              disabled={importing}
              onClick={handleClose}
              className="w-full sm:w-auto min-h-[42px] px-4 rounded-lg border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Đóng
            </button>

            <button
              type="button"
              disabled={!parsed || parsed.hasBlockingErrors || importing}
              onClick={handleClickStartImport}
              className={`w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 rounded-lg text-sm font-medium text-white disabled:opacity-45 transition-colors whitespace-nowrap ${
                importMode === 'overwrite'
                  ? 'bg-red-700 hover:bg-red-800'
                  : 'bg-[#1E3A5F] hover:bg-[#162C49]'
              }`}
            >
              {importing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang đồng bộ...</span>
                </>
              ) : (
                <>
                  <Upload className="w-4 h-4" />
                  <span>
                    {importMode === 'overwrite'
                      ? 'Ghi đè lên Firebase'
                      : parsed
                      ? `Nhập ${parsed.totalValidRows} dòng lên Firebase`
                      : 'Bắt đầu nhập dữ liệu'}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Confirmation Dialog for Overwrite All */}
      <ConfirmModal
        open={confirmOverwriteOpen}
        title="Xác nhận ghi đè toàn bộ?"
        description={overwriteDescription}
        confirmLabel="Xác nhận ghi đè"
        cancelLabel="Quay lại"
        danger
        onConfirm={() => void executeImport()}
        onCancel={() => setConfirmOverwriteOpen(false)}
      />
    </>
  );
};
