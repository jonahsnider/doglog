package studio.doglog

import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class RobotDownloadsTest {
    @get:Rule val folder = TemporaryFolder()

    @Test
    fun cancelDisconnectsAndReleasesTheServiceForAnotherDownload() = runBlocking {
        Downloads.running = true
        Downloads.progress = 0.5f
        var disconnected = false
        var stopped = false
        val job =
            launch(start = CoroutineStart.UNDISPATCHED) {
                try {
                    awaitCancellation()
                } finally {
                    Downloads.finish(
                        { withContext(Dispatchers.IO) { disconnected = true } },
                        { stopped = true },
                    )
                }
            }
        job.cancelAndJoin()
        assertTrue(disconnected)
        assertTrue(stopped)
        assertFalse(Downloads.running)
        assertNull(Downloads.progress)
    }

    @Test
    fun savedRequiresTheSameRobotPathSizeAndAnAccessibleDestination() {
        val log = RobotFile("/usb/Q1.wpilog", "Q1.wpilog", "Q1", "Q1", 3)
        val host = "10.5.81.2"
        val file = folder.newFile()
        val saved = mapOf(log.savedKey(host) to file.path)
        fun RobotFile.checkSaved(robot: String = host) =
            isSaved(robot, saved::get) { java.io.File(it).canRead() }
        assertTrue(log.checkSaved())
        assertFalse(log.checkSaved("10.1.23.2"))
        assertFalse(log.copy(path = "/home/Q1.wpilog").checkSaved())
        assertFalse(log.copy(size = 4).checkSaved())
        assertTrue(file.delete())
        assertFalse(log.checkSaved())
    }

    @Test
    fun selectingAPartialRunAddsMissingFilesAndPreservesOtherRuns() {
        val run = listOf("/usb/Q1.wpilog", "/home/Q1.hoot")
        val other = "/home/Q2.revlog"
        val selected = setOf(other).toggleFiles(listOf(run.first()))
        assertEquals(setOf(other, run.first()), selected)
        val complete = selected.toggleFiles(run)
        assertEquals(run.toSet() + other, complete)
        assertEquals(setOf(other), complete.toggleFiles(run))
    }

    @Test
    fun resumeIsScopedToRobotAndRemotePathEvenWhenNamesMatch() {
        val log = RobotFile("/usb/Q1.wpilog", "Q1.wpilog", "Q1", "Q1", 8)
        val host = "10.5.81.2"
        val file = log.partial(folder.root, host)
        file.writeBytes(byteArrayOf(1, 2, 3))
        val growing = log.copy(size = 12)
        assertEquals(3L, growing.offset(growing.partial(folder.root, host)))
        assertEquals(0L, log.offset(log.partial(folder.root, "10.1.23.2")))
        assertEquals(0L, log.offset(log.copy(path = "/home/Q1.wpilog").partial(folder.root, host)))
        val truncated = log.copy(size = 2)
        assertEquals(0L, truncated.offset(file))
        runBlocking {
            truncated.receive(file) {
                assertFalse(file.exists())
                file.writeBytes(byteArrayOf(4, 5))
                false
            }
        }
        assertArrayEquals(byteArrayOf(4, 5), file.readBytes())
    }

    @Test
    fun onlyRobotInterruptionsRetryWithoutAnotherUserRequest() = runBlocking {
        val log = RobotFile("/usb/Q1.wpilog", "Q1.wpilog", "Q1", "Q1", 3)
        val file = folder.newFile()
        assertThrows(IllegalStateException::class.java) {
            runBlocking {
                log.receive(file) {
                    file.appendBytes(byteArrayOf(1))
                    false
                }
            }
        }
        assertEquals(1L, file.length())
        log.receive(file) {
            val offset = file.length()
            file.appendBytes(byteArrayOf((offset + 1).toByte()))
            offset == 1L
        }
        assertArrayEquals(byteArrayOf(1, 2, 3), file.readBytes())
        log.receive(file) { error("Already complete") }
    }
}
