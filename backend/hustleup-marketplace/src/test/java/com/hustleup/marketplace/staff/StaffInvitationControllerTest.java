package com.hustleup.marketplace.staff;

import com.hustleup.common.email.EmailService;
import com.hustleup.common.model.*;
import com.hustleup.common.repository.UserRepository;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.server.ResponseStatusException;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class StaffInvitationControllerTest {
    final UserRepository users = mock(UserRepository.class);
    final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    final EmailService emails = mock(EmailService.class);
    final StaffInvitationController controller = new StaffInvitationController(users, jdbc, emails);
    final User user = new User();
    final String token = "a".repeat(43);
    @BeforeEach void setup() {
        user.setId(UUID.randomUUID()); user.setRole(Role.ADMIN); user.setEmail("worker@test.invalid"); user.setEmailVerified(true);
        when(users.findByEmail(user.getEmail())).thenReturn(Optional.of(user));
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken(user.getEmail(), null, List.of()));
        ReflectionTestUtils.setField(controller, "frontendUrl", "https://www.hustlespace.space");
    }
    @AfterEach void cleanup() { SecurityContextHolder.clearContext(); }
    Map<String,Object> invitation() {
        var row = new HashMap<String,Object>();
        row.put("id", UUID.randomUUID().toString()); row.put("staff_role", "EMPLOYEE"); row.put("invited_by", UUID.randomUUID().toString());
        row.put("expires_at", Timestamp.from(Instant.now().plusSeconds(3600)));
        when(jdbc.queryForList(contains("FOR UPDATE"), eq(StaffInvitationController.hash(token)))).thenReturn(List.of(row));
        return row;
    }
    @Test void onlyAdminCanCreateListOrRevokeInvites() {
        user.setRole(Role.BUYER);
        assertThrows(ResponseStatusException.class, () -> controller.create(new StaffInvitationController.InvitationInput(null,"EMPLOYEE",false)));
        assertThrows(ResponseStatusException.class, controller::list);
        assertThrows(ResponseStatusException.class, () -> controller.revoke(UUID.randomUUID()));
        verifyNoInteractions(jdbc, emails);
    }
    @Test void linkStoresOnlyHashAndDoesNotEmailAnyone() {
        var result=controller.create(new StaffInvitationController.InvitationInput(null,"EMPLOYEE",false));
        String raw=result.get("url").toString().split("#token=")[1];
        assertEquals(43, raw.length());
        verify(jdbc).update(startsWith("INSERT INTO staff_invitations"), anyString(), eq(StaffInvitationController.hash(raw)), isNull(), eq("EMPLOYEE"), eq(user.getId().toString()), any(Timestamp.class));
        verifyNoInteractions(emails);
    }
    @Test void emailInvitationRequestsDelivery() {
        controller.create(new StaffInvitationController.InvitationInput("WORKER@test.invalid","MANAGER",true));
        verify(emails).send(eq("worker@test.invalid"), anyString(), contains("/team/invite#token="));
    }
    @Test void cannotInviteAnAdministratorRole() {
        assertThrows(ResponseStatusException.class, () -> controller.create(new StaffInvitationController.InvitationInput(null,"ADMIN",false)));
        verifyNoInteractions(jdbc, emails);
    }
    @Test void wrongEmailCannotAccept() {
        invitation().put("email", "someoneelse@test.invalid");
        assertEquals(403, assertThrows(ResponseStatusException.class, () -> controller.accept(new StaffInvitationController.AcceptInput(token))).getStatusCode().value());
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }
    @Test void expiredRevokedAndConsumedInvitationsCannotGrantAccess() {
        for(String field:List.of("expires_at", "revoked_at", "accepted_at")) {
            var row=invitation();row.put(field, Timestamp.from(Instant.now().minusSeconds(10)));
            assertEquals(410, assertThrows(ResponseStatusException.class, () -> controller.accept(new StaffInvitationController.AcceptInput(token))).getStatusCode().value());
        }
        verify(jdbc, never()).update(anyString(), any(Object[].class));
    }
    @Test void verifiedWorkerReceivesOnlyInvitationRole() {
        user.setRole(Role.BUYER);var row=invitation();row.put("email",user.getEmail());
        assertEquals(204, controller.accept(new StaffInvitationController.AcceptInput(token)).getStatusCode().value());
        verify(jdbc).update(startsWith("INSERT INTO staff_members"), eq(user.getId().toString()), eq("EMPLOYEE"), eq(row.get("invited_by")));
        verify(jdbc).update(startsWith("UPDATE staff_invitations SET accepted_by"), eq(user.getId().toString()), eq(row.get("id")));
    }
    @Test void unverifiedAccountCannotAcceptEvenWithLink() {
        user.setEmailVerified(false);
        assertEquals(403, assertThrows(ResponseStatusException.class, () -> controller.accept(new StaffInvitationController.AcceptInput(token))).getStatusCode().value());
        verifyNoInteractions(jdbc);
    }
}
