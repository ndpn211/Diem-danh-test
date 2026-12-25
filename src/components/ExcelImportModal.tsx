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
import { analyzeImportDuplicates, type DupSource } from '../utils/duplicates';
import { useBackButton } from '../hooks/useBackButton';

interface ExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  existingMembers: Member[];
  workspaceLabel?: string;
  otherWorkspaces?: DupSource[];
  existingAttendanceCount: number;
  existingTargetsCount: number;
  onRunImport: (
    parsed: ParsedImportResult,
    mode: ExcelImportMode,
    onProgress: (p: BatchImportProgress) => void
  ) => Promise<{ ok: true; summary: BatchImportSummary } | { ok: false; error: SyncErrorInfo }>;
  onClearOldBaptism?: (
    keepMemberIds: string[]
  ) => Promise<{ ok: true; cleared: number } | { ok: false; error: SyncErrorInfo }>;
  onToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const MAX_PREVIEW_ROWS = 40;

export const ExcelImportModal: React.FC<ExcelImportModalProps> = ({
  open,
  onClose,
  existingMembers,
  otherWorkspaces = [],
  existingAttendanceCount,
  existingTargetsCount,
  onRunImport,
  onClearOldBaptism,
  onToast,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [parsing, setParsing] = useState(false);
  const [downloadingTpl, setDownloadingTpl] = useState(false);
  const [parsed, setParsed] = useState<ParsedImportResult | null>(null);
  const [previewTab, setPreviewTab] = useState<ImportSheetType>('members');
  const [importMode, setImportMode] = useState<ExcelImportMode>('merge');

  const [confirmOverwriteOpen, setConfirmOverwriteOpen] = useState(false);
  const [confirmClearOldBtOpen, setConfirmClearOldBtOpen] = useState(false);
  const [clearingOldBt, setClearingOldBt] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState<BatchImportProgress | null>(null);
  const [resultSummary, setResultSummary] = useState<BatchImportSummary | null>(null);
  const [importError, setImportError] = useState<SyncErrorInfo | null>(null);

  useBackButton(open, () => {
    if (!importing) onClose();
  });

  const importDup = useMemo(
    () => (parsed ? analyzeImportDuplicates(parsed.members, otherWorkspaces) : null),
    [parsed, otherWorkspaces]
  );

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

  const baptismYearsInFile = (parsed?.baptismRows ?? [])
    .map((r) => String(r.baptismDate ?? '').match(/\b((?:19|20)\d{2})\b/)?.[1] ?? '')
    .filter(Boolean);
  const isOnly2026Baptism =
    baptismYearsInFile.length > 0 && baptismYearsInFile.every((y) => y === '2026');
  const keep2026MemberIds = (parsed?.members ?? [])
    .filter((m) => String(m.baptismDate ?? '').startsWith('2026-'))
    .map((m) => m.id);

  const handleClearOldBaptism = async () => {
    if (!onClearOldBaptism || clearingOldBt) return;
    setConfirmClearOldBtOpen(false);
    setClearingOldBt(true);
    try {
      const outcome = await onClearOldBaptism(keep2026MemberIds);
      if (!outcome.ok) {
        setImportError(outcome.error);
      }
    } finally {
      setClearingOldBt(false);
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
    if (isOnly2026Baptism) {
      parts.push(
        `dọn dữ liệu BT cũ (2023–2025) để chỉ giữ ${keep2026MemberIds.length} bản ghi BT năm 2026`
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
      <div className="fixed inset-0 z-[66] flex items-center justify-center bg-black/45 backdrop-blur-[2px] p-3 sm:p-4">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Nhập dữ liệu từ Excel hoặc CSV"
          className="w-[95vw] sm:w-full sm:max-w-3xl max-h-[85dvh] flex flex-col rounded-3xl bg-m3-surface-low text-m3-on-surface shadow-xl overflow-hidden m3-transition"
        >
          {/* Sticky Header */}
          <div className="flex items-center justify-between gap-3 border-b border-m3-outline-variant/50 px-5 sm:px-6 py-4 bg-m3-surface-low shrink-0">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-semibold text-m3-on-surface">
                Nhập dữ liệu từ Excel (.xlsx / .csv)
              </h2>
              <p className="mt-0.5 text-[0.65rem] sm:text-xs text-m3-on-surface-variant">
                Dành riêng cho Quản trị viên · Đồng bộ hàng loạt lên Firebase Firestore
              </p>
            </div>
            <button
              type="button"
              disabled={importing}
              onClick={handleClose}
              className="min-h-[40px] min-w-[40px] -mr-2 flex items-center justify-center rounded-full text-m3-on-surface-variant hover:bg-m3-surface-high disabled:opacity-40 transition-colors shrink-0"
              aria-label="Đóng"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 sm:space-y-6">
            {/* Step 1: Download Template & File Picker */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Template Box */}
              <div className="rounded-2xl bg-m3-surface p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-m3-on-surface">
                    1. Tải file Excel mẫu chuẩn
                  </div>
                  <p className="mt-1 text-xs text-m3-on-surface-variant leading-relaxed">
                    Gồm sẵn 3 sheet chuẩn cột: <strong className="text-m3-on-surface">ThanhVien</strong>,{' '}
                    <strong className="text-m3-on-surface">DiemDanh</strong> (đánh dấu 1/0 hoặc Có/Không) và{' '}
                    <strong className="text-m3-on-surface">MucTieu</strong>.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={downloadingTpl || importing}
                  onClick={() => void handleDownloadTemplate()}
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-surface-high px-4 text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {downloadingTpl ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4 text-m3-primary" />
                  )}
                  <span>Tải file Excel mẫu</span>
                </button>
              </div>

              {/* File Picker Box */}
              <div className="rounded-2xl border border-dashed border-m3-outline-variant bg-m3-surface p-4 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-m3-on-surface">
                    2. Chọn file dữ liệu từ thiết bị
                  </div>
                  <p className="mt-1 text-xs text-m3-on-surface-variant leading-relaxed">
                    Hỗ trợ <strong className="text-m3-on-surface">.xlsx</strong>, <strong className="text-m3-on-surface">.xls</strong> hoặc{' '}
                    <strong className="text-m3-on-surface">.csv</strong>. Hệ thống sẽ kiểm tra và xem trước trước khi lưu.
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
                  className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 rounded-full bg-m3-primary px-4 text-sm font-medium text-m3-on-primary hover:bg-m3-primary-hover disabled:opacity-50 transition-colors whitespace-nowrap"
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
              <div className="rounded-2xl bg-m3-primary-container/60 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <div className="flex items-center gap-2 font-semibold text-m3-on-primary-container">
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>{progress.stage}</span>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-m3-on-primary-container">
                    {progressPct}%
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-m3-surface-lowest overflow-hidden">
                  <div
                    className="h-full bg-m3-primary rounded-full transition-all duration-200"
                    style={{ width: `${Math.max(4, progressPct)}%` }}
                  />
                </div>
                <p className="text-xs text-m3-on-primary-container/85">
                  Đang đồng bộ theo từng lô (WriteBatch tối đa 400 mục/lô). Vui lòng không đóng cửa sổ.
                </p>
              </div>
            )}

            {/* Import Result: Success */}
            {resultSummary && !importing && (
              <div className="rounded-2xl bg-m3-primary-container p-4 space-y-2 text-m3-on-primary-container">
                <div className="flex items-center gap-2 text-sm font-semibold">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>Nhập dữ liệu lên Firebase Firestore thành công</span>
                </div>
                <div className="text-xs opacity-90 space-y-1 pl-7 tabular-nums">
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
                    <div className="font-medium">
                      Đã dọn <strong>{resultSummary.deletedDocs}</strong> bản ghi cũ trước khi ghi đè.
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Import Result: Error */}
            {importError && !importing && (
              <div role="alert" className="rounded-2xl bg-m3-error-container p-4 text-m3-on-error-container">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{importError.summary}</div>
                    <p className="mt-1 text-xs opacity-90 leading-relaxed break-words">
                      {importError.detail}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Step 2: Preview & Validation */}
            {parsed && (
              <div className="space-y-5 pt-4 border-t border-m3-outline-variant/50">
                {/* File summary metadata */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileSpreadsheet className="w-4 h-4 text-m3-primary shrink-0" />
                    <span className="text-sm font-semibold text-m3-on-surface truncate">
                      {parsed.fileName}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-m3-on-surface-variant tabular-nums flex-wrap">
                    <span>
                      Hợp lệ:{' '}
                      <strong className="text-m3-primary">{parsed.totalValidRows} dòng</strong>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Lỗi:{' '}
                      <strong className={errorIssues.length > 0 ? 'text-m3-error' : 'text-m3-on-surface'}>
                        {errorIssues.length}
                      </strong>
                    </span>
                    {warningIssues.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          Lưu ý:{' '}
                          <strong className="text-m3-tertiary">{warningIssues.length}</strong>
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {importDup && (importDup.crossRoomCount > 0 || importDup.inFileCount > 0) && (
                  <div className="rounded-2xl border-2 border-red-500 bg-red-50 dark:bg-red-950/40 p-3 text-xs text-red-700 dark:text-red-300 space-y-0.5">
                    <div className="font-bold">
                      ⚠ Trùng lặp giữa các phòng nhóm: {importDup.crossRoomCount} · Trùng trong file: {importDup.inFileCount}
                    </div>
                    <div>Các dòng trùng được bôi đỏ trong bảng xem trước. Kiểm tra trước khi xác nhận nhập.</div>
                  </div>
                )}

                {/* Preview: valid members vs excluded "*" (Ấu nhi / Thiếu nhi) */}
                {parsed.excludedMembers !== undefined && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-2xl bg-m3-primary-container text-m3-on-primary-container p-3">
                      <div className="text-[0.7rem] font-semibold opacity-80">Thành viên hợp lệ (tính vào tổng)</div>
                      <div className="text-xl font-bold tabular-nums">{parsed.members.length}</div>
                    </div>
                    <div className="rounded-2xl bg-m3-surface-high text-m3-on-surface p-3">
                      <div className="text-[0.7rem] font-semibold text-m3-on-variant">Ấu nhi / Thiếu nhi "*" (đã loại trừ)</div>
                      <div className="text-xl font-bold tabular-nums">{parsed.excludedMembers.length}</div>
                    </div>
                  </div>
                )}
                {parsed.excludedMembers && parsed.excludedMembers.length > 0 && (
                  <details className="rounded-2xl bg-m3-surface-low p-3 text-xs text-m3-on-surface">
                    <summary className="cursor-pointer font-semibold">
                      Xem {parsed.excludedMembers.length} mục "*" bị loại khỏi tổng
                    </summary>
                    <ul className="mt-2 max-h-32 overflow-y-auto space-y-0.5 pl-4 list-disc">
                      {parsed.excludedMembers.slice(0, 100).map((x, i) => (
                        <li key={i}>
                          [{x.sheet}] dòng {x.rowNumber}: {x.fullName} · {x.reason}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}

                {/* Validation Errors & Warnings */}
                {errorIssues.length > 0 && (
                  <div className="rounded-2xl bg-m3-error-container/80 p-3.5 space-y-1.5 text-m3-on-error-container">
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>
                        Phát hiện {errorIssues.length} lỗi dữ liệu
                        {parsed.hasBlockingErrors
                          ? ' (thiếu cột bắt buộc hoặc không có dòng hợp lệ — không thể nhập)'
                          : ' (các dòng lỗi sẽ được bỏ qua khi nhập)'}
                      </span>
                    </div>
                    <ul className="max-h-36 overflow-y-auto space-y-1 pl-5 list-disc text-xs opacity-95">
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
                  <div className="rounded-2xl bg-m3-tertiary-container p-3.5 space-y-1 text-m3-on-tertiary-container">
                    <div className="text-xs font-semibold">
                      {warningIssues.length} lưu ý tự động chuẩn hóa
                    </div>
                    <ul className="max-h-24 overflow-y-auto space-y-1 pl-5 list-disc text-xs opacity-95">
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
                      <div className="inline-flex items-center p-1 bg-m3-surface-high rounded-full overflow-x-auto no-scrollbar max-w-full">
                        {parsed.detectedSheets.map((st) => {
                          const count =
                            st === 'members'
                              ? parsed.members.length
                              : st === 'attendance'
                              ? parsed.attendanceRows.length
                              : st === 'baptism'
                              ? parsed.baptismRows?.length ?? 0
                              : parsed.targetRows.length;
                          const label =
                            st === 'members'
                              ? `Thành viên (${count})`
                              : st === 'attendance'
                              ? `Điểm danh (${count})`
                              : st === 'baptism'
                              ? `Báp-têm (${count})`
                              : `Mục tiêu (${count})`;
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => setPreviewTab(st)}
                              className={`min-h-[34px] px-3.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap tabular-nums shrink-0 ${
                                previewTab === st
                                  ? 'bg-m3-surface-lowest text-m3-on-surface shadow-sm'
                                  : 'text-m3-on-surface-variant hover:text-m3-on-surface'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <span className="text-xs text-m3-on-surface-variant">
                        Xem trước tối đa {MAX_PREVIEW_ROWS} dòng đầu
                      </span>
                    </div>

                    {/* Preview Table Container */}
                    <div className="rounded-2xl overflow-hidden bg-m3-surface">
                      <div className="overflow-x-auto w-full max-h-60 overflow-y-auto">
                        {previewTab === 'members' && (
                          <table className="w-full border-collapse text-xs">
                            <thead className="sticky top-0 bg-m3-surface-high text-m3-on-surface-variant">
                              <tr>
                                <th className="px-3 py-2.5 text-left font-semibold">Dòng</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Họ tên</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Tổ</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Phân loại</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Điện thoại</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Hành động</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-m3-outline-variant/40">
                              {parsed.members.length === 0 ? (
                                <tr>
                                  <td colSpan={6} className="px-4 py-6 text-center text-m3-on-surface-variant">
                                    Không có dòng thành viên hợp lệ.
                                  </td>
                                </tr>
                              ) : (
                                parsed.members.slice(0, MAX_PREVIEW_ROWS).map((m) => (
                                  <tr
                                    key={m.id}
                                    className={
                                      importDup?.byMember.has(m.id)
                                        ? 'bg-red-50 dark:bg-red-950/40 outline outline-2 -outline-offset-2 outline-red-500'
                                        : 'hover:bg-m3-surface-high/60'
                                    }
                                  >
                                    <td className="px-3 py-2 font-mono tabular-nums text-m3-on-surface-variant">
                                      {m.rowNumber}
                                    </td>
                                    <td className="px-3 py-2 font-medium text-m3-on-surface whitespace-nowrap">
                                      {m.fullName}
                                      {importDup?.byMember.get(m.id)?.map((lb) => (
                                        <div key={lb} className="text-[0.65rem] font-bold text-red-600 dark:text-red-400">
                                          ⚠ {lb}
                                        </div>
                                      ))}
                                    </td>
                                    <td className="px-3 py-2 text-m3-on-surface-variant whitespace-nowrap">
                                      {m.group}
                                    </td>
                                    <td className="px-3 py-2 text-m3-on-surface whitespace-nowrap">
                                      {m.category}
                                    </td>
                                    <td className="px-3 py-2 font-mono tabular-nums text-m3-on-surface-variant whitespace-nowrap">
                                      {m.phone || '—'}
                                    </td>
                                    <td className="px-3 py-2 whitespace-nowrap font-medium">
                                      {importMode === 'overwrite' ? (
                                        <span className="text-m3-tertiary">Ghi mới</span>
                                      ) : m.isUpdate ? (
                                        <span className="text-m3-secondary">Cập nhật</span>
                                      ) : (
                                        <span className="text-m3-primary">Thêm mới</span>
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
                            <thead className="sticky top-0 bg-m3-surface-high text-m3-on-surface-variant">
                              <tr>
                                <th className="px-3 py-2.5 text-left font-semibold">Dòng</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Tuần</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Họ tên</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Các buổi có mặt</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-m3-outline-variant/40">
                              {parsed.attendanceRows.length === 0 ? (
                                <tr>
                                  <td colSpan={4} className="px-4 py-6 text-center text-m3-on-surface-variant">
                                    Không có dòng điểm danh hợp lệ.
                                  </td>
                                </tr>
                              ) : (
                                parsed.attendanceRows.slice(0, MAX_PREVIEW_ROWS).map((a, idx) => (
                                  <tr key={`${a.weekKey}_${a.memberId}_${idx}`} className="hover:bg-m3-surface-high/60">
                                    <td className="px-3 py-2 font-mono tabular-nums text-m3-on-surface-variant">
                                      {a.rowNumber}
                                    </td>
                                    <td className="px-3 py-2 font-mono tabular-nums text-m3-primary whitespace-nowrap">
                                      {a.weekKey}
                                    </td>
                                    <td className="px-3 py-2 font-medium text-m3-on-surface whitespace-nowrap">
                                      {a.memberName}
                                    </td>
                                    <td className="px-3 py-2 text-m3-on-surface-variant">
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
                            <thead className="sticky top-0 bg-m3-surface-high text-m3-on-surface-variant">
                              <tr>
                                <th className="px-3 py-2.5 text-left font-semibold">Dòng</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Năm</th>
                                <th className="px-3 py-2.5 text-left font-semibold">Hạng mục</th>
                                <th className="px-3 py-2.5 text-right font-semibold">Mục tiêu năm</th>
                                <th className="px-3 py-2.5 text-right font-semibold">Mục tiêu tháng</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-m3-outline-variant/40">
                              {parsed.targetRows.length === 0 ? (
                                <tr>
                                  <td colSpan={5} className="px-4 py-6 text-center text-m3-on-surface-variant">
                                    Không có dòng mục tiêu hợp lệ.
                                  </td>
                                </tr>
                              ) : (
                                parsed.targetRows.slice(0, MAX_PREVIEW_ROWS).map((t, idx) => (
                                  <tr key={`${t.year}_${t.metricKey}_${idx}`} className="hover:bg-m3-surface-high/60">
                                    <td className="px-3 py-2 font-mono tabular-nums text-m3-on-surface-variant">
                                      {t.rowNumber}
                                    </td>
                                    <td className="px-3 py-2 font-mono tabular-nums text-m3-on-surface-variant">
                                      {t.year}
                                    </td>
                                    <td className="px-3 py-2 font-medium text-m3-on-surface whitespace-nowrap">
                                      {t.metricLabel}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-m3-tertiary">
                                      {t.annual}
                                    </td>
                                    <td className="px-3 py-2 text-right font-mono tabular-nums text-m3-on-surface-variant">
                                      {t.monthly}
                                    </td>
                                  </tr>
                                ))
                              )}
                            </tbody>
                          </table>
                        )}

                        {previewTab === 'baptism' && (
                          <div className="space-y-2.5 p-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-m3-primary-container/50 px-3.5 py-2.5 text-xs text-m3-on-primary-container">
                              <span>
                                Dữ liệu báp-têm sẽ <strong>tự động khớp và cập nhật vào danh sách Thành viên</strong> theo (Họ tên + Năm sinh + Giới tính, dự phòng Họ tên + Năm sinh) — không ghi đè Tổ, Nhóm hay lịch sử điểm danh cũ.
                              </span>
                              {onClearOldBaptism && isOnly2026Baptism && (
                                <button
                                  type="button"
                                  disabled={clearingOldBt || importing}
                                  onClick={() => setConfirmClearOldBtOpen(true)}
                                  className="shrink-0 min-h-[34px] px-3.5 rounded-full bg-m3-error text-white text-xs font-semibold hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap"
                                >
                                  {clearingOldBt
                                    ? 'Đang xóa BT cũ...'
                                    : `Xóa BT cũ, chỉ giữ 2026 (${keep2026MemberIds.length})`}
                                </button>
                              )}
                            </div>
                            <table className="w-full border-collapse text-xs">
                              <thead className="sticky top-0 bg-m3-surface-high text-m3-on-surface-variant">
                                <tr>
                                  <th className="px-3 py-2.5 text-left font-semibold">Sheet nguồn</th>
                                  <th className="px-3 py-2.5 text-left font-semibold">Họ và tên</th>
                                  <th className="px-3 py-2.5 text-center font-semibold">Năm sinh</th>
                                  <th className="px-3 py-2.5 text-center font-semibold">Giới tính</th>
                                  <th className="px-3 py-2.5 text-left font-semibold">Ngày / Tháng Báp-têm</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-m3-outline-variant/40">
                                {!parsed.baptismRows || parsed.baptismRows.length === 0 ? (
                                  <tr>
                                    <td colSpan={5} className="px-4 py-6 text-center text-m3-on-surface-variant">
                                      Không có dòng báp-têm hợp lệ.
                                    </td>
                                  </tr>
                                ) : (
                                  parsed.baptismRows.slice(0, MAX_PREVIEW_ROWS).map((b, idx) => (
                                    <tr key={`${b.sheet}_${b.rowNumber}_${idx}`} className="hover:bg-m3-surface-high/60">
                                      <td className="px-3 py-2 text-m3-on-surface-variant whitespace-nowrap">
                                        {b.sheet}{' '}
                                        <span className="font-mono text-[0.65rem] opacity-75">
                                          (d{b.rowNumber})
                                        </span>
                                      </td>
                                      <td className="px-3 py-2 font-medium text-m3-on-surface whitespace-nowrap">
                                        {b.fullName}
                                      </td>
                                      <td className="px-3 py-2 text-center font-mono tabular-nums text-m3-on-surface-variant whitespace-nowrap">
                                        {b.birthYear || '—'}
                                      </td>
                                      <td className="px-3 py-2 text-center text-m3-on-surface whitespace-nowrap">
                                        {b.gender || '—'}
                                      </td>
                                      <td className="px-3 py-2 font-mono tabular-nums text-m3-primary font-medium whitespace-nowrap">
                                        {b.baptismDate || '—'}
                                      </td>
                                    </tr>
                                  ))
                                )}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Safe Import Mode Selection */}
                {!parsed.hasBlockingErrors && (
                  <div className="space-y-2.5 pt-2">
                    <div className="text-sm font-semibold text-m3-on-surface">
                      3. Chọn phương thức lưu lên Firebase
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => setImportMode('merge')}
                        className={`text-left rounded-2xl p-4 transition-colors ${
                          importMode === 'merge'
                            ? 'bg-m3-primary-container text-m3-on-primary-container ring-2 ring-m3-primary/40'
                            : 'bg-m3-surface text-m3-on-surface hover:bg-m3-surface-high'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold">
                            Cập nhật &amp; Bổ sung
                          </span>
                          <RefreshCw
                            className={`w-4 h-4 shrink-0 ${
                              importMode === 'merge' ? 'text-m3-primary' : 'text-m3-on-surface-variant'
                            }`}
                          />
                        </div>
                        <p className="mt-1 text-xs opacity-85 leading-relaxed">
                          An toàn (khuyên dùng). Giữ nguyên dữ liệu cũ, thêm người mới hoặc cập nhật người trùng tên.
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={importing}
                        onClick={() => setImportMode('overwrite')}
                        className={`text-left rounded-2xl p-4 transition-colors ${
                          importMode === 'overwrite'
                            ? 'bg-m3-error-container text-m3-on-error-container ring-2 ring-m3-error/40'
                            : 'bg-m3-surface text-m3-on-surface hover:bg-m3-surface-high'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`text-sm font-semibold ${importMode === 'overwrite' ? '' : 'text-m3-error'}`}>
                            Ghi đè toàn bộ
                          </span>
                          <ShieldAlert
                            className={`w-4 h-4 shrink-0 ${
                              importMode === 'overwrite' ? '' : 'text-m3-on-surface-variant'
                            }`}
                          />
                        </div>
                        <p className="mt-1 text-xs opacity-85 leading-relaxed">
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
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 border-t border-m3-outline-variant/50 bg-m3-surface px-5 sm:px-6 py-3.5 shrink-0">
            <button
              type="button"
              disabled={importing}
              onClick={handleClose}
              className="w-full sm:w-auto min-h-[42px] px-5 rounded-full bg-m3-surface-high text-sm font-medium text-m3-on-surface hover:bg-m3-surface-highest disabled:opacity-50 transition-colors"
            >
              Đóng
            </button>

            <button
              type="button"
              disabled={!parsed || parsed.hasBlockingErrors || importing}
              onClick={handleClickStartImport}
              className={`w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-5 rounded-full text-sm font-medium disabled:opacity-45 transition-colors whitespace-nowrap ${
                importMode === 'overwrite'
                  ? 'bg-m3-error text-white hover:opacity-90'
                  : 'bg-m3-primary text-m3-on-primary hover:bg-m3-primary-hover'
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

      {/* Confirmation Dialog for Clearing Old BT Fields (2023-2025) */}
      <ConfirmModal
        open={confirmClearOldBtOpen}
        title="Xóa dữ liệu BT cũ, chỉ giữ 2026?"
        description={`Thao tác này chỉ xóa các trường báp-têm (baptismDate, baptismYear, isBaptized) của những thành viên KHÔNG nằm trong ${keep2026MemberIds.length} người báp-têm năm 2026 của file. Hồ sơ thành viên và lịch sử điểm danh vẫn được giữ nguyên.`}
        confirmLabel="Xóa BT cũ"
        cancelLabel="Hủy"
        danger
        onConfirm={() => void handleClearOldBaptism()}
        onCancel={() => setConfirmClearOldBtOpen(false)}
      />
    </>
  );
};
