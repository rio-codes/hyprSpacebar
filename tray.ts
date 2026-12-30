import { Gdk, Gtk } from "ags/gtk3"
import DbusmenuGtk3 from "gi://DbusmenuGtk3?version=0.4"
import GdkPixbuf from "gi://GdkPixbuf?version=2.0"
import Gio from "gi://Gio?version=2.0"
import GLib from "gi://GLib?version=2.0"

// Wayland apps do not draw their own tray icons. They register a
// StatusNotifierItem with whoever owns org.kde.StatusNotifierWatcher.
// This module owns that name when it is free, and draws whatever registers.
// Right-click menus are a second bus, com.canonical.dbusmenu.

const WATCHER_NAME = "org.kde.StatusNotifierWatcher"
const WATCHER_PATH = "/StatusNotifierWatcher"
const ITEM_IFACE = "org.kde.StatusNotifierItem"
const ITEM_PATH = "/StatusNotifierItem"
const ICON_SIZE = 16

const WATCHER_XML = `
<node>
  <interface name="org.kde.StatusNotifierWatcher">
    <method name="RegisterStatusNotifierItem">
      <arg name="service" type="s" direction="in"/>
    </method>
    <method name="RegisterStatusNotifierHost">
      <arg name="service" type="s" direction="in"/>
    </method>
    <property name="RegisteredStatusNotifierItems" type="as" access="read"/>
    <property name="IsStatusNotifierHostRegistered" type="b" access="read"/>
    <property name="ProtocolVersion" type="i" access="read"/>
    <signal name="StatusNotifierItemRegistered">
      <arg name="service" type="s"/>
    </signal>
    <signal name="StatusNotifierItemUnregistered">
      <arg name="service" type="s"/>
    </signal>
    <signal name="StatusNotifierHostRegistered"/>
    <signal name="StatusNotifierHostUnregistered"/>
  </interface>
</node>`

export type CustomIcon = {
    icon: string
    color: string
    size: string
}

export type SystraySettings = {
    ignore: string[]
    customIcons: Record<string, CustomIcon>
}

export type TrayIcon =
    | { kind: "name"; name: string }
    | { kind: "pixbuf"; pixbuf: GdkPixbuf.Pixbuf }
    | { kind: "glyph"; glyph: string; color: string; size: string }

export type TrayEntry = {
    key: string
    id: string
    tooltip: string
    attention: boolean
    isMenu: boolean
    hasMenu: boolean
    icon: TrayIcon
    watch(listener: () => void): () => void
    activate(): void
    secondaryActivate(): void
    scroll(delta: number): void
    popup(widget: Gtk.Widget): void
}

type Listener = (items: TrayEntry[]) => void

const listeners = new Set<Listener>()
let started = false
let latest: TrayEntry[] = []

export function subscribeTray(settings: SystraySettings, listener: Listener): () => void {
    if (!started) {
        started = true
        startWatcher(settings)
    }
    listeners.add(listener)
    listener(latest)
    return () => {
        listeners.delete(listener)
    }
}

function publish(items: TrayEntry[]) {
    latest = items
    for (const listener of listeners) {
        listener(items)
    }
}

type WatcherImpl = {
    RegisteredStatusNotifierItems: string[]
    IsStatusNotifierHostRegistered: boolean
    ProtocolVersion: number
    RegisterStatusNotifierHost: (service: string) => void
    RegisterStatusNotifierItemAsync: (
        params: unknown[],
        invocation: Gio.DBusMethodInvocation,
    ) => void
}

function startWatcher(settings: SystraySettings) {
    const items = new Map<string, StatusItem>()
    const impl: WatcherImpl = {
        RegisteredStatusNotifierItems: [],
        IsStatusNotifierHostRegistered: true,
        ProtocolVersion: 0,
        RegisterStatusNotifierHost() {
            // Host bookkeeping is intentionally unused. Items that wait for a
            // host see IsStatusNotifierHostRegistered, which stays true.
        },
        RegisterStatusNotifierItemAsync(params, invocation) {
            try {
                const service = String(params[0] ?? "")
                const sender = invocation.get_sender()
                const registered = registerItem(items, settings, service, sender)
                if (registered !== null) {
                    impl.RegisteredStatusNotifierItems = [...items.keys()]
                    exported.emit_property_changed(
                        "RegisteredStatusNotifierItems",
                        new GLib.Variant("as", impl.RegisteredStatusNotifierItems),
                    )
                    exported.emit_signal(
                        "StatusNotifierItemRegistered",
                        new GLib.Variant("(s)", [registered]),
                    )
                }
                invocation.return_value(new GLib.Variant("()", []))
            } catch (error) {
                console.error(error)
                invocation.return_dbus_error(
                    "org.kde.StatusNotifierWatcher.Failed",
                    error instanceof Error ? error.message : String(error),
                )
            }
        },
    }

    const exported = Gio.DBusExportedObject.wrapJSObject(WATCHER_XML, impl)
    const forget = (key: string) => {
        const item = items.get(key)
        if (item === undefined) {
            return
        }
        item.stop()
        items.delete(key)
        impl.RegisteredStatusNotifierItems = [...items.keys()]
        exported.emit_property_changed(
            "RegisteredStatusNotifierItems",
            new GLib.Variant("as", impl.RegisteredStatusNotifierItems),
        )
        exported.emit_signal("StatusNotifierItemUnregistered", new GLib.Variant("(s)", [key]))
        emitVisible(items, settings)
    }

    Gio.bus_own_name(
        Gio.BusType.SESSION,
        WATCHER_NAME,
        Gio.BusNameOwnerFlags.NONE,
        (conn: Gio.DBusConnection) => {
            exported.export(conn, WATCHER_PATH)
            conn.signal_subscribe(
                "org.freedesktop.DBus",
                "org.freedesktop.DBus",
                "NameOwnerChanged",
                "/org/freedesktop/DBus",
                null,
                Gio.DBusSignalFlags.NONE,
                (_conn, _sender, _path, _iface, _signal, parameters) => {
                    const [name, _oldOwner, newOwner] = parameters.deepUnpack() as [string, string, string]
                    if (newOwner !== "") {
                        return
                    }
                    const prefix = `${name}/`
                    for (const key of [...items.keys()]) {
                        if (key.startsWith(prefix)) {
                            forget(key)
                        }
                    }
                },
            )
        },
        () => {
            console.log("systray: owned org.kde.StatusNotifierWatcher")
            exported.emit_signal("StatusNotifierHostRegistered", new GLib.Variant("()", []))
            GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
                exported.emit_signal("StatusNotifierHostRegistered", new GLib.Variant("()", []))
                return GLib.SOURCE_REMOVE
            })
        },
        () => {
            console.log("systray: another watcher owns the bus name, hosting its items")
            hostExisting(items, settings)
        },
    )
}

function hostExisting(items: Map<string, StatusItem>, settings: SystraySettings) {
    Gio.DBus.session.call(
        WATCHER_NAME,
        WATCHER_PATH,
        "org.freedesktop.DBus.Properties",
        "Get",
        new GLib.Variant("(ss)", [WATCHER_NAME, "RegisteredStatusNotifierItems"]),
        new GLib.VariantType("(v)"),
        Gio.DBusCallFlags.NONE,
        3000,
        null,
        (_conn, result) => {
            try {
                const reply = Gio.DBus.session.call_finish(result)
                const [packed] = reply.deepUnpack() as [GLib.Variant]
                const keys = packed.deepUnpack() as string[]
                for (const key of keys) {
                    const parts = splitService(key, "")
                    if (parts !== null) {
                        remember(items, settings, parts.busName, parts.path)
                    }
                }
            } catch (error) {
                console.error(error)
            }
        },
    )

    Gio.DBus.session.signal_subscribe(
        WATCHER_NAME,
        WATCHER_NAME,
        null,
        WATCHER_PATH,
        null,
        Gio.DBusSignalFlags.NONE,
        (_conn, _sender, _path, _iface, signal, parameters) => {
            if (signal !== "StatusNotifierItemRegistered" && signal !== "StatusNotifierItemUnregistered") {
                return
            }
            const [key] = parameters.deepUnpack() as [string]
            if (typeof key !== "string") {
                return
            }
            if (signal === "StatusNotifierItemRegistered") {
                const parts = splitService(key, "")
                if (parts !== null) {
                    remember(items, settings, parts.busName, parts.path)
                }
                return
            }
            items.get(key)?.stop()
            items.delete(key)
            emitVisible(items, settings)
        },
    )
}

function registerItem(
    items: Map<string, StatusItem>,
    settings: SystraySettings,
    service: string,
    sender: string,
): string | null {
    const parts = splitService(service, sender)
    if (parts === null) {
        return null
    }
    remember(items, settings, parts.busName, parts.path)
    return parts.busName + parts.path
}

// The argument is either an object path (sender owns it), "busName/path",
// or a bus name whose item lives at /StatusNotifierItem.
function splitService(service: string, sender: string): { busName: string; path: string } | null {
    if (service.startsWith("/")) {
        return sender.length > 0 ? { busName: sender, path: service } : null
    }
    const slash = service.indexOf("/")
    if (slash > 0) {
        return { busName: service.slice(0, slash), path: service.slice(slash) }
    }
    if (service.length === 0) {
        return null
    }
    return { busName: service, path: ITEM_PATH }
}

function remember(
    items: Map<string, StatusItem>,
    settings: SystraySettings,
    busName: string,
    path: string,
) {
    const key = busName + path
    const existing = items.get(key)
    if (existing !== undefined) {
        existing.refresh()
        return
    }
    const item = new StatusItem(key, busName, path, settings, () => emitVisible(items, settings))
    items.set(key, item)
    item.refresh()
}

function emitVisible(items: Map<string, StatusItem>, settings: SystraySettings) {
    const visible = [...items.values()].filter((item) => item.ready && !settings.ignore.includes(item.id))
    publish(visible)
}

class StatusItem {
    readonly key: string
    id = ""
    tooltip = ""
    attention = false
    isMenu = false
    hasMenu = false
    icon: TrayIcon = { kind: "name", name: "application-x-executable" }
    ready = false

    private readonly busName: string
    private readonly path: string
    private readonly settings: SystraySettings
    private readonly onReady: () => void
    private readonly listeners = new Set<() => void>()
    private proxy: Gio.DBusProxy | null = null
    private menu: Gtk.Menu | null = null
    private menuPath = ""
    private menuOwner = ""
    private stopped = false
    private attempts = 0
    private refreshTimer = 0
    private signalIds: number[] = []

    constructor(key: string, busName: string, path: string, settings: SystraySettings, onReady: () => void) {
        this.key = key
        this.busName = busName
        this.path = path
        this.settings = settings
        this.onReady = onReady
    }

    watch(listener: () => void): () => void {
        this.listeners.add(listener)
        return () => {
            this.listeners.delete(listener)
        }
    }

    refresh() {
        if (this.stopped) {
            return
        }
        if (this.refreshTimer !== 0) {
            return
        }
        this.refreshTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 30, () => {
            this.refreshTimer = 0
            this.fetch()
            return GLib.SOURCE_REMOVE
        })
    }

    activate() {
        this.call("Activate", new GLib.Variant("(ii)", [0, 0]))
    }

    secondaryActivate() {
        this.call("SecondaryActivate", new GLib.Variant("(ii)", [0, 0]))
    }

    scroll(delta: number) {
        this.call("Scroll", new GLib.Variant("(is)", [delta, "vertical"]))
    }

    popup(widget: Gtk.Widget) {
        if (this.menuPath.length === 0 || this.proxy === null) {
            this.secondaryActivate()
            return
        }
        const owner = this.proxy.get_name_owner()
        if (owner === null || owner.length === 0) {
            return
        }
        if (this.menu === null || this.menuOwner !== owner || this.menu.get_attach_widget() !== widget) {
            this.menu?.destroy()
            this.menu = DbusmenuGtk3.Menu.new(owner, this.menuPath)
            this.menuOwner = owner
            this.menu.attach_to_widget(widget, null)
        }
        const menu = this.menu
        const path = this.menuPath
        Gio.DBus.session.call(
            owner,
            path,
            "com.canonical.dbusmenu",
            "AboutToShow",
            new GLib.Variant("(i)", [0]),
            null,
            Gio.DBusCallFlags.NONE,
            250,
            null,
            (_conn, result) => {
                try {
                    Gio.DBus.session.call_finish(result)
                } catch {
                    // Some items have a menu path and no AboutToShow method.
                }
                menu.popup_at_widget(widget, Gdk.Gravity.SOUTH, Gdk.Gravity.NORTH, null)
            },
        )
    }

    stop() {
        this.stopped = true
        if (this.refreshTimer !== 0) {
            GLib.source_remove(this.refreshTimer)
            this.refreshTimer = 0
        }
        for (const id of this.signalIds) {
            Gio.DBus.session.signal_unsubscribe(id)
        }
        this.signalIds = []
        this.menu?.destroy()
        this.menu = null
        this.listeners.clear()
    }

    private call(method: string, parameters: GLib.Variant) {
        const proxy = this.proxy
        if (proxy === null) {
            return
        }
        proxy.call(method, parameters, Gio.DBusCallFlags.NONE, 2000, null, (_source, result) => {
            try {
                proxy.call_finish(result)
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error)
                if (!message.includes("Unknown method")) {
                    console.error(`systray ${this.id || this.key} ${method}: ${message}`)
                }
            }
        })
    }

    private fetch() {
        if (this.proxy === null) {
            try {
                this.proxy = Gio.DBusProxy.new_sync(
                    Gio.DBus.session,
                    Gio.DBusProxyFlags.DO_NOT_LOAD_PROPERTIES,
                    null,
                    this.busName,
                    this.path,
                    ITEM_IFACE,
                    null,
                )
            } catch (error) {
                this.retry(error)
                return
            }
            const proxy = this.proxy
            proxy.connect("g-signal", () => this.refresh())
            proxy.connect("notify::g-name-owner", () => {
                if (this.ready && proxy.get_name_owner() === null) {
                    this.ready = false
                    this.onReady()
                }
            })
            this.signalIds.push(
                Gio.DBus.session.signal_subscribe(
                    this.busName,
                    "org.freedesktop.DBus.Properties",
                    "PropertiesChanged",
                    this.path,
                    null,
                    Gio.DBusSignalFlags.NONE,
                    () => this.refresh(),
                ),
            )
        }

        Gio.DBus.session.call(
            this.busName,
            this.path,
            "org.freedesktop.DBus.Properties",
            "GetAll",
            new GLib.Variant("(s)", [ITEM_IFACE]),
            new GLib.VariantType("(a{sv})"),
            Gio.DBusCallFlags.NONE,
            3000,
            null,
            (_conn, result) => {
                if (this.stopped) {
                    return
                }
                try {
                    const reply = Gio.DBus.session.call_finish(result)
                    const [props] = reply.deepUnpack() as [Record<string, unknown>]
                    this.apply(props)
                } catch (error) {
                    this.retry(error)
                }
            },
        )
    }

    private retry(error: unknown) {
        this.attempts += 1
        if (this.stopped || this.attempts > 8) {
            if (!this.ready) {
                console.error(
                    `systray: gave up on ${this.key}: ${error instanceof Error ? error.message : String(error)}`,
                )
            }
            return
        }
        const delay = Math.min(1600, 80 * 2 ** this.attempts)
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, delay, () => {
            this.fetch()
            return GLib.SOURCE_REMOVE
        })
    }

    private apply(props: Record<string, unknown>) {
        const id = textProp(props, "Id")
        const title = textProp(props, "Title")
        const status = textProp(props, "Status") || "Active"
        const themePath = textProp(props, "IconThemePath")
        const attention = status === "NeedsAttention"
        const iconName = textProp(props, attention ? "AttentionIconName" : "IconName")
        const pixmap = pixmapProp(props, attention ? "AttentionIconPixmap" : "IconPixmap")
        const tooltip = tooltipText(props["ToolTip"], title)
        const menu = textProp(props, "Menu")
        const isMenu = props["ItemIsMenu"] === true

        const idChanged = this.id !== id
        this.id = id
        this.tooltip = tooltip || title || id || this.busName
        this.attention = attention
        this.isMenu = isMenu
        this.hasMenu = menu.length > 0 && menu !== "/"
        if (this.menuPath !== menu) {
            this.menu?.destroy()
            this.menu = null
            this.menuPath = menu
        }
        this.icon = chooseIcon(id, iconName, themePath, pixmap, this.settings.customIcons)
        const becameReady = !this.ready
        this.ready = true
        this.attempts = 0
        for (const listener of this.listeners) {
            listener()
        }
        if (becameReady) {
            console.log(`systray item ${this.id || this.key} icon=${iconName || "pixmap"} menu=${this.hasMenu}`)
        }
        if (becameReady || idChanged) {
            this.onReady()
        }
    }
}

function chooseIcon(
    id: string,
    iconName: string,
    themePath: string,
    pixmap: GdkPixbuf.Pixbuf | null,
    customIcons: Record<string, CustomIcon>,
): TrayIcon {
    for (const [pattern, custom] of Object.entries(customIcons)) {
        try {
            if (new RegExp(pattern).test(id)) {
                return {
                    kind: "glyph",
                    glyph: custom.icon || "󰠫",
                    color: custom.color,
                    size: custom.size || "16px",
                }
            }
        } catch {
            // A bad pattern in the config should not take down the tray.
        }
    }
    if (iconName.length > 0) {
        const file = resolveIconFile(iconName, themePath)
        if (file !== null) {
            // A theme path often points at a large PNG. Draw it at the same size as the other icons.
            try {
                const scaled = GdkPixbuf.Pixbuf.new_from_file_at_scale(file, ICON_SIZE, ICON_SIZE, true)
                return { kind: "pixbuf", pixbuf: tintDarkPixbuf(scaled) }
            } catch (error) {
                console.error(error)
                return { kind: "name", name: file }
            }
        }
        return { kind: "name", name: iconName }
    }
    if (pixmap !== null) {
        return { kind: "pixbuf", pixbuf: scalePixbuf(pixmap, ICON_SIZE) }
    }
    return { kind: "name", name: "application-x-executable" }
}

function resolveIconFile(iconName: string, themePath: string): string | null {
    if (GLib.path_is_absolute(iconName) && GLib.file_test(iconName, GLib.FileTest.EXISTS)) {
        return iconName
    }
    if (themePath.length === 0) {
        return null
    }
    // Steam and similar apps point IconThemePath at a flat directory of files,
    // not an hicolor theme tree. The theme lookup below covers the tree case.
    for (const suffix of ["", ".png", ".svg", ".xpm", ".ico"]) {
        const file = `${themePath}/${iconName}${suffix}`
        if (GLib.file_test(file, GLib.FileTest.EXISTS)) {
            return file
        }
    }
    const theme = Gtk.IconTheme.new()
    theme.prepend_search_path(themePath)
    const info = theme.lookup_icon(iconName, ICON_SIZE, Gtk.IconLookupFlags.GENERIC_FALLBACK)
    return info?.get_filename() ?? null
}

function scalePixbuf(pixbuf: GdkPixbuf.Pixbuf, size: number): GdkPixbuf.Pixbuf {
    const width = pixbuf.get_width()
    const height = pixbuf.get_height()
    const largest = Math.max(width, height)
    if (largest <= size) {
        return tintDarkPixbuf(pixbuf)
    }
    const scale = size / largest
    const scaled = pixbuf.scale_simple(
        Math.max(1, Math.round(width * scale)),
        Math.max(1, Math.round(height * scale)),
        GdkPixbuf.InterpType.BILINEAR,
    ) ?? pixbuf
    return tintDarkPixbuf(scaled)
}

// Steam's tray icon is a black glyph on a transparent PNG. On the navy chip
// that disappears, so near-black icons are redrawn in the bar's foreground.
function tintDarkPixbuf(pixbuf: GdkPixbuf.Pixbuf): GdkPixbuf.Pixbuf {
    const channels = pixbuf.get_n_channels()
    if (channels < 4) {
        return pixbuf
    }
    const width = pixbuf.get_width()
    const height = pixbuf.get_height()
    const stride = pixbuf.get_rowstride()
    const src = pixbuf.get_pixels()
    let luma = 0
    let chroma = 0
    let count = 0
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const index = y * stride + x * channels
            const alpha = src[index + 3] ?? 0
            if (alpha < 20) {
                continue
            }
            const red = src[index] ?? 0
            const green = src[index + 1] ?? 0
            const blue = src[index + 2] ?? 0
            luma += (red + green + blue) / 3
            chroma += Math.abs(red - green) + Math.abs(green - blue) + Math.abs(blue - red)
            count += 1
        }
    }
    if (count === 0 || luma / count > 80 || chroma / count > 24) {
        return pixbuf
    }
    const rgba = new Uint8Array(width * height * 4)
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const index = y * stride + x * channels
            const offset = (y * width + x) * 4
            rgba[offset] = 0xd7
            rgba[offset + 1] = 0xe6
            rgba[offset + 2] = 0xff
            rgba[offset + 3] = src[index + 3] ?? 0
        }
    }
    return GdkPixbuf.Pixbuf.new_from_bytes(
        GLib.Bytes.new(rgba),
        GdkPixbuf.Colorspace.RGB,
        true,
        8,
        width,
        height,
        width * 4,
    )
}

function textProp(props: Record<string, unknown>, name: string): string {
    const value = unpack(props[name])
    return typeof value === "string" ? value : ""
}

function tooltipText(value: unknown, title: string): string {
    const unpacked = unpack(value)
    if (!Array.isArray(unpacked) || unpacked.length < 4) {
        return title
    }
    const tipTitle = typeof unpacked[2] === "string" ? unpacked[2] : title
    const description = typeof unpacked[3] === "string" ? unpacked[3] : ""
    return description.length > 0 ? `${tipTitle}\n${description}` : tipTitle
}

function pixmapProp(props: Record<string, unknown>, name: string): GdkPixbuf.Pixbuf | null {
    const unpacked = unpack(props[name])
    if (!Array.isArray(unpacked)) {
        return null
    }
    let best: GdkPixbuf.Pixbuf | null = null
    let bestWidth = 0
    for (const entry of unpacked) {
        const pixbuf = pixbufFromEntry(unpack(entry))
        if (pixbuf !== null && pixbuf.get_width() >= bestWidth) {
            best = pixbuf
            bestWidth = pixbuf.get_width()
        }
    }
    return best
}

function pixbufFromEntry(entry: unknown): GdkPixbuf.Pixbuf | null {
    if (!Array.isArray(entry) || entry.length < 3) {
        return null
    }
    const width = Number(entry[0])
    const height = Number(entry[1])
    const raw = asBytes(unpack(entry[2]))
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || raw === null) {
        return null
    }
    const needed = width * height * 4
    if (raw.length < needed) {
        return null
    }
    // StatusNotifier pixmaps are ARGB in network byte order. GdkPixbuf wants RGBA.
    const rgba = new Uint8Array(needed)
    for (let index = 0; index < needed; index += 4) {
        rgba[index] = raw[index + 1] ?? 0
        rgba[index + 1] = raw[index + 2] ?? 0
        rgba[index + 2] = raw[index + 3] ?? 0
        rgba[index + 3] = raw[index] ?? 0
    }
    try {
        return GdkPixbuf.Pixbuf.new_from_bytes(
            GLib.Bytes.new(rgba),
            GdkPixbuf.Colorspace.RGB,
            true,
            8,
            width,
            height,
            width * 4,
        )
    } catch (error) {
        console.error(error)
        return null
    }
}

function asBytes(value: unknown): Uint8Array | null {
    if (value instanceof Uint8Array) {
        return value
    }
    if (Array.isArray(value)) {
        return Uint8Array.from(value as number[])
    }
    return null
}

function unpack(value: unknown): unknown {
    if (
        value !== null &&
        typeof value === "object" &&
        "deepUnpack" in value &&
        typeof (value as { deepUnpack?: unknown }).deepUnpack === "function"
    ) {
        return (value as { deepUnpack: () => unknown }).deepUnpack()
    }
    return value
}
