package com.hustleup.marketplace.staff;

import com.hustleup.common.email.EmailService;
import com.hustleup.common.model.Role;
import com.hustleup.common.model.User;
import com.hustleup.common.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

@RestController
@RequestMapping("/api/v1/staff/invitations")
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class StaffInvitationController {
    private final UserRepository users;
    private final JdbcTemplate jdbc;
    private final EmailService emails;
    @Value("${app.frontend-url:https://www.hustlespace.space}")
    private String frontendUrl;

    private User currentUser() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || "anonymousUser".equals(auth.getName()))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in to accept your invitation");
        return users.findByEmail(auth.getName()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }
    private User admin() {
        User user = currentUser();
        if (user.getRole() != Role.ADMIN)
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only administrators can invite staff");
        return user;
    }
    static String hash(String token) {
        if (token == null || !token.matches("[A-Za-z0-9_-]{43}"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid invitation link");
        try { return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8))); }
        catch (java.security.NoSuchAlgorithmException e) { throw new IllegalStateException(e); }
    }
    @GetMapping
    public List<Map<String,Object>> list() {
        admin();
        return jdbc.queryForList("SELECT id,email,staff_role AS role,expires_at AS expiresAt FROM staff_invitations WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at>CURRENT_TIMESTAMP ORDER BY created_at DESC LIMIT 100");
    }
    public record InvitationInput(String email, String role, boolean sendEmail) {}
    @PostMapping
    @Transactional
    public Map<String,Object> create(@RequestBody InvitationInput input) {
        User inviter = admin();
        if (!Set.of("MANAGER", "EMPLOYEE").contains(Objects.toString(input.role(), "")))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose employee or manager");
        String email = Objects.toString(input.email(), "").trim().toLowerCase(Locale.ROOT);
        if ((!email.isEmpty() && (email.length()>254 || !email.matches("[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]+"))) || (input.sendEmail() && email.isEmpty()))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Enter a valid email address");
        byte[] bytes = new byte[32]; new SecureRandom().nextBytes(bytes);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        String id = UUID.randomUUID().toString();
        Instant expires = Instant.now().plus(7, ChronoUnit.DAYS);
        jdbc.update("INSERT INTO staff_invitations (id,token_hash,email,staff_role,invited_by,expires_at) VALUES (?,?,?,?,?,?)", id, hash(token), email.isEmpty() ? null : email, input.role(), inviter.getId().toString(), Timestamp.from(expires));
        String url = frontendUrl.replaceAll("/+$", "") + "/team/invite#token=" + token;
        if (input.sendEmail()) emails.send(email, "Join the HustleSpace staff workspace", "<p>You have been invited to the private HustleSpace staff workspace.</p><p><a href=\"" + url + "\">Accept invitation</a></p><p>Sign in or create an account using this email address. This invitation expires in seven days and can only be used once.</p>");
        return Map.of("id", id, "url", url, "expiresAt", expires.toString(), "emailRequested", input.sendEmail());
    }
    public record AcceptInput(String token) {}
    @PostMapping("/accept")
    @Transactional
    public ResponseEntity<Void> accept(@RequestBody AcceptInput input) {
        User user = currentUser();
        if (!user.isEmailVerified()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Verify your account email before joining the team");
        var rows = jdbc.queryForList("SELECT * FROM staff_invitations WHERE token_hash=? FOR UPDATE", hash(input.token()));
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Invitation not found");
        var invite = rows.getFirst();
        String userId = user.getId().toString();
        if (invite.get("accepted_at") != null && userId.equals(invite.get("accepted_by"))) return ResponseEntity.noContent().build();
        if (invite.get("accepted_at") != null || invite.get("revoked_at") != null || !((Timestamp)invite.get("expires_at")).toInstant().isAfter(Instant.now()))
            throw new ResponseStatusException(HttpStatus.GONE, "This invitation has expired or is no longer available. Ask the administrator for a new one.");
        if (invite.get("email") != null && !invite.get("email").toString().equalsIgnoreCase(user.getEmail()))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Sign in with the email address this invitation was sent to");
        // Existing members keep their current role; an old invite cannot change permissions.
        if (user.getRole() != Role.ADMIN)
            jdbc.update("INSERT INTO staff_members (user_id,staff_role,added_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE user_id=VALUES(user_id)", userId, invite.get("staff_role"), invite.get("invited_by"));
        jdbc.update("UPDATE staff_invitations SET accepted_by=?,accepted_at=CURRENT_TIMESTAMP WHERE id=?", userId, invite.get("id"));
        return ResponseEntity.noContent().build();
    }
    @DeleteMapping("/{id}")
    @Transactional
    public ResponseEntity<Void> revoke(@PathVariable UUID id) {
        admin();
        jdbc.update("UPDATE staff_invitations SET revoked_at=CURRENT_TIMESTAMP WHERE id=? AND accepted_at IS NULL", id.toString());
        return ResponseEntity.noContent().build();
    }
}
