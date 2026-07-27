import { useState, useEffect, useCallback, useRef } from 'react';
import type { ReportType, ImportRecord, ImportError } from '../types/models';
import { REPORT_LABELS } from '../types/models';
import { parseExcelFile } from '../parsers/excel-parser';
import {
  saveImportData,
  clearReportData,
  clearAllData,
  getImportRecords,
  exportBackup,
  importBackup,
} from '../db/database';

const REPORT_TYPES: ReportType[] = [
  'BOMR02',
  'INVR17',
  'LRPR05',
  'PURR16',
  'PURR25',
  'MOCR10',
];

interface ImportState {
  importing: boolean;
  progress: number;
  message: string;
}

export default function DataManagementPage() {
  const [importRecords, setImportRecords] = useState<ImportRecord[]>([]);
  const [importStates, setImportStates] = useState<Record<string, ImportState>>(
    {}
  );
  const [confirmAction, setConfirmAction] = useState<{
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);
  const [expandedMappings, setExpandedMappings] = useState<Set<string>>(
    new Set()
  );
  const [expandedErrors, setExpandedErrors] = useState<Set<string>>(new Set());

  const loadRecords = useCallback(async () => {
    const records = await getImportRecords();
    setImportRecords(records);
  }, []);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const getRecordForType = (type: ReportType): ImportRecord | undefined => {
    return importRecords
      .filter((r) => r.reportType === type)
      .sort(
        (a, b) =>
          new Date(b.importTime).getTime() - new Date(a.importTime).getTime()
      )[0];
  };

  const handleFileImport = async (_targetType: ReportType, file: File) => {
    const tempType = _targetType;
    setImportStates((prev) => ({
      ...prev,
      [tempType]: { importing: true, progress: 0, message: '開始匯入...' },
    }));

    try {
      const results = await parseExcelFile(file, {
        onProgress: (percent, message) => {
          setImportStates((prev) => ({
            ...prev,
            [tempType]: { importing: true, progress: percent, message },
          }));
        },
      });

      if (results.length === 0) {
        alert(
          `無法在此檔案中辨識出任何已知報表格式。\n請確認Excel的工作表名稱及欄位是否符合ERP匯出格式。`
        );
        setImportStates((prev) => ({ ...prev, [tempType]: { importing: false, progress: 0, message: '' } }));
        return;
      }

      const importedTypes: string[] = [];

      for (const result of results) {
        const actualType = result.reportType;

        await clearReportData(actualType);
        const importRecord: ImportRecord = {
          reportType: actualType,
          fileName: file.name,
          sheetName: result.sheetName,
          headerRow: result.headerRow,
          totalRows: result.totalRows,
          successRows: result.successRows,
          warningRows: result.warningRows,
          failedRows: result.failedRows,
          importTime: new Date().toISOString(),
          fieldMapping: result.fieldMapping,
          errors: result.errors,
        };

        await saveImportData(actualType, result.data, importRecord);
        importedTypes.push(`${REPORT_LABELS[actualType]}(${actualType})`);
      }

      await loadRecords();

      setImportStates((prev) => ({
        ...prev,
        [tempType]: { importing: false, progress: 100, message: '匯入完成' },
      }));

      if (results.length === 1 && results[0].reportType !== _targetType) {
        alert(
          `此檔案被自動辨識為 ${importedTypes[0]}，已匯入至對應報表。`
        );
      } else if (results.length > 1) {
        alert(`已從此檔案匯入 ${results.length} 種報表：\n${importedTypes.join('\n')}`);
      }
    } catch (err) {
      alert(`匯入失敗: ${err instanceof Error ? err.message : String(err)}`);
      setImportStates((prev) => ({
        ...prev,
        [tempType]: { importing: false, progress: 0, message: '' },
      }));
    }
  };

  const handleClearType = (type: ReportType) => {
    setConfirmAction({
      title: '清除資料',
      message: `確定要清除 ${REPORT_LABELS[type]} 的所有資料嗎？此操作無法復原。`,
      onConfirm: async () => {
        await clearReportData(type);
        await loadRecords();
        setConfirmAction(null);
      },
    });
  };

  const handleClearAll = () => {
    setConfirmAction({
      title: '清除全部資料',
      message: '確定要清除所有報表資料嗎？此操作無法復原。',
      onConfirm: async () => {
        await clearAllData();
        await loadRecords();
        setConfirmAction(null);
      },
    });
  };

  const handleExportBackup = async () => {
    const json = await exportBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chihua-pmc-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        await importBackup(text);
        await loadRecords();
        alert('備份還原完成');
      } catch (err) {
        alert(`還原失敗: ${err instanceof Error ? err.message : String(err)}`);
      }
    };
    input.click();
  };

  return (
    <div>
      <h2 style={{ fontSize: 18, marginBottom: 16, color: '#1a1a2e' }}>
        資料管理
      </h2>

      <div className="global-actions no-print">
        <button className="btn btn-primary" onClick={handleExportBackup}>
          匯出本機備份
        </button>
        <button className="btn" onClick={handleImportBackup}>
          匯入本機備份
        </button>
        <button className="btn btn-danger" onClick={handleClearAll}>
          清除全部資料
        </button>
      </div>

      <div className="import-cards">
        {REPORT_TYPES.map((type) => (
          <ImportCard
            key={type}
            reportType={type}
            record={getRecordForType(type)}
            importState={importStates[type]}
            onFileImport={handleFileImport}
            onClear={handleClearType}
            mappingExpanded={expandedMappings.has(type)}
            onToggleMapping={() => {
              setExpandedMappings((prev) => {
                const next = new Set(prev);
                next.has(type) ? next.delete(type) : next.add(type);
                return next;
              });
            }}
            errorsExpanded={expandedErrors.has(type)}
            onToggleErrors={() => {
              setExpandedErrors((prev) => {
                const next = new Set(prev);
                next.has(type) ? next.delete(type) : next.add(type);
                return next;
              });
            }}
          />
        ))}
      </div>

      {confirmAction && (
        <div className="confirm-overlay" onClick={() => setConfirmAction(null)}>
          <div
            className="confirm-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>{confirmAction.title}</h3>
            <p>{confirmAction.message}</p>
            <div className="actions">
              <button className="btn" onClick={() => setConfirmAction(null)}>
                取消
              </button>
              <button
                className="btn btn-danger"
                onClick={confirmAction.onConfirm}
              >
                確定清除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ImportCard({
  reportType,
  record,
  importState,
  onFileImport,
  onClear,
  mappingExpanded,
  onToggleMapping,
  errorsExpanded,
  onToggleErrors,
}: {
  reportType: ReportType;
  record?: ImportRecord;
  importState?: ImportState;
  onFileImport: (type: ReportType, file: File) => void;
  onClear: (type: ReportType) => void;
  mappingExpanded: boolean;
  onToggleMapping: () => void;
  errorsExpanded: boolean;
  onToggleErrors: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) onFileImport(reportType, file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onFileImport(reportType, file);
    e.target.value = '';
  };

  const mappingEntries = record
    ? Object.entries(record.fieldMapping).filter(
        ([k]) => k.endsWith('_original')
      )
    : [];

  return (
    <div className="import-card">
      <h3>
        {REPORT_LABELS[reportType]}
        <span className="report-code">{reportType}</span>
      </h3>

      <div
        className={`drop-zone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
      >
        {importState?.importing
          ? importState.message
          : '拖曳Excel檔案至此，或點擊選擇檔案'}
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xls"
          onChange={handleFileChange}
        />
      </div>

      {importState?.importing && (
        <div>
          <div className="progress-bar">
            <div
              className="progress-bar-fill"
              style={{ width: `${importState.progress}%` }}
            />
          </div>
          <div className="progress-message">{importState.message}</div>
        </div>
      )}

      {record && (
        <>
          <div className="import-info">
            <div className="info-row">
              <span className="info-label">來源檔名</span>
              <span>{record.fileName}</span>
            </div>
            <div className="info-row">
              <span className="info-label">工作表</span>
              <span>{record.sheetName}</span>
            </div>
            <div className="info-row">
              <span className="info-label">標題列位置</span>
              <span>第 {record.headerRow + 1} 列</span>
            </div>
            <div className="info-row">
              <span className="info-label">資料筆數</span>
              <span>{record.totalRows}</span>
            </div>
            <div className="info-row">
              <span className="info-label">匯入時間</span>
              <span>
                {new Date(record.importTime).toLocaleString('zh-TW')}
              </span>
            </div>
          </div>

          <div className="import-stats">
            <span className="stat-badge success">
              成功 {record.successRows}
            </span>
            {record.warningRows > 0 && (
              <span className="stat-badge warning">
                警告 {record.warningRows}
              </span>
            )}
            {record.failedRows > 0 && (
              <span className="stat-badge error">
                失敗 {record.failedRows}
              </span>
            )}
          </div>

          {mappingEntries.length > 0 && (
            <div>
              <button className="toggle-btn" onClick={onToggleMapping}>
                {mappingExpanded ? '收合' : '展開'}欄位對應
              </button>
              {mappingExpanded && (
                <div className="mapping-preview">
                  <table className="mapping-table">
                    <thead>
                      <tr>
                        <th>原始欄位</th>
                        <th>標準欄位</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mappingEntries.map(([key, val]) => (
                        <tr key={key}>
                          <td>{val}</td>
                          <td>{key.replace('_original', '')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {record.errors.length > 0 && (
            <div>
              <button className="toggle-btn" onClick={onToggleErrors}>
                {errorsExpanded ? '收合' : '展開'}錯誤明細 ({record.errors.length})
              </button>
              {errorsExpanded && (
                <ErrorDetails errors={record.errors} />
              )}
            </div>
          )}

          <div className="import-actions no-print">
            <button
              className="btn btn-danger"
              onClick={() => onClear(reportType)}
            >
              清除此報表
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function ErrorDetails({ errors }: { errors: ImportError[] }) {
  return (
    <div className="error-details">
      {errors.slice(0, 50).map((err, idx) => (
        <div
          key={idx}
          className={`error-item ${err.severity === 'warning' ? 'warning-item' : ''}`}
        >
          <strong>列 {err.row}</strong>
          {err.field && <> | 欄位: {err.field}</>}
          {' | '}
          {err.message}
          {err.value !== null && err.value !== undefined && (
            <> (原始值: {String(err.value)})</>
          )}
        </div>
      ))}
      {errors.length > 50 && (
        <div className="error-item">...還有 {errors.length - 50} 筆錯誤</div>
      )}
    </div>
  );
}
