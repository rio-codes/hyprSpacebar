import { createBinding, createComputed, createEffect, createState } from "ags"
import AstalHyprland from "gi://AstalHyprland?version=0.1"
import { defaultWindowTitleMap } from "./defaultWindowTitleMap"

const hyprland = AstalHyprland.get_default()
const focusedClient = createBinding(hyprland, "focusedClient")

const DESKTOP_ICON = "󰇄"
const FALLBACK_ICON = "󰣆"

export type TitleEntry = [string, string, string]

export type WindowTitleSettings = {
    customTitle: boolean
    className: boolean
    showLabel: boolean
    showIcon: boolean
    truncate: boolean
    truncationSize: number
    titles: TitleEntry[]
}

function capitalize(value: string): string {
    if (value.length === 0) {
        return value
    }
    return value.charAt(0).toUpperCase() + value.slice(1)
}

export function matchClass(className: string, titles: TitleEntry[]): TitleEntry {
    const clientClass = className
    if (clientClass.length === 0) {
        return ["", DESKTOP_ICON, "Desktop"]
    }

    const lowered = clientClass.toLowerCase()
    const found = [...titles, ...defaultWindowTitleMap].find(([pattern]) => {
        try {
            return new RegExp(pattern).test(lowered)
        } catch {
            return false
        }
    })

    if (found !== undefined) {
        return found
    }

    return ["", FALLBACK_ICON, capitalize(clientClass)]
}

function windowMatch(client: AstalHyprland.Client | null, titles: TitleEntry[]): TitleEntry {
    return matchClass(client?.get_class() ?? "", titles)
}

function titleText(
    client: AstalHyprland.Client | null,
    settings: WindowTitleSettings,
    liveTitle: string,
): string {
    if (client === null || settings.customTitle) {
        return windowMatch(client, settings.titles)[2]
    }

    if (liveTitle.trim().length === 0 || settings.className) {
        return client.get_class() ?? ""
    }

    return liveTitle
}

function truncate(title: string, maxSize: number): string {
    const limit = maxSize <= 0 ? 300 : Math.min(maxSize, 300)
    if (title.length <= limit) {
        return title
    }
    return title.substring(0, limit).trim() + "..."
}

export function WindowTitle(settings: WindowTitleSettings) {
    // The focused client object stays the same while its title changes.
    // The fork listens to that title signal in trackClientUpdates.
    const [titleVersion, setTitleVersion] = createState(0)
    createEffect(() => {
        const client = focusedClient()
        if (client === null) {
            return
        }
        createBinding(client, "title")()
        setTitleVersion((version) => version + 1)
    })

    const icon = createComputed(() => windowMatch(focusedClient(), settings.titles)[1])
    const label = createComputed(() => {
        titleVersion()
        const client = focusedClient()
        const liveTitle = client?.get_title() ?? ""
        const text = titleText(client, settings, liveTitle)
        return settings.truncate ? truncate(text, settings.truncationSize) : text
    })

    return (
        <box class="windowtitle" spacing={8}>
            {settings.showIcon ? <label class="windowtitle icon" label={icon} /> : <box />}
            {settings.showLabel ? <label class="windowtitle text" label={label} /> : <box />}
        </box>
    )
}
