package com.projectf.features.finance.service.impl;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.google.genai.types.GenerateContentConfig;
import com.projectf.features.finance.dto.response.BillScanResponse;
import com.projectf.features.finance.service.BillScanService;
import com.projectf.features.finance.service.support.FinanceGeminiGateway;

import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

@Slf4j
@Service
@RequiredArgsConstructor
public class BillScanServiceImpl implements BillScanService {

    private static final Set<String> ALLOWED_TYPES = Set.of(
            "image/jpeg",
            "image/jpg",
            "image/png",
            "image/webp",
            "application/pdf",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");

    private static final long MAX_SIZE_BYTES = 10L * 1024 * 1024; // khớp cấu hình multipart
    private static final Pattern ISO_DATE = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");

    private static final String PROMPT = """
            Bạn đọc hóa đơn, báo giá hoặc chứng từ mua hàng tại Việt Nam trong tệp đính kèm.
            Trả về DUY NHẤT 1 JSON hợp lệ (không markdown, không giải thích) theo mẫu:
            {"storeName":null,"billDate":null,"receiptCode":null,"totalAmount":null,"notes":null,
             "items":[{"itemName":null,"quantity":null,"unitPrice":null,"totalAmount":null,"notes":null}]}

            Quy tắc:
            - storeName: tên đơn vị BÁN (cửa hàng, công ty), không phải người mua.
            - billDate: ngày trên chứng từ, định dạng yyyy-MM-dd. Không rõ thì null, không tự đoán.
            - receiptCode: số/mã hóa đơn hoặc báo giá (Số HĐ, Invoice No, mã bill). Không có thì null.
            - items: trích xuất TẤT CẢ dòng hàng theo đúng thứ tự, không gộp món và không bỏ dòng.
            - Mỗi item gồm itemName là tên ngắn gọn; quantity giữ nguyên số thập phân; unitPrice là đơn giá;
              totalAmount là thành tiền dòng; notes là quy cách của riêng món đó.
            - Không coi tổng cộng, VAT, giảm giá, phí hoặc số trang là mặt hàng.
            - notes chung ghi các điều chỉnh trên hóa đơn nếu có. Không phân bổ chúng vào đơn giá.
            - totalAmount: tổng thanh toán cuối cùng của cả chứng từ (đã gồm VAT, trừ giảm giá).
            - Tiền là số JSON theo VNĐ, bỏ dấu phân cách hàng nghìn và ký hiệu tiền (1.250.000đ -> 1250000).
              Giữ phần thập phân nếu có trên chứng từ (1.250,50đ -> 1250.50), không làm tròn số tiền.
            - Không đọc được trường nào thì để null, KHÔNG tự điền 1 hoặc 0 và không suy đơn giá từ tổng hóa đơn.
            - Nếu không đọc được dòng hàng, trả items: []. Không tạo món giả từ tổng tiền.
            """;

    private final FinanceGeminiGateway gemini;
    private final ObjectMapper objectMapper;

    @Override
    public BillScanResponse scan(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Chưa chọn ảnh hóa đơn.");
        }
        if (file.getSize() > MAX_SIZE_BYTES) {
            throw new IllegalArgumentException("File quá lớn, tối đa 10MB.");
        }

        String mimeType = normalizeMime(file);
        if (mimeType == null || !ALLOWED_TYPES.contains(mimeType)) {
            throw new IllegalArgumentException("Chỉ hỗ trợ ảnh JPG/JPEG, PNG, WEBP hoặc PDF.");
        }

        if (log.isInfoEnabled()) {
            log.info("Quét bill: mime='{}', size={} bytes", mimeType, file.getSize());
        }

        GenerateContentConfig config = GenerateContentConfig.builder()
                .maxOutputTokens(16_384)
                .responseMimeType("application/json") // JSON mode; bỏ dòng này nếu SDK bản của bạn báo lỗi
                .build();

        try {
            String raw = gemini.generateWithImage(PROMPT, file.getBytes(), mimeType, config);
            BillScanResponse parsed = objectMapper.readValue(extractJson(raw), BillScanResponse.class);
            return sanitize(parsed);
        } catch (IOException e) {
            throw new IllegalStateException("Không đọc được hóa đơn: " + e.getMessage(), e);
        }
    }

    /** Chuẩn hóa dữ liệu AI trả về để FE luôn nhận giá trị hợp lệ. */
    private BillScanResponse sanitize(BillScanResponse scanResp) {
        String rawDate = blankToNull(scanResp.billDate());
        String date = null;
        if (rawDate != null && ISO_DATE.matcher(rawDate).matches()) {
            try { date = LocalDate.parse(rawDate).toString(); }
            catch (DateTimeParseException ignored) { /* Unreadable date needs manual review. */ }
        }
        // Accept a legacy one-line response, but never manufacture a line from the invoice total.
        List<BillScanResponse.Item> source = scanResp.items();
        if (source == null) {
            source = blankToNull(scanResp.itemName()) == null ? List.of() : List.of(new BillScanResponse.Item(
                scanResp.itemName(), scanResp.quantity(), scanResp.unitPrice(), null, scanResp.notes()));
        }
        List<BillScanResponse.Item> items = source.stream().filter(java.util.Objects::nonNull)
            .map(i -> new BillScanResponse.Item(blankToNull(i.itemName()), positive(i.quantity()),
                nonNegative(i.unitPrice()), nonNegative(i.totalAmount()), blankToNull(i.notes())))
            .filter(i -> i.itemName() != null || i.quantity() != null || i.unitPrice() != null || i.totalAmount() != null)
            .toList();
        BillScanResponse.Item first = items.isEmpty() ? null : items.get(0);
        return new BillScanResponse(
                blankToNull(scanResp.storeName()),
                date,
                blankToNull(scanResp.receiptCode()),
                first == null ? null : first.itemName(),
                first == null ? null : first.quantity(),
                first == null ? null : first.unitPrice(),
                nonNegative(scanResp.totalAmount()),
                blankToNull(scanResp.notes()), items);
    }

    private BigDecimal positive(BigDecimal value) {
        return value != null && value.signum() > 0 ? value : null;
    }

    private BigDecimal nonNegative(BigDecimal value) {
        return value != null && value.signum() >= 0 ? value : null;
    }

    private String blankToNull(String str) {
        String result = null;
        if (str != null && !str.isBlank() && !"null".equalsIgnoreCase(str.trim())) {
            result = str.trim();
        }
        return result;
    }

    private String normalizeMime(MultipartFile file) {
        String result = null;
        if (file != null) {
            String contentType = file.getContentType();
            String mime = null;
            if (contentType != null && !contentType.isBlank() && !"application/octet-stream".equalsIgnoreCase(contentType.trim())) {
                mime = contentType.trim().toLowerCase(Locale.ROOT);
                int semicolon = mime.indexOf(';');
                if (semicolon > 0) {
                    mime = mime.substring(0, semicolon).trim();
                }
            } else {
                String name = file.getOriginalFilename();
                if (name != null) {
                    String lower = name.toLowerCase(Locale.ROOT);
                    if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) {
                        mime = "image/jpeg";
                    } else if (lower.endsWith(".png")) {
                        mime = "image/png";
                    } else if (lower.endsWith(".webp")) {
                        mime = "image/webp";
                    } else if (lower.endsWith(".pdf")) {
                        mime = "application/pdf";
                    }
                }
            }
            result = "image/jpg".equals(mime) ? "image/jpeg" : mime;
        }
        return result;
    }

    /** Lấy đoạn từ '{' đầu tới '}' cuối, bỏ qua ```json và chữ thừa. */
    private String extractJson(String text) throws IOException {
        int jsonStart = text == null ? -1 : text.indexOf('{');
        int jsonEnd = text == null ? -1 : text.lastIndexOf('}');
        if (jsonStart < 0 || jsonEnd <= jsonStart) {
            throw new IOException("Phản hồi AI không chứa JSON");
        }
        return text.substring(jsonStart, jsonEnd + 1);
    }
}
