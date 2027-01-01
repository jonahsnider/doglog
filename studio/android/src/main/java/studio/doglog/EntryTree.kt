package studio.doglog

internal enum class EntrySection {
    Pinned,
    Main,
    Hidden,
}

internal class EntryNode(val path: String, val section: EntrySection, var label: String) {
    val key = "$section:$path"
    val children = linkedMapOf<String, EntryNode>()
    var depth = 0
    var name: String? = null
    var count = 0
    var contextOnly = false

    fun names(): List<String> = listOfNotNull(name) + children.values.flatMap { it.names() }
}

private val robotOutputs =
    setOf(
        "/Robot",
        "/Telemetry",
        "/NT:/Telemetry",
        "/RealOutputs",
        "/AdvantageKit/RealOutputs",
        "/NT:/AdvantageKit/RealOutputs",
    )

internal class EntryTree(
    names: Collection<String>,
    private val pins: Set<String>,
    private val hidden: Set<String>,
    private val shown: Set<String>,
    order: Comparator<in String>,
) {
    val roots = EntrySection.entries.associateWith { linkedMapOf<String, EntryNode>() }

    /** Keys of the groups that start expanded while browsing: robot outputs, or the only group. */
    private val defaults: Set<String>

    init {
        for (name in names) {
            val ancestors = prefixes(name)
            var section = EntrySection.Main
            var first = 0
            var hiddenAt = -1
            for ((index, prefix) in ancestors.withIndex()) {
                if (prefix in pins) {
                    section = EntrySection.Pinned
                    first = index
                } else if (section != EntrySection.Hidden && isHidden(prefix)) {
                    section = EntrySection.Hidden
                    // The ancestors above the hidden branch give it context in the Hidden section.
                    first = 0
                    hiddenAt = index
                }
            }
            var siblings = roots.getValue(section)
            for (index in first..ancestors.lastIndex) {
                val prefix = ancestors[index]
                val node =
                    siblings.getOrPut(prefix) {
                        val top = section == EntrySection.Pinned && index == first
                        val label = prefix.substringAfterLast('/').ifEmpty { "/" }
                        EntryNode(prefix, section, if (top) prefix else label)
                    }
                node.count++
                node.contextOnly = section == EntrySection.Hidden && index < hiddenAt
                if (index == ancestors.lastIndex) node.name = name
                siblings = node.children
            }
        }
        for (nodes in roots.values) arrange(nodes, 0, order)
        val groups = roots.getValue(EntrySection.Main).values.filter { it.children.isNotEmpty() }
        defaults = buildSet {
            groups.singleOrNull()?.let { add(it.key) }
            fun expandOutputs(nodes: Collection<EntryNode>): Boolean {
                var expanded = false
                for (node in nodes) {
                    if (node.children.isEmpty()) continue
                    // A compacted row can be a group below the robot's outputs.
                    if (
                        robotOutputs.any { node.path == it || node.path.startsWith("$it/") } ||
                            (robotOutputs.any { it.startsWith(node.path + "/") } &&
                                expandOutputs(node.children.values))
                    ) {
                        add(node.key)
                        expanded = true
                    }
                }
                return expanded
            }
            expandOutputs(groups)
        }
    }

    /** Sort siblings, and show each chain of groups with only one group in them as its last one. */
    private fun arrange(
        siblings: LinkedHashMap<String, EntryNode>,
        depth: Int,
        order: Comparator<in String>,
    ) {
        val nodes = siblings.values.sortedWith(compareBy(order) { it.label })
        siblings.clear()
        for (first in nodes) {
            var node = first
            // Rows with an Unpin or Unhide action stay.
            while (
                node.name == null &&
                    !(node.section == EntrySection.Pinned && depth == 0) &&
                    !(node.section == EntrySection.Hidden && isHidden(node.path))
            ) {
                val child =
                    node.children.values.singleOrNull()?.takeIf { it.children.isNotEmpty() }
                        ?: break
                child.label = "${node.label}/${child.label}"
                node = child
            }
            node.depth = depth
            siblings[node.path] = node
            arrange(node.children, depth + 1, order)
        }
    }

    fun isHidden(path: String) =
        path !in pins && (path in hidden || (path !in shown && hiddenByDefault(path)))

    /** Search starts expanded and remembers its own toggles. */
    fun isOpen(key: String, toggled: Set<String>, search: Boolean) =
        (search || key in defaults) != (key in toggled)

    private fun prefixes(name: String): List<String> {
        val path = if (name.startsWith('/')) name else "/$name"
        return path.indices.filter { it > 0 && path[it] == '/' }.map { path.take(it) } + path
    }

    fun ancestorsOf(name: String): Set<String> {
        val path = prefixes(name)
        for ((section, nodes) in roots) {
            var siblings = nodes
            val keys = mutableSetOf<String>()
            if (section == EntrySection.Hidden) keys.add("Hidden")
            for (prefix in path) {
                val node = siblings[prefix] ?: continue
                if (node.name == name) return keys
                keys.add(node.key)
                siblings = node.children
            }
        }
        return emptySet()
    }

    fun rows(toggled: Set<String>, search: Boolean) = buildList {
        fun open(key: String) = isOpen(key, toggled, search)
        val stack = ArrayDeque<EntryNode>()
        for ((section, nodes) in roots) {
            if (section == EntrySection.Hidden && !open("Hidden")) continue
            stack.addAll(nodes.values)
            while (stack.isNotEmpty()) {
                val node = stack.removeFirst()
                add(node)
                if (open(node.key))
                    node.children.values.toList().asReversed().forEach { stack.addFirst(it) }
            }
        }
    }
}

// A dot-prefixed group moves as a unit, including any dot-prefixed children.
internal fun hiddenByDefault(path: String) = path.indexOf("/.") == path.lastIndexOf('/')

// Try abbreviations only if no path or alias satisfies the whole query directly.
// Elements and fields that only match within the name of their array or struct are left out when it matches too.
internal fun matchingEntries(
    names: Collection<String>,
    query: String,
    fieldRoot: (String) -> String? = { null },
    aliases: (String) -> String?,
): Collection<String> {
    val words = query.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
    if (words.isEmpty()) return names
    fun String.plain() = lowercase().filter(Char::isLetterOrDigit)
    /** Where the last match of a word ends. */
    fun String.matchEnd(word: String, abbreviated: Boolean): Int? {
        if (!abbreviated) return lastIndexOf(word).takeIf { it >= 0 }?.plus(word.length)
        var i = 0
        for ((index, c) in withIndex()) if (c == word[i] && ++i == word.length) return index + 1
        return null
    }
    fun find(abbreviated: Boolean): Collection<String> {
        val ends = linkedMapOf<String, Int>()
        for (name in names) {
            val path = name.plain()
            val extra = aliases(name)?.plain()
            val matched =
                words.mapNotNull { word ->
                    path.matchEnd(word, abbreviated)
                        ?: 0.takeIf { extra?.matchEnd(word, abbreviated) != null }
                }
            if (matched.size == words.size) ends[name] = matched.max()
        }
        return ends.keys.filter { name ->
            val root = fieldRoot(name) ?: return@filter true
            name.indices.none { i ->
                i >= root.length &&
                    name[i] == '/' &&
                    name.take(i).let { it in ends && ends.getValue(name) <= it.plain().length }
            }
        }
    }
    return find(false).ifEmpty { find(true) }
}
