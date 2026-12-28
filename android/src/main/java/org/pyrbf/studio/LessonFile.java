package org.pyrbf.studio;

import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/** Match the Windows reader's strict UTF-8, universal newlines and Unicode limit. */
final class LessonFile {
    private static final int MAX_CHARACTERS = 40000;

    static String read(InputStream input) throws IOException {
        var reader = new InputStreamReader(input, StandardCharsets.UTF_8.newDecoder());
        char[] buffer = new char[2048];
        var source = new StringBuilder();
        for (int n; (n = reader.read(buffer)) != -1;) {
            source.append(buffer, 0, n);
            // A code point or CRLF takes at most two UTF-16 units, plus one initial BOM.
            if (source.length() > 2 * MAX_CHARACTERS + 1) throw new IOException("Lesson too large");
        }
        if (source.length() > 0 && source.charAt(0) == '\uFEFF') source.deleteCharAt(0);
        String text = source.toString().replace("\r\n", "\n").replace('\r', '\n');
        if (text.codePointCount(0, text.length()) > MAX_CHARACTERS) throw new IOException("Lesson too large");
        return text;
    }
}
