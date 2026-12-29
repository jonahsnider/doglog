package studio.doglog

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Test

class TeamFilesTest {
    private val paths = File("../test-fixtures/team-files.txt").readLines()

    @Test
    fun listsOnlyImmediateChildren() {
        fun listing(folder: String) = teamFilesIn(paths, folder, "") { it }
        assertEquals(setOf("2027", "2026") to listOf("root.wpilog"), listing(""))
        assertEquals(setOf("CAPH", "CASJ") to emptyList<String>(), listing("2027"))
        assertEquals(setOf("Q10", "Q2", "Q1") to listOf("2027/CAPH/summary.wpilog"), listing("2027/CAPH"))
        val (folders, logs) = listing("2027/CAPH/Q2")
        assertEquals(emptySet<String>(), folders)
        assertEquals(setOf("robot10.wpilog", "robot2.wpilog"), logs.map { it.substringAfterLast('/') }.toSet())
    }

    @Test
    fun searchExcludesSiblingsWithTheSamePrefix() {
        val (_, logs) = teamFilesIn(paths, "2027/CAPH/Q1", "robot") { it }
        assertEquals(listOf("2027/CAPH/Q1/robot.wpilog"), logs)
    }
}
