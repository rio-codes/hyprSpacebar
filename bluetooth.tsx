import { createBinding, createComputed, createEffect, createState, For } from "ags"
import { Astal, Gdk, Gtk } from "ags/gtk3"
import app from "ags/gtk3/app"
import AstalBluetooth from "gi://AstalBluetooth?version=0.1"

const bluetooth = AstalBluetooth.get_default()
const powered = createBinding(bluetooth, "isPowered")
const devices = createBinding(bluetooth, "devices")

function deviceName(device: AstalBluetooth.Device): string {
    return device.get_alias() || device.get_name() || device.get_address() || "Unknown device"
}

function deviceState(device: AstalBluetooth.Device): string {
    if (device.get_connected()) {
        return "Connected"
    }
    if (device.get_paired()) {
        return "Paired"
    }
    return "Available"
}

function finish(action: (result: unknown) => void, result: unknown) {
    try {
        action(result)
    } catch (error) {
        console.error(error)
    }
}

function toggleDevice(device: AstalBluetooth.Device) {
    if (device.get_connected()) {
        device.disconnect_device((_source, result) => {
            finish((value) => device.disconnect_device_finish(value), result)
        })
        return
    }

    if (!device.get_paired()) {
        try {
            device.pair()
        } catch (error) {
            console.error(error)
        }
        return
    }

    device.connect_device((_source, result) => {
        finish((value) => device.connect_device_finish(value), result)
    })
}

function toggleScan(scanning: boolean) {
    const adapter = bluetooth.get_adapter()
    if (adapter === null) {
        return
    }
    try {
        if (scanning) {
            adapter.stop_discovery()
        } else {
            adapter.start_discovery()
        }
    } catch (error) {
        console.error(error)
    }
}

export function Bluetooth() {
    const [open, setOpen] = createState(false)
    const [revision, setRevision] = createState(0)
    const scanning = createComputed(() => {
        revision()
        return bluetooth.get_adapter()?.get_discovering() ?? false
    })

    createEffect(() => {
        for (const device of [...devices()]) {
            createBinding(device, "connected")()
            createBinding(device, "paired")()
        }
        setRevision((value) => value + 1)
    })

    const rows = createComputed(() => {
        revision()
        const discovering = bluetooth.get_adapter()?.get_discovering() ?? false
        return [...devices()]
            .filter((device) => discovering || device.get_paired() || device.get_connected())
            .sort((left, right) => Number(right.get_connected()) - Number(left.get_connected()))
            .slice(0, 12)
            .map((device) => device.get_address() ?? deviceName(device))
    })

    const deviceByAddress = (address: string) =>
        [...bluetooth.get_devices()].find((device) => (device.get_address() ?? deviceName(device)) === address)

    const button = (
        <button class="bluetooth" tooltipText="Bluetooth" onClicked={() => setOpen((value) => !value)}>
            <label label={powered((on) => (on ? "󰂯" : "󰂲"))} />
        </button>
    )

    // A separate layer-shell window, same pattern as the dashboard menu.
    const _menu = (
        <window
            name="bluetoothmenu"
            application={app}
            class="bluetooth-menu"
            visible={open}
            layer={Astal.Layer.TOP}
            exclusivity={Astal.Exclusivity.IGNORE}
            anchor={Astal.WindowAnchor.TOP | Astal.WindowAnchor.RIGHT}
            marginTop={40}
            marginRight={180}
            keymode={Astal.Keymode.ON_DEMAND}
            onKeyPressEvent={(_self, event) => {
                if (event.get_keyval()[1] === Gdk.KEY_Escape) {
                    setOpen(false)
                }
            }}
        >
            <box class="bluetooth-menu" vertical spacing={8}>
                <label class="section" halign={Gtk.Align.START} label="Bluetooth" />
                <box spacing={8}>
                    <button
                        class="dash-item"
                        onClicked={() => bluetooth.set_is_powered(!bluetooth.get_is_powered())}
                    >
                        <label label={powered((on) => (on ? "Turn off" : "Turn on"))} />
                    </button>
                    <button class="dash-item" onClicked={() => toggleScan(scanning())}>
                        <label label={scanning((on) => (on ? "Stop scan" : "Scan"))} />
                    </button>
                </box>
                <box vertical spacing={6}>
                    <For each={rows}>
                        {(address) => {
                            const label = createComputed(() => {
                                revision()
                                const device = deviceByAddress(address)
                                if (device === undefined) {
                                    return address
                                }
                                return `${deviceName(device)}  ${deviceState(device)}`
                            })
                            return (
                                <button
                                    class="dash-item"
                                    onClicked={() => {
                                        const current = deviceByAddress(address)
                                        if (current !== undefined) {
                                            toggleDevice(current)
                                        }
                                    }}
                                >
                                    <label halign={Gtk.Align.START} label={label} />
                                </button>
                            )
                        }}
                    </For>
                </box>
            </box>
        </window>
    )

    return button
}
