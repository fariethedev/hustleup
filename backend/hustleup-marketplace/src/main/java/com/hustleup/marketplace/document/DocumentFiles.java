package com.hustleup.marketplace.document;

import org.springframework.http.HttpStatus;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

public final class DocumentFiles {
    private DocumentFiles() {}
    public static void validate(MultipartFile file) {
        if (file == null || file.isEmpty() || file.getSize() > 10L * 1024 * 1024
                || file.getOriginalFilename() == null || !file.getOriginalFilename().matches("(?i).+\\.(pdf|docx)$"))
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a PDF or DOCX up to 10 MB");
    }
    public static String name(MultipartFile file) {
        String name = file.getOriginalFilename().replaceAll("[^A-Za-z0-9._ -]", "_");
        return name.substring(Math.max(0, name.length() - 200));
    }
}
