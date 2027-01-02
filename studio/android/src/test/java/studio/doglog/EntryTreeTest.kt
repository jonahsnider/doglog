package studio.doglog

import org.junit.Assert.*
import org.junit.Test

class EntryTreeTest {
    // The app passes ICU's numeric collator, which local tests can't run.
    private val order = compareBy<String>({ it.toIntOrNull() ?: -1 }, { it })

    private fun EntryTree(
        names: Collection<String>,
        pins: Set<String> = emptySet(),
        hidden: Set<String> = emptySet(),
        shown: Set<String> = emptySet(),
    ) = EntryTree(names, pins, hidden, shown, order)

    @Test
    fun revealOpensOnlyTheAncestorsInTheActualSection() {
        val wheel = "/Drive/Left/Speed"
        val metadata = "Drive/.metadata/value"
        val tree = EntryTree(listOf(wheel, metadata), setOf("/Drive/Left"), emptySet(), emptySet())
        assertEquals(setOf("Pinned:/Drive/Left"), tree.ancestorsOf(wheel))
        val keys = tree.ancestorsOf(metadata)
        assertEquals(setOf("Hidden", "Hidden:/Drive/.metadata"), keys)
        assertEquals(listOf(metadata), tree.rows(keys, false).mapNotNull { it.name })
    }

    @Test
    fun searchPrefersWholeTermsAndSupportsAbbreviationsAcrossDirectories() {
        val pose = "/Drive/EstimatedPose"
        val states = "/Drive/module_states"
        val names = listOf(pose, "/Auto/PoleSelection", "/Vision/EstPose", states)
        fun search(query: String) =
            matchingEntries(names, query) { if (it == states) "SwerveModuleState" else null }
        assertEquals(listOf(pose, "/Vision/EstPose"), search("pose"))
        assertEquals(listOf(pose), search("drive estpose"))
        assertEquals(listOf(states), search("drivemodulestates"))
        assertEquals(listOf(states), search("swerve"))
    }

    @Test
    fun searchMatchesDeviceAndSignalTogether() {
        val speed = "/Shooter/Left/Velocity"
        fun search(query: String) = matchingEntries(listOf(speed), query) { "TalonFX-11" }
        assertEquals(listOf(speed), search("talonfx-11 velocity"))
        assertTrue(search("talonfx-12").isEmpty())
    }

    @Test
    fun robotOutputsAndALoneGroupStartExpanded() {
        fun paths(vararg names: String, toggled: Set<String> = emptySet()) =
            EntryTree(names.toList()).rows(toggled, false).map { it.path }
        val robot = arrayOf("/Robot/Arm/Angle", "/Robot/Drive/Speed", "/Other/Value")
        assertEquals(listOf("/Other", "/Robot", "/Robot/Arm", "/Robot/Drive"), paths(*robot))
        assertEquals(listOf("/Other", "/Robot"), paths(*robot, toggled = setOf("Main:/Robot")))
        assertEquals(
            listOf(
                "/NT:",
                "/NT:/Telemetry/Arm",
                "/NT:/Telemetry/Arm/Angle",
                "/NT:/Tuning",
                "/Other",
            ),
            paths("/NT:/Telemetry/Arm/Angle", "/NT:/Tuning/kP", "/Other/Value"),
        )
        assertEquals(
            listOf("/Other", "/Robot/Arm", "/Robot/Arm/Angle"),
            paths("/Robot/Arm/Angle", "/Other/Value"),
        )
        assertEquals(listOf("/Arm", "/Arm/Angle"), paths("/Arm/Angle"))
        assertEquals(listOf("/Arm", "/Drive"), paths("/Arm/Angle", "/Drive/Speed"))
    }

    @Test
    fun chainsOfGroupsShareARowAndSiblingsSortNumerically() {
        val names = listOf(10, 2, 1).map { "/Drive/Modules/$it/Speed" }
        val tree = EntryTree(names)
        val rows = tree.rows(emptySet(), false)
        assertEquals(listOf("Drive/Modules", "1", "2", "10"), rows.map { it.label })
        assertEquals(listOf(0, 1, 1, 1), rows.map { it.depth })
        assertEquals(3, rows.first().count)
        assertEquals(
            setOf("Main:/Drive/Modules", "Main:/Drive/Modules/2"),
            tree.ancestorsOf("/Drive/Modules/2/Speed"),
        )
        // A search can leave a chain. A group that's also an entry ends one.
        val found = EntryTree(names.take(1)).rows(emptySet(), true)
        assertEquals(listOf("Drive/Modules/10", "Speed"), found.map { it.label })
        val pose = EntryTree(listOf("/Drive/Pose", "/Drive/Pose/Rotation/Angle"))
        assertEquals(
            listOf("Drive/Pose", "Rotation", "Angle"),
            pose.rows(emptySet(), true).map { it.label },
        )
    }

    @Test
    fun compactingKeepsTheTopsOfPinnedAndHiddenGroups() {
        val names = listOf("/Drive/Modules/Left/Speed", "/Arm/Wrist/Motor/Speed")
        val rows =
            EntryTree(names, pins = setOf("/Drive"), hidden = setOf("/Arm/Wrist"))
                .rows(emptySet(), true)
        assertEquals(
            listOf("/Drive", "Modules/Left", "Speed", "Arm/Wrist", "Motor", "Speed"),
            rows.map { it.label },
        )
        assertEquals(listOf(0, 1, 2, 0, 1, 2), rows.map { it.depth })
        assertFalse(rows[3].contextOnly)
    }

    @Test
    fun searchingAnArrayHidesElementsUntilTheirNamesMatch() {
        val states = "/Drive/ModuleStates"
        val names = listOf(states, "$states/1", "$states/1/speed", "/Drive/Speed")
        fun search(query: String) =
            matchingEntries(names, query, { if (it.startsWith("$states/")) states else null }) {
                if (it == "/Drive/Speed") null else "SwerveModuleState"
            }
        assertEquals(listOf(states), search("modulestates"))
        assertEquals(listOf(states), search("swervemodulestate"))
        assertEquals(listOf("$states/1"), search("modulestates 1"))
        assertEquals(listOf("$states/1/speed"), search("modulestates 1 speed"))
        assertEquals(listOf("$states/1/speed", "/Drive/Speed"), search("speed"))
    }

    @Test
    fun metadataStartsHiddenAndSearchKeepsItsHierarchy() {
        val names = listOf("/Alerts/errors", "/Alerts/.type", "/.metadata/version")
        val tree = EntryTree(names)
        val visible = tree.rows(emptySet(), false)
        assertEquals(listOf("/Alerts/errors"), visible.mapNotNull { it.name })
        val hidden = tree.rows(emptySet(), true).filter { it.section == EntrySection.Hidden }
        assertEquals(
            listOf("/.metadata", "/.metadata/version", "/Alerts", "/Alerts/.type"),
            hidden.map { it.path },
        )
        assertTrue(hidden.single { it.path == "/Alerts" }.contextOnly)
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
