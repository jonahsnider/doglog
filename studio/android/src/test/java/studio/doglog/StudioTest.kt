package studio.doglog

import java.io.File
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class StudioTest {
    @Test
    fun paneSwipeRequiresHalfwayOrAFlickAndRespectsReversal() {
        assertEquals(0, paneStep(0.49f, 0f))
        assertEquals(1, paneStep(0.51f, 0f))
        assertEquals(-1, paneStep(-0.6f, 0f))
        assertEquals(1, paneStep(0.05f, 600f))
        assertEquals(-1, paneStep(0.6f, -600f))
    }

    @Test
    fun paneTabsFollowTheFingerAcrossScrolledTabs() {
        assertEquals(0f, panePosition(10f, 0f, 48f, 5), 0f)
        assertEquals(1f, panePosition(72f, 0f, 48f, 5), 0.001f)
        assertEquals(1.5f, panePosition(96f, 0f, 48f, 5), 0.001f)
        assertEquals(3.5f, panePosition(96f, 96f, 48f, 5), 0.001f)
        assertEquals(4f, panePosition(400f, 0f, 48f, 5), 0f)
    }

    @Test
    fun closingSelectsTheNextOpenDashboard() {
        val before = listOf("a", "b", "c", "d")
        assertEquals("c", neighbor("b", before, listOf("a", "c", "d")))
        assertEquals("c", neighbor("d", before, listOf("a", "b", "c")))
        // Closed with others in its folder
        assertEquals("c", neighbor("b", before, listOf("c", "d")))
        assertEquals("b", neighbor("c", before, listOf("a", "b")))
        assertNull(neighbor("a", before, emptyList()))
        assertEquals("a", neighbor(null, before, listOf("a", "b")))
    }

    @Test
    fun targets() {
        assertEquals("10.5.81.2", robotAddress("581"))
        assertEquals("192.168.1.2", robotAddress("192.168.1.2"))
        for (value in listOf("0", "25600", "127.0.0.256", "robot:5810", "1.2.3")) {
            assertThrows(IllegalArgumentException::class.java) { robotAddress(value) }
        }
    }

    @Test
    fun builtInLogFormats() {
        val formats = JSONObject(File("../test-fixtures/log-formats.json").readText())
        for (key in listOf("valid", "invalid")) {
            val names = formats.getJSONArray(key)
            for (i in 0 until names.length()) {
                val name = names.getString(i)
                assertEquals(name, key == "valid", isLogName(name))
            }
        }
    }

    @Test
    fun compressedDownloadNames() {
        val name = "WPILIB_20261118_003735.wpilog (1).zst"
        assertEquals(name, downloadName(name, "wpilog.zst"))
        assertEquals("match.WPILOG.zst", downloadName("match.WPILOG.zst", "wpilog.zst"))
        assertEquals("match.wpilog.zst", downloadName("match.zst", "wpilog.zst"))
    }

    @Test
    fun namesStayInTheImportDirectory() {
        assertEquals("Q1.wpilog", logName("../../Q1.wpilog"))
        assertEquals("Q2.WPILOGXZ", logName("folder\\Q2.WPILOGXZ"))
        assertEquals("Q3.wpilog (1).zst", logName("Q3.wpilog (1).zst"))
        for (value in listOf("..", "Q3.zst", ".hidden.hoot", "a.wpilog.html", "a\u0000.revlog")) {
            assertThrows(IllegalArgumentException::class.java) { logName(value) }
        }
    }

    @Test
    fun teamLogsWithTheSameNameOpenSeparately() {
        val name = "robot.wpilog"
        val q12 = "q12" to LogSource(name, teamLog = "id-q12", teamPath = "Q12/robot.wpilog")
        val local = "local" to LogSource(name)
        val open = mapOf(q12, local)
        assertEquals("q12", openSource(LogSource(name, teamLog = "id-q12"), open))
        assertNull(openSource(LogSource(name, teamLog = "id-q13"), open))
        // Other logs still match by name
        assertEquals("local", openSource(LogSource(name), open))
        assertNull(openSource(LogSource(name), mapOf(q12)))
    }

    @Test
    fun onlyNetworkTablesSockets() {
        val protocols = listOf("v4.1.networktables.first.wpi.edu", "networktables.first.wpi.edu")
        val url = "ws://10.5.81.2:5810/nt/Studio-1"
        assertTrue(validSocket(url, protocols))
        assertTrue(validSocket(url.replace("5810", "6810"), protocols))
        assertFalse(validSocket(url, listOf("unrelated")))
        assertFalse(validSocket("$url?token=abc", protocols))
        assertFalse(validSocket(url.replace("5810", "80"), protocols))
    }
}
