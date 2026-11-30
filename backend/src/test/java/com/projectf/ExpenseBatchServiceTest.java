package com.projectf;

import com.projectf.common.enums.ApprovalStatus;
import com.projectf.features.event.repository.EventRepository;
import com.projectf.features.finance.dto.request.CreateExpenseBatchRequest;
import com.projectf.features.finance.dto.request.CreateReceiptRequest;
import com.projectf.features.finance.entity.BudgetItem;
import com.projectf.features.finance.entity.Expense;
import com.projectf.features.finance.entity.ExpenseReceipt;
import com.projectf.features.finance.mapper.FinanceMapper;
import com.projectf.features.finance.repository.*;
import com.projectf.features.finance.service.impl.ExpenseServiceImpl;
import org.junit.jupiter.api.Test;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.any;

class ExpenseBatchServiceTest {
    private final EventRepository events = mock(EventRepository.class);
    private final BudgetItemRepository budgets = mock(BudgetItemRepository.class);
    private final ExpenseRepository expenses = mock(ExpenseRepository.class);
    private final ExpenseReceiptRepository receipts = mock(ExpenseReceiptRepository.class);
    private final ExpenseServiceImpl service = new ExpenseServiceImpl(events, budgets, expenses, receipts, new FinanceMapper());
    private final UUID eventId = UUID.randomUUID();
    private final UUID payer = UUID.randomUUID();
    private CreateExpenseBatchRequest.Item item(String name, String quantity, String price, UUID budget) {
        return new CreateExpenseBatchRequest.Item(budget, name, new BigDecimal(quantity), new BigDecimal(price), null);
    }
    private CreateExpenseBatchRequest request(List<CreateExpenseBatchRequest.Item> items, String total) {
        when(events.existsById(eventId)).thenReturn(true);
        return new CreateExpenseBatchRequest(payer, LocalDate.of(2026,11,30), "common",
            total == null ? null : new BigDecimal(total),
            List.of(new CreateReceiptRequest("HD1", "https://example.test/bill.pdf", "Shop")), items);
    }
    @Test void storesEachLinePendingWithSharedReceiptAndIndependentIds() {
        when(expenses.save(any())).thenAnswer(inv -> {
            Expense e = inv.getArgument(0); e.setId(UUID.randomUUID());
            e.setTotalAmount(e.getQuantity().multiply(e.getActualUnitPrice())); return e;
        });
        when(receipts.save(any())).thenAnswer(inv -> { ExpenseReceipt r = inv.getArgument(0); r.setId(UUID.randomUUID()); return r; });
        var saved = service.createExpensesBatch(eventId, request(List.of(
            item("A","2","100000",null), item("B","3","50000",null), item("C","0.5","160000",null)), "430000"));
        assertEquals(3,saved.size());
        assertEquals(3,saved.stream().map(e -> e.id()).distinct().count());
        assertEquals(0,new BigDecimal("430000").compareTo(saved.stream().map(e -> e.totalAmount()).reduce(BigDecimal.ZERO, BigDecimal::add)));
        saved.forEach(e -> {assertEquals(ApprovalStatus.PENDING,e.status()); assertEquals(payer,e.paidBy());
            assertEquals("https://example.test/bill.pdf",e.receipts().get(0).imageUrl());});
    }
    @Test void invalidLastBudgetRejectsWholeInvoiceBeforeAnyWrites() {
        UUID missing = UUID.randomUUID();
        when(budgets.findByIdAndEventId(missing,eventId)).thenReturn(Optional.empty());
        assertThrows(IllegalArgumentException.class, () -> service.createExpensesBatch(eventId,
            request(List.of(item("A","1","100",null),item("B","1","200",missing)),"300")));
        verifyNoInteractions(expenses,receipts);
    }
    @Test void pendingBudgetRejectsWholeInvoice() {
        UUID id = UUID.randomUUID(); BudgetItem budget = new BudgetItem(); budget.setApprovalStatus(ApprovalStatus.PENDING);
        when(budgets.findByIdAndEventId(id,eventId)).thenReturn(Optional.of(budget));
        assertThrows(IllegalArgumentException.class, () -> service.createExpensesBatch(eventId,request(List.of(item("A","1","100",id)),"100")));
        verifyNoInteractions(expenses,receipts);
    }
    @Test void mismatchedTotalRejectsBeforeSaving() {
        assertThrows(IllegalArgumentException.class, () -> service.createExpensesBatch(eventId,
            request(List.of(item("A","2","100000",null)),"430000")));
        verifyNoInteractions(expenses,receipts);
    }
    @Test void overflowingLastLineRejectsBeforeSaving() {
        assertThrows(IllegalArgumentException.class, () -> service.createExpensesBatch(eventId,
            request(List.of(item("A","1","100",null), item("B","2","9999999999999.99",null)),null)));
        verifyNoInteractions(expenses,receipts);
    }
    @Test void requestValidationRejectsMissingPricesAndInvalidQuantities() {
        try (var factory = jakarta.validation.Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();
            for (var quantity : List.of("0", "-1", "1.001")) {
                assertFalse(validator.validate(request(List.of(item("A",quantity,"10",null)),null)).isEmpty());
            }
            var missingPrice = new CreateExpenseBatchRequest.Item(null,"A",BigDecimal.ONE,null,null);
            assertFalse(validator.validate(request(List.of(missingPrice),null)).isEmpty());
            assertFalse(validator.validate(request(List.of(),null)).isEmpty());
            assertTrue(validator.validate(request(List.of(item("A","0.5","0",null)),"0")).isEmpty());
        }
    }
}
