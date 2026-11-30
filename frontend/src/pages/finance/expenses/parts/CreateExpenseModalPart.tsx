import { useEffect, useRef, useState } from 'react';
import { X, Plus, Trash2, ScanLine } from 'lucide-react';
import { formatVND } from '../../components/CurrencyText';
import { FileUploader } from '../../../../components/common/FileUploader';
import { useS3Upload } from '../../../../hooks/useS3Upload';
import { validateUploadFile } from '../../../../services/uploadWorkflow';
import type { BudgetItem, CreateExpenseBatchRequest } from '../../../../types/models/finance';
import { useMemberOptions } from '../../hooks/useMemberOptions';
import { useBillScan } from '../../hooks/useBillScan';
import { lineAmountCents, moneyCents, validDecimal } from '../utils/invoiceAmounts';

interface Props {
    isOpen: boolean; eventId: string; budgetItems: BudgetItem[]; isSubmitting?: boolean;
    onClose: () => void; onSubmit: (data: CreateExpenseBatchRequest) => Promise<void>;
}
interface Line {
    id: number; itemName: string; quantity: string; price: string; budgetItemId: string;
    notes: string; sourceAmount: string;
}
let nextLineId = 0;
const blankLine = (): Line => ({ id: ++nextLineId, itemName: '', quantity: '', price: '', budgetItemId: '', notes: '', sourceAmount: '' });
const inputStyle = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100';
const localToday = () => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export const CreateExpenseModalPart = ({isOpen, eventId, budgetItems, isSubmitting = false, onClose, onSubmit}: Props) => {
    const [lines, setLines] = useState<Line[]>(() => [blankLine()]);
    const [paidBy, setPaidBy] = useState('');
    const [paymentDate, setPaymentDate] = useState(localToday);
    const [notes, setNotes] = useState('');
    const [receiptCode, setReceiptCode] = useState('');
    const [supplier, setSupplier] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [invoiceTotal, setInvoiceTotal] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [scanNotice, setScanNotice] = useState('');
    const [saving, setSaving] = useState(false);
    const [uncertain, setUncertain] = useState(false);
    const submitLock = useRef(false);
    const uploaded = useRef<{file: File; url: string} | null>(null);
    const {options: members, isLoading: membersLoading, error: memberError} = useMemberOptions(isOpen);
    const {isUploading, progress, error: uploadError, uploadFile, reset: resetUpload} = useS3Upload();
    const {isScanning, scan, error: scanError, reset: resetScan} = useBillScan(eventId);
    useEffect(() => {
        if (!isOpen) return;
        setLines([blankLine()]); setPaidBy(''); setPaymentDate(localToday()); setNotes('');
        setReceiptCode(''); setSupplier(''); setFile(null); setInvoiceTotal(''); setError(null);
        setScanNotice(''); setSaving(false); setUncertain(false); submitLock.current = false; uploaded.current = null;
        resetUpload(); resetScan();
    // Reset only when opening a new invoice, not when hook function identities change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, eventId]);

    if (!isOpen) return null;
    const busy = saving || isSubmitting || isUploading || isScanning;
    const cents = lines.map(l => lineAmountCents(l.quantity, l.price));
    const totalCents = cents.reduce<number>((sum, c) => sum + (c ?? 0), 0);
    const expected = invoiceTotal === '' ? null : moneyCents(invoiceTotal);
    const mismatch = expected !== null && expected !== totalCents;
    const invalidLines = lines.some((l, i) => !l.itemName.trim() || l.itemName.trim().length > 200 ||
        !validDecimal(l.quantity, 8, true) || !validDecimal(l.price, 13) || cents[i] === null ||
        (l.sourceAmount !== '' && moneyCents(l.sourceAmount) !== cents[i]));
    const invalidTotal = (invoiceTotal !== '' && expected === null) || !Number.isSafeInteger(totalCents);
    const update = (id: number, patch: Partial<Line>) => setLines(prev => prev.map(l => l.id === id ? {...l, ...patch} : l));
    const hasInput = lines.some(l => l.itemName || l.quantity || l.price || l.budgetItemId);
    const handleScan = async () => {
        if (!file || busy) return;
        if (hasInput && !window.confirm('Thay thế toàn bộ dòng hàng hiện tại bằng kết quả quét mới?')) return;
        setError(null); setScanNotice('');
        const result = await scan(file);
        if (!result) return;
        if (!result.items?.length) {
            setError('Không đọc được danh sách mặt hàng. Vui lòng nhập tay hoặc quét lại; chưa thay đổi các dòng hiện tại.'); return;
        }
        setLines(result.items.map(i => ({...blankLine(), itemName: i.itemName ?? '',
            quantity: i.quantity == null ? '' : String(i.quantity), price: i.unitPrice == null ? '' : String(i.unitPrice),
            sourceAmount: i.totalAmount == null ? '' : String(i.totalAmount), notes: i.notes ?? ''})));
        setInvoiceTotal(result.totalAmount == null ? '' : String(result.totalAmount));
        setReceiptCode(result.receiptCode ?? ''); setSupplier(result.storeName ?? ''); setNotes(result.notes ?? '');
        if (result.billDate) setPaymentDate(result.billDate);
        setScanNotice(`Đã đọc ${result.items.length} mặt hàng. Kiểm tra thông tin và tổng tiền trước khi lưu.`);
    };
    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (submitLock.current || busy || uncertain || invalidLines || invalidTotal || mismatch || !paidBy || !paymentDate) return;
        submitLock.current = true; setSaving(true); setError(null);
        let requestStarted = false;
        try {
            if (file && uploaded.current?.file !== file) {
                const result = await uploadFile(file, 'RECEIPT');
                uploaded.current = {file, url: result.fileUrl};
            }
            requestStarted = true;
            await onSubmit({paidBy, paymentDate, notes: notes.trim() || undefined,
                invoiceTotal: expected === null ? undefined : expected / 100,
                receipts: file && uploaded.current ? [{imageUrl: uploaded.current.url, receiptCode: receiptCode.trim() || undefined, supplierName: supplier.trim() || undefined}] : [],
                items: lines.map(l => ({itemName: l.itemName.trim(), quantity: Number(l.quantity), actualUnitPrice: Number(l.price),
                    budgetItemId: l.budgetItemId || undefined, notes: l.notes.trim() || undefined}))});
            onClose();
        } catch (err) {
            const failure = err as {status?: number; message?: string};
            const unknown = requestStarted && (failure.status == null || failure.status >= 500 || failure.status === 408);
            setUncertain(unknown);
            setError(unknown ? 'Chưa xác định được kết quả lưu. Đóng form và tải lại danh sách thực chi để kiểm tra trước khi nhập lại, tránh trùng khoản chi.' : failure.message || 'Không thể lưu. Vui lòng kiểm tra dữ liệu.');
        } finally { setSaving(false); submitLock.current = false; }
    };
    return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div role="dialog" aria-modal="true" aria-labelledby="expense-title" className="max-h-[90vh] w-full max-w-6xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex justify-between"><div><h3 id="expense-title" className="text-lg font-bold">Ghi nhận thực chi theo hóa đơn</h3><p className="text-sm text-slate-500">Mỗi mặt hàng được lưu và duyệt riêng, cùng dùng chứng từ của hóa đơn.</p></div><button aria-label="Đóng cửa sổ" disabled={busy} onClick={onClose}><X /></button></div>
            <form onSubmit={handleSubmit} className="mt-4 space-y-5">
                <fieldset disabled={busy || uncertain} className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                        <label>Ngày thanh toán *<input aria-label="Ngày thanh toán" className={inputStyle} type="date" required value={paymentDate} onChange={e => setPaymentDate(e.target.value)} /></label>
                        <label>Người chi trả *<select aria-label="Người chi trả" className={inputStyle} required disabled={membersLoading} value={paidBy} onChange={e => setPaidBy(e.target.value)}><option value="">Chọn thành viên</option>{members.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
                    </div>
                    {memberError && <p role="alert">{memberError}</p>}
                    <section className="space-y-3 rounded-xl border border-slate-200 p-4">
                        <h4 className="font-semibold">Chứng từ dùng chung</h4><p className="text-sm text-slate-500">Cần có chứng từ trước khi duyệt từng khoản chi.</p>
                        <div className="grid gap-3 sm:grid-cols-2"><label>Mã hóa đơn<input className={inputStyle} value={receiptCode} maxLength={100} onChange={e => setReceiptCode(e.target.value)} /></label><label>Nhà cung cấp<input className={inputStyle} value={supplier} maxLength={200} onChange={e => setSupplier(e.target.value)} /></label></div>
                        <FileUploader category="RECEIPT" selectedFile={file} onFileSelect={f => {setFile(f); uploaded.current = null; setScanNotice('');}} isUploading={isUploading} progress={progress} error={uploadError} label="Tải lên ảnh/PDF hóa đơn" disabled={busy || uncertain} />
                        <button type="button" className="flex items-center gap-2 rounded-lg border px-3 py-2" disabled={!file || busy || uncertain} onClick={() => {
                            try { if (file) validateUploadFile(file, 'RECEIPT'); void handleScan(); }
                            catch (err) { setError(err instanceof Error ? err.message : 'File không hợp lệ'); }
                        }}><ScanLine size={16} />{isScanning ? 'Đang quét...' : 'Quét hóa đơn bằng AI'}</button>
                        {scanNotice && <p role="status" className="text-sm text-emerald-700">{scanNotice}</p>}
                        {scanError && <p role="alert" className="text-sm text-rose-700">{scanError}</p>}
                    </section>
                    <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="bg-slate-100"><th className="p-2">Mặt hàng và dự toán</th><th className="p-2">Số lượng</th><th className="p-2">Đơn giá</th><th className="p-2">Thành tiền</th><th className="p-2">Đối chiếu chứng từ</th><th /></tr></thead><tbody>
                        {lines.map((l, index) => <tr key={l.id} className="border-b align-top">
                            <td className="min-w-64 p-2"><input aria-label={`Tên mặt hàng ${index + 1}`} className={inputStyle} required maxLength={200} value={l.itemName} onChange={e => update(l.id, {itemName: e.target.value})} placeholder="Tên mặt hàng" />
                                <select aria-label={`Dự toán mặt hàng ${index + 1}`} className={inputStyle} value={l.budgetItemId} onChange={e => {
                                    const b = budgetItems.find(b => b.id === e.target.value);
                                    update(l.id, {budgetItemId: e.target.value, ...(!l.itemName && !l.quantity && !l.price && b ? {itemName: b.itemName, quantity: String(b.quantity), price: String(b.estUnitPrice ?? b.estimatedUnitPrice ?? '')} : {})});
                                }}><option value="">Chi ngoài dự toán</option>{budgetItems.filter(b => b.approvalStatus === 'APPROVED').map(b => <option key={b.id} value={b.id}>{b.itemName}</option>)}</select>
                                <input aria-label={`Ghi chú mặt hàng ${index + 1}`} className={inputStyle} value={l.notes} onChange={e => update(l.id, {notes: e.target.value})} placeholder="Ghi chú mặt hàng" /></td>
                            <td className="min-w-28 p-2"><input aria-label={`Số lượng mặt hàng ${index + 1}`} className={inputStyle} type="number" min="0.01" max="99999999.99" step="0.01" required value={l.quantity} onChange={e => update(l.id, {quantity: e.target.value})} /></td>
                            <td className="min-w-36 p-2"><input aria-label={`Đơn giá mặt hàng ${index + 1}`} className={inputStyle} type="number" min="0" max="9999999999999.99" step="0.01" required value={l.price} onChange={e => update(l.id, {price: e.target.value})} /></td>
                            <td className="min-w-32 p-3">{cents[index] === null ? '—' : formatVND(cents[index]! / 100)}</td>
                            <td className="min-w-40 p-2"><input aria-label={`Thành tiền trên chứng từ ${index + 1}`} className={inputStyle} type="number" min="0" step="0.01" value={l.sourceAmount} onChange={e => update(l.id, {sourceAmount: e.target.value})} placeholder="Nếu đọc được" />{l.sourceAmount !== '' && moneyCents(l.sourceAmount) !== cents[index] && <p className="text-xs text-rose-700">Chưa khớp số lượng × đơn giá</p>}</td>
                            <td className="p-3"><button type="button" aria-label={`Xóa mặt hàng ${index + 1}`} disabled={lines.length === 1} onClick={() => setLines(prev => prev.filter(item => item.id !== l.id))}><Trash2 size={18} /></button></td>
                        </tr>)}
                    </tbody></table></div>
                    <button type="button" disabled={lines.length >= 200} className="flex items-center gap-2 rounded-lg border px-3 py-2" onClick={() => setLines(prev => [...prev, blankLine()])}><Plus size={16} />Thêm mặt hàng</button>
                    <label className="block">Ghi chú chung<textarea className={inputStyle} value={notes} onChange={e => setNotes(e.target.value)} /></label>
                    <div className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3"><div>Tổng các mặt hàng<p className="font-bold" data-testid="invoice-line-total">{formatVND(totalCents / 100)}</p></div><label>Tổng hóa đơn đọc được<input aria-label="Tổng hóa đơn đọc được" className={inputStyle} type="number" min="0" step="0.01" value={invoiceTotal} onChange={e => setInvoiceTotal(e.target.value)} placeholder="Chưa có thông tin" /></label><div>Chênh lệch<p className={mismatch ? 'font-bold text-rose-700' : ''}>{expected === null ? '—' : formatVND((totalCents - expected) / 100)}</p></div></div>
                    {(mismatch || invalidTotal) && <p role="alert" className="text-rose-700">Tổng mặt hàng chưa khớp hóa đơn. Kiểm tra các món, đơn giá và tổng hóa đơn trước khi lưu.</p>}
                </fieldset>
                {error && <p role="alert" className="text-rose-700">{error}</p>}
                <div className="flex justify-end gap-3"><button type="button" disabled={busy} className="rounded-lg border px-4 py-2" onClick={onClose}>Đóng</button><button type="submit" disabled={busy || uncertain || invalidLines || invalidTotal || mismatch || !paidBy || !paymentDate || lines.length > 200} className="rounded-lg bg-emerald-600 px-4 py-2 text-white disabled:opacity-50">{busy ? 'Đang xử lý...' : `Lưu ${lines.length} khoản thực chi`}</button></div>
            </form>
        </div>
    </div>;
};
