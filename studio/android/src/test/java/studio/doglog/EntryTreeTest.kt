package studio.doglog

import org.junit.Assert.*
import org.junit.Test

class EntryTreeTest {
    @Test
    fun metadataStartsHiddenAndSearchKeepsItsHierarchy() {
        val names = listOf("/Alerts/errors", "/Alerts/.type", "/.metadata/version")
        val tree = EntryTree(names, emptySet(), emptySet(), emptySet())
        val visible = tree.rows(setOf("Main:/Alerts"), false)
        assertEquals(listOf("/Alerts/errors"), visible.mapNotNull { it.name })
        val hidden = tree.rows(emptySet(), true).filter { it.section == EntrySection.Hidden }
        assertEquals(
            listOf("/Alerts", "/Alerts/.type", "/.metadata", "/.metadata/version"),
            hidden.map { it.path },
        )
        assertTrue(hidden.first().contextOnly)
        val restored =
            EntryTree(names, emptySet(), emptySet(), setOf("/Alerts/.type", "/.metadata"))
        assertTrue(restored.roots.getValue(EntrySection.Hidden).isEmpty())
    }

    @Test
    fun separatelyPinnedChildrenDetachFromHiddenGroups() {
        val tree =
            EntryTree(
                listOf("/Drive/Left", "/Drive/Right", "/Drive/Left/Speed"),
                setOf("/Drive/Left"),
                setOf("/Drive"),
                emptySet(),
            )
        val collapsed = tree.rows(emptySet(), false)
        assertEquals("/Drive/Left", collapsed.single().name)
        val expanded = tree.rows(setOf(collapsed.single().key, "Hidden", "Hidden:/Drive"), false)
        assertEquals(
            listOf("/Drive/Left", "/Drive/Left/Speed", "/Drive/Right"),
            expanded.mapNotNull { it.name },
        )
        assertEquals(EntrySection.Pinned, expanded[1].section)
        assertEquals(EntrySection.Hidden, expanded.last().section)
    }

    @Test
    fun restoringDotGroupRestoresNestedMetadata() {
        val tree = EntryTree(listOf(".a/.b/child"), emptySet(), emptySet(), setOf("/.a"))
        assertEquals(".a/.b/child", tree.rows(emptySet(), true).single { it.name != null }.name)
        assertTrue(tree.roots.getValue(EntrySection.Hidden).isEmpty())
    }
}
