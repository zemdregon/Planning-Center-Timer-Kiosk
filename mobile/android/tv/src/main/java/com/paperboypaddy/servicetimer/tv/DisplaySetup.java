package com.paperboypaddy.servicetimer.tv;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/** Validate the fields before spending a one-time code or opening a connection. */
final class DisplaySetup {
    private DisplaySetup() {}

    static String address(String value) {
        try {
            URI uri = new URI(value.trim());
            if ("https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null
                && uri.getUserInfo() == null && uri.getQuery() == null && uri.getFragment() == null
                && (uri.getPath().isEmpty() || uri.getPath().equals("/"))
                && !uri.getRawAuthority().endsWith(":") && uri.getPort() != 0 && uri.getPort() <= 65535)
                return new URI("https", null, uri.getHost(), uri.getPort(), null, null, null).toString();
        } catch (URISyntaxException ignored) {
            // Show the same guidance for malformed and incomplete addresses.
        }
        throw new IllegalArgumentException("Enter an HTTPS server address without a path, including the kiosk port.");
    }

    static String fingerprint(String value) {
        String pin = value.replaceAll("[\\s:|-]", "").toLowerCase(Locale.ROOT);
        if (!pin.matches("[a-f0-9]{64}"))
            throw new IllegalArgumentException("Enter the 64-character server fingerprint.");
        return pin;
    }

    static String code(String value) {
        String code = value.replaceAll("[\\s-]", "").toLowerCase(Locale.ROOT);
        if (!code.matches("[a-f0-9]{20}"))
            throw new IllegalArgumentException("Enter the 20-character setup code.");
        return code;
    }
}
