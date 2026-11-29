import * as XLSX from 'xlsx';
import type { BudgetCategory, ItemPriceBenchmark, CreateBudgetItemRequest } from '../../../../types/models/finance';

export interface ParsedBudgetItemRow {
    rowIndex: number;
    itemName: string;
    categoryName: string;
    categoryId?: string;
    benchmarkId?: string;
    benchmarkAction: 'EXISTING' | 'AUTO_LINKED' | 'AUTO_CREATE';
    benchmarkNote?: string;
    quantity: number;
    unit: string;
    estUnitPrice: number;
    totalAmount: number;
    supplierName?: string;
    supplierLink?: string;
    notes?: string;
    isValid: boolean;
    errorMessage?: string;
    request?: CreateBudgetItemRequest;
}

function downloadBlob(blob: Blob, fileName: string) {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
}

/**
 * Xuất file Excel mẫu (template) để người dùng nhập nhiều budget item cùng lúc.
 * Bao gồm:
 * - Sheet 1: Du_Tru_Ngan_Sach (dữ liệu mẫu & nhập liệu, có cột Mã Benchmark ID)
 * - Sheet 2: Danh_Sach_Benchmark (danh sách bảng giá thị trường để tra cứu)
 * - Sheet 3: Danh_Muc_Kinh_Phi (danh mục kinh phí để tra cứu)
 */
export function exportBudgetItemTemplate(
    categories: BudgetCategory[] = [],
    benchmarks: ItemPriceBenchmark[] = [],
) {
    const wb = XLSX.utils.book_new();

    // 1. Sheet dữ liệu mẫu: Du_Tru_Ngan_Sach
    const sampleCategory1 = categories[0]?.name || 'Hậu cần';
    const sampleCategory2 = categories[1]?.name || 'Truyền thông';
    const sampleBenchmark = benchmarks[0];

    const headers = [
        'Tên hạng mục (*)',
        'Danh mục kinh phí (*)',
        'Mã Benchmark ID (để trống nếu tạo mới)',
        'Số lượng (*)',
        'Đơn vị tính (*)',
        'Đơn giá dự kiến (VNĐ) (*)',
        'Nhà cung cấp (* nếu không có Benchmark)',
        'Đường dẫn tham khảo (Link)',
        'Ghi chú',
    ];

    const sampleRows = [
        [
            sampleBenchmark?.itemName || 'In Standee chân cuốn 0.8m x 1.8m',
            sampleCategory2,
            sampleBenchmark?.id || '',
            2,
            sampleBenchmark?.unit || 'Cái',
            sampleBenchmark?.curMarketPrice || 180000,
            sampleBenchmark?.supplierName || 'Nhà in FPT',
            sampleBenchmark?.supplierLink || 'https://example.com/standee',
            'Sử dụng mã Benchmark có sẵn từ tab Danh_Sach_Benchmark',
        ],
        [
            'Nước suối đóng chai Aquafina 500ml',
            sampleCategory1,
            '', // Để trống benchmarkId để hệ thống tự tạo hoặc tìm benchmark tương ứng
            5,
            'Thùng',
            95000,
            'Bách Hóa Xanh',
            'https://example.com/nuoc-suoi',
            'Không có benchmark, hệ thống sẽ tự động tạo benchmark mới với NCC Bách Hóa Xanh',
        ],
        [
            'Băng rôn chào mừng đại biểu 1m x 6m',
            sampleCategory2,
            '',
            1,
            'Tấm',
            350000,
            'Xưởng in 24h',
            '',
            'Tự tạo benchmark mới cho hạng mục băng rôn',
        ],
    ];

    const wsData = [headers, ...sampleRows];
    const ws = XLSX.utils.aoa_to_sheet(wsData);

    ws['!cols'] = [
        { wch: 35 }, // Tên hạng mục
        { wch: 22 }, // Danh mục
        { wch: 40 }, // Mã Benchmark ID
        { wch: 12 }, // Số lượng
        { wch: 14 }, // Đơn vị
        { wch: 25 }, // Đơn giá
        { wch: 35 }, // Nhà cung cấp
        { wch: 30 }, // Link
        { wch: 40 }, // Ghi chú
    ];

    XLSX.utils.book_append_sheet(wb, ws, 'Du_Tru_Ngan_Sach');

    // 2. Sheet Danh_Sach_Benchmark (Tra cứu benchmark có sẵn)
    const benchmarkHeaders = [
        'Mã Benchmark (ID)',
        'Tên hạng mục',
        'Đơn vị tính',
        'Đơn giá thị trường (VNĐ)',
        'Danh mục',
        'Nhà cung cấp',
        'Đường dẫn tham khảo',
    ];

    const categoryLookup = new Map<string, string>();
    for (const c of categories) {
        categoryLookup.set(c.id, c.name);
    }

    const benchmarkRows = benchmarks.map((b) => [
        b.id,
        b.itemName,
        b.unit,
        b.curMarketPrice ?? b.currentMarketPrice ?? 0,
        categoryLookup.get(b.categoryId) || b.categoryId,
        b.supplierName || b.supplierReference || '',
        b.supplierLink || '',
    ]);

    const wsBenchmarks = XLSX.utils.aoa_to_sheet([benchmarkHeaders, ...benchmarkRows]);
    wsBenchmarks['!cols'] = [
        { wch: 38 }, // ID
        { wch: 32 }, // Tên hạng mục
        { wch: 14 }, // ĐVT
        { wch: 25 }, // Đơn giá
        { wch: 22 }, // Danh mục
        { wch: 25 }, // Nhà cung cấp
        { wch: 35 }, // Link
    ];

    XLSX.utils.book_append_sheet(wb, wsBenchmarks, 'Danh_Sach_Benchmark');

    // 3. Sheet Danh_Muc_Kinh_Phi (Tra cứu danh mục)
    const categoryHeaders = ['Mã danh mục (ID)', 'Tên danh mục kinh phí', 'Mô tả'];
    const categoryRows = categories.map((c) => [c.id, c.name, c.description || '']);
    const wsCategories = XLSX.utils.aoa_to_sheet([categoryHeaders, ...categoryRows]);

    wsCategories['!cols'] = [
        { wch: 38 }, // ID
        { wch: 25 }, // Tên
        { wch: 40 }, // Mô tả
    ];

    XLSX.utils.book_append_sheet(wb, wsCategories, 'Danh_Muc_Kinh_Phi');

    // Tạo blob và tải về
    const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([wbout], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    downloadBlob(blob, 'Template_Nhap_Du_Tru_Ngan_Sach.xlsx');
}

/**
 * Đọc file Excel người dùng tải lên và chuyển thành danh sách ParsedBudgetItemRow.
 * Kiểm tra mã benchmark hoặc tự động đối chiếu / đánh dấu tạo benchmark mới.
 */
export async function parseBudgetItemExcel(
    file: File,
    categories: BudgetCategory[],
    benchmarks: ItemPriceBenchmark[] = [],
): Promise<ParsedBudgetItemRow[]> {
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });

    // Ưu tiên sheet 'Du_Tru_Ngan_Sach', nếu không có thì lấy sheet đầu tiên
    const sheetName = wb.SheetNames.includes('Du_Tru_Ngan_Sach')
        ? 'Du_Tru_Ngan_Sach'
        : wb.SheetNames[0];

    if (!sheetName) {
        throw new Error('File Excel không có bất kỳ sheet nào.');
    }

    const ws = wb.Sheets[sheetName];
    if (!ws) {
        throw new Error(`Không tìm thấy sheet "${sheetName}".`);
    }

    // Đọc dạng mảng mảng (AOA)
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false });

    if (rawRows.length < 2) {
        throw new Error('File Excel không có dữ liệu để nhập (cần có ít nhất 1 dòng tiêu đề và 1 dòng dữ liệu).');
    }

    // Map cột từ dòng header (dòng 0)
    const headerRow = (rawRows[0] || []).map((h) => String(h || '').trim().toLowerCase());

    const findIndex = (keywords: string[]) => {
        return headerRow.findIndex((col) => keywords.some((k) => col.includes(k)));
    };

    const colItemName = findIndex(['tên hạng mục', 'itemname', 'hạng mục']);
    const colCategory = findIndex(['danh mục', 'category']);
    const colBenchmarkId = findIndex(['mã benchmark', 'benchmarkid', 'id benchmark', 'mã định mức', 'benchmark id', 'benchmark']);
    const colQty = findIndex(['số lượng', 'quantity', 'sl']);
    const colUnit = findIndex(['đơn vị', 'unit', 'đvt']);
    const colUnitPrice = findIndex(['đơn giá', 'unitprice', 'giá']);
    const colSupplierName = findIndex(['nhà cung cấp', 'nơi bán', 'supplier']);
    const colSupplierLink = findIndex(['đường dẫn', 'link', 'url']);
    const colNotes = findIndex(['ghi chú', 'notes', 'mô tả']);

    if (colItemName === -1 || colQty === -1 || colUnitPrice === -1) {
        throw new Error(
            'File không đúng cấu trúc mẫu. Cần có tối thiểu các cột: "Tên hạng mục", "Số lượng", "Đơn giá dự kiến".',
        );
    }

    const categoryMap = new Map<string, BudgetCategory>();
    for (const c of categories) {
        categoryMap.set(c.id.toLowerCase(), c);
        categoryMap.set(c.name.toLowerCase().trim(), c);
    }

    const benchmarkMapById = new Map<string, ItemPriceBenchmark>();
    for (const b of benchmarks) {
        benchmarkMapById.set(b.id.toLowerCase().trim(), b);
    }

    const parsedResults: ParsedBudgetItemRow[] = [];

    // Duyệt từ dòng 1 (bỏ dòng header)
    for (let i = 1; i < rawRows.length; i++) {
        const row = rawRows[i];
        if (!Array.isArray(row) || row.every((cell) => cell === '' || cell == null)) {
            continue; // Bỏ qua dòng trống
        }

        const rawItemName = String(row[colItemName] ?? '').trim();
        const rawCategory = colCategory !== -1 ? String(row[colCategory] ?? '').trim() : '';
        const rawBenchmarkId = colBenchmarkId !== -1 ? String(row[colBenchmarkId] ?? '').trim() : '';
        const rawQty = row[colQty];
        const rawUnit = colUnit !== -1 ? String(row[colUnit] ?? '').trim() : 'Cái';
        let rawUnitPrice = row[colUnitPrice];
        let rawSupplier = colSupplierName !== -1 ? String(row[colSupplierName] ?? '').trim() : '';
        let rawLink = colSupplierLink !== -1 ? String(row[colSupplierLink] ?? '').trim() : '';
        const rawNotes = colNotes !== -1 ? String(row[colNotes] ?? '').trim() : '';

        const errors: string[] = [];

        // 1. Kiểm tra Tên hạng mục
        if (!rawItemName) {
            errors.push('Tên hạng mục không được để trống.');
        } else if (rawItemName.length > 200) {
            errors.push('Tên hạng mục tối đa 200 ký tự.');
        }

        // 2. Kiểm tra Số lượng
        const qtyNum = Number(rawQty);
        if (rawQty == null || isNaN(qtyNum) || qtyNum <= 0) {
            errors.push('Số lượng phải là số lớn hơn 0.');
        }

        // 3. Kiểm tra Đơn vị tính
        const unitVal = rawUnit || 'Cái';
        if (unitVal.length > 30) {
            errors.push('Đơn vị tính tối đa 30 ký tự.');
        }

        // 4. Kiểm tra Danh mục
        let matchedCategory: BudgetCategory | undefined = undefined;
        if (rawCategory) {
            matchedCategory = categoryMap.get(rawCategory.toLowerCase());
        }
        if (!matchedCategory && categories.length > 0) {
            matchedCategory = categories[0];
        }

        if (!matchedCategory) {
            errors.push('Chưa chọn danh mục kinh phí hợp lệ.');
        }

        // 5. Kiểm tra Benchmark & Nhà cung cấp
        let matchedBenchmarkId: string | undefined = undefined;
        let benchmarkAction: 'EXISTING' | 'AUTO_LINKED' | 'AUTO_CREATE' = 'AUTO_CREATE';
        let benchmarkNote: string | undefined = undefined;

        if (rawBenchmarkId) {
            const foundBm = benchmarkMapById.get(rawBenchmarkId.toLowerCase());
            if (foundBm) {
                matchedBenchmarkId = foundBm.id;
                benchmarkAction = 'EXISTING';
                benchmarkNote = `Dùng Benchmark có sẵn: ${foundBm.itemName}`;
                if ((rawUnitPrice == null || Number(rawUnitPrice) === 0) && foundBm.curMarketPrice) {
                    rawUnitPrice = foundBm.curMarketPrice;
                }
                if (!rawSupplier && foundBm.supplierName) {
                    rawSupplier = foundBm.supplierName;
                }
                if (!rawLink && foundBm.supplierLink) {
                    rawLink = foundBm.supplierLink;
                }
            } else {
                errors.push(`Mã Benchmark "${rawBenchmarkId}" không tồn tại trong hệ thống.`);
            }
        } else {
            // Không có benchmarkId -> kiểm tra xem có benchmark nào trùng tên và ĐVT không
            const matchedByNameAndUnit = benchmarks.find(
                (b) =>
                    b.itemName.trim().toLowerCase() === rawItemName.toLowerCase() &&
                    b.unit.trim().toLowerCase() === unitVal.toLowerCase(),
            );

            if (matchedByNameAndUnit) {
                matchedBenchmarkId = matchedByNameAndUnit.id;
                benchmarkAction = 'AUTO_LINKED';
                benchmarkNote = `Tự động khớp Benchmark có sẵn (${matchedByNameAndUnit.itemName})`;
                if (!rawSupplier && matchedByNameAndUnit.supplierName) {
                    rawSupplier = matchedByNameAndUnit.supplierName;
                }
                if (!rawLink && matchedByNameAndUnit.supplierLink) {
                    rawLink = matchedByNameAndUnit.supplierLink;
                }
            } else {
                benchmarkAction = 'AUTO_CREATE';
                benchmarkNote = 'Chưa có benchmark, hệ thống sẽ tự động tạo mới';
                if (!rawSupplier) {
                    errors.push('Bắt buộc nhập Nhà cung cấp để hệ thống tự tạo Benchmark mới (hoặc nhập Mã Benchmark có sẵn).');
                }
            }
        }

        // 6. Kiểm tra Đơn giá
        let priceNum = Number(rawUnitPrice);
        if (rawUnitPrice == null || isNaN(priceNum) || priceNum < 0) {
            errors.push('Đơn giá dự kiến phải là số không âm.');
            priceNum = 0;
        }

        // 7. Kiểm tra Link
        let validLink: string | undefined = undefined;
        if (rawLink) {
            try {
                const url = new URL(rawLink);
                if (url.protocol === 'http:' || url.protocol === 'https:') {
                    validLink = rawLink;
                } else {
                    errors.push('Đường dẫn link phải bắt đầu bằng http:// hoặc https://');
                }
            } catch {
                errors.push('Đường dẫn link không hợp lệ.');
            }
        }

        const isValid = errors.length === 0;
        const totalAmount = (isNaN(qtyNum) ? 0 : qtyNum) * priceNum;

        parsedResults.push({
            rowIndex: i + 1,
            itemName: rawItemName,
            categoryName: matchedCategory?.name || rawCategory || 'Chưa phân loại',
            categoryId: matchedCategory?.id,
            benchmarkId: matchedBenchmarkId,
            benchmarkAction,
            benchmarkNote,
            quantity: isNaN(qtyNum) ? 0 : qtyNum,
            unit: unitVal,
            estUnitPrice: priceNum,
            totalAmount,
            supplierName: rawSupplier || undefined,
            supplierLink: validLink,
            notes: rawNotes || undefined,
            isValid,
            errorMessage: errors.join(' '),
            request: isValid && matchedCategory
                ? {
                      categoryId: matchedCategory.id,
                      benchmarkId: matchedBenchmarkId,
                      itemName: rawItemName,
                      quantity: qtyNum,
                      unit: unitVal,
                      estUnitPrice: priceNum,
                      supplierName: rawSupplier || undefined,
                      supplierLink: validLink,
                      notes: rawNotes || undefined,
                  }
                : undefined,
        });
    }

    return parsedResults;
}
