package com.hustleup.common.storage;

import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.S3Configuration;
import software.amazon.awssdk.services.s3.model.PutObjectRequest;
import software.amazon.awssdk.services.s3.presigner.S3Presigner;
import software.amazon.awssdk.services.s3.presigner.model.GetObjectPresignRequest;
import java.io.IOException;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.Locale;
import java.util.Set;

/** Durable chat attachments. This bucket must have no public domain or r2.dev access. */
@Service
public class PrivateR2Storage {
    private static final String PREFIX = "r2-private:";
    private static final Map<String, String> TYPES = Map.ofEntries(
        Map.entry("image/jpeg", "jpg"), Map.entry("image/png", "png"), Map.entry("image/webp", "webp"),
        Map.entry("image/gif", "gif"), Map.entry("image/heic", "heic"), Map.entry("image/heif", "heif"),
        // Voice notes and short videos in chat (WhatsApp-style).
        Map.entry("audio/m4a", "m4a"), Map.entry("audio/x-m4a", "m4a"), Map.entry("audio/mp4", "m4a"),
        Map.entry("audio/aac", "aac"), Map.entry("audio/mpeg", "mp3"), Map.entry("audio/ogg", "ogg"),
        Map.entry("audio/webm", "webm"), Map.entry("audio/wav", "wav"), Map.entry("audio/3gpp", "3gp"),
        Map.entry("video/mp4", "mp4"), Map.entry("video/quicktime", "mov"), Map.entry("video/webm", "webm"));
    private final S3Client client;
    private final S3Presigner presigner;
    private final String bucket;

    public PrivateR2Storage(
            @Value("${R2_PRIVATE_BUCKET:}") String bucket,
            @Value("${R2_BUCKET:}") String publicBucket,
            @Value("${R2_ENDPOINT:}") String endpoint,
            @Value("${R2_ACCESS_KEY_ID:}") String accessKey,
            @Value("${R2_SECRET_ACCESS_KEY:}") String secretKey) {
        this.bucket = bucket;
        if (bucket.isBlank()) { client = null; presigner = null; return; }
        if (bucket.equals(publicBucket) || accessKey.isBlank() || secretKey.isBlank())
            throw new IllegalArgumentException("Private media requires a separate private R2 bucket and credentials");
        var uri = CloudflareR2Storage.validateEndpoint(endpoint);
        var credentials = StaticCredentialsProvider.create(AwsBasicCredentials.create(accessKey, secretKey));
        var config = S3Configuration.builder().pathStyleAccessEnabled(true).chunkedEncodingEnabled(false).build();
        client = S3Client.builder().endpointOverride(uri).region(Region.of("auto"))
            .credentialsProvider(credentials).serviceConfiguration(config).build();
        presigner = S3Presigner.builder().endpointOverride(uri).region(Region.of("auto"))
            .credentialsProvider(credentials).serviceConfiguration(config).build();
    }

    public boolean isEnabled() { return client != null; }

    private static final Set<String> DIGITAL_EXTENSIONS = Set.of("pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "epub", "zip", "jpg", "jpeg", "png", "webp", "mp3", "mp4");

    /** Private product objects use random keys and are never served through public media. */
    public String storeDigitalProduct(MultipartFile file) {
        if (!isEnabled()) throw new IllegalStateException("Private file storage is not configured");
        if (file == null || file.isEmpty()) throw new IllegalArgumentException("Choose a file to sell");
        if (file.getSize() > 50L * 1024 * 1024) throw new IllegalArgumentException("Files must be 50 MB or smaller");
        String name = file.getOriginalFilename();
        int dot = name == null ? -1 : name.lastIndexOf('.');
        String extension = dot < 0 ? "" : name.substring(dot + 1).toLowerCase(Locale.ROOT);
        if (!DIGITAL_EXTENSIONS.contains(extension)) throw new IllegalArgumentException("This file type is not supported");
        String key = "digital/" + UUID.randomUUID() + "." + extension;
        try (var stream = file.getInputStream()) {
            client.putObject(PutObjectRequest.builder().bucket(bucket).key(key)
                .contentType("application/octet-stream").contentDisposition("attachment")
                .cacheControl("private, no-store").build(), RequestBody.fromInputStream(stream, file.getSize()));
        } catch (IOException e) { throw new IllegalStateException("Could not upload the file. Please retry.", e); }
        return PREFIX + key;
    }

    /** Authenticated purchase-workspace reads only; never expose storage references in DTOs. */
    public byte[] readDigitalDocument(String reference) {
        if (!isEnabled() || reference == null || !reference.matches("r2-private:digital/[a-f0-9-]{36}\\.(pdf|docx)"))
            throw new IllegalArgumentException("Invalid document reference");
        return client.getObjectAsBytes(r -> r.bucket(bucket).key(reference.substring(PREFIX.length()))).asByteArray();
    }

    /** Only call after verifying the buyer's paid order. URLs expire after one minute. */
    public String digitalProductUrl(String reference, String filename) {
        if (!isEnabled()) throw new IllegalStateException("Private file storage is not configured");
        if (reference == null || !reference.matches("r2-private:digital/[a-f0-9-]{36}\\.[a-z0-9]{2,5}"))
            throw new IllegalArgumentException("Invalid private product reference");
        String safeName = filename == null ? "download" : filename.replaceAll("[^A-Za-z0-9._ -]", "_");
        if (safeName.isBlank()) safeName = "download";
        if (safeName.length() > 120) safeName = safeName.substring(safeName.length() - 120);
        String disposition = "attachment; filename=\"" + safeName + "\"";
        return presigner.presignGetObject(GetObjectPresignRequest.builder().signatureDuration(Duration.ofMinutes(1))
            .getObjectRequest(r -> r.bucket(bucket).key(reference.substring(PREFIX.length()))
                .responseContentDisposition(disposition).responseContentType("application/octet-stream")
                .responseCacheControl("private, no-store")).build()).url().toString();
    }

    public String storeImage(MultipartFile file) {
        if (!isEnabled()) throw new IllegalStateException("Private photo storage is not configured");
        if (file == null || file.isEmpty()) throw new IllegalArgumentException("Choose a photo to send");
        if (file.getSize() > 20L * 1024 * 1024) throw new IllegalArgumentException("Photos must be 20MB or smaller");
        String extension = TYPES.get(file.getContentType());
        if (extension == null) throw new IllegalArgumentException("Use a photo (JPG, PNG, WebP, GIF, HEIC), a video (MP4, MOV) or a voice note (M4A, AAC, MP3)");
        String key = "messages/" + UUID.randomUUID() + "." + extension;
        try (var stream = file.getInputStream()) {
            client.putObject(PutObjectRequest.builder().bucket(bucket).key(key)
                .contentType(file.getContentType()).cacheControl("private, no-store").build(),
                RequestBody.fromInputStream(stream, file.getSize()));
        } catch (IOException e) { throw new IllegalStateException("Could not upload this photo. Please retry.", e); }
        return PREFIX + key;
    }

    /** Only call after checking that the viewer is a conversation participant. */
    public String downloadUrl(String reference) {
        if (reference == null || !reference.startsWith(PREFIX)) return reference;
        if (!isEnabled()) throw new IllegalStateException("Private photo storage is not configured");
        String key = reference.substring(PREFIX.length());
        if (!key.matches("messages/[a-f0-9-]{36}\\.(jpg|png|webp|gif|heic|heif)"))
            throw new IllegalArgumentException("Invalid private photo reference");
        return presigner.presignGetObject(GetObjectPresignRequest.builder()
            .signatureDuration(Duration.ofMinutes(15))
            .getObjectRequest(r -> r.bucket(bucket).key(key)).build()).url().toString();
    }

    @PreDestroy public void close() {
        if (client != null) client.close();
        if (presigner != null) presigner.close();
    }
}
