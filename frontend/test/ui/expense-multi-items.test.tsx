// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CreateExpenseModalPart } from '../../src/pages/finance/expenses/parts/CreateExpenseModalPart';

vi.mock('../../src/pages/finance/hooks/useMemberOptions', () => ({ useMemberOptions: () => ({ options: [{id: 'payer', label: 'Người trả'}], isLoading: false }) }));
const {scan, upload} = vi.hoisted(() => ({scan: vi.fn(), upload: vi.fn()}));
vi.mock('../../src/hooks/useS3Upload', () => ({ useS3Upload: () => ({ isUploading: false, uploadFile: upload, reset: vi.fn() }) }));
vi.mock('../../src/pages/finance/hooks/useBillScan', () => ({ useBillScan: () => ({ isScanning: false, scan, reset: vi.fn() }) }));
vi.mock('../../src/components/common/FileUploader', () => ({FileUploader: ({onFileSelect}: {onFileSelect: (f: File) => void}) =>
    <input type="file" aria-label="Chọn hóa đơn" onChange={e => { if(e.target.files?.[0]) onFileSelect(e.target.files[0]); }} />}));
beforeEach(() => {vi.resetAllMocks(); upload.mockResolvedValue({fileUrl: 'https://example.test/bill.pdf'});});
afterEach(() => {cleanup(); vi.restoreAllMocks();});

const result = {
    storeName: 'Shop', receiptCode: 'HD1', billDate: '2026-11-30', totalAmount: 430000,
    items: [
        {itemName:'A', quantity:2, unitPrice:100000, totalAmount:200000},
        {itemName:'B', quantity:3, unitPrice:50000, totalAmount:150000},
        {itemName:'C', quantity:0.5, unitPrice:160000, totalAmount:80000},
    ],
};
async function scanInvoice(onSubmit = vi.fn().mockResolvedValue(undefined)) {
    scan.mockResolvedValue(result);
    render(<CreateExpenseModalPart isOpen eventId="event" budgetItems={[]} onClose={vi.fn()} onSubmit={onSubmit} />);
    await userEvent.upload(screen.getByLabelText('Chọn hóa đơn'), new File(['bill'], 'bill.pdf', {type:'application/pdf'}));
    await userEvent.click(screen.getByRole('button', {name:'Quét hóa đơn bằng AI'}));
    await screen.findByDisplayValue('A');
    await userEvent.selectOptions(screen.getByLabelText('Người chi trả'), 'payer');
    return onSubmit;
}

it('adds and removes invoice lines without removing the last line', async () => {
    render(<CreateExpenseModalPart isOpen eventId="event" budgetItems={[]} onClose={vi.fn()} onSubmit={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', {name: 'Thêm mặt hàng'}));
    expect(screen.getAllByLabelText(/Tên mặt hàng/)).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', {name: 'Xóa mặt hàng 2'}));
    expect(screen.getAllByLabelText(/Tên mặt hàng/)).toHaveLength(1);
    expect((screen.getByRole('button', {name: 'Xóa mặt hàng 1'}) as HTMLButtonElement).disabled).toBe(true);
});

it('scans every line, keeps decimals and uploads a shared receipt once', async () => {
    const onSubmit = await scanInvoice();
    expect((screen.getByLabelText('Số lượng mặt hàng 3') as HTMLInputElement).value).toBe('0.5');
    expect(screen.getByTestId('invoice-line-total').textContent).toMatch(/430/);
    await userEvent.click(screen.getByRole('button', {name:'Lưu 3 khoản thực chi'}));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledOnce());
    expect(upload).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0][0]).toMatchObject({invoiceTotal:430000, paidBy:'payer',
        receipts:[{imageUrl:'https://example.test/bill.pdf',receiptCode:'HD1',supplierName:'Shop'}],
        items:[{itemName:'A',quantity:2,actualUnitPrice:100000},{itemName:'B',quantity:3,actualUnitPrice:50000},{itemName:'C',quantity:0.5,actualUnitPrice:160000}]});
});

it('blocks mismatched totals and allows correcting the invoice total', async () => {
    await scanInvoice();
    await userEvent.clear(screen.getByLabelText('Tổng hóa đơn đọc được'));
    await userEvent.type(screen.getByLabelText('Tổng hóa đơn đọc được'), '440000');
    expect((screen.getByRole('button',{name:'Lưu 3 khoản thực chi'}) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.clear(screen.getByLabelText('Tổng hóa đơn đọc được'));
    await userEvent.type(screen.getByLabelText('Tổng hóa đơn đọc được'), '430000');
    expect((screen.getByRole('button',{name:'Lưu 3 khoản thực chi'}) as HTMLButtonElement).disabled).toBe(false);
});

it('missing prices cannot become a successful zero-value expense', async () => {
    await scanInvoice();
    await userEvent.clear(screen.getByLabelText('Đơn giá mặt hàng 1'));
    expect((screen.getByRole('button',{name:'Lưu 3 khoản thực chi'}) as HTMLButtonElement).disabled).toBe(true);
});

it('requires confirmation before replacing edited items on rescan', async () => {
    await scanInvoice();
    vi.spyOn(window,'confirm').mockReturnValue(false);
    await userEvent.type(screen.getByLabelText('Tên mặt hàng 1'),' edited');
    await userEvent.click(screen.getByRole('button',{name:'Quét hóa đơn bằng AI'}));
    expect(scan).toHaveBeenCalledOnce();
    expect((screen.getByLabelText('Tên mặt hàng 1') as HTMLInputElement).value).toBe('A edited');
    vi.mocked(window.confirm).mockReturnValue(true);
    scan.mockResolvedValue({...result, items:[]});
    await userEvent.click(screen.getByRole('button',{name:'Quét hóa đơn bằng AI'}));
    expect(await screen.findByText(/Không đọc được danh sách mặt hàng/)).toBeTruthy();
    expect((screen.getByLabelText('Tên mặt hàng 1') as HTMLInputElement).value).toBe('A edited');
});

it('does not retry an ambiguous save after a timeout', async () => {
    const submit = vi.fn().mockRejectedValue({message:'timeout'});
    await scanInvoice(submit);
    await userEvent.click(screen.getByRole('button',{name:'Lưu 3 khoản thực chi'}));
    expect(await screen.findByText(/Chưa xác định được kết quả lưu/)).toBeTruthy();
    expect((screen.getByRole('button',{name:'Lưu 3 khoản thực chi'}) as HTMLButtonElement).disabled).toBe(true);
    expect(submit).toHaveBeenCalledOnce();
});

it('retains the uploaded file when a validation error is corrected', async () => {
    const submit = vi.fn().mockRejectedValueOnce({status:400,message:'invalid budget'}).mockResolvedValueOnce(undefined);
    await scanInvoice(submit);
    await userEvent.click(screen.getByRole('button',{name:'Lưu 3 khoản thực chi'}));
    await screen.findByText('invalid budget');
    await userEvent.click(screen.getByRole('button',{name:'Lưu 3 khoản thực chi'}));
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    expect(upload).toHaveBeenCalledOnce();
});

it('still saves a manually entered single-item invoice without a file', async () => {
    const submit = vi.fn().mockResolvedValue(undefined);
    render(<CreateExpenseModalPart isOpen eventId="event" budgetItems={[]} onClose={vi.fn()} onSubmit={submit} />);
    await userEvent.type(screen.getByLabelText('Tên mặt hàng 1'),'Nước uống');
    await userEvent.type(screen.getByLabelText('Số lượng mặt hàng 1'),'1.5');
    await userEvent.type(screen.getByLabelText('Đơn giá mặt hàng 1'),'10000');
    await userEvent.selectOptions(screen.getByLabelText('Người chi trả'),'payer');
    await userEvent.click(screen.getByRole('button',{name:'Lưu 1 khoản thực chi'}));
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect(submit.mock.calls[0][0]).toMatchObject({receipts:[],items:[{itemName:'Nước uống',quantity:1.5,actualUnitPrice:10000}]});
    expect(upload).not.toHaveBeenCalled();
});

it('locks creation while the batch request is still pending', async () => {
    let finish!: () => void;
    const submit = vi.fn(() => new Promise<void>(resolve => {finish = resolve;}));
    await scanInvoice(submit);
    await userEvent.dblClick(screen.getByRole('button',{name:'Lưu 3 khoản thực chi'}));
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
    expect((screen.getByRole('button',{name:'Đang xử lý...'}) as HTMLButtonElement).disabled).toBe(true);
    finish();
    await waitFor(() => expect(screen.queryByRole('button',{name:'Đang xử lý...'})).toBeNull());
});
