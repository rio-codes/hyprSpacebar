import { createState } from "ags"
import { readFile, writeFile } from "ags/file"
import { execAsync } from "ags/process"
import AstalHyprland from "gi://AstalHyprland?version=0.1"
import Gio from "gi://Gio"
import GLib from "gi://GLib?version=2.0"

const hyprland = AstalHyprland.get_default()
const RECENT_FILE = `${GLib.get_user_cache_dir()}/hyprpanel-learn/recent-apps.json`

type DesktopEntry = {
    id: string
    wm: string
    stem: string
    last: string
}

function loadRecent(): string[] {
    try {
        const parsed = JSON.parse(readFile(RECENT_FILE)) as unknown
        if (!Array.isArray(parsed)) {
            return []
        }
        return parsed.filter((item): item is string => typeof item === "string").slice(0, 10)
    } catch {
        return []
    }
}

function rememberList(current: string[], className: string | null, moveToFront: boolean): string[] {
    const name = (className ?? "").trim()
    if (name.length === 0) {
        return current
    }

    const without = current.filter((item) => item.toLowerCase() !== name.toLowerCase())
    return (moveToFront ? [name, ...without] : [...without, name]).slice(0, 10)
}

export function createRecentApps() {
    let classes = loadRecent()
    const [recent, setRecent] = createState(classes)

    const remember = (className: string | null, moveToFront: boolean) => {
        const next = rememberList(classes, className, moveToFront)
        if (next.join("\n") === classes.join("\n")) {
            return
        }
        classes = next
        setRecent(next)
        try {
            writeFile(RECENT_FILE, JSON.stringify(next, null, 2))
        } catch (error) {
            console.error(error)
        }
    }

    // Hyprland emits this when a window opens. The class is the application.
    hyprland.connect("client-added", (_source, client: AstalHyprland.Client) => {
        remember(client.get_class(), true)
    })

    for (const client of [...hyprland.get_clients()]) {
        remember(client.get_class(), false)
    }

    return recent
}

function escapeRegExp(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function desktopEntries(): DesktopEntry[] {
    const directories = [
        `${GLib.get_user_data_dir()}/applications`,
        "/usr/local/share/applications",
        "/usr/share/applications",
    ]
    const entries: DesktopEntry[] = []

    for (const directory of directories) {
        let enumerator
        try {
            enumerator = Gio.File.new_for_path(directory).enumerate_children(
                "standard::name",
                Gio.FileQueryInfoFlags.NONE,
                null,
            )
        } catch {
            continue
        }

        while (true) {
            const info = enumerator.next_file(null)
            if (info === null) {
                break
            }
            const name = info.get_name()
            if (!name.endsWith(".desktop")) {
                continue
            }

            const id = name.slice(0, -".desktop".length)
            const key = new GLib.KeyFile()
            try {
                key.load_from_file(`${directory}/${name}`, GLib.KeyFileFlags.NONE)
            } catch {
                continue
            }

            try {
                if (key.get_boolean("Desktop Entry", "NoDisplay")) {
                    continue
                }
            } catch {
                // The key is optional.
            }

            let wm = ""
            try {
                wm = key.get_string("Desktop Entry", "StartupWMClass") ?? ""
            } catch {
                wm = ""
            }

            const stem = id.toLowerCase()
            entries.push({
                id,
                wm: wm.toLowerCase(),
                stem,
                last: id.split(".").pop()?.toLowerCase() ?? stem,
            })
        }
    }

    return entries
}

let desktopIndex: Map<string, string> | null = null

function desktopIdFor(className: string): string | null {
    if (desktopIndex === null) {
        const entries = desktopEntries()
        const index = new Map<string, string>()
        for (const entry of entries) {
            if (entry.wm.length > 0 && !index.has(entry.wm)) {
                index.set(entry.wm, entry.id)
            }
        }
        for (const entry of entries) {
            if (!index.has(entry.stem)) {
                index.set(entry.stem, entry.id)
            }
        }
        for (const entry of entries) {
            if (!index.has(entry.last)) {
                index.set(entry.last, entry.id)
            }
        }
        desktopIndex = index
    }

    return desktopIndex.get(className.toLowerCase()) ?? null
}

export function openRecent(className: string) {
    const open = [...hyprland.get_clients()].find(
        (client) => (client.get_class() ?? "").toLowerCase() === className.toLowerCase(),
    )
    if (open !== undefined) {
        const exact = open.get_class() ?? className
        hyprland.dispatch("focuswindow", `class:^${escapeRegExp(exact)}$`)
        return
    }

    const desktop = desktopIdFor(className)
    if (desktop === null) {
        console.error(`No desktop file for ${className}`)
        return
    }

    execAsync(`gtk-launch ${desktop}`).catch((error: unknown) => {
        console.error(error)
    })
}
