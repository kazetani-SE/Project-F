# Thực chi nhiều mặt hàng và AI Scan hóa đơn

## Luồng đã triển khai

- Form thực chi có bảng dòng hàng, số lượng thập phân, đơn giá, dự toán liên kết và ghi chú riêng. Người chi trả, ngày thanh toán và chứng từ dùng chung cho cả lần nhập.
- AI trả toàn bộ `items[]` theo thứ tự chứng từ. Trường không đọc được giữ `null`; dữ liệu được điền vào form để kiểm tra, không tự lưu. Quét lại cần xác nhận thay thế bảng đang nhập.
- Thành tiền từng dòng được tính với độ chính xác hai chữ số thập phân, làm tròn HALF_UP như PostgreSQL. Nếu tổng hóa đơn hoặc thành tiền đọc trên chứng từ không khớp, người dùng phải sửa trước khi lưu.
- File được upload một lần; các khoản thực chi có liên kết chứng từ riêng cùng trỏ tới URL đó. Không nhân bản nội dung file.
- Mỗi dòng tạo một khoản `PENDING`, duyệt độc lập. Không tạo thêm bản ghi chứa tổng hóa đơn nên các báo cáo hiện có không tính trùng tổng tiền.
- Khi POST bị timeout, mất kết nối hoặc trả lỗi máy chủ, form khóa lưu lại và yêu cầu tải lại danh sách kiểm tra. Không tự gửi lại POST. Lỗi kiểm tra dữ liệu 4xx cho phép sửa và lưu lại, dùng lại file đã upload.

## API

`POST /api/v1/events/{eventId}/finance/expenses/batch`

API dùng prefix hiện hành, JWT và quyền quản lý tài chính của Ban Chủ nhiệm. Toàn bộ payload được kiểm tra trước khi ghi; service chạy trong một transaction. Dự toán liên kết phải thuộc sự kiện và đã được duyệt. Lỗi ghi dữ liệu làm rollback cả khoản chi lẫn liên kết chứng từ.

```json
{
  "paidBy": "<member UUID>",
  "paymentDate": "2026-11-30",
  "invoiceTotal": 430000,
  "notes": "Chi phí Hackathon 2026",
  "receipts": [{
    "receiptCode": "HD-2026-001",
    "imageUrl": "<uploaded S3 file URL>",
    "supplierName": "Nhà cung cấp"
  }],
  "items": [
    {"itemName": "Mặt hàng A", "quantity": 2, "actualUnitPrice": 100000},
    {"itemName": "Mặt hàng B", "quantity": 3, "actualUnitPrice": 50000},
    {"itemName": "Mặt hàng C", "quantity": 0.5, "actualUnitPrice": 160000}
  ]
}
```

`invoiceTotal`, `receipts`, `notes` và `budgetItemId` của từng dòng là tùy chọn. Tối đa 200 dòng; tên món tối đa 200 ký tự, số lượng dương có tối đa hai chữ số thập phân, đơn giá không âm. Không bổ sung VAT, phí, giảm giá riêng hoặc import Excel/CSV.

API tạo một khoản và các bảng `expenses`, `expense_receipts` được giữ nguyên. Phản hồi Scan giữ các trường scalar cũ trong giai đoạn chuyển tiếp; frontend mới sử dụng `items[]`. Triển khai backend mới trước frontend; không cần migration database.

## Kiểm chứng

- `backend`: `mvn verify` — kiểm thử và PMD. Có các ca Scan nhiều món, số lượng/tiền thập phân, thiếu dữ liệu, JSON lỗi, tương thích phản hồi cũ; batch lưu từng khoản, kiểm tra dự toán, lệch tổng, vượt giới hạn, validation và quyền API.
- `frontend`: `npm test`, `npm run build`, `npm run lint` — kiểm tra thêm/xóa dòng, Scan, tổng tiền, lỗi lưu, file dùng chung, khóa gửi trùng và nhập thủ công một món.
- `CorePostgresIntegrationTest`: kiểm tra rollback khi lỗi persistence và view ngân sách tăng từ 0 lên 200.000 rồi 430.000 khi duyệt từng món. Các ca này chỉ chạy với Docker hoặc PostgreSQL dùng riêng cho kiểm thử; máy hiện tại chưa có môi trường đó nên được bỏ qua. Không dùng database đang phục vụ người dùng để chạy kiểm thử.

## Đối chiếu sau triển khai

1. Chọn sự kiện thử nghiệm, upload hóa đơn ba món như ví dụ, chạy Scan và kiểm tra đủ ba dòng. Thử sửa số lượng, đơn giá và tổng hóa đơn; lưu phải bị chặn khi lệch tổng.
2. Lưu khi tổng bằng 430.000đ. Tải lại danh sách: có đúng ba khoản chờ duyệt, cùng người chi trả/ngày thanh toán/chứng từ, từng dòng có số lượng và đơn giá đúng.
3. Mở chứng từ của cả ba khoản: đều đọc được cùng file đã upload.
4. Duyệt món A: dashboard tăng 200.000đ. Duyệt hai món còn lại: dashboard tăng tổng cộng 430.000đ. Khoản đã duyệt vẫn bị khóa sửa theo quy tắc hiện có.
5. Thử liên kết dự toán chưa duyệt hoặc khác sự kiện qua API: toàn bộ batch bị từ chối, không phát sinh khoản chi.
6. Kiểm tra hóa đơn một món và khoản chi cũ. Khi mô phỏng timeout lúc lưu, tải lại danh sách kiểm tra trước khi nhập lại.

Chưa triển khai lên AWS và chưa ghi dữ liệu thử vào hệ thống đang hoạt động trong lần sửa này.
