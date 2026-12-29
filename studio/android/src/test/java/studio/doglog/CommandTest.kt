package studio.doglog

import androidx.compose.ui.unit.IntSize
import java.io.File
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CommandTest {
    private fun fixture(name: String) = JSONObject(File("../test-fixtures/$name.json").readText())

    private fun JSONObject.strings(key: String): List<String> {
        val values = optJSONArray(key) ?: return emptyList()
        return List(values.length()) { values.getString(it) }
    }

    @Test
    fun searchRunsTheSameCommandAsTheWeb() {
        val search = fixture("command-search")
        val items =
            search.rows("items").map { it.getString("label") to it.strings("keywords") }
        fun matches(query: String) = searchCommands(items, query) { it }.map { it.first }
        val best = search.getJSONObject("best")
        for (query in best.keys()) assertEquals(query, best[query], matches(query).firstOrNull())
        for (query in search.strings("none")) assertEquals(emptyList<String>(), matches(query))
        assertEquals(items.size, matches("").size)
        for (row in search.rows("highlights")) {
            val query = row.getString("query")
            val ranges = row.optJSONArray("ranges") ?: JSONArray()
            val offsets =
                List(ranges.length()) { ranges.getInt(it) }
                    .chunked(2)
                    .flatMap { (start, end) -> start until end }
            assertEquals(
                query,
                offsets.toSet(),
                commandHighlights(row.getString("label"), query),
            )
        }
    }

    @Test
    fun bestFitSplitsAlongTheLongerSide() {
        val cases = JSONArray(File("../test-fixtures/best-split.json").readText()).objects()
        for (split in cases) {
            val size = split.getJSONArray("size")
            val fractions = split.getJSONArray("pane")
            val pane =
                json("id" to "pane", "right" to split["right"], "down" to split["down"])
            val rect =
                json("paneId" to "pane", "width" to fractions[0], "height" to fractions[1])
            assertEquals(
                split.getString("name"),
                split.getString("direction"),
                bestSplit(
                    json("rects" to JSONArray(listOf(rect))),
                    pane,
                    IntSize(size.getInt(0), size.getInt(1)),
                ),
            )
        }
    }

    @Test
    fun robotTargetsMatchTheWeb() {
        val targets = fixture("robot-targets")
        val valid = targets.getJSONObject("valid")
        for (target in valid.keys()) assertEquals(target, valid[target], robotAddress(target))
        for (target in targets.strings("invalid")) assertThrows(
            target,
            IllegalArgumentException::class.java,
        ) {
            robotAddress(target)
        }
    }

    @Test
    fun blankRobotTargetFollowsTheTeam() {
        val inherited = RobotTarget(" ", "581")
        assertEquals("10.5.81.2", inherited.host)
        assertEquals("", inherited.saved)
        assertEquals("581", inherited.placeholder)
        val entered = RobotTarget(" 254 ", "581")
        assertEquals("254", entered.saved)
        assertEquals("10.2.54.2", entered.host)
        assertEquals("Connect uses 10.2.54.2. Clear to use team 581.", entered.description)
        assertNull(RobotTarget("", "").host)
        assertTrue(RobotTarget("", "").valid)
        assertFalse(RobotTarget("25600", "581").valid)
        assertNull(RobotTarget("", "30000").host)
    }
}
