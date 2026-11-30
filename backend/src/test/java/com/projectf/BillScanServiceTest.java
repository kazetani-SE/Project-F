package com.projectf;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.projectf.features.finance.service.impl.BillScanServiceImpl;
import com.projectf.features.finance.service.support.FinanceGeminiGateway;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import java.util.Map;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class BillScanServiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final FinanceGeminiGateway gateway = mock(FinanceGeminiGateway.class);
    private final BillScanServiceImpl service = new BillScanServiceImpl(gateway, json);

    private Map<?, ?> scan(String response) {
        when(gateway.generateWithImage(anyString(), any(byte[].class), anyString(), any())).thenReturn(response);
        return json.convertValue(service.scan(new MockMultipartFile("file", "bill.png", "image/png", new byte[]{1})), Map.class);
    }

    @Test void keepsAllItemsAndDecimalQuantities() {
        var result = scan("""
            {"totalAmount":430000,"items":[
              {"itemName":"A","quantity":2,"unitPrice":100000,"totalAmount":200000},
              {"itemName":"B","quantity":3,"unitPrice":50000,"totalAmount":150000},
              {"itemName":"C","quantity":0.5,"unitPrice":160000,"totalAmount":80000}]}
            """);
        var items = (List<?>) result.get("items");
        assertNotNull(items, "Scan must preserve every invoice line");
        assertEquals(3, items.size());
        assertEquals(0.5, ((Number)((Map<?, ?>) items.get(2)).get("quantity")).doubleValue());
    }

    @Test void unreadableFieldsRemainMissing() {
        var result = scan("{\"items\":[{\"itemName\":\"A\"}]}");
        assertNull(result.get("totalAmount"));
        assertNull(result.get("quantity"));
        assertNull(result.get("unitPrice"));
    }

    @Test void keepsFractionalMoneyAndLineTotals() {
        var result = scan("{\"totalAmount\":1250.50,\"items\":[{\"itemName\":\"A\",\"quantity\":1,\"unitPrice\":1250.50,\"totalAmount\":1250.50}]}");
        assertEquals(1250.5,((Number)result.get("unitPrice")).doubleValue());
        assertEquals(1250.5,((Number)result.get("totalAmount")).doubleValue());
    }

    @Test void malformedResponseFailsInsteadOfInventingAnExpense() {
        assertThrows(IllegalStateException.class, () -> scan("unreadable"));
        assertThrows(IllegalStateException.class, () -> scan("{\"items\": ["));
    }

    @Test void emptyInvoiceDoesNotCreateAFalseSuccessLine() {
        assertEquals(List.of(),scan("{\"items\":[null,{}],\"totalAmount\":null}").get("items"));
    }

    @Test void legacySingleLineRemainsUsableWithoutInferringMissingPrice() {
        var result = scan("{\"itemName\":\"A\",\"quantity\":0.5,\"totalAmount\":80000}");
        assertEquals(1,((List<?>)result.get("items")).size());
        assertNull(result.get("unitPrice"));
        assertEquals(0.5,((Number)result.get("quantity")).doubleValue());
    }
}
