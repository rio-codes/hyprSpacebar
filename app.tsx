import app from "ags/gtk3/app"
import { Astal, Gdk, Gtk } from "ags/gtk3"
import { readFile } from "ags/file"
import { createPoll } from "ags/time"
import AstalHyprland from "gi://AstalHyprland?version=0.1"
import GLib from "gi://GLib?version=2.0"
import { Workspaces } from "./workspaces"
import { WindowTitle, type TitleEntry, type WindowTitleSettings } from "./windowtitle"
import { createDashboard, type CommandItem, type DashboardSettings } from "./dashboard"
import { Media } from "./media"
import { Volume } from "./volume"
import { Bluetooth } from "./bluetooth"
import { Notifications } from "./notifications"
import { KbLayout } from "./kblayout"
import { Weather, type WeatherSettings } from "./weather"
import { Cava } from "./cava"
import { createPower, type PowerCommands } from "./power"
import { SysTray } from "./systray"
import { type SystraySettings } from "./tray"

const CONFIG_FILE = `${GLib.get_user_config_dir()}/hyprspacebar/config.json`

const CLOCK_FORMAT = "%a, %m-%d %I:%M %p %Z"
const CLOCK_DIVIDER = " 󰏩  "

type Section = "left" | "middle" | "right"
type BarLayout = Record<Section, string[]>

const DEFAULT_LAYOUT: BarLayout = {
    left: ["dashboard", "workspaces", "windowtitle"],
    middle: ["worldclock"],
    right: ["media", "volume", "systray", "notifications", "power"],
}

type WorldClockSettings = {
    zones: string[]
    format: string
    formatDiffDate: string
    divider: string
}

type Settings = {
    layouts: Record<string, Partial<BarLayout>>
    workspaceCount: number
    workspaceIcons: Record<string, string>
    windowTitle: WindowTitleSettings
    dashboard: DashboardSettings
    mediaTruncation: number
    preferredPlayer: string
    weather: WeatherSettings
    worldClock: WorldClockSettings
    kbCommand: string
    power: PowerCommands
    systray: SystraySettings
}

function readTitleMap(value: unknown): TitleEntry[] {
    if (!Array.isArray(value)) {
        return []
    }

    const titles: TitleEntry[] = []
    for (const entry of value) {
        if (!Array.isArray(entry) || entry.length < 3) {
            continue
        }
        const [pattern, icon, label] = entry
        if (typeof pattern === "string" && typeof icon === "string" && typeof label === "string") {
            titles.push([pattern, icon, label])
        }
    }
    return titles
}

function readFlag(config: Record<string, unknown>, key: string, fallback: boolean): boolean {
    const value = config[key]
    return typeof value === "boolean" ? value : fallback
}

function readConfig(): Record<string, unknown> {
    try {
        return JSON.parse(readFile(CONFIG_FILE)) as Record<string, unknown>
    } catch (error) {
        console.error(`hyprspacebar: using defaults (${CONFIG_FILE} was not read: ${error})`)
        return {}
    }
}

function readZones(value: unknown): string[] {
    if (!Array.isArray(value)) {
        return []
    }
    return value.filter((zone): zone is string => typeof zone === "string" && zone.length > 0)
}

function readSettings(): Settings {
    const config = readConfig()
    const layouts = (config["bar.layouts"] ?? {}) as Record<string, Partial<BarLayout>>
    const count = config["bar.workspaces.workspaces"]
    const rawIcons = config["bar.workspaces.applicationIconMap"]
    const workspaceIcons: Record<string, string> = {}

    if (rawIcons !== null && typeof rawIcons === "object") {
        for (const [key, value] of Object.entries(rawIcons)) {
            if (typeof value === "string") {
                workspaceIcons[key] = value
            }
        }
    }

    const truncationSize = config["bar.windowtitle.truncation_size"]

    return {
        layouts,
        workspaceCount: typeof count === "number" ? count : 5,
        workspaceIcons,
        windowTitle: {
            customTitle: readFlag(config, "bar.windowtitle.custom_title", true),
            className: readFlag(config, "bar.windowtitle.class_name", true),
            showLabel: readFlag(config, "bar.windowtitle.label", true),
            showIcon: readFlag(config, "bar.windowtitle.icon", true),
            truncate: readFlag(config, "bar.windowtitle.truncation", true),
            truncationSize: typeof truncationSize === "number" ? truncationSize : 50,
            titles: readTitleMap(config["bar.windowtitle.title_map"]),
        },
        dashboard: readDashboard(config),
        mediaTruncation:
            typeof config["bar.media.truncation_size"] === "number"
                ? config["bar.media.truncation_size"]
                : 50,
        preferredPlayer:
            typeof config["menus.media.preferredPlayer"] === "string"
                ? config["menus.media.preferredPlayer"]
                : "",
        weather: {
            location: textSetting(config, "menus.clock.weather.location", ""),
            key: textSetting(config, "menus.clock.weather.key", ""),
            unit: textSetting(config, "menus.clock.weather.unit", "imperial"),
        },
        worldClock: {
            zones: readZones(config["bar.customModules.worldclock.tz"]),
            format: textSetting(config, "bar.customModules.worldclock.format", CLOCK_FORMAT),
            formatDiffDate: textSetting(config, "bar.customModules.worldclock.formatDiffDate", CLOCK_FORMAT),
            divider: textSetting(config, "bar.customModules.worldclock.divider", CLOCK_DIVIDER),
        },
        kbCommand: textSetting(config, "bar.customModules.kbLayout.leftClick", ""),
        power: {
            sleep: textSetting(config, "menus.dashboard.powermenu.sleep", "systemctl suspend"),
            reboot: textSetting(config, "menus.dashboard.powermenu.reboot", "systemctl reboot"),
            logout: textSetting(config, "menus.dashboard.powermenu.logout", "hyprctl dispatch exit"),
            shutdown: textSetting(config, "menus.dashboard.powermenu.shutdown", "systemctl poweroff"),
        },
        systray: readSystray(config),
    }
}

function readSystray(config: Record<string, unknown>): SystraySettings {
    const ignoreValue = config["bar.systray.ignore"]
    const ignore = Array.isArray(ignoreValue)
        ? ignoreValue.filter((entry): entry is string => typeof entry === "string")
        : []
    const rawIcons = config["bar.systray.customIcons"]
    const customIcons: SystraySettings["customIcons"] = {}
    if (rawIcons !== null && typeof rawIcons === "object") {
        for (const [pattern, value] of Object.entries(rawIcons)) {
            if (value === null || typeof value !== "object" || !("icon" in value)) {
                continue
            }
            const icon = (value as { icon?: unknown }).icon
            if (typeof icon !== "string") {
                continue
            }
            const color = (value as { color?: unknown }).color
            const size = (value as { size?: unknown }).size
            customIcons[pattern] = {
                icon,
                color: typeof color === "string" ? color : "",
                size: typeof size === "string" ? size : "16px",
            }
        }
    }
    return { ignore, customIcons }
}

function textSetting(config: Record<string, unknown>, key: string, fallback: string): string {
    const value = config[key]
    return typeof value === "string" ? value : fallback
}

function readCommands(
    config: Record<string, unknown>,
    prefix: string,
    slots: Array<{ slot: string; textKey: "icon" | "label"; text: string; tooltip: string; command: string }>,
): CommandItem[] {
    const items: CommandItem[] = []
    for (const slot of slots) {
        const command = textSetting(config, `${prefix}.${slot.slot}.command`, slot.command)
        if (command.length === 0) {
            continue
        }
        items.push({
            text: textSetting(config, `${prefix}.${slot.slot}.${slot.textKey}`, slot.text),
            tooltip: textSetting(config, `${prefix}.${slot.slot}.tooltip`, slot.tooltip),
            command,
        })
    }
    return items
}

function readDashboard(config: Record<string, unknown>): DashboardSettings {
    const shortcuts = [
        ...readCommands(config, "menus.dashboard.shortcuts.left", [
            { slot: "shortcut1", textKey: "icon", text: "󰇩", tooltip: "Microsoft Edge", command: "microsoft-edge-stable" },
            { slot: "shortcut2", textKey: "icon", text: "", tooltip: "Spotify", command: "spotify-launcher" },
            { slot: "shortcut3", textKey: "icon", text: "", tooltip: "Discord", command: "discord" },
            { slot: "shortcut4", textKey: "icon", text: "", tooltip: "Search Apps", command: "rofi -show drun" },
        ]),
        ...readCommands(config, "menus.dashboard.shortcuts.right", [
            { slot: "shortcut1", textKey: "icon", text: "", tooltip: "Color Picker", command: "sleep 0.5 && hyprpicker -a" },
            { slot: "shortcut3", textKey: "icon", text: "󰄀", tooltip: "Screenshot", command: "" },
        ]),
    ]
    const directories = [
        ...readCommands(config, "menus.dashboard.directories.left", [
            { slot: "directory1", textKey: "label", text: "󰉍 Downloads", tooltip: "Downloads", command: 'bash -c "xdg-open $HOME/Downloads/"' },
            { slot: "directory2", textKey: "label", text: "󰉏 Videos", tooltip: "Videos", command: 'bash -c "xdg-open $HOME/Videos/"' },
            { slot: "directory3", textKey: "label", text: "󰚝 Projects", tooltip: "Projects", command: 'bash -c "xdg-open $HOME/Projects/"' },
        ]),
        ...readCommands(config, "menus.dashboard.directories.right", [
            { slot: "directory1", textKey: "label", text: "󱧶 Documents", tooltip: "Documents", command: 'bash -c "xdg-open $HOME/Documents/"' },
            { slot: "directory2", textKey: "label", text: "󰉏 Pictures", tooltip: "Pictures", command: 'bash -c "xdg-open $HOME/Pictures/"' },
            { slot: "directory3", textKey: "label", text: "󱂵 Home", tooltip: "Home", command: 'bash -c "xdg-open $HOME/"' },
        ]),
    ]
    const name = textSetting(config, "menus.dashboard.powermenu.avatar.name", "system")

    return {
        icon: textSetting(config, "bar.launcher.icon", "󰣇"),
        name: name === "system" ? GLib.get_user_name() : name,
        shortcuts,
        directories,
        titles: readTitleMap(config["bar.windowtitle.title_map"]),
    }
}

// The fork resolves a monitor in this order: connector name, then Hyprland
// id, then "*". See getLayoutForMonitor in src/components/bar/utils/monitors.
function layoutFor(id: number, connector: string, layouts: Record<string, Partial<BarLayout>>): BarLayout {
    const found = layouts[connector] ?? layouts[String(id)] ?? layouts["*"]
    if (found === undefined) {
        return DEFAULT_LAYOUT
    }
    return {
        left: found.left ?? [],
        middle: found.middle ?? [],
        right: found.right ?? [],
    }
}

function WorldClock(settings: WorldClockSettings) {
    const text = createPoll("", 1000, () => {
        const local = GLib.DateTime.new_now_local()
        // An empty zone list means the viewer's own timezone.
        const zones = settings.zones.length > 0 ? settings.zones : [""]
        return zones.map((zoneId) => {
            const zoned = zoneId.length === 0 ? local : local.to_timezone(GLib.TimeZone.new(zoneId))
            if (zoned === null) {
                return "Invalid TimeZone"
            }
            const sameDay = zoned.get_day_of_year() === local.get_day_of_year()
            const format = sameDay ? settings.format : settings.formatDiffDate
            return zoned.format(format) ?? "Invalid TimeZone"
        }).join(settings.divider)
    })

    return <label class="worldclock" label={text} />
}

// Names from bar.layouts are keys here. A missing key is drawn as its name
// until that module exists. The fork's version is WidgetRegistry.createWidget.
function modulesFor(
    settings: Settings,
    dashboardButton: JSX.Element,
    powerButton: JSX.Element,
): Record<string, () => JSX.Element> {
    return {
        dashboard: () => dashboardButton,
        cava: Cava,
        worldclock: () => WorldClock(settings.worldClock),
        workspaces: () => Workspaces(settings.workspaceCount, settings.workspaceIcons),
        windowtitle: () => WindowTitle(settings.windowTitle),
        media: () => Media(settings.mediaTruncation, settings.preferredPlayer),
        weather: () => Weather(settings.weather),
        volume: Volume,
        bluetooth: Bluetooth,
        kbinput: () => KbLayout(settings.kbCommand),
        notifications: Notifications,
        systray: () => SysTray(settings.systray),
        power: () => powerButton,
    }
}

function ModuleView(name: string, modules: Record<string, () => JSX.Element>) {
    const create = modules[name]
    if (create !== undefined) {
        return create()
    }
    return <label class="placeholder" label={name} />
}

function Section(names: string[], align: Gtk.Align, modules: Record<string, () => JSX.Element>) {
    return (
        <box spacing={8} halign={align}>
            {names.map((name) => ModuleView(name, modules))}
        </box>
    )
}

function Bar(
    gdkmonitor: Gdk.Monitor,
    id: number,
    connector: string,
    settings: Settings,
    dashboardButton: JSX.Element,
    powerButton: JSX.Element,
) {
    const modules = modulesFor(settings, dashboardButton, powerButton)
    const layout = layoutFor(id, connector, settings.layouts)
    console.log(
        `monitor ${connector} (#${id}) left=${layout.left.join(",")} middle=${layout.middle.join(",")} right=${layout.right.join(",")}`,
    )

    return (
        <window
            name={`bar-${id}`}
            application={app}
            class="bar"
            gdkmonitor={gdkmonitor}
            anchor={
                Astal.WindowAnchor.TOP |
                Astal.WindowAnchor.LEFT |
                Astal.WindowAnchor.RIGHT
            }
            exclusivity={Astal.Exclusivity.EXCLUSIVE}
            layer={Astal.Layer.TOP}
        >
            <centerbox
                startWidget={Section(layout.left, Gtk.Align.START, modules)}
                centerWidget={Section(layout.middle, Gtk.Align.CENTER, modules)}
                endWidget={Section(layout.right, Gtk.Align.END, modules)}
            />
        </window>
    )
}

function monitors(): Array<{ gdk: Gdk.Monitor; id: number; name: string }> {
    const hyprland = AstalHyprland.get_default()
    const hyprMonitors = [...hyprland.get_monitors()].sort((a, b) => a.get_id() - b.get_id())

    return app.get_monitors().map((gdk, index) => {
        const match = hyprMonitors[index]
        return {
            gdk,
            id: match?.get_id() ?? index,
            name: match?.get_name() ?? String(index),
        }
    })
}

app.start({
    instanceName: "hyprspacebar",
    css: `
        window.bar {
            background-color: transparent;
        }
        label.placeholder {
            background-color: #12182c;
            color: #9eb6de;
            font-size: 13px;
            padding: 4px 10px;
            border-radius: 10px;
        }
        label.worldclock {
            background-color: #161b33;
            color: #f5f8ff;
            font-size: 16px;
            padding: 4px 12px;
            border-radius: 12px;
        }
        button.workspace {
            background-color: #161b33;
            border: none;
            border-radius: 12px;
            padding: 0 14px;
            margin: 0 4px;
            min-height: 0;
        }
        button.workspace.active {
            background-color: #4c8dff;
        }
        button.workspace box,
        button.workspace label {
            margin: 0;
            padding: 0;
            min-height: 0;
        }
        button.workspace label {
            color: #d7e6ff;
            font-size: 24px;
        }
        button.workspace.active label {
            color: #071018;
        }
        box.windowtitle,
        button.media,
        button.volume,
        button.bluetooth,
        button.notifications,
        button.kblayout,
        button.power,
        box.weather,
        box.cava {
            background-color: #161b33;
            border: none;
            border-radius: 12px;
            padding: 0 10px;
            margin: 0 4px;
            min-height: 0;
        }
        label.windowtitle,
        button.media label,
        button.volume label,
        button.bluetooth label,
        button.notifications label,
        button.kblayout label,
        button.power label,
        box.weather label,
        box.cava label {
            color: #d7e6ff;
            font-size: 15px;
        }
        box.cava label.bars {
            color: #7ec8ff;
            font-size: 13px;
        }
        button.dashboard {
            background-color: #2a2158;
            border: none;
            border-radius: 12px;
            padding: 0 12px;
            margin: 0 4px;
            min-height: 0;
        }
        button.dashboard label {
            color: #f5f8ff;
            font-size: 20px;
        }
        box.systray {
            background-color: #161b33;
            border-radius: 12px;
            padding: 0 8px;
            margin: 0 4px;
            min-height: 0;
        }
        button.tray-item {
            background-color: transparent;
            border: none;
            border-radius: 8px;
            padding: 0 3px;
            margin: 0;
            min-height: 0;
            min-width: 0;
        }
        button.tray-item image {
            color: #d7e6ff;
        }
        button.tray-item.attention {
            background-color: #24325f;
        }
        window.dashboard-menu,
        box.dashboard-menu,
        window.power-menu,
        box.power-menu,
        window.bluetooth-menu,
        box.bluetooth-menu {
            background-color: #0c1022;
        }
        box.dashboard-menu,
        box.power-menu,
        box.bluetooth-menu {
            padding: 16px;
            border-radius: 16px;
        }
        label.profile {
            color: #9ec1ff;
            font-size: 18px;
        }
        label.section {
            color: #d7e6ff;
            font-size: 13px;
        }
        button.dash-item {
            background-color: #1a1738;
            border: none;
            border-radius: 10px;
            padding: 8px 12px;
            min-height: 0;
        }
        button.dash-item label {
            color: #f5f8ff;
            font-size: 16px;
        }
    `,
    main() {
        const settings = readSettings()
        const dashboard = createDashboard(settings.dashboard)
        const power = createPower(settings.power)
        for (const monitor of monitors()) {
            Bar(monitor.gdk, monitor.id, monitor.name, settings, dashboard.button, power.button)
        }
    },
})
