package org.pyrbf.studio;

import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;

/** Match the Windows reader's strict UTF-8, universal newlines and Unicode limit. */
final class LessonFile {
    private static final int MAX_CHARACTERS = 40000;

    static final class NotPython extends IOException {}

    static String read(InputStream input) throws IOException {
        // Reject a renamed page or binary even when it exceeds the lesson limit.
        var stream = new BufferedInputStream(input);
        byte[] header = new byte[4096];
        stream.mark(header.length);
        int nbytes = 0;
        while (nbytes < header.length) {
            int got = stream.read(header, nbytes, header.length - nbytes);
            if (got <= 0) break;
            nbytes += got;
        }
        String prefix = new String(header, 0, nbytes, StandardCharsets.UTF_8);
        if (prefix.indexOf('\0') >= 0) throw new NotPython();
        if (prefix.startsWith("\uFEFF")) prefix = prefix.substring(1);
        prefix = prefix.trim();
        if (prefix.startsWith("<") || prefix.startsWith("%PDF-") || prefix.startsWith("PK\003\004"))
            throw new NotPython();
        // The editor validates recovery files before applying the usual Python limit.
        int limit = prefix.startsWith("{") ? 5 * 1024 * 1024 : MAX_CHARACTERS;
        stream.reset();
        var reader = new InputStreamReader(stream, StandardCharsets.UTF_8.newDecoder());
        char[] buffer = new char[2048];
        var source = new StringBuilder();
        for (int n; (n = reader.read(buffer)) != -1;) {
            source.append(buffer, 0, n);
            // A code point or CRLF takes at most two UTF-16 units, plus one initial BOM.
            if (source.length() > 2 * limit + 1) throw new IOException("Lesson too large");
        }
        if (source.length() > 0 && source.charAt(0) == '\uFEFF') source.deleteCharAt(0);
        String text = source.toString().replace("\r\n", "\n").replace('\r', '\n');
        if (text.codePointCount(0, text.length()) > limit) throw new IOException("Lesson too large");
        return text;
    }
}
