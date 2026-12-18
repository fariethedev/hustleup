package com.hustleup.marketplace.staff;

import com.hustleup.common.model.*;
import com.hustleup.common.repository.UserRepository;
import com.hustleup.common.storage.PrivateR2Storage;
import org.junit.jupiter.api.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;

class StaffControllerTest {
    final UserRepository users = mock(UserRepository.class);
    final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    final PrivateR2Storage storage = mock(PrivateR2Storage.class);
    final StaffController controller = new StaffController(users, jdbc, storage);
    final UUID userId = UUID.randomUUID();
    @BeforeEach void login() {
        User user = new User(); user.setId(userId); user.setRole(Role.BUYER);
        when(users.findByEmail("employee@test.invalid")).thenReturn(Optional.of(user));
        SecurityContextHolder.getContext().setAuthentication(new UsernamePasswordAuthenticationToken("employee@test.invalid", null, List.of()));
    }
    @AfterEach void cleanup() { SecurityContextHolder.clearContext(); }
    void staff(String role) {
        when(jdbc.queryForList("SELECT staff_role FROM staff_members WHERE user_id=?", String.class, userId.toString())).thenReturn(List.of(role));
    }
    @Test void marketplaceAccountCannotReadAnyStaffDataOrDownloadFiles() {
        assertEquals(403, assertThrows(ResponseStatusException.class, controller::me).getStatusCode().value());
        assertThrows(ResponseStatusException.class, controller::members);
        assertThrows(ResponseStatusException.class, controller::tasks);
        assertThrows(ResponseStatusException.class, () -> controller.messages(0));
        assertThrows(ResponseStatusException.class, controller::files);
        assertThrows(ResponseStatusException.class, () -> controller.download(UUID.randomUUID()));
        verifyNoInteractions(storage);
    }
    @Test void employeeCannotAssignWorkOrGrantAccess() {
        staff("EMPLOYEE");
        assertThrows(ResponseStatusException.class, () -> controller.createTask(new StaffController.TaskInput("Task", "", userId, "NORMAL", null)));
        assertThrows(ResponseStatusException.class, () -> controller.addMember(new StaffController.MemberInput("friend", "MANAGER")));
        assertThrows(ResponseStatusException.class, () -> controller.removeMember(UUID.randomUUID()));
    }
    @Test void managersCannotGrantStaffAccess() {
        staff("MANAGER");
        assertThrows(ResponseStatusException.class, () -> controller.addMember(new StaffController.MemberInput("friend", "EMPLOYEE")));
    }
    @Test void onlyAssigneeOrManagerCanUpdateProgress() {
        var employee = new StaffController.Actor(userId.toString(), "EMPLOYEE");
        assertDoesNotThrow(() -> StaffController.mayChangeTask(employee, userId.toString()));
        assertThrows(ResponseStatusException.class, () -> StaffController.mayChangeTask(employee, UUID.randomUUID().toString()));
        assertThrows(ResponseStatusException.class, () -> StaffController.mayChangeTask(employee, null));
        assertDoesNotThrow(() -> StaffController.mayChangeTask(new StaffController.Actor(userId.toString(), "MANAGER"), null));
    }
    @Test void staleProgressDoesNotOverwriteAnotherUpdate() {
        staff("EMPLOYEE");
        UUID taskId = UUID.randomUUID();
        when(jdbc.queryForList("SELECT assignee_id FROM staff_tasks WHERE id=? FOR UPDATE", taskId.toString()))
            .thenReturn(List.of(Map.of("assignee_id", userId.toString())));
        var error = assertThrows(ResponseStatusException.class, () -> controller.updateTask(taskId, new StaffController.TaskChange("DONE", null, "NORMAL", null, 2)));
        assertEquals(409, error.getStatusCode().value());
    }
    @Test void emptyMessageIsRejected() {
        staff("EMPLOYEE");
        assertEquals(400, assertThrows(ResponseStatusException.class, () -> controller.sendMessage(new StaffController.MessageInput("  "))).getStatusCode().value());
    }
    @Test void adminAccessUsesDatabaseRole() {
        users.findByEmail("employee@test.invalid").orElseThrow().setRole(Role.ADMIN);
        assertEquals("ADMIN", controller.me().getBody().get("role"));
    }
}
