package com.hustleup.marketplace.document;

import com.hustleup.marketplace.booking.model.Booking;
import com.hustleup.marketplace.booking.model.BookingStatus;
import com.hustleup.marketplace.booking.dto.BookingDto;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.server.ResponseStatusException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.UUID;
import static org.junit.jupiter.api.Assertions.*;

class DocumentAccessTest {
    final UUID buyer = UUID.randomUUID(), seller = UUID.randomUUID();
    Booking order(String payment) {
        return Booking.builder().buyerId(buyer).sellerId(seller).status(BookingStatus.BOOKED)
            .documentRef("r2-private:digital/secret.pdf").documentName("contract.pdf").paymentStatus(payment).build();
    }
    @Test void onlyPaidParticipantsMayReadOrWrite() {
        for (String payment : new String[]{"PAID", "TRANSFERRED"}) {
            assertDoesNotThrow(() -> DocumentController.requireAccess(order(payment), buyer));
            assertDoesNotThrow(() -> DocumentController.requireAccess(order(payment), seller));
            assertThrows(ResponseStatusException.class, () -> DocumentController.requireAccess(order(payment), UUID.randomUUID()));
        }
        for (String payment : new String[]{"PENDING", "AWAITING_PAYMENT", "REFUNDED", "FAILED", "CASH"}) {
            assertThrows(ResponseStatusException.class, () -> DocumentController.requireAccess(order(payment), buyer));
            assertThrows(ResponseStatusException.class, () -> DocumentController.requireAccess(order(payment), seller));
        }
        Booking cancelled = order("PAID"); cancelled.setStatus(BookingStatus.CANCELLED);
        assertThrows(ResponseStatusException.class, () -> DocumentController.requireAccess(cancelled, buyer));
    }
    @Test void noDocumentMeansNoAccess() {
        Booking booking = order("PAID"); booking.setDocumentRef(null);
        assertThrows(ResponseStatusException.class, () -> DocumentController.requireAccess(booking, buyer));
    }
    @Test void publicOrderDtoNeverContainsPrivateStorageKey() throws Exception {
        String json = new ObjectMapper().findAndRegisterModules().writeValueAsString(BookingDto.fromEntity(order("PAID")));
        assertTrue(json.contains("contract.pdf"));
        assertFalse(json.contains("secret.pdf"));
        assertFalse(json.contains("documentRef"));
    }
    @Test void documentUploadsRequireSupportedNonemptyFiles() {
        assertThrows(ResponseStatusException.class, () -> DocumentFiles.validate(null));
        assertThrows(ResponseStatusException.class, () -> DocumentFiles.validate(new MockMultipartFile("file", "bad.exe", "application/pdf", new byte[]{1})));
        assertThrows(ResponseStatusException.class, () -> DocumentFiles.validate(new MockMultipartFile("file", "large.pdf", "application/pdf", new byte[10 * 1024 * 1024 + 1])));
        assertDoesNotThrow(() -> DocumentFiles.validate(new MockMultipartFile("file", "contract.PDF", "application/pdf", new byte[]{1})));
    }
}
