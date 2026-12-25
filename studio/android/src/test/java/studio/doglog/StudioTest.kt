package studio.doglog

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
    fun targets() {
        assertEquals("10.5.81.2", robotAddress("581"))
        assertEquals("192.168.1.2", robotAddress("192.168.1.2"))
        for (value in listOf("0", "25600", "127.0.0.256", "robot:5810", "1.2.3")) {
            assertThrows(IllegalArgumentException::class.java) { robotAddress(value) }
        }
    }

    @Test
    fun namesStayInTheImportDirectory() {
        assertEquals("Q1.wpilog", logName("../../Q1.wpilog"))
        assertEquals("Q2.WPILOGXZ", logName("folder\\Q2.WPILOGXZ"))
        for (value in listOf("..", ".hidden.hoot", "a.wpilog.html", "a\u0000.revlog")) {
            assertThrows(IllegalArgumentException::class.java) { logName(value) }
        }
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
