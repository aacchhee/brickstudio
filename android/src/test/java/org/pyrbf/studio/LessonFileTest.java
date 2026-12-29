package org.pyrbf.studio;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import static org.junit.Assert.*;

public class LessonFileTest {
    private String read(String value) throws IOException {
        return LessonFile.read(new ByteArrayInputStream(value.getBytes(StandardCharsets.UTF_8)));
    }

    @Test public void distinguishRenamedFilesFromPythonMistakes() throws IOException {
        assertThrows(LessonFile.NotPython.class, () -> read("\uFEFF\n  <!DOCTYPE html>" + "a".repeat(90000)));
        assertThrows(LessonFile.NotPython.class, () -> read("%PDF-1.7"));
        assertThrows(LessonFile.NotPython.class, () -> read("\0binary"));
        String saved = "{\"blocks\":{},\"code\":\"" + "x".repeat(150000) + "\"}";
        assertEquals(saved, read(saved));
        assertEquals("if x < 2", read("if x < 2"));
        assertEquals("s = '<html>'", read("s = '<html>'"));
    }

    @Test public void normalizeBeforeCountingCharacters() throws IOException {
        String raw = "\uFEFF" + "🤖\r\n".repeat(20000);
        assertEquals("🤖\n".repeat(20000), read(raw));
        assertEquals("a\nb\n", read("a\rb\n"));
        assertThrows(IOException.class, () -> read(raw + "x"));
        assertThrows(IOException.class, () -> read("x".repeat(40001)));
        assertThrows(IOException.class, () -> LessonFile.read(
                new ByteArrayInputStream(new byte[]{35, 32, (byte) 0xc3})));
    }
}
