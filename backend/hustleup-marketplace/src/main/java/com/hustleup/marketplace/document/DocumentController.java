package com.hustleup.marketplace.document;

import com.hustleup.common.repository.UserRepository;
import com.hustleup.common.storage.PrivateR2Storage;
import com.hustleup.marketplace.booking.model.Booking;
import com.hustleup.marketplace.booking.model.BookingStatus;
import com.hustleup.marketplace.booking.repository.BookingRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;

/** Each paid booking is a private collaboration room, with an immutable original. */
@RestController
@RequestMapping("/api/v1/bookings/{id}/document")
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class DocumentController {
    private final BookingRepository bookings;
    private final UserRepository users;
    private final PrivateR2Storage storage;
    private final JdbcTemplate jdbc;

    private UUID userId() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || "anonymousUser".equals(auth.getName()))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first");
        return users.findByEmail(auth.getName()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED)).getId();
    }
    static void requireAccess(Booking booking, UUID userId) {
        if (!userId.equals(booking.getBuyerId()) && !userId.equals(booking.getSellerId()))
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Document not found");
        if (booking.getDocumentRef() == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Document not found");
        if (booking.getStatus() == BookingStatus.CANCELLED || !Set.of("PAID", "TRANSFERRED").contains(Objects.toString(booking.getPaymentStatus(), "")))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Document access is available after payment");
    }
    private Booking access(UUID id) {
        UUID user = userId();
        Booking booking = bookings.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        requireAccess(booking, user);
        return booking;
    }
    @GetMapping
    public ResponseEntity<Map<String, String>> original(@PathVariable UUID id) {
        Booking booking = access(id);
        if (!storage.isEnabled()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Private document storage is not configured");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of(
            "name", booking.getDocumentName(), "actorId", userId().toString(),
            "base64", Base64.getEncoder().encodeToString(storage.readDigitalDocument(booking.getDocumentRef())),
            "url", storage.digitalProductUrl(booking.getDocumentRef(), booking.getDocumentName())));
    }
    public record Update(long sequence, String updateId, String data) {}
    public record Change(UUID updateId, String data) {}
    @GetMapping("/updates")
    public ResponseEntity<List<Update>> updates(@PathVariable UUID id, @RequestParam(defaultValue = "0") long after) {
        access(id);
        var rows = jdbc.query("SELECT sequence_id, update_id, payload FROM document_updates WHERE booking_id=? AND sequence_id>? ORDER BY sequence_id LIMIT 200",
            (rs, row) -> new Update(rs.getLong(1), rs.getString(2), rs.getString(3)), id.toString(), Math.max(0, after));
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(rows);
    }
    public record Batch(List<Change> updates) {}
    @PostMapping("/updates")
    @Transactional
    public ResponseEntity<Void> append(@PathVariable UUID id, @RequestBody Batch batch) {
        UUID author = userId();
        Booking locked = bookings.findLockedById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Document not found"));
        requireAccess(locked, author);
        if (batch.updates() == null || batch.updates().isEmpty() || batch.updates().size() > 64)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid document updates");
        long incoming = 0;
        for (Change change : batch.updates()) {
            if (change == null || change.updateId() == null || change.data() == null || change.data().length() > 700000)
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid document update");
            incoming += change.data().length();
            try { if (Base64.getDecoder().decode(change.data()).length == 0) throw new IllegalArgumentException(); }
            catch (IllegalArgumentException ex) { throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid document update"); }
        }
        if (incoming > 1500000) throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "Document update too large");
        // The booking lock makes sequence ordering match commit ordering, so polling never skips a late commit.
        long size = jdbc.queryForObject("SELECT COALESCE(SUM(LENGTH(payload)),0) FROM document_updates WHERE booking_id=?", Long.class, id.toString());
        for (Change change : batch.updates()) {
            if (jdbc.queryForObject("SELECT COUNT(*) FROM document_updates WHERE booking_id=? AND update_id=?", Long.class, id.toString(), change.updateId().toString()) != 0) continue;
            size += change.data().length();
            if (size > 30L * 1024 * 1024)
                throw new ResponseStatusException(HttpStatus.PAYLOAD_TOO_LARGE, "This workspace is full. Download your copy before continuing elsewhere.");
            jdbc.update("INSERT INTO document_updates (booking_id, update_id, payload, author_id) VALUES (?, ?, ?, ?)",
                id.toString(), change.updateId().toString(), change.data(), author.toString());
        }
        return ResponseEntity.noContent().build();
    }
}
