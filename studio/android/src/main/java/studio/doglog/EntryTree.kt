package studio.doglog

internal enum class EntrySection {
    Pinned,
    Main,
    Hidden,
}

internal class EntryNode(val path: String, val section: EntrySection, val depth: Int) {
    val key = "$section:$path"
    val children = linkedMapOf<String, EntryNode>()
    var name: String? = null
    var count = 0
    var contextOnly = false
}

internal class EntryTree(
    names: Collection<String>,
    pins: Set<String>,
    hidden: Set<String>,
    shown: Set<String>,
) {
    val roots = EntrySection.entries.associateWith { linkedMapOf<String, EntryNode>() }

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
                } else if (
                    section != EntrySection.Hidden &&
                        (prefix in hidden || (prefix !in shown && hiddenByDefault(prefix)))
                ) {
                    section = EntrySection.Hidden
                    // The ancestors above the hidden branch give it context in the Hidden section.
                    first = 0
                    hiddenAt = index
                }
            }
            var siblings = roots.getValue(section)
            for (index in first..ancestors.lastIndex) {
                val prefix = ancestors[index]
                val node = siblings.getOrPut(prefix) { EntryNode(prefix, section, index - first) }
                node.count++
                node.contextOnly = section == EntrySection.Hidden && index < hiddenAt
                if (index == ancestors.lastIndex) node.name = name
                siblings = node.children
            }
        }
    }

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
        // Browsing starts collapsed. Search starts expanded and remembers its own toggles.
        fun open(key: String) = search != (key in toggled)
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

// Try abbreviations only if no path or type satisfies the whole query directly.
internal fun matchingEntries(
    names: Collection<String>,
    query: String,
    type: (String) -> String?,
): Collection<String> {
    val words = query.lowercase().split(Regex("[^\\p{L}\\p{N}]+")).filter { it.isNotEmpty() }
    if (words.isEmpty()) return names
    fun String.matches(word: String, abbreviated: Boolean): Boolean {
        if (!abbreviated) return contains(word)
        var i = 0
        for (c in this) if (c == word[i] && ++i == word.length) return true
        return false
    }
    fun find(abbreviated: Boolean) =
        names.filter { name ->
            val path = name.lowercase().filter(Char::isLetterOrDigit)
            val kind = type(name)?.lowercase()?.filter(Char::isLetterOrDigit)
            words.all { path.matches(it, abbreviated) || kind?.matches(it, abbreviated) == true }
        }
    return find(false).ifEmpty { find(true) }
}
