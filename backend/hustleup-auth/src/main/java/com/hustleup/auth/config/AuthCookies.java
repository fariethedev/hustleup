package com.hustleup.auth.config;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseCookie;
import org.springframework.stereotype.Component;

import java.time.Duration;

/**
 * The refresh-token cookie that keeps someone signed in on the website.
 *
 * <p>The refresh token used to live in the browser's localStorage, where any script on the
 * page could read it. It now travels as an {@code HttpOnly} cookie instead: the browser
 * stores it and sends it back to the auth endpoints, but page scripts never see it, and it
 * survives closing the browser for as long as the session is valid.
 *
 * <p>Host-only (no Domain attribute), so it belongs to the API's own host, and scoped to
 * {@code /api/v1/auth} so it is only ever sent to sign-in, refresh and sign-out. SameSite=Lax:
 * the website (www.hustlespace.space) and the API (api.hustlespace.space) are the same site,
 * so its requests carry the cookie, while other sites' requests do not.
 *
 * <p>The mobile app ignores it and keeps using the tokens in the response body.
 */
@Component
public class AuthCookies {

    public static final String REFRESH_COOKIE = "hs_refresh";
    private static final String PATH = "/api/v1/auth";

    private final boolean secure;

    public AuthCookies(@Value("${app.auth.cookie-secure:true}") boolean secure) {
        this.secure = secure;
    }

    /** Sets (or replaces) the refresh cookie on a response. */
    public void setRefresh(HttpHeaders headers, String refreshToken, Duration maxAge) {
        headers.add(HttpHeaders.SET_COOKIE, build(refreshToken, maxAge).toString());
    }

    /** Expires the refresh cookie, for sign-out or a session that can no longer be refreshed. */
    public String cleared() {
        return build("", Duration.ZERO).toString();
    }

    private ResponseCookie build(String value, Duration maxAge) {
        return ResponseCookie.from(REFRESH_COOKIE, value)
                .httpOnly(true)
                .secure(secure)
                .sameSite("Lax")
                .path(PATH)
                .maxAge(maxAge)
                .build();
    }
}
