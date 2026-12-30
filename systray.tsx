import { createComputed, createEffect, createState, For, onCleanup } from "ags"
import { Gdk, Gtk } from "ags/gtk3"
import GLib from "gi://GLib?version=2.0"
import { subscribeTray, type SystraySettings, type TrayEntry } from "./tray"

// Astal.Icon rejects an empty icon name and a null pixbuf, so pixmap icons and
// named icons are applied to a plain Gtk.Image instead of through those props.
function TrayIcon({ item }: { item: TrayEntry }) {
    const [tick, setTick] = createState(0)
    onCleanup(item.watch(() => setTick((value) => value + 1)))
    const image = new Gtk.Image()
    image.set_pixel_size(16)

    createEffect(() => {
        tick()
        const icon = item.icon
        if (icon.kind === "glyph") {
            image.visible = false
            return
        }
        image.visible = true
        if (icon.kind === "pixbuf") {
            image.set_from_pixbuf(icon.pixbuf)
            return
        }
        if (GLib.path_is_absolute(icon.name)) {
            image.set_from_file(icon.name)
            return
        }
        image.set_from_icon_name(icon.name, Gtk.IconSize.MENU)
    })

    return image
}

// Left click activates the app, unless the item says it is only a menu.
// Right click opens the app's DBus menu. Scroll is forwarded as StatusNotifier Scroll.
function TrayButton({ item }: { item: TrayEntry }) {
    const [tick, setTick] = createState(0)
    onCleanup(item.watch(() => setTick((value) => value + 1)))

    const view = createComputed(() => {
        tick()
        return item
    })

    return (
        <button
            class={view((entry) => (entry.attention ? "tray-item attention" : "tray-item"))}
            tooltipText={view((entry) => entry.tooltip)}
            onButtonPressEvent={(self, event) => {
                const button = event.get_button()[1]
                if (button === Gdk.BUTTON_PRIMARY) {
                    if (item.isMenu && item.hasMenu) {
                        item.popup(self)
                    } else {
                        item.activate()
                    }
                } else if (button === Gdk.BUTTON_SECONDARY) {
                    if (item.hasMenu) {
                        item.popup(self)
                    } else {
                        item.secondaryActivate()
                    }
                } else if (button === Gdk.BUTTON_MIDDLE) {
                    item.secondaryActivate()
                }
                return true
            }}
            onScrollEvent={(_self, event) => {
                const direction = event.get_scroll_direction()[1]
                if (direction === Gdk.ScrollDirection.UP) {
                    item.scroll(1)
                } else if (direction === Gdk.ScrollDirection.DOWN) {
                    item.scroll(-1)
                } else if (direction === Gdk.ScrollDirection.SMOOTH) {
                    const delta = event.get_scroll_deltas()[2]
                    if (delta !== 0) {
                        item.scroll(delta < 0 ? 1 : -1)
                    }
                }
                return true
            }}
        >
            <box>
                <TrayIcon item={item} />
                <label
                    class="tray-glyph"
                    visible={view((entry) => entry.icon.kind === "glyph")}
                    label={view((entry) => (entry.icon.kind === "glyph" ? entry.icon.glyph : ""))}
                    css={view((entry) =>
                        entry.icon.kind === "glyph"
                            ? `color: ${entry.icon.color || "#d7e6ff"}; font-size: ${entry.icon.size};`
                            : "",
                    )}
                />
            </box>
        </button>
    )
}

export function SysTray(settings: SystraySettings) {
    const [items, setItems] = createState<TrayEntry[]>([])
    onCleanup(subscribeTray(settings, setItems))

    return (
        <box class="systray" spacing={2} visible={items((list) => list.length > 0)}>
            <For each={items} id={(item) => item.key}>
                {(item) => <TrayButton item={item} />}
            </For>
        </box>
    )
}
