package com.projectf.features.finance.dto.request;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public record CreateExpenseBatchRequest(
    @NotNull UUID paidBy,
    @NotNull LocalDate paymentDate,
    String notes,
    @PositiveOrZero @Digits(integer = 15, fraction = 2) BigDecimal invoiceTotal,
    List<@NotNull @Valid CreateReceiptRequest> receipts,
    @NotEmpty @Size(max = 200) List<@NotNull @Valid Item> items) {

    public record Item(
        UUID budgetItemId,
        @NotBlank @Size(max = 200) String itemName,
        @NotNull @Positive @Digits(integer = 8, fraction = 2) BigDecimal quantity,
        @NotNull @PositiveOrZero @Digits(integer = 13, fraction = 2) BigDecimal actualUnitPrice,
        String notes) {}
}
