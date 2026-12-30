import { createState, For } from "ags"
import { execAsync } from "ags/process"
import { Astal, Gdk, Gtk } from "ags/gtk3"
import app from "ags/gtk3/app"
import { createRecentApps, openRecent } from "./recentApps"
import { matchClass, type TitleEntry } from "./windowtitle"

export type CommandItem = {
    text: string
    tooltip: string
    command: string
}

export type DashboardSettings = {
    icon: string
    name: string
    shortcuts: CommandItem[]
    directories: CommandItem[]
    titles: TitleEntry[]
}

function runCommand(command: string, close: () => void) {
    execAsync(command).catch((error: unknown) => {
        console.error(error)
    })
    close()
}

function CommandButton(item: CommandItem, close: () => void) {
    return (
        <button class="dash-item" tooltipText={item.tooltip} onClicked={() => runCommand(item.command, close)}>
            <label label={item.text} />
        </button>
    )
}

function DirectoryButton(item: CommandItem, close: () => void) {
    const split = item.text.match(/^(\S+)\s+([\s\S]+)$/)
    const icon = split?.[1] ?? ""
    const label = split?.[2] ?? item.text

    return (
        <button class="dash-item" tooltipText={item.tooltip} onClicked={() => runCommand(item.command, close)}>
            <box spacing={6}>
                {icon.length > 0 ? <label label={icon} /> : <box />}
                <label class="directory" halign={Gtk.Align.START} label={label} />
            </box>
        </button>
    )
}

function RecentButton(className: string, titles: TitleEntry[], close: () => void) {
    const [, icon, label] = matchClass(className, titles)
    return (
        <button
            class="dash-item"
            onClicked={() => {
                openRecent(className)
                close()
            }}
        >
            <box spacing={8}>
                <label label={icon} />
                <label label={label} />
            </box>
        </button>
    )
}

export function createDashboard(settings: DashboardSettings) {
    const [open, setOpen] = createState(false)
    const close = () => setOpen(false)
    const recent = createRecentApps()

    const button = (
        <button class="dashboard" onClicked={() => setOpen((value) => !value)}>
            <label label={settings.icon} />
        </button>
    )

    // The fork's dropdown is its own layer-shell window, named dashboardmenu.
    // It is anchored under the bar and does not reserve screen space.
    const menu = (
        <window
            name="dashboardmenu"
            application={app}
            class="dashboard-menu"
            visible={open}
            layer={Astal.Layer.TOP}
            exclusivity={Astal.Exclusivity.IGNORE}
            anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.LEFT}
            marginTop={40}
            marginLeft={8}
            keymode={Astal.Keymode.ON_DEMAND}
            onKeyPressEvent={(_self, event) => {
                if (event.get_keyval()[1] === Gdk.KEY_Escape) {
                    close()
                }
            }}
        >
            <box class="dashboard-menu" vertical spacing={12}>
                <label class="profile" halign={Gtk.Align.START} label={settings.name} />
                <label class="section" halign={Gtk.Align.START} label="Recent" />
                <box vertical spacing={6}>
                    <For each={recent}>
                        {(className) => RecentButton(className, settings.titles, close)}
                    </For>
                </box>
                <label class="section" halign={Gtk.Align.START} label="Shortcuts" />
                <box spacing={8}>{settings.shortcuts.map((item) => CommandButton(item, close))}</box>
                <label class="section" halign={Gtk.Align.START} label="Directories" />
                <box vertical spacing={6}>
                    {settings.directories.map((item) => DirectoryButton(item, close))}
                </box>
            </box>
        </window>
    )

    return { button, menu }
}
