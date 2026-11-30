package com.hustleup.auth.config;

import com.hustleup.auth.controller.AuthController;
import com.hustleup.auth.dto.AuthDtos;
import org.springframework.core.MethodParameter;
import org.springframework.http.MediaType;
import org.springframework.http.converter.HttpMessageConverter;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyAdvice;

/**
 * Every response that signs someone in (password login, Google/Facebook, email-code
 * verification, registration where it signs you in, and token refresh) carries an
 * {@link AuthDtos.AuthResponse} with a refresh token. This puts that token in the
 * {@link AuthCookies} cookie as well, in one place, so no sign-in path can forget to.
 */
@RestControllerAdvice(assignableTypes = AuthController.class)
public class AuthCookieAdvice implements ResponseBodyAdvice<Object> {

    private final AuthCookies cookies;

    public AuthCookieAdvice(AuthCookies cookies) {
        this.cookies = cookies;
    }

    @Override
    public boolean supports(MethodParameter returnType, Class<? extends HttpMessageConverter<?>> converterType) {
        return true;
    }

    @Override
    public Object beforeBodyWrite(Object body, MethodParameter returnType, MediaType contentType,
                                  Class<? extends HttpMessageConverter<?>> converterType,
                                  ServerHttpRequest request, ServerHttpResponse response) {
        if (body instanceof AuthDtos.AuthResponse auth && auth.getRefreshToken() != null && !auth.getRefreshToken().isBlank()) {
            cookies.setRefresh(response.getHeaders(), auth.getRefreshToken(), AuthController.REFRESH_TOKEN_TTL);
        }
        return body;
    }
}
