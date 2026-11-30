package com.projectf.features.finance.dto.response;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.math.BigDecimal;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
public record BillScanResponse(
        String storeName,
        String billDate, // yyyy-MM-dd hoặc null
        String receiptCode,
        String itemName, // dòng hàng ĐẦU TIÊN
        BigDecimal quantity,
        BigDecimal unitPrice,
        BigDecimal totalAmount,
        String notes,
        List<Item> items) {
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Item(String itemName, BigDecimal quantity, BigDecimal unitPrice,
                       BigDecimal totalAmount, String notes) {}
}
