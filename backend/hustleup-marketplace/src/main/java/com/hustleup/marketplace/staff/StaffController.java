package com.hustleup.marketplace.staff;

import com.hustleup.common.model.Role;
import com.hustleup.common.model.User;
import com.hustleup.common.repository.UserRepository;
import com.hustleup.common.storage.PrivateR2Storage;
import lombok.RequiredArgsConstructor;
import org.springframework.http.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;
import java.time.LocalDate;
import java.util.*;

/** Internal staff only. Marketplace sellers do not gain access by owning a shop. */
@RestController
@RequestMapping("/api/v1/staff")
@RequiredArgsConstructor
// Share one connection between the JPA access check and JDBC queries. Without a
// transaction, concurrent requests can each hold one connection while waiting for another.
@Transactional(readOnly = true)
public class StaffController {
    private final UserRepository users;
    private final JdbcTemplate jdbc;
    private final PrivateR2Storage storage;

    record Actor(String id, String role) {
        boolean manager() { return role.equals("ADMIN") || role.equals("MANAGER"); }
    }
    private User currentUser() {
        var auth = SecurityContextHolder.getContext().getAuthentication();
        if (auth == null || !auth.isAuthenticated() || "anonymousUser".equals(auth.getName()))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Sign in first");
        return users.findByEmail(auth.getName()).orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }
    private Actor access() {
        User user = currentUser();
        String id = user.getId().toString();
        if (user.getRole() == Role.ADMIN) return new Actor(id, "ADMIN");
        var roles = jdbc.queryForList("SELECT staff_role FROM staff_members WHERE user_id=?", String.class, id);
        if (roles.isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "This workspace is for HustleSpace staff. Ask your administrator for access.");
        return new Actor(id, roles.getFirst());
    }
    private Actor manager() {
        Actor actor = access();
        if (!actor.manager()) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only managers can assign work");
        return actor;
    }
    private Actor admin() {
        Actor actor = access();
        if (!actor.role().equals("ADMIN")) throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only administrators can manage staff access");
        return actor;
    }
    private static String text(String value, int max, boolean required) {
        String result = value == null ? "" : value.trim();
        if ((required && result.isEmpty()) || result.length() > max)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Check required fields and text length");
        return result;
    }
    private void assignee(UUID id) {
        if (id == null) return;
        var user = users.findById(id).orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a staff member"));
        if (user.getRole() != Role.ADMIN && jdbc.queryForObject("SELECT COUNT(*) FROM staff_members WHERE user_id=?", Long.class, id.toString()) == 0)
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a current staff member");
    }
    @GetMapping("/me")
    public ResponseEntity<Map<String, Object>> me() {
        Actor actor = access();
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("id", actor.id(), "role", actor.role(), "filesEnabled", storage.isEnabled()));
    }
    @GetMapping("/members")
    public List<Map<String, Object>> members() {
        access();
        return jdbc.queryForList("SELECT u.id, COALESCE(NULLIF(u.username,''),u.full_name) AS name, CASE WHEN u.role='ADMIN' THEN 'ADMIN' ELSE m.staff_role END AS role FROM users u LEFT JOIN staff_members m ON m.user_id=u.id WHERE m.user_id IS NOT NULL OR u.role='ADMIN' ORDER BY name");
    }
    public record MemberInput(String username, String role) {}
    @PostMapping("/members")
    @Transactional
    public ResponseEntity<Void> addMember(@RequestBody MemberInput input) {
        Actor actor = admin();
        if (!Set.of("MANAGER", "EMPLOYEE").contains(Objects.toString(input.role(), "")))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose employee or manager");
        User user = users.findByUsernameIgnoreCase(text(input.username(), 100, true).replaceFirst("^@", ""))
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "No account with that username. Ask the employee to register first."));
        if (user.getRole() == Role.ADMIN) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Administrators already have access");
        jdbc.update("INSERT INTO staff_members (user_id,staff_role,added_by) VALUES (?,?,?) ON DUPLICATE KEY UPDATE staff_role=VALUES(staff_role)", user.getId().toString(), input.role(), actor.id());
        return ResponseEntity.noContent().build();
    }
    @DeleteMapping("/members/{id}")
    @Transactional
    public ResponseEntity<Void> removeMember(@PathVariable UUID id) {
        admin();
        jdbc.update("DELETE FROM staff_members WHERE user_id=?", id.toString());
        jdbc.update("UPDATE staff_tasks SET assignee_id=NULL, version=version+1, updated_at=CURRENT_TIMESTAMP WHERE assignee_id=?", id.toString());
        return ResponseEntity.noContent().build();
    }
    @GetMapping("/tasks")
    public List<Map<String, Object>> tasks() {
        access();
        return jdbc.queryForList("SELECT id,title,description,assignee_id AS assigneeId,status,priority,due_date AS dueDate,version FROM staff_tasks ORDER BY created_at DESC LIMIT 1000");
    }
    public record TaskInput(String title, String description, UUID assigneeId, String priority, LocalDate dueDate) {}
    @PostMapping("/tasks")
    @Transactional
    public Map<String, String> createTask(@RequestBody TaskInput input) {
        Actor actor = manager();
        assignee(input.assigneeId());
        String title = text(input.title(), 200, true), description = text(input.description(), 10000, false);
        String priority = priority(input.priority());
        String id = UUID.randomUUID().toString();
        jdbc.update("INSERT INTO staff_tasks (id,title,description,assignee_id,priority,due_date,created_by) VALUES (?,?,?,?,?,?,?)", id, title, description,
            input.assigneeId() == null ? null : input.assigneeId().toString(), priority, input.dueDate(), actor.id());
        return Map.of("id", id);
    }
    private static String priority(String value) {
        if (!Set.of("LOW", "NORMAL", "HIGH").contains(Objects.toString(value, "")))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid priority");
        return value;
    }
    public record TaskChange(String status, UUID assigneeId, String priority, LocalDate dueDate, long version) {}
    static void mayChangeTask(Actor actor, String assignee) {
        if (!actor.manager() && !actor.id().equals(assignee))
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Only the assignee or a manager can update this task");
    }
    @PatchMapping("/tasks/{id}")
    @Transactional
    public ResponseEntity<Void> updateTask(@PathVariable UUID id, @RequestBody TaskChange input) {
        Actor actor = access();
        var tasks = jdbc.queryForList("SELECT assignee_id FROM staff_tasks WHERE id=? FOR UPDATE", id.toString());
        if (tasks.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Task not found");
        mayChangeTask(actor, (String) tasks.getFirst().get("assignee_id"));
        if (!Set.of("TODO", "IN_PROGRESS", "BLOCKED", "DONE").contains(Objects.toString(input.status(), "")))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid task status");
        int changed;
        if (actor.manager()) {
            assignee(input.assigneeId());
            changed = jdbc.update("UPDATE staff_tasks SET status=?,assignee_id=?,priority=?,due_date=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?",
                input.status(), input.assigneeId() == null ? null : input.assigneeId().toString(), priority(input.priority()), input.dueDate(), id.toString(), input.version());
        } else {
            changed = jdbc.update("UPDATE staff_tasks SET status=?,version=version+1,updated_at=CURRENT_TIMESTAMP WHERE id=? AND version=?", input.status(), id.toString(), input.version());
        }
        if (changed == 0) throw new ResponseStatusException(HttpStatus.CONFLICT, "This task changed. Refresh and try again.");
        return ResponseEntity.noContent().build();
    }
    @GetMapping("/messages")
    public List<Map<String, Object>> messages(@RequestParam(defaultValue = "0") long before) {
        access();
        return jdbc.queryForList("SELECT m.id,m.author_id AS authorId,COALESCE(NULLIF(u.username,''),u.full_name,'Former staff') AS author,m.body,m.created_at AS createdAt FROM staff_messages m LEFT JOIN users u ON u.id=m.author_id WHERE (?=0 OR m.id<?) ORDER BY m.id DESC LIMIT 100", Math.max(0, before), Math.max(0, before));
    }
    public record MessageInput(String body) {}
    @PostMapping("/messages")
    @Transactional
    public ResponseEntity<Void> sendMessage(@RequestBody MessageInput input) {
        Actor actor = access();
        jdbc.update("INSERT INTO staff_messages (author_id,body) VALUES (?,?)", actor.id(), text(input.body(), 4000, true));
        return ResponseEntity.noContent().build();
    }
    @GetMapping("/files")
    public List<Map<String, Object>> files() {
        access();
        return jdbc.queryForList("SELECT f.id,f.filename,f.size_bytes AS sizeBytes,f.uploaded_by AS uploadedBy,COALESCE(NULLIF(u.username,''),u.full_name,'Former staff') AS author,f.created_at AS createdAt FROM staff_files f LEFT JOIN users u ON u.id=f.uploaded_by ORDER BY f.created_at DESC LIMIT 1000");
    }
    @PostMapping(value = "/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Transactional
    public ResponseEntity<Void> upload(@RequestParam MultipartFile file) {
        Actor actor = access();
        if (!storage.isEnabled()) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Private file storage is not configured");
        String name = text(file.getOriginalFilename(), 200, true).replace('\\', '/');
        name = name.substring(name.lastIndexOf('/') + 1);
        String ref = storage.storeDigitalProduct(file);
        jdbc.update("INSERT INTO staff_files (id,filename,storage_ref,size_bytes,uploaded_by) VALUES (?,?,?,?,?)", UUID.randomUUID().toString(), name, ref, file.getSize(), actor.id());
        return ResponseEntity.noContent().build();
    }
    @GetMapping("/files/{id}/download")
    public ResponseEntity<Map<String, String>> download(@PathVariable UUID id) {
        access();
        var files = jdbc.queryForList("SELECT filename,storage_ref FROM staff_files WHERE id=?", id.toString());
        if (files.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "File not found");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Map.of("url", storage.digitalProductUrl((String) files.getFirst().get("storage_ref"), (String) files.getFirst().get("filename"))));
    }
    @DeleteMapping("/files/{id}")
    @Transactional
    public ResponseEntity<Void> removeFile(@PathVariable UUID id) {
        Actor actor = access();
        // Remove the listing; retain the private object for operational recovery.
        int changed = actor.manager() ? jdbc.update("DELETE FROM staff_files WHERE id=?", id.toString())
            : jdbc.update("DELETE FROM staff_files WHERE id=? AND uploaded_by=?", id.toString(), actor.id());
        if (changed == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "File not found or you cannot remove it");
        return ResponseEntity.noContent().build();
    }
}
